import Link from 'next/link';
import { Camera, MapPin } from 'lucide-react';
import { ConfirmButton } from '@/components/confirm-button';
import { notFound } from 'next/navigation';
import { Card, ErrorBanner, PageHeader, RealCode, btnGhost, btnSoft } from '@/components/ui';
import { REAL_COLS, REAL_JOIN } from '@/lib/queries';
import Scanner from '@/components/scanner';
import { all, one } from '@/lib/db';
import { fiscalYearOf, n, pct, realCodeText } from '@/lib/format';
import { canCheck, canRequest, scopeSql, session } from '@/lib/session';
import { closeRound, reportDamage } from '@/app/actions';

export default async function Round({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; b?: string }> }) {
  const id = Number((await params).id);
  const { error, b } = await searchParams;
  const round = await one<{ id: number; name: string; status: string }>('SELECT * FROM inventory_rounds WHERE id = ?', id);
  if (!round) notFound();
  const s = await session();
  const scope = scopeSql(s);
  // ความคืบหน้าแยกตามอาคาร (ระดับที่ 2 ของ path) — ตรวจนับตามห้องได้เพราะสถานที่มีโครงสร้างแล้ว
  const byBuilding = await all<{ building: string; total: number; checked: number; missing: number; damaged: number }>(
    `SELECT COALESCE(substr(l.path, 3, strpos(substr(l.path, 3) || '/', '/') - 1), 'ยังไม่มีสถานที่มาตรฐาน') AS building,
       COUNT(*) total, COUNT(k.asset_id) checked,
       SUM(CASE WHEN k.result = 'missing' THEN 1 ELSE 0 END) missing, SUM(CASE WHEN k.result = 'damaged' THEN 1 ELSE 0 END) damaged
     FROM assets a LEFT JOIN locations l ON l.id = a.location_id
     LEFT JOIN inventory_checks k ON k.asset_id = a.id AND k.round_id = ?
     WHERE a.status NOT IN ('disposed', 'converted') AND ${scope.sql}
     GROUP BY building ORDER BY total DESC`,
    id,
    ...scope.params,
  );
  const total = byBuilding.reduce((t, x) => t + x.total, 0);
  const checked = byBuilding.reduce((t, x) => t + x.checked, 0);
  const todo = b
    ? await all<{ id: number; asset_code: string; name: string; path: string | null; legacy: string | null; real_k: number | null; real_n: number | null }>(
        `SELECT a.id, a.asset_code, a.name, l.path, ${REAL_COLS} FROM assets a LEFT JOIN locations l ON l.id = a.location_id ${REAL_JOIN}
         WHERE a.status NOT IN ('disposed', 'converted') AND ${scope.sql}
           AND COALESCE(substr(l.path, 3, strpos(substr(l.path, 3) || '/', '/') - 1), 'ยังไม่มีสถานที่มาตรฐาน') = ?
           AND NOT EXISTS (SELECT 1 FROM inventory_checks k WHERE k.round_id = ? AND k.asset_id = a.id)
         ORDER BY l.path, a.asset_code LIMIT 100`,
        ...scope.params,
        b,
        id,
      )
    : [];
  // ตรวจนับแล้วพบชำรุด แต่ยังไม่ได้แจ้งชำรุด (สถานะยังเป็นใช้งาน/ไม่พบ ไม่มีเรื่องชำรุดค้าง)
  // ผลตรวจนับไม่เปลี่ยนสถานะเอง เจ้าหน้าที่กดยืนยันทีละชิ้นถึงจะเข้าบัญชีชำรุด (ผู้ใช้เลือก 10 ธ.ค. 2569 · กันกดผิดตอนตรวจ)
  const damaged = await all<{ asset_id: number; note: string | null; asset_code: string; name: string; repairing: boolean; legacy: string | null; real_k: number | null; real_n: number | null }>(
    `SELECT k.asset_id, k.note, a.asset_code, a.name, (rp.id IS NOT NULL) AS repairing, ${REAL_COLS}
     FROM inventory_checks k JOIN assets a ON a.id = k.asset_id ${REAL_JOIN}
     LEFT JOIN repairs rp ON rp.asset_id = a.id AND rp.result IS NULL
     WHERE k.round_id = ? AND k.result = 'damaged' AND a.status IN ('active', 'missing') AND ${scope.sql}
       AND NOT EXISTS (SELECT 1 FROM disposal_cases d WHERE d.asset_id = a.id AND d.stage NOT IN ('disposed', 'cancelled'))
     ORDER BY k.checked_at DESC`,
    id,
    ...scope.params,
  );
  const damageYear = fiscalYearOf(new Date());
  const recent = await all<any>(
    `SELECT k.*, a.asset_code, a.name, ${REAL_COLS} FROM inventory_checks k JOIN assets a ON a.id = k.asset_id ${REAL_JOIN} WHERE k.round_id = ? ORDER BY k.checked_at DESC LIMIT 12`,
    id,
  );
  return (
    <>
      <PageHeader
        title={round!.name}
        sub={`${round!.status === 'open' ? 'กำลังตรวจ' : 'ปิดรอบแล้ว'} · ตรวจแล้ว ${n(checked)} / ${n(total)} ชิ้น (${pct(checked, total)}%)`}
        actions={
          round!.status === 'open' &&
          (s.role === 'faculty' || s.role === 'univ') && (
            <form action={closeRound}>
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="back" value={`/inventory/${id}`} />
              <ConfirmButton message="ปิดรอบตรวจนับนี้? ปิดแล้วจะสแกนเพิ่มในรอบนี้ไม่ได้ และเปิดรอบเดิมกลับมาไม่ได้" className={btnGhost}>
                ปิดรอบ
              </ConfirmButton>
            </form>
          )
        }
      />
      <ErrorBanner error={error} />
      <div className="grid gap-4 lg:grid-cols-5">
        <div className="space-y-4 lg:col-span-2">
          {/* บทบาทที่ดูอย่างเดียว (คนทั่วไป ผู้บริหาร หัวหน้าสาขา Admin) ไม่เห็นช่องสแกน · เซิร์ฟเวอร์เช็กซ้ำใน recordCheck */}
          {round!.status === 'open' && canCheck(s) && (
            <Card title="สแกนตรวจนับ (เปิดบนมือถือได้)">
              <Scanner roundId={id} />
            </Card>
          )}
          {damaged.length > 0 && (
            <Card title={`พบชำรุด · รอแจ้งชำรุด (${n(damaged.length)})`}>
              <p className="mb-2 text-xs text-slate-600">
                ผลตรวจนับยังไม่เปลี่ยนสถานะของ · {canRequest(s) ? `กด "แจ้งชำรุด" เพื่อยืนยัน ของจะเข้าบัญชีชำรุดปีงบ ${damageYear}` : 'ให้ผู้รับผิดชอบสาขาหรือเจ้าหน้าที่พัสดุยืนยัน'}
              </p>
              <ul className="table-scroll -mx-1 max-h-72 divide-y divide-slate-100 overflow-y-auto px-1 text-sm">
                {damaged.map(x => (
                  <li key={x.asset_id} className="flex items-center justify-between gap-2 py-2">
                    <Link href={`/assets/${x.asset_id}`} className="min-w-0 hover:text-brand-700">
                      <span className="font-mono text-xs">{realCodeText(x.legacy, x.real_k, x.real_n, x.asset_code)}</span> <span className="block truncate">{x.name}</span>
                      {x.note && <span className="block truncate text-xs text-slate-500">{x.note}</span>}
                    </Link>
                    {x.repairing ? (
                      <span className="shrink-0 text-xs text-orange-700">กำลังซ่อม</span>
                    ) : (
                      canRequest(s) && (
                        <form action={reportDamage} className="shrink-0">
                          <input type="hidden" name="asset_id" value={x.asset_id} />
                          <input type="hidden" name="year" value={damageYear} />
                          <input type="hidden" name="reason" value={`พบชำรุดตอนตรวจนับ ${round!.name}${x.note ? ` · ${x.note}` : ''}`} />
                          <input type="hidden" name="back" value={`/inventory/${id}`} />
                          <button className={btnSoft}>แจ้งชำรุด</button>
                        </form>
                      )
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <Card title="ล่าสุด">
            <ul className="space-y-1 text-sm">
              {recent.map(r => (
                <li key={r.asset_id} className="flex justify-between gap-2">
                  <Link href={`/assets/${r.asset_id}`} className="truncate hover:text-brand-700">
                    <span className="font-mono text-xs">{realCodeText(r.legacy, r.real_k, r.real_n, r.asset_code)}</span> {r.name}
                  </Link>
                  <span className={r.result === 'found' ? 'text-emerald-700' : r.result === 'missing' ? 'text-rose-700' : 'text-amber-700'}>
                    {r.result === 'found' ? 'พบ' : r.result === 'missing' ? 'ไม่พบ' : 'ชำรุด'}
                    {r.lat ? <MapPin size={13} className="ml-1 inline align-[-2px]" role="img" aria-label="มีพิกัด GPS" /> : null}
                    {r.photo ? <Camera size={13} className="ml-1 inline align-[-2px]" role="img" aria-label="มีรูปถ่าย" /> : null}
                  </span>
                </li>
              ))}
              {!recent.length && <li className="text-slate-500">ยังไม่มีผลตรวจ</li>}
            </ul>
          </Card>
        </div>
        <Card title="ความคืบหน้าตามอาคาร" className="lg:col-span-3">
          {/* รายการอาคารเลื่อนในกรอบ กดอาคารแล้วรายการ "ยังไม่ได้ตรวจ" อยู่ใต้กรอบ เห็นได้ทันที ไม่ต้องเลื่อนหา */}
          <ul className="table-scroll -mx-1 space-y-2.5 px-1 md:max-h-[min(48vh,480px)] md:overflow-y-auto">
            {byBuilding.map(x => (
              <li key={x.building}>
                <Link href={`/inventory/${id}?b=${encodeURIComponent(x.building)}`} className="block rounded-lg p-1 hover:bg-slate-50">
                  <div className="flex justify-between gap-2 text-sm">
                    <span className={b === x.building ? 'font-semibold text-brand-700' : ''}>{x.building}</span>
                    <span className="tabular text-slate-600">
                      {n(x.checked)}/{n(x.total)}
                      {x.missing > 0 && <span className="ml-1 text-rose-700">ไม่พบ {x.missing}</span>}
                      {x.damaged > 0 && <span className="ml-1 text-amber-700">ชำรุด {x.damaged}</span>}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 rounded-full bg-slate-100">
                    <div className="h-1.5 rounded-full bg-emerald-500" style={{ width: `${pct(x.checked, x.total)}%` }} />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
          {b && (
            <div className="mt-4 border-t border-slate-100 pt-3">
              <div className="mb-2 text-sm font-semibold">ยังไม่ได้ตรวจใน {b} {todo.length === 100 && '(แสดง 100 ชิ้นแรก)'}</div>
              <ul className="max-h-80 space-y-1 overflow-y-auto text-sm">
                {todo.map(t => (
                  <li key={t.id} className="flex justify-between gap-2">
                    <Link href={`/assets/${t.id}`} className="truncate hover:text-brand-700">
                      <span className="font-mono text-xs">{realCodeText(t.legacy, t.real_k, t.real_n, t.asset_code)}</span> {t.name}
                    </Link>
                    <span className="shrink-0 text-xs text-slate-500">{t.path?.split('/').slice(2).join(' › ')}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
