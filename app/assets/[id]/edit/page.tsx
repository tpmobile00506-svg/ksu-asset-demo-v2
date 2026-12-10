// หน้าแก้ไขครุภัณฑ์แบบใหม่ (ขั้น 4 ตามที่อาจารย์บอก + ตัวอย่างที่ผู้ใช้ตกลง 17 พ.ย. 2569)
// หัวข้อเป็นชื่อ ข้างล่างเป็นเลขจริง · แก้เลขจริงทีละชิ้น · โครงการ · สาขา/ห้อง/ผู้ถือครองเปลี่ยนได้เลย (แบบ ข) · รูป 1 รูป ≤ 4 MB
// เฉพาะเจ้าหน้าที่พัสดุ · ทุกการแก้ต้องมีเหตุผล และเก็บค่าเดิม → ค่าใหม่ไว้ในประวัติ
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Ban, RotateCcw } from 'lucide-react';
import { Card, ErrorBanner, RealCode, StatusBadge, btnGhost, btnPrimary, input, NoAccess } from '@/components/ui';
import AssetEditForm from '@/components/asset-edit-form';
import PriceSplit from '@/components/price-split';
import { all, one } from '@/lib/db';
import { baht, n } from '@/lib/format';
import { editableAsset, fundNames } from '@/lib/asset-entry';
import { editExtras } from '@/lib/asset-edit';
import { canManageAssets, session } from '@/lib/session';
import { cancelAsset, repriceAsset, restoreCancelled } from '@/app/entry-actions';

const label = 'mb-1 block text-xs font-medium text-slate-600';
const reasonBox = (placeholder: string) => (
  <label className="grid content-start">
    <span className={label}>เหตุผล * (เก็บไว้ในประวัติ)</span>
    <input name="reason" required minLength={5} maxLength={300} placeholder={placeholder} className={input} />
  </label>
);

