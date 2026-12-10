// หน้าจัดการอาคาร / ห้อง (เฉพาะเจ้าหน้าที่พัสดุ) · อาจารย์: ชื่ออาคารในไฟล์ไม่ใช่ชื่อจริง ให้เจ้าหน้าที่คณะเพิ่ม/แก้เอง และผูกอาคารกับสาขาที่ดูแล
// กติกาดู lib/places-admin.ts · คำสั่งอยู่ใน app/place-actions.ts (เช็กสิทธิ์ที่เซิร์ฟเวอร์อีกชั้น)
import Link from 'next/link';
import { Card, ErrorBanner, PageHeader, Tag, btnGhost, btnPrimary, input, NoAccess } from '@/components/ui';
import { all } from '@/lib/db';
import { n } from '@/lib/format';
import { placeEdit, session } from '@/lib/session';
import { UNKNOWN_BUILDING } from '@/etl/places';
import {
  addRoomAction,
  assignAliasAction,
  deleteRoomAction,
  mergeBuildingsAction,
  moveRoomAction,
  renameRoomAction,
  restoreRoomAction,
  saveBuildingAction,
} from '@/app/place-actions';

type B = { id: number; name: string; named: number; number: string | null; org_unit_id: number | null; items: number; rooms: number; share: number | null };
const label = 'mb-1 block text-xs font-medium text-slate-600';
const small = 'w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100';

