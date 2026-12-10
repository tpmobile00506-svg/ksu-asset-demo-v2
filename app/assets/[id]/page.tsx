import { MoveFields } from '@/components/move-fields';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { headers } from 'next/headers';
import QRCode from 'qrcode';
import { Card, ErrorBanner, PageHeader, RealCode, StatusBadge, Tag, btnGhost, btnPrimary, input } from '@/components/ui';
import { assetDetail, orgUnits, placeLabel } from '@/lib/queries';
import { all, one } from '@/lib/db';
import { canManageAssets, canRequest, scopeSql, session } from '@/lib/session';
import { Image as ImageIcon, Pencil } from 'lucide-react';
import { COST_SOURCE, DISPOSAL_METHOD, DISPOSAL_STAGE, MOVE_KIND, MOVE_STATUS, baht, damageYearChoices, n } from '@/lib/format';
import { finishRepair, reportDamage, requestMovement, startRepair } from '@/app/actions';
import { bkkDate, repairsOf, thaiDate, type Repair } from '@/lib/repairs';
import { CODE_FORMATS } from '@/etl/rules';
import { AddLogForm, LogMeta, TodoState, TypeChips } from '@/components/log-parts';
import { logsOfAsset } from '@/lib/log-queries';

export default async function AssetPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; saved?: string; repair?: string }> }) {
  const { id } = await params;
  const { error, saved, repair: repairNote } = await searchParams;
  const d = await assetDetail(Number(id));
  if (!d) notFound();
  // นอกขอบเขตของบทบาท (เช่น ผู้รับผิดชอบสาขาเปิดของสาขาอื่นด้วยลิงก์ตรง) → ไม่แสดงข้อมูล
  const s = await session();
  // หน้ารายละเอียดเปิดดูรายการที่ยกเลิกได้ (เห็นประวัติ) แต่ทำรายการไม่ได้
  const scope = scopeSql(s, { includeCancelled: true });
  if (!await one(`SELECT 1 FROM assets a WHERE a.id = ? AND ${scope.sql}`, Number(id), ...scope.params))
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-amber-900">
        ครุภัณฑ์ชิ้นนี้อยู่นอกขอบเขตของบทบาทปัจจุบัน · สลับบทบาทที่แถบด้านบนเพื่อดู
      </div>
    );
  const { a } = d;
  const host = (await headers()).get('host') ?? '127.0.0.1:3100';
  const link = `http://${host}/a/${encodeURIComponent(a.asset_code)}`;
  const qr = await QRCode.toString(link, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
  const photo: string | null = a.photo || (d.acquisition as any)?.photo || null;
  const rooms = await all<{ id: number; path: string }>("SELECT id, path FROM locations WHERE level IN ('room', 'building') AND deleted_at IS NULL ORDER BY path");
  const back = `/assets/${a.id}`;
  const open = (d.disposals as any[]).find(c => !['disposed', 'cancelled'].includes(c.stage));
  const yearChoices = damageYearChoices(new Date());
  const lastCheck = (d.checks as { result: string; round: string; note: string | null }[])[0]; // ผลตรวจนับล่าสุด (ไว้เตือนถ้าพบชำรุดแต่ยังไม่ได้แจ้ง)
  const logs = await logsOfAsset(a.id);
  // งานซ่อม: fixing = ครั้งที่กำลังซ่อมอยู่ (มีได้ครั้งละ 1)
  const repairs = await repairsOf(a.id);
  const fixing = a.status === 'active' ? repairs.find(r => !r.result) : undefined;
  const today = bkkDate(new Date());
  return (
    <>
      <div className="mb-2 text-sm">
        <Link href="/assets" className="inline-flex min-h-9 items-center rounded-md text-brand-700 hover:underline">
          ← ทะเบียนครุภัณฑ์
        </Link>
      </div>
      <PageHeader
        title={a.name}
        actions={
          canManageAssets(s) && (
            <Link href={`/assets/${a.id}/edit`} className={btnGhost}>
              <Pencil size={15} /> แก้ไข
            </Link>
          )
        }
        sub={
          <span className="flex flex-wrap items-center gap-2">
            <RealCode code={a.legacy} k={a.real_k} n={a.real_n} eng={a.asset_code} className="font-mono text-base font-semibold text-slate-800" />
            <StatusBadge status={fixing ? 'repair' : a.status} />
            <Tag>{a.category}</Tag>
            <Tag>{d.org?.name}</Tag>
          </span>
        }
      />
      <ErrorBanner error={error} />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title="ข้อมูลหลัก">
            <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              <Info k="สถานที่ (มาตรฐาน)" v={a.location ? placeLabel(a.location) : <span className="text-amber-700">ยังจับคู่ห้องไม่ได้</span>} />
              <Info k="สถานที่ตามไฟล์เดิม" v={a.location_raw ?? '—'} />
              <Info k="ผู้ถือครอง" v={a.custodian ?? <span className="text-slate-500">ยังไม่ระบุ</span>} />
              <Info k="ใช้ร่วมกับสาขา" v={a.shared_with ?? '—'} />
              <Info k="ราคาทุน" v={<b>{baht(a.cost_satang)} บาท</b>} />
              <Info k="ที่มาของราคา" v={COST_SOURCE[a.cost_source]} />
              <Info k="ชิ้นที่" v={a.piece_count > 1 ? `${a.piece_no} จาก ${a.piece_count} (แถวเดียวกันในไฟล์)` : '1 ชิ้น'} />
              <Info k="ที่มาในไฟล์" v={`ชีต ${a.source_sheet} แถว ${a.source_row}`} />
            </dl>
          </Card>

          <Card title="การได้มา + ประเภทงบ">
            <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              <Info
                k="ปีงบประมาณที่ได้มา"
                v={
                  d.acquisition?.fiscal_year ? (
                    <>
                      {d.acquisition.fiscal_year}{' '}
                      {d.acquisition.year_source === 'entered' ? (
                        <Tag tone="bg-sky-50 text-sky-700">เจ้าหน้าที่กรอก</Tag>
                      ) : d.acquisition.year_source === 'code_confirmed' ? (
                        <Tag tone="bg-emerald-50 text-emerald-700">จากหมายเลข KSU (ยืนยันแล้ว)</Tag>
                      ) : (
                        <Tag tone="bg-amber-50 text-amber-800">อนุมานจากหมายเลข · รอยืนยัน</Tag>
                      )}
                    </>
                  ) : (
                    <span className="text-slate-500">ไม่ทราบ</span>
                  )
                }
              />
              <Info k="ประเภทงบ" v={d.acquisition?.fund ?? '—'} />
              <Info
                k="วิธีได้มา / เลขสัญญา / วันที่ตรวจรับ"
                v={
                  d.acquisition?.contract_no || d.acquisition?.received_date || (d.acquisition?.method && d.acquisition.method !== 'ไม่ระบุในไฟล์') ? (
                    [d.acquisition.method, d.acquisition.contract_no, d.acquisition.received_date].filter(Boolean).join(' · ')
                  ) : (
                    <span className="text-slate-500">ไม่มีในไฟล์ต้นฉบับ (แก้ได้ที่ปุ่มแก้ไข)</span>
                  )
                }
              />
              <Info k="ยอดรวมของรายการจัดซื้อ" v={`${baht(d.acquisition?.total_satang)} บาท`} />
            </dl>
            {d.project && (
              <div className="mt-3 rounded-lg bg-brand-50 p-3 text-sm text-slate-800">
                อยู่ในโครงการ{' '}
                <Link href={`/projects/${d.project.id}`} className="py-1 font-medium text-brand-700 hover:underline">
                  {d.project.name}
                </Link>{' '}
                · {n(d.project.lines)} รายการ {n(d.project.pieces)} ชิ้น
              </div>
            )}
            {d.group && d.group.kind !== 'project' && (
              <div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm">
                อยู่ใน{d.group.kind === 'lot' ? 'ล็อตจัดซื้อ' : 'ชุด'}{' '}
                <Link href={`/assets?group=${d.group.id}`} className="py-1 font-medium text-brand-700 hover:underline">
                  {d.group.name}
                </Link>{' '}
                · {n(d.group.members)} ชิ้น
                {d.group.total_satang ? ` · ราคารวมตามหัวกลุ่ม ${baht(d.group.total_satang)} บาท` : ''}
              </div>
            )}
          </Card>

          {/* ค่าเสื่อมราคารายชิ้น: เอาออกจากหน้านี้ก่อน (18 พ.ย. 2569 อาจารย์: เอาไว้ทีหลัง) · สูตรยังอยู่ที่ bookOf ใน lib/queries.ts */}
          <RepairHistory repairs={repairs} />

          <Card title="ประวัติการเคลื่อนย้าย">
            {d.movements.length ? (
              <ul className="space-y-2 text-sm">
                {(d.movements as any[]).map(m => (
                  <li key={m.id} className="rounded-lg border border-slate-100 p-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <b>{MOVE_KIND[m.kind]}</b>
                      <Tag>{MOVE_STATUS[m.status]}</Tag>
                      {m.doc_ref && <Tag tone="bg-brand-50 text-brand-700">หนังสือ {m.doc_ref}</Tag>}
                    </div>
                    {m.note && <div className="mt-1 text-slate-600">{m.note}</div>}
                    <div className="mt-1 text-xs text-slate-500">
                      {m.requested_by} · {new Date(m.created_at).toLocaleString('th-TH')}
                      {m.decided_by && ` · พิจารณาโดย ${m.decided_by}`}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">ยังไม่มี</p>
            )}
          </Card>

          {/* ทุกอย่างที่ทำกับชิ้นนี้ (แก้ไข แจ้งชำรุด ซ่อม ย้าย ตรวจนับ …) เรียงใหม่สุดก่อน · เดิมชื่อ "ประวัติการแก้ไข" อยู่ล่างสุดขวา หาไม่เจอ (ผู้ใช้ 10 ธ.ค. 2569) */}
          <Card title="ประวัติทั้งหมด" right={<span className="text-xs text-slate-500">{n(d.audit.length)} รายการ</span>}>
            {d.audit.length ? (
              <ul className="table-scroll -mx-1 space-y-2 px-1 text-sm text-slate-600 md:max-h-80 md:overflow-y-auto">
                {(d.audit as any[]).map(x => (
                  <li key={x.id}>
                    <b className="text-slate-800">{x.action}</b>
                    <span className="text-xs text-slate-500">
                      {' '}
                      · {new Date(x.at).toLocaleString('th-TH')} · {x.actor}
                    </span>
                    <HistoryDetail detail={x.detail} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">ยังไม่มี</p>
            )}
          </Card>

          <div id="logs" />
          <Card
            title="บันทึกการดำเนินการ"
            right={
              <Link href="/logs" className="py-1 text-xs text-brand-700 hover:underline">
                ดูบันทึกทั้งหมด →
              </Link>
            }
          >
            <SavedBanner saved={saved} />
            {logs.length ? (
              <ul className="divide-y divide-slate-100">
                {logs.map(l => (
                  <li key={l.id} className="py-2.5">
                    <TypeChips types={l.types} />
                    <div className="mt-1 text-sm text-slate-800">{l.text}</div>
                    <LogMeta {...l} />
                    <TodoState status={l.status} ids={[l.id]} doneNote={l.done_note} doneBy={l.done_by} doneAt={l.done_at} canClose={canManageAssets(s)} back={back} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">ยังไม่มีบันทึก</p>
            )}
            {a.status !== 'cancelled' && (canManageAssets(s) || s.role === 'branch') && (
              <div className="mt-3 border-t border-slate-100 pt-3">
                <AddLogForm assetId={a.id} back={back} />
              </div>
            )}
            {d.issues.length > 0 && (
              <div className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                {(d.issues as any[]).map(i => (
                  <div key={i.id}>⚠ {i.message}</div>
                ))}
              </div>
            )}
          </Card>
        </div>

        <div className="space-y-4">
          {/* รูปอยู่บนสุดเสมอ (18 พ.ย. 2569 อาจารย์) · ยังไม่มีรูป = กล่องว่าง + ลิงก์ไปใส่ที่หน้าแก้ไข · QR ย้ายลงไปใต้หมายเลขครุภัณฑ์ */}
          <Card title="รูป">
            {photo ? (
              <>
                <img src={`/uploads/${photo}`} alt={a.name} className="w-full rounded-xl object-cover" />
                {!a.photo && <p className="mt-2 text-xs text-slate-500">รูปของทั้งรายการจัดซื้อ</p>}
              </>
            ) : (
              <div className="grid aspect-[4/3] place-items-center rounded-xl border border-dashed border-slate-300 bg-slate-50 text-center text-sm text-slate-500">
                <div>
                  <ImageIcon size={28} className="mx-auto mb-1 text-slate-400" aria-hidden />
                  ยังไม่มีรูป
                  {canManageAssets(s) && (
                    <div className="mt-1">
                      <Link href={`/assets/${a.id}/edit#photo`} className="py-1 font-medium text-brand-700 hover:underline">
                        ใส่รูป →
                      </Link>
                    </div>
                  )}
                </div>
              </div>
            )}
          </Card>
          <Card title="หมายเลขครุภัณฑ์" right={<span className="font-mono text-xs text-slate-500">รหัสในระบบ {a.asset_code}</span>}>
            {d.legacy.length ? (
              <ul className="space-y-1.5 text-sm">
                {d.legacy.map((l, i) => (
                  <li key={i}>
                    <div className="break-all font-mono text-[13px]">{l.code}</div>
                    <div className="text-xs text-slate-500">
                      {CODE_FORMATS[l.format as keyof typeof CODE_FORMATS] ?? l.format}
                      {!l.exact && ' · ในไฟล์ใช้เลขนี้ร่วมกับชิ้นอื่น (ช่วงรหัสแตกไม่ได้)'}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">ไม่มีหมายเลขในไฟล์</p>
            )}
            {d.siblings.length > 1 && (
              <div className="mt-3 text-xs text-slate-600">
                ชิ้นอื่นจากแถวเดียวกัน:{' '}
                {d.siblings.slice(0, 12).map(x => (
                  <Link key={x.id} href={`/assets/${x.id}`} className={`mr-1 ${x.id === a.id ? 'font-bold' : 'text-brand-700 hover:underline'}`}>
                    {x.piece_no}
                  </Link>
                ))}
                {d.siblings.length > 12 && `… (${d.siblings.length})`}
              </div>
            )}
          </Card>
          <Card title="QR ติดครุภัณฑ์">
            <div className="mx-auto w-44" dangerouslySetInnerHTML={{ __html: qr }} />
            <div className="mt-2 text-center">
              <RealCode code={a.legacy} k={a.real_k} n={a.real_n} eng={a.asset_code} className="font-mono text-sm font-semibold" />
            </div>
            <p className="mt-1 text-center text-xs text-slate-500">สแกนแล้วเปิดหน้านี้ · ใช้สแกนตอนตรวจนับได้ · QR ลิงก์ด้วยรหัสในระบบ จึงเปิดถูกชิ้นแม้เลขจริงใช้ร่วมกัน</p>
          </Card>

          {a.status === 'cancelled' ? (
            <Card title="รายการนี้ถูกยกเลิก (บันทึกผิด)">
              <p className="text-sm text-slate-600">ไม่นับในทะเบียน รายงาน และการตรวจนับ · ทำรายการไม่ได้ · คืนสถานะได้ที่ปุ่มแก้ไข</p>
            </Card>
          ) : !canRequest(s) ? (
            // คนทั่วไป ผู้บริหาร หัวหน้าสาขา คนตรวจนับ Admin: ดูอย่างเดียว ไม่เห็นฟอร์มขอโอน/แจ้งชำรุด (เซิร์ฟเวอร์เช็กซ้ำใน canTouch)
            <Card title="ทำรายการ">
              <p className="text-sm text-slate-600">{s.label} ดูได้อย่างเดียว · ขอเคลื่อนย้ายหรือแจ้งชำรุด ให้ผู้รับผิดชอบสาขาหรือเจ้าหน้าที่พัสดุทำ</p>
            </Card>
          ) : (
          <>
          <div id="move" />
          <Card title="ขอเคลื่อนย้าย">
            <form action={requestMovement} className="space-y-2 text-sm">
              <input type="hidden" name="asset_id" value={a.id} />
              <input type="hidden" name="back" value={back} />
              <MoveFields
                className={input}
                rooms={rooms.map(r => ({ id: r.id, label: placeLabel(r.path) ?? r.path }))}
                orgs={(await orgUnits()).map(o => ({ id: o.id, label: `${o.abbr} · ${o.name}` }))}
              />
              <label className="block text-xs text-slate-600">
                เลขหนังสืออ้างอิง
                <input name="doc_ref" placeholder="เช่น อว 0619.10/123" className={`${input} mt-1`} />
              </label>
              <label className="block text-xs text-slate-600">
                เหตุผล
                <input name="note" placeholder="เช่น ย้ายไปใช้สอนห้อง 4201" className={`${input} mt-1`} />
              </label>
              <button className={`${btnPrimary} w-full`}>ส่งคำขอ</button>
            </form>
          </Card>

          {/* งานซ่อม: ยังไม่ซ่อม = ฟอร์มแจ้งซ่อม · กำลังซ่อม = ฟอร์มซ่อมเสร็จ / ซ่อมไม่ได้ */}
          <div id="repair" />
          <Card title={fixing ? 'กำลังซ่อม' : 'แจ้งซ่อม'}>
            {fixing ? (
              <form action={finishRepair} className="space-y-2 text-sm">
                <input type="hidden" name="asset_id" value={a.id} />
                <input type="hidden" name="back" value={`${back}#repair`} />
                <p className="text-xs text-slate-600">
                  กำลังซ่อมตั้งแต่ {thaiDate(bkkDate(new Date(fixing.reported_at)))} · อาการ: {fixing.symptom ?? 'ไม่ได้ระบุ'}
                </p>
                <label className="block text-xs text-slate-600">
                  ผู้ซ่อม / ร้าน
                  <input name="shop" defaultValue={fixing.shop ?? ''} placeholder="เช่น ร้าน… หรือ ช่างของคณะ" className={`${input} mt-1`} />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block text-xs text-slate-600">
                    ค่าซ่อม (บาท)
                    <input name="cost" inputMode="decimal" placeholder="0.00" className={`${input} mt-1`} />
                  </label>
                  <label className="block text-xs text-slate-600">
                    วันที่ซ่อมเสร็จ
                    <input type="date" name="done_date" defaultValue={today} min={bkkDate(new Date(fixing.reported_at))} max={today} required className={`${input} mt-1`} />
                  </label>
                </div>
                <label className="block text-xs text-slate-600">
                  ผลการซ่อม
                  <input name="note" placeholder="เช่น เปลี่ยนอะไหล่ ใช้งานได้" className={`${input} mt-1`} />
                </label>
                <button name="decision" value="fixed" className={`${btnPrimary} w-full`}>
                  ซ่อมเสร็จ กลับมาใช้งาน
                </button>
                <button name="decision" value="failed" className={`${btnGhost} w-full border-amber-300 text-amber-800`}>
                  ซ่อมไม่ได้ (ไปแจ้งชำรุดต่อ)
                </button>
              </form>
            ) : a.status === 'active' && !open ? (
              <form action={startRepair} className="space-y-2 text-sm">
                <input type="hidden" name="asset_id" value={a.id} />
                <input type="hidden" name="back" value={`${back}#repair`} />
                <label className="block text-xs text-slate-600">
                  อาการ
                  <input name="symptom" placeholder="เช่น เปิดไม่ติด ล้อหัก" className={`${input} mt-1`} />
                </label>
                <label className="block text-xs text-slate-600">
                  ส่งซ่อมที่ / ช่าง (ถ้ารู้)
                  <input name="shop" placeholder="เช่น ร้าน… หรือ ช่างของคณะ" className={`${input} mt-1`} />
                </label>
                <button className={`${btnGhost} w-full`}>แจ้งซ่อม</button>
              </form>
            ) : (
              <p className="text-sm text-slate-600">แจ้งซ่อมได้เฉพาะของที่ใช้งานอยู่</p>
            )}
          </Card>

          <div id="damage" />
          <Card title="ชำรุด / จำหน่าย">
            {repairNote === 'failed' && !open && !fixing && (
              <p className="mb-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">ปิดงานซ่อมแล้ว (ซ่อมไม่ได้) · แจ้งชำรุดต่อได้ที่นี่</p>
            )}
            {fixing ? (
              <p className="text-sm text-slate-600">กำลังซ่อมอยู่ · ถ้าซ่อมไม่ได้ กด "ซ่อมไม่ได้" ในกล่องกำลังซ่อม</p>
            ) : open ? (
              <div className="text-sm">
                อยู่ในขั้น <b>{DISPOSAL_STAGE[open.stage]}</b>
                {open.reported_year && ` · บัญชีชำรุดปีงบ ${open.reported_year}`}
                {open.method && ` · วิธี ${DISPOSAL_METHOD[open.method]}`}
                <div className="mt-1 text-xs text-slate-600">{open.reason ?? 'ไม่ได้ระบุอาการ'}</div>
                <Link href={`/disposals?stage=${open.stage}`} className={`${btnGhost} mt-2 w-full`}>
                  ไปที่เรื่องจำหน่าย
                </Link>
              </div>
            ) : a.status === 'active' || a.status === 'missing' ? (
              <form action={reportDamage} className="space-y-2 text-sm">
                <input type="hidden" name="asset_id" value={a.id} />
                <input type="hidden" name="back" value={back} />
                <label className="block text-xs text-slate-600">
                  ลงบัญชีชำรุดปีงบ
                  <select name="year" defaultValue={yearChoices[0]} className={`${input} mt-1`}>
                    {yearChoices.map(y => (
                      <option key={y} value={y}>
                        {y}
                        {y === yearChoices[0] ? ' (ปีปัจจุบัน)' : ''}
                      </option>
                    ))}
                  </select>
                </label>
                {lastCheck?.result === 'damaged' && (
                  <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">ตรวจนับ {lastCheck.round} พบชำรุด · ยังไม่ได้แจ้งชำรุด</p>
                )}
                <label className="block text-xs text-slate-600">
                  อาการชำรุด (ไม่บังคับ)
                <input
                  name="reason"
                  defaultValue={lastCheck?.result === 'damaged' ? `พบชำรุดตอนตรวจนับ ${lastCheck.round}${lastCheck.note ? ` · ${lastCheck.note}` : ''}` : undefined}
                  placeholder="เช่น เปิดไม่ติด"
                  className={`${input} mt-1`}
                />
                </label>
                <button className={`${btnGhost} w-full border-amber-300 text-amber-800`}>แจ้งชำรุด</button>
              </form>
            ) : (
              <p className="text-sm text-slate-600">{(d.disposals as any[])[0] ? `สิ้นสุดแล้ว: ${DISPOSAL_STAGE[(d.disposals as any[])[0].stage]}` : '—'}</p>
            )}
          </Card>
          </>
          )}

          {d.checks.length > 0 && (
            <Card title="ผลตรวจนับ">
              <ul className="space-y-1 text-sm">
                {(d.checks as any[]).map(c => (
                  <li key={c.round_id}>
                    {c.round}: <b>{c.result === 'found' ? 'พบ' : c.result === 'missing' ? 'ไม่พบ' : 'ชำรุด'}</b>
                    {c.lat && <span className="text-xs text-slate-500"> · GPS {Number(c.lat).toFixed(5)}, {Number(c.lng).toFixed(5)}</span>}
                    {c.photo && (
                      <a href={`/uploads/${c.photo}`} target="_blank" className="ml-1 text-xs text-brand-700 hover:underline">
                        รูป
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

// รายละเอียดในประวัติ: ค่าเดิม → ค่าใหม่ + เหตุผล
function HistoryDetail({ detail }: { detail: string | null }) {
  let d: any = null;
  try {
    d = detail ? JSON.parse(detail) : null;
  } catch {
    return null;
  }
  if (!d) return null;
  const rows: React.ReactNode[] = [];
  if (d.changes)
    for (const [k, v] of Object.entries<any>(d.changes))
      rows.push(
        <div key={k}>
          {k}: <s className="text-slate-500">{v.from ?? '(ว่าง)'}</s> → {v.to ?? '(ว่าง)'}
        </div>,
      );
  if (d.cost)
    rows.push(
      <div key="cost">
        ราคาชิ้นนี้: <s className="text-slate-500">{baht(d.cost.from)}</s> → {baht(d.cost.to)} บาท (รวมทั้งรายการ {baht(d.acquisitionTotal?.to)} บาท / {d.pieces} ชิ้น)
      </div>,
    );
  if (d.codes) rows.push(<div key="codes">{d.source} · {d.codes}</div>);
  if (d.year) rows.push(<div key="year">บัญชีชำรุดปีงบ {d.year}</div>);
  if (d.result) rows.push(<div key="result">ผลตรวจ: {d.result === 'found' ? 'พบ' : d.result === 'missing' ? 'ไม่พบ' : d.result === 'damaged' ? 'ชำรุด' : d.result}</div>);
  if (d.reason) rows.push(<div key="reason" className="text-slate-500">เหตุผล: {d.reason}</div>);
  return rows.length ? <div className="mt-0.5 border-l-2 border-slate-200 pl-2">{rows}</div> : null;
}

// ประวัติการซ่อม (แบบเว็บจริง): หัวกล่อง = ซ่อมกี่ครั้ง · รวมค่าซ่อม · ครั้งที่ยังไม่เสร็จขึ้นบนสุด
function RepairHistory({ repairs }: { repairs: Repair[] }) {
  const done = repairs.filter(r => r.result);
  const total = done.reduce((t, r) => t + r.cost_satang, 0);
  const day = (iso: string) => thaiDate(bkkDate(new Date(iso)));
  return (
    <Card
      title="ประวัติการซ่อม"
      right={
        <span className="text-xs text-slate-500">
          {n(done.length)} ครั้ง{done.length ? ` · รวม ${baht(total)} บาท` : ''}
          {done.length < repairs.length ? ' · กำลังซ่อม 1' : ''}
        </span>
      }
    >
      {repairs.length ? (
        <ul className="space-y-2 text-sm">
          {repairs.map(r =>
            r.result ? (
              <li key={r.id} className="rounded-lg border border-orange-100 bg-orange-50/40 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-800">
                    ผู้ซ่อม: {r.shop || '—'} {r.result === 'failed' && <Tag tone="bg-rose-50 text-rose-700">ซ่อมไม่ได้</Tag>}
                  </span>
                  <span className="tabular font-bold text-orange-700">{baht(r.cost_satang)} บาท</span>
                </div>
                <div className="mt-1 text-slate-700">อาการ: {r.symptom || '—'}</div>
                <div className="text-slate-700">ผล: {r.note || '—'}</div>
                <div className="mt-1 text-xs text-slate-500">
                  แจ้ง {day(r.reported_at)} → เสร็จ {r.done_date ? thaiDate(r.done_date) : '—'} · บันทึกโดย {r.done_by}
                </div>
              </li>
            ) : (
              <li key={r.id} className="rounded-lg border border-dashed border-orange-300 bg-orange-50/60 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <b className="text-orange-800">กำลังซ่อม (ยังไม่เสร็จ)</b>
                  <span className="text-xs text-slate-500">แจ้ง {day(r.reported_at)}</span>
                </div>
                <div className="mt-1 text-slate-700">อาการ: {r.symptom || '—'}</div>
                {r.shop && <div className="text-xs text-slate-600">ส่งซ่อมที่: {r.shop}</div>}
                <div className="mt-1 text-xs text-slate-500">แจ้งโดย {r.reported_by}</div>
              </li>
            ),
          )}
        </ul>
      ) : (
        <p className="text-sm text-slate-500">ยังไม่มีประวัติการซ่อม</p>
      )}
    </Card>
  );
}

function SavedBanner({ saved }: { saved?: string }) {
  if (!saved) return null;
  return <div className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{saved}</div>;
}

function Info({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{k}</dt>
      <dd className="mt-0.5 text-slate-900">{v}</dd>
    </div>
  );
}