export default async function EditAsset({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; saved?: string }> }) {
  const id = Number((await params).id);
  const { error, saved } = await searchParams;
  const s = await session();
  const a = await editableAsset(id);
  const x = await editExtras(id);
  if (!a || !x) notFound();
  if (!canManageAssets(s))
    return <NoAccess title="แก้ไขครุภัณฑ์">แก้ไขครุภัณฑ์ได้เฉพาะเจ้าหน้าที่พัสดุคณะหรือมหาวิทยาลัย</NoAccess>;
  const real = await one<{ k: number; n: number }>('SELECT k, n FROM asset_real WHERE asset_id = ?', id);
  const back = `/assets/${a.id}/edit`;
  const cancelled = a.status === 'cancelled';
  const siblingCodes = (await all<{ id: number; piece_no: number; code: string }>(
    `SELECT a.id, a.piece_no, (SELECT code FROM asset_legacy_codes l WHERE l.asset_id = a.id ORDER BY l.id LIMIT 1) AS code
     FROM assets a WHERE a.acquisition_id = ? AND a.status <> 'cancelled'`,
    a.acquisition_id,
  )).filter(r => r.code);
  const projects = await all<{ id: number; name: string; fiscal_year: number | null; fund: string | null }>(
    'SELECT p.id, p.name, p.fiscal_year, f.name AS fund FROM projects p LEFT JOIN fund_sources f ON f.id = p.fund_source_id ORDER BY p.fiscal_year IS NULL, p.fiscal_year DESC, p.name',
  );
  const src = await one<{ source_sheet: string }>('SELECT source_sheet FROM assets WHERE id = ?', id);

  return (
    <>
      <div className="mb-2 text-sm">
        <Link href={`/assets/${a.id}`} className="inline-flex min-h-9 items-center rounded-md text-brand-700 hover:underline">
          ← หน้ารายละเอียด
        </Link>
      </div>
      <div className="mb-5 grid gap-1">
        <div className="text-xs font-medium text-amber-800">เฉพาะเจ้าหน้าที่พัสดุ · แก้ไขครุภัณฑ์</div>
        <h1 className="text-2xl font-bold text-slate-900">{a.name}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <RealCode code={a.legacy} k={real?.k} n={real?.n} eng={a.asset_code} className="font-mono text-base font-semibold text-slate-800" />
          <StatusBadge status={a.status} />
        </div>
        <div className="text-sm text-slate-600">
          {a.siblings > 1 ? `1 ใน ${n(a.siblings)} ชิ้นของรายการจัดซื้อเดียวกัน · ` : ''}รหัสในระบบ <span className="font-mono">{a.asset_code}</span> (ไม่เปลี่ยน QR ติดไปแล้ว)
        </div>
      </div>
      <ErrorBanner error={error} />
      {saved && <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{saved}</div>}

      {cancelled ? (
        <Card title="รายการนี้ถูกยกเลิก (บันทึกผิด)" className="max-w-2xl">
          <p className="mb-3 text-sm text-slate-600">ไม่นับในทะเบียน รายงาน และการตรวจนับ · ประวัติทั้งหมดยังอยู่ · คืนสถานะได้ถ้ายกเลิกผิดชิ้น</p>
          <form action={restoreCancelled} className="grid gap-3">
            <input type="hidden" name="id" value={a.id} />
            <input type="hidden" name="back" value={back} />
            {reasonBox('ยกเลิกผิดชิ้น ของจริงอยู่ที่ห้อง 1431')}
            <button className={`${btnPrimary} justify-self-start`}>
              <RotateCcw size={15} /> คืนสถานะ
            </button>
          </form>
        </Card>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <AssetEditForm
            a={{
              id: a.id, asset_code: a.asset_code, name: a.name, category_id: a.category_id, unit_word: a.unit_word, legacy: a.legacy, siblings: a.siblings,
              fiscal_year: a.fiscal_year, fund: a.fund, method: a.method, contract_no: a.contract_no, received_date: a.received_date,
              org_unit_id: x.org_unit_id, building_id: x.building_id, room_id: x.room_id, custodian: x.custodian,
              project_id: x.project_id, photo: x.photo, line_photo: x.line_photo, added_at: x.added_at,
            }}
            cats={await all("SELECT id, code, short FROM categories WHERE code <> '00' ORDER BY code")}
            orgs={await all("SELECT id, abbr, name FROM org_units WHERE level = 'branch' ORDER BY id")}
            buildings={await all("SELECT id, name FROM locations WHERE level = 'building' AND deleted_at IS NULL ORDER BY name")}
            rooms={await all("SELECT id, parent_id, name FROM locations WHERE level = 'room' AND deleted_at IS NULL ORDER BY number IS NULL, number, name")}
            projects={projects}
            funds={await fundNames()}
            siblingCodes={siblingCodes}
          />

          <div className="space-y-4">
            <Card title="ราคา">
              <form action={repriceAsset} className="grid gap-3 text-sm">
                <input type="hidden" name="id" value={a.id} />
                <input type="hidden" name="back" value={back} />
                <p className="text-slate-600">
                  ชิ้นนี้ <b>{baht(a.cost_satang)}</b> บาท · ราคารวมทั้งรายการ <b>{baht(a.acq_total)}</b> บาท ({n(a.siblings)} ชิ้น)
                </p>
                <div className="grid content-start gap-1">
                  <span className={label}>ราคารวมใหม่ของทั้งรายการจัดซื้อ (บาท)</span>
                  <PriceSplit pieces={a.siblings} current={a.acq_total} className={input} />
                </div>
                {reasonBox('ใส่ราคาผิด ตามสัญญา 028/2569')}
                <button className={`${btnGhost} justify-self-start`}>แก้ราคาและแบ่งใหม่</button>
              </form>
            </Card>

            <Card title="ประวัติ">
              {x.history.length ? (
                <ul className="divide-y divide-slate-100 text-sm">
                  {x.history.map((h, i) => {
                    const d = JSON.parse(h.detail ?? '{}');
                    const changes = d.changes as Record<string, { from: unknown; to: unknown }> | undefined;
                    return (
                      <li key={i} className="py-2">
                        <div className="text-xs text-slate-500">
                          {new Date(h.at).toLocaleString('th-TH')} · {h.actor}
                        </div>
                        <div className="font-medium">{h.action}</div>
                        {changes &&
                          Object.entries(changes).map(([k, c]) => (
                            <div key={k} className="text-xs text-slate-600">
                              {k}: {String(c?.from ?? '—')} → {String(c?.to ?? '—')}
                            </div>
                          ))}
                        {Array.isArray(d.kinds) && <div className="text-xs text-slate-600">{(d.kinds as string[]).join(' · ')}</div>}
                        {d.reason && <div className="text-xs text-slate-500">เหตุผล: {d.reason}</div>}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-sm text-slate-500">ยังไม่มีการแก้ไขในระบบ · ข้อมูลมาจากไฟล์ของเจ้าหน้าที่ (ชีต {src?.source_sheet ?? '—'})</p>
              )}
            </Card>

            <Card title="ยกเลิกรายการ (บันทึกผิด)">
              <form action={cancelAsset} className="grid gap-3 text-sm">
                <input type="hidden" name="id" value={a.id} />
                <input type="hidden" name="back" value={back} />
                <p className="text-slate-600">ใช้เมื่อบันทึกซ้ำหรือบันทึกของที่ไม่มีจริง · ไม่ลบ แต่ไม่นับในทะเบียนและรายงาน · คืนสถานะได้ · ของพังให้ใช้ "แจ้งชำรุด" แทน</p>
                {a.siblings > 1 && (
                  <fieldset className="grid gap-1">
                    <label className="flex items-center gap-2">
                      <input type="radio" name="whole" value="0" defaultChecked /> เฉพาะชิ้นนี้
                    </label>
                    <label className="flex items-center gap-2">
                      <input type="radio" name="whole" value="1" /> ทั้งรายการจัดซื้อ ({n(a.siblings)} ชิ้น)
                    </label>
                  </fieldset>
                )}
                {reasonBox('บันทึกซ้ำกับรายการอื่น')}
                <button className={`${btnGhost} justify-self-start border-rose-300 text-rose-700 hover:bg-rose-50`}>
                  <Ban size={15} /> ยกเลิกรายการ
                </button>
              </form>
            </Card>
          </div>
        </div>
      )}
    </>
  );
}