export default async function ManagePlaces({ searchParams }: { searchParams: Promise<{ b?: string; error?: string; saved?: string }> }) {
  const sp = await searchParams;
  const s = await session();
  // พัสดุ = ทุกอาคาร ทุกคำสั่ง · ผู้รับผิดชอบสาขา = เฉพาะอาคารที่สาขาตัวเองดูแล แก้ชื่ออาคาร เพิ่มห้อง แก้ชื่อห้อง (18 พ.ย. 2569)
  const mode = placeEdit(s);
  if (!mode)
    return <NoAccess title="จัดการอาคารและห้อง">หน้านี้สำหรับเจ้าหน้าที่พัสดุ และผู้รับผิดชอบสาขา · คนอื่นดูอาคารและห้องได้ที่หน้า "อาคารและห้อง"</NoAccess>;
  const full = mode === 'all';
  const orgs = await all<{ id: number; abbr: string; name: string }>("SELECT id, abbr, name FROM org_units WHERE level = 'branch' AND code <> 'UNK' ORDER BY id");
  const myOrg = full ? undefined : (await all<{ id: number; abbr: string }>('SELECT id, abbr FROM org_units WHERE code = ?', s.branch))[0];
  const allBuildings = await all<B>(
    `SELECT b.id, b.name, b.named, b.number, b.org_unit_id,
       (SELECT COUNT(*) FROM assets a JOIN locations x ON x.id = a.location_id WHERE (x.id = b.id OR x.parent_id = b.id) AND a.status <> 'cancelled') AS items,
       (SELECT COUNT(*) FROM locations r WHERE r.parent_id = b.id AND r.level = 'room' AND r.deleted_at IS NULL) AS rooms,
       (SELECT ROUND(100.0 * COUNT(*) / NULLIF((SELECT COUNT(*) FROM assets a2 JOIN locations x2 ON x2.id = a2.location_id WHERE (x2.id = b.id OR x2.parent_id = b.id) AND a2.status <> 'cancelled'), 0))
          FROM assets a JOIN locations x ON x.id = a.location_id WHERE (x.id = b.id OR x.parent_id = b.id) AND a.status <> 'cancelled' AND a.org_unit_id = b.org_unit_id) AS share
     FROM locations b WHERE b.level = 'building' AND b.deleted_at IS NULL
     ORDER BY b.name = '${UNKNOWN_BUILDING}', items DESC`,
  );
  const buildings = full ? allBuildings : allBuildings.filter(b => b.org_unit_id === myOrg?.id);
  const aliasNames = await all<{ name: string; location_id: number }>('SELECT n.name, n.location_id FROM location_names n JOIN locations l ON l.id = n.location_id WHERE n.name <> l.name');
  const real = buildings.filter(b => b.name !== UNKNOWN_BUILDING);
  const sel = buildings.find(b => String(b.id) === sp.b) ?? buildings.find(b => b.name === UNKNOWN_BUILDING) ?? buildings[0];
  const rooms = sel
    ? await all<{ id: number; name: string; number: string | null; items: number }>(
        `SELECT r.id, r.name, r.number, (SELECT COUNT(*) FROM assets a WHERE a.location_id = r.id AND a.status <> 'cancelled') AS items
         FROM locations r WHERE r.parent_id = ? AND r.level = 'room' AND r.deleted_at IS NULL ORDER BY r.number IS NULL, r.number, r.name`,
        sel.id,
      )
    : [];
  const deleted = sel
    ? await all<{ id: number; name: string; deleted_at: string }>("SELECT id, name, deleted_at FROM locations WHERE parent_id = ? AND level = 'room' AND deleted_at IS NOT NULL AND merged_into IS NULL ORDER BY deleted_at DESC", sel.id)
    : [];
  const unmatched = await all<{ raw: string; rows: number }>('SELECT raw, rows FROM location_aliases WHERE location_id IS NULL ORDER BY rows DESC');
  const places = await all<{ id: number; path: string; level: string }>("SELECT id, path, level FROM locations WHERE level IN ('building', 'room') AND deleted_at IS NULL ORDER BY path");
  const back = (anchor: string) => (
    <>
      <input type="hidden" name="back" value={`/locations/manage${sel ? `?b=${sel.id}` : ''}`} />
      <input type="hidden" name="anchor" value={anchor} />
    </>
  );
  const realName = (b: B) => (b.named ? b.name : '');
  // ผู้รับผิดชอบสาขา: เหลือคอลัมน์แก้ชื่อห้องอย่างเดียว (ย้าย/ลบห้องเป็นของพัสดุ)
  const roomCols = full ? 'grid-cols-[minmax(0,1.6fr)_minmax(0,1.3fr)_minmax(0,1.5fr)]' : 'grid-cols-1';

  return (
    <>
      <div className="mb-2 text-sm">
        <Link href="/locations" className="inline-flex min-h-9 items-center rounded-md text-brand-700 hover:underline">
          ← อาคารและห้อง
        </Link>
      </div>
      <PageHeader
        title="จัดการอาคารและห้อง"
        sub={
          full
            ? 'เฉพาะเจ้าหน้าที่พัสดุ · แก้ชื่ออาคารจริง ผูกหน่วยงานที่ดูแล (1 อาคาร 1 หน่วย) เพิ่ม/แก้/ลบห้อง รวมอาคารที่เป็นที่เดียวกัน · ทุกการแก้เก็บประวัติ'
            : `ผู้รับผิดชอบสาขา ${myOrg?.abbr ?? ''} · แก้ชื่ออาคาร เพิ่มห้อง และแก้ชื่อห้อง ได้เฉพาะอาคารที่สาขาคุณดูแล · เพิ่มอาคาร ลบ/ย้ายห้อง รวมอาคาร ให้เจ้าหน้าที่พัสดุทำ · ทุกการแก้เก็บประวัติ`
        }
      />
      <ErrorBanner error={sp.error} />
      {sp.saved && <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{sp.saved}</div>}
      {!full && !buildings.length && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          สาขาคุณยังไม่ได้เป็นผู้ดูแลอาคารไหน ให้เจ้าหน้าที่พัสดุผูกอาคารกับสาขาก่อน (ช่อง "หน่วยงานที่ดูแล")
        </div>
      )}

      <Card title="อาคาร" className="mb-4" right={<span className="text-xs text-slate-500">{full ? 'ช่องหน่วยงานเติมให้ก่อนจากสาขาที่มีของในอาคารมากสุด เปลี่ยนได้' : 'เปลี่ยนหน่วยงานที่ดูแลไม่ได้ ให้เจ้าหน้าที่พัสดุเปลี่ยน'}</span>}>
        {/* รายการอาคารยาว เลื่อนในกรอบ หัวแถวค้างไว้ (ผู้ใช้ขอ 10 ธ.ค. 2569 ไม่อยากเลื่อนทั้งหน้ายาว) */}
        <div className="table-scroll -mx-1 overflow-x-auto px-1 md:max-h-[min(62vh,600px)] md:overflow-y-auto">
          <div className="min-w-[860px]">
            <div className="sticky top-0 z-[1] grid grid-cols-[minmax(0,1.2fr)_minmax(0,1.4fr)_64px_minmax(0,1.3fr)_44px_56px_128px] items-center gap-2 border-b border-slate-200 bg-white py-2 text-xs font-medium text-slate-500">
              <span>ชื่อที่เจอในไฟล์</span>
              <span>ชื่ออาคารจริง</span>
              <span>เลขอาคาร</span>
              <span>หน่วยงานที่ดูแล</span>
              <span className="text-right">ห้อง</span>
              <span className="text-right">ชิ้น</span>
              <span />
            </div>
            {buildings.map(b => {
              const aka = aliasNames.filter(a => a.location_id === b.id).map(a => a.name);
              const unknown = b.name === UNKNOWN_BUILDING;
              return (
                <form key={b.id} action={saveBuildingAction} id={`b-${b.id}`} className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1.4fr)_64px_minmax(0,1.3fr)_44px_56px_128px] items-center gap-2 border-b border-slate-100 py-2 text-sm">
                  {back(`b-${b.id}`)}
                  <input type="hidden" name="id" value={b.id} />
                  <div className="min-w-0">
                    <div className="truncate" title={b.named ? aka.join(', ') : b.name}>
                      {b.named ? aka.join(', ') || '—' : b.name}
                    </div>
                    {unknown ? <Tag tone="bg-amber-50 text-amber-800">ไม่ใช่อาคารจริง ย้ายห้องข้างในไปอาคารที่ถูก</Tag> : !b.named && <Tag>ยังไม่ได้กรอกชื่อจริง</Tag>}
                  </div>
                  <input name="name" defaultValue={unknown ? b.name : realName(b) || b.name} disabled={unknown} aria-label={`ชื่ออาคารจริงของ ${b.name}`} className={small} />
                  <input name="number" defaultValue={b.number ?? ''} disabled={unknown} aria-label="เลขอาคาร" className={small} />
                  <div className="min-w-0">
                    {!full && <input type="hidden" name="org" value={b.org_unit_id ?? ''} />}
                    <select name={full ? 'org' : undefined} defaultValue={b.org_unit_id ?? ''} disabled={unknown || !full} aria-label="หน่วยงานที่ดูแล" className={`${small} disabled:bg-slate-50 disabled:text-slate-600`}>
                      <option value="">— เลือก —</option>
                      {orgs.map(o => (
                        <option key={o.id} value={o.id}>
                          {o.abbr} · {o.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <span className="tabular text-right">{n(b.rooms)}</span>
                  <span className="tabular text-right">{n(b.items)}</span>
                  <span className="flex justify-end gap-1.5">
                    {!unknown && <button className={`${btnPrimary} px-2.5 py-1.5`}>บันทึก</button>}
                    <Link href={`/locations/manage?b=${b.id}#rooms`} className={`${btnGhost} px-2.5 py-1.5`}>
                      ห้อง
                    </Link>
                  </span>
                </form>
              );
            })}
          </div>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          แก้ชื่อแล้ว ชื่อเดิมยังเก็บไว้ให้ระบบจำได้ตอนนำเข้าไฟล์ครั้งต่อไป · ช่องชื่อที่ยังไม่ได้กรอก แสดงชื่อจากไฟล์ไว้ก่อน กดบันทึกแปลว่ายืนยันว่าเป็นชื่อจริง
        </p>
      </Card>

      <div className={`mb-4 grid gap-4 ${full ? 'lg:grid-cols-3' : 'lg:grid-cols-2'}`}>
        {full && (
        <Card title="เพิ่มอาคาร">
          <form action={saveBuildingAction} className="grid content-start gap-3 text-sm">
            {back('add-b')}
            <label className="grid content-start">
              <span className={label}>ชื่ออาคารจริง *</span>
              <input name="name" required maxLength={120} placeholder="อาคารวิศวกรรมเครื่องกล" className={input} />
            </label>
            <div className="grid grid-cols-2 items-start gap-3">
              <label className="grid content-start">
                <span className={label}>เลขอาคาร</span>
                <input name="number" maxLength={10} placeholder="14" className={input} />
              </label>
              <label className="grid content-start">
                <span className={label}>หน่วยงานที่ดูแล *</span>
                <select name="org" required className={input} defaultValue="">
                  <option value="">— เลือก —</option>
                  {orgs.map(o => (
                    <option key={o.id} value={o.id}>
                      {o.abbr}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <button className={`${btnPrimary} justify-self-start`}>เพิ่มอาคาร</button>
          </form>
        </Card>
        )}
        <Card title="เพิ่มห้อง">
          <form action={addRoomAction} className="grid content-start gap-3 text-sm">
            {back('rooms')}
            <label className="grid content-start">
              <span className={label}>อาคาร *</span>
              <select name="building" required defaultValue={sel && sel.name !== UNKNOWN_BUILDING ? sel.id : ''} className={input}>
                <option value="">— เลือก —</option>
                {real.map(b => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 items-start gap-3">
              <label className="grid content-start">
                <span className={label}>หมายเลขห้อง</span>
                <input name="number" maxLength={10} placeholder="1455" className={input} />
              </label>
              <label className="grid content-start">
                <span className={label}>ชื่อห้อง</span>
                <input name="name" maxLength={120} placeholder="ห้องเขียนแบบ" className={input} />
              </label>
            </div>
            <p className="text-xs text-slate-500">กรอกหมายเลขหรือชื่ออย่างน้อย 1 ช่อง · ไม่มีช่องชั้น เลขห้องบอกอยู่แล้ว · ห้องเลขล้วนต้องขึ้นต้นด้วยเลขอาคาร</p>
            <button className={`${btnPrimary} justify-self-start`}>เพิ่มห้อง</button>
          </form>
        </Card>
        {full && (
        <Card title="รวมอาคารที่เป็นที่เดียวกัน">
          <form action={mergeBuildingsAction} className="grid content-start gap-3 text-sm">
            {back('merge')}
            <p className="text-xs text-slate-500">
              เช่น "อาคารคอมพิวเตอร์" ในไฟล์ไม่รู้ว่าคืออาคารไหน · ห้องและของย้ายไปอาคารที่เลือก ห้องชื่อซ้ำรวมเป็นห้องเดียว · ชื่อเดิมเก็บไว้ให้ระบบจำได้ตอนนำเข้าไฟล์ครั้งต่อไป
            </p>
            <label className="grid content-start">
              <span className={label}>อาคารที่จะรวม</span>
              <select name="from" required defaultValue="" className={input}>
                <option value="">— เลือก —</option>
                {buildings.map(b => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({n(b.items)} ชิ้น)
                  </option>
                ))}
              </select>
            </label>
            <label className="grid content-start">
              <span className={label}>รวมเข้ากับ</span>
              <select name="to" required defaultValue="" className={input}>
                <option value="">— เลือก —</option>
                {real.map(b => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
            <button className={`${btnGhost} justify-self-start`}>รวมอาคาร</button>
          </form>
        </Card>
        )}
      </div>

      {sel && (
        <Card
          title={<span id="rooms">ห้องใน {sel.name}</span>}
          className="mb-4"
          right={
            <form action="/locations/manage" className="flex items-center gap-2 text-sm">
              <select name="b" defaultValue={sel.id} aria-label="เลือกอาคาร" className={small}>
                {buildings.map(b => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              <button className={`${btnGhost} px-2.5 py-1.5`}>ดู</button>
            </form>
          }
        >
          {sel.name === UNKNOWN_BUILDING && (
            <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
              ห้องเหล่านี้ไฟล์บอกแค่ชื่อห้อง ไม่บอกอาคาร เช่น "ห้องปฏิบัติการAI 1" · เลือกอาคารที่ถูกแล้วกด "ย้าย" ของในห้องจะย้ายตามทั้งหมด
            </p>
          )}
          <div className="table-scroll -mx-1 overflow-x-auto px-1 md:max-h-[min(62vh,600px)] md:overflow-y-auto">
            <div className={`${full ? 'min-w-[980px]' : 'max-w-2xl'} divide-y divide-slate-100`}>
              <div className={`sticky top-0 z-[1] grid ${roomCols} gap-3 bg-white py-2 text-xs font-medium text-slate-500`}>
                <span>ห้อง (แก้ชื่อ)</span>
                {full && <span>ย้ายไปอาคารอื่น</span>}
                {full && <span>ลบห้อง</span>}
              </div>
              {rooms.map(r => {
                const others = rooms.filter(x => x.id !== r.id);
                return (
                  <div key={r.id} className={`grid ${roomCols} items-start gap-3 py-2.5 text-sm`}>
                    <form action={renameRoomAction} className="grid grid-cols-[80px_minmax(0,1fr)_auto] items-center gap-2">
                      {back('rooms')}
                      <input type="hidden" name="id" value={r.id} />
                      <input name="number" defaultValue={r.number ?? ''} placeholder="เลข" aria-label={`หมายเลขของ ${r.name}`} className={small} />
                      <input
                        name="name"
                        defaultValue={r.number ? r.name.replace(`ห้อง ${r.number}`, '').trim() : r.name}
                        placeholder="ชื่อห้อง"
                        aria-label={`ชื่อของ ${r.name}`}
                        className={small}
                      />
                      <button className={`${btnGhost} px-2.5 py-1.5`}>แก้</button>
                      <span className="col-span-3 text-xs text-slate-500">
                        {r.name} · {n(r.items)} ชิ้น{/\(ชั้น /.test(r.name) && ' · ชื่อซ้ำกับห้องอื่นในอาคารเดียวกันคนละชั้น ดูว่าห้องเดียวกันไหม'}
                      </span>
                    </form>
                    {full && (
                    <form action={moveRoomAction} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                      {back('rooms')}
                      <input type="hidden" name="id" value={r.id} />
                      <select name="to" required defaultValue="" aria-label={`ย้าย ${r.name} ไปอาคาร`} className={small}>
                        <option value="">— อาคาร —</option>
                        {real
                          .filter(b => b.id !== sel.id)
                          .map(b => (
                            <option key={b.id} value={b.id}>
                              {b.name}
                            </option>
                          ))}
                      </select>
                      <button className={`${btnGhost} px-2.5 py-1.5`}>ย้าย</button>
                    </form>
                    )}
                    {full && (
                    <form action={deleteRoomAction} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                      {back('rooms')}
                      <input type="hidden" name="id" value={r.id} />
                      {r.items > 0 ? (
                        <select name="target" required defaultValue="" aria-label={`ย้ายของ ${n(r.items)} ชิ้นใน ${r.name} ไป`} className={small}>
                          <option value="">— ย้ายของ {n(r.items)} ชิ้นไป —</option>
                          <option value={sel.id}>ไม่ระบุห้อง ({sel.name})</option>
                          {others.map(x => (
                            <option key={x.id} value={x.id}>
                              {x.name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-xs text-slate-500">ห้องว่าง ลบได้เลย</span>
                      )}
                      <button className={`${btnGhost} border-rose-300 px-2.5 py-1.5 text-rose-700 hover:bg-rose-50`}>ลบ</button>
                    </form>
                    )}
                  </div>
                );
              })}
              {!rooms.length && <p className="py-3 text-sm text-slate-500">ยังไม่มีห้องในอาคารนี้</p>}
            </div>
          </div>
          {full && <p className="mt-2 text-xs text-slate-500">ลบห้องแล้วยังเก็บไว้ในระบบ ประวัติเก่ายังขึ้นชื่อห้องเดิม และคืนได้ด้านล่าง · ของที่ย้ายตอนลบ ลงประวัติการย้ายทุกชิ้น</p>}
          {full && deleted.length > 0 && (
            <div className="mt-3 border-t border-slate-200 pt-3">
              <h3 className="mb-2 text-sm font-semibold text-slate-700">ห้องที่ลบแล้ว</h3>
              <ul className="space-y-1.5 text-sm">
                {deleted.map(d => (
                  <li key={d.id}>
                    <form action={restoreRoomAction} className="flex flex-wrap items-center gap-2">
                      {back('rooms')}
                      <input type="hidden" name="id" value={d.id} />
                      <span>{d.name}</span>
                      <span className="text-xs text-slate-500">ลบเมื่อ {new Date(d.deleted_at).toLocaleString('th-TH')}</span>
                      <button className={`${btnGhost} px-2.5 py-1`}>คืนห้อง</button>
                    </form>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      )}

      {full && (
      <Card title={<span id="unmatched">ข้อความสถานที่ในไฟล์ที่ยังไม่รู้ว่าอยู่ไหน ({n(unmatched.length)})</span>}>
        <p className="mb-3 text-sm text-slate-600">เลือกอาคารหรือห้องให้ข้อความนี้ครั้งเดียว ของทุกชิ้นที่เขียนแบบนี้และยังไม่มีสถานที่จะย้ายตาม และไฟล์ที่นำเข้าครั้งต่อไประบบจะจำได้</p>
        <div className="table-scroll -mx-1 overflow-x-auto px-1 md:max-h-[min(62vh,600px)] md:overflow-y-auto divide-y divide-slate-100">
          {unmatched.map(u => (
            <form key={u.raw} action={assignAliasAction} className="grid gap-2 py-2 text-sm sm:grid-cols-[minmax(0,1.2fr)_70px_minmax(0,1.6fr)_auto] sm:items-center">
              {back('unmatched')}
              <input type="hidden" name="raw" value={u.raw} />
              <span className="break-words">{u.raw}</span>
              <span className="tabular text-slate-600 sm:text-right">{n(u.rows)} ชิ้น</span>
              <select name="place" required defaultValue="" aria-label={`สถานที่ของ ${u.raw}`} className={small}>
                <option value="">— เลือกอาคาร / ห้อง —</option>
                {places.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.path.replace(/^C\//, '').split('/').join(' › ')}
                  </option>
                ))}
              </select>
              <button className={`${btnGhost} px-2.5 py-1.5`}>ระบุ</button>
            </form>
          ))}
          {!unmatched.length && <p className="py-2 text-sm text-slate-500">ไม่มีข้อความที่ค้างแล้ว</p>}
        </div>
      </Card>
      )}
    </>
  );
}
