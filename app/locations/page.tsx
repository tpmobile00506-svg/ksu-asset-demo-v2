// หน้าอาคารและห้อง (ทุกคนดูได้): เลือกอาคาร › เลือกห้อง › เห็นของในห้อง (อาจารย์: คลิกห้องแล้วต้องเห็นว่ามีครุภัณฑ์อะไร)
// ไม่มีชั้น ใช้แค่อาคาร + ห้อง · ชื่ออาคารที่ยังไม่ได้กรอกชื่อจริงมีป้ายบอก (ชื่อในไฟล์ไม่ใช่ชื่อจริง)
import Link from 'next/link';
import { Settings2 } from 'lucide-react';
import { Card, PageHeader, RealCode, Stat, StatusBadge, Tag, btnGhost } from '@/components/ui';
import { all, one } from '@/lib/db';
import { REAL_COLS, REAL_JOIN } from '@/lib/queries';
import { n } from '@/lib/format';
import { placeEdit, scopeSql, session } from '@/lib/session';
import { UNKNOWN_BUILDING } from '@/etl/places';

type B = { id: number; name: string; named: number; number: string | null; org_abbr: string | null; org_name: string | null; items: number; rooms: number };

export default async function Locations({ searchParams }: { searchParams: Promise<{ b?: string; r?: string }> }) {
  const sp = await searchParams;
  const s = await session();
  const scope = scopeSql(s);
  const buildings = await all<B>(
    `SELECT b.id, b.name, b.named, b.number, o.abbr AS org_abbr, o.name AS org_name,
       (SELECT COUNT(*) FROM assets a JOIN locations x ON x.id = a.location_id WHERE (x.id = b.id OR x.parent_id = b.id) AND ${scope.sql}) AS items,
       (SELECT COUNT(*) FROM locations r WHERE r.parent_id = b.id AND r.level = 'room' AND r.deleted_at IS NULL) AS rooms
     FROM locations b LEFT JOIN org_units o ON o.id = b.org_unit_id
     WHERE b.level = 'building' AND b.deleted_at IS NULL
     ORDER BY b.name = '${UNKNOWN_BUILDING}', items DESC`,
    ...scope.params,
  );
  const unplaced = (await one<{ n: number }>(`SELECT COUNT(*) n FROM assets a WHERE a.location_id IS NULL AND ${scope.sql}`, ...scope.params))!.n;
  const totalRooms = buildings.reduce((t, b) => t + b.rooms, 0);
  const b = buildings.find(x => String(x.id) === sp.b) ?? buildings.find(x => x.items > 0) ?? null;
  const rooms = b
    ? await all<{ id: number; name: string; items: number }>(
        `SELECT r.id, r.name, (SELECT COUNT(*) FROM assets a WHERE a.location_id = r.id AND ${scope.sql}) AS items
         FROM locations r WHERE r.parent_id = ? AND r.level = 'room' AND r.deleted_at IS NULL ORDER BY r.number IS NULL, r.number, r.name`,
        ...scope.params,
        b.id,
      )
    : [];
  const noRoom = b ? (await one<{ n: number }>(`SELECT COUNT(*) n FROM assets a WHERE a.location_id = ? AND ${scope.sql}`, b.id, ...scope.params))!.n : 0;
  // ห้องที่เลือก: id ห้อง หรือ "none" = ของที่ไฟล์บอกแค่อาคาร
  const rid = sp.r === 'none' ? 'none' : rooms.some(x => String(x.id) === sp.r) ? Number(sp.r) : null;
  const placeId = rid === 'none' ? b?.id : rid;
  const items = placeId
    ? await all<{ id: number; asset_code: string; name: string; status: string; legacy: string | null; real_k: number | null; real_n: number | null }>(
        `SELECT a.id, a.asset_code, a.name, a.status, ${REAL_COLS} FROM assets a ${REAL_JOIN}
         WHERE a.location_id = ? AND ${scope.sql} ORDER BY a.name, a.id LIMIT 40`,
        placeId,
        ...scope.params,
      )
    : [];
  const roomName = rid === 'none' ? 'ไม่ระบุห้อง' : rooms.find(x => x.id === rid)?.name;
  const roomCount = rid === 'none' ? noRoom : rooms.find(x => x.id === rid)?.items ?? 0;
  const href = (bid: number, r?: string | number) => `/locations?b=${bid}${r !== undefined ? `&r=${r}` : ''}`;

  return (
    <>
      <PageHeader
        title="อาคารและห้อง"
        sub="เลือกอาคาร แล้วเลือกห้อง จะเห็นว่าในห้องมีครุภัณฑ์อะไรบ้าง · ใช้แค่อาคารกับห้อง ไม่มีชั้น (เลขห้องบอกชั้นอยู่แล้ว เช่น 1455 = อาคาร 14 ชั้น 5)"
        actions={
          placeEdit(s) && (
            <Link href="/locations/manage" className={btnGhost}>
              <Settings2 size={15} /> จัดการอาคารและห้อง
            </Link>
          )
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="อาคาร" value={n(buildings.filter(x => x.name !== UNKNOWN_BUILDING).length)} sub={`ใส่ชื่อจริงแล้ว ${n(buildings.filter(x => x.named).length)} อาคาร`} />
        <Stat label="ห้อง" value={n(totalRooms)} />
        <Stat label="ชิ้นที่รู้สถานที่" value={n(buildings.reduce((t, x) => t + x.items, 0))} tone="text-emerald-700" />
        <Stat label="ชิ้นที่ยังไม่มีสถานที่" value={n(unplaced)} tone={unplaced ? 'text-amber-700' : 'text-slate-900'} sub="ช่องสถานที่ในไฟล์ว่าง หรือยังจับคู่ไม่ได้" />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1fr)]">
        <Card title="อาคาร" className="min-w-0">
          <ul className="table-scroll -mx-2 max-h-[65vh] overflow-y-auto text-sm">
            {buildings.map(x => (
              <li key={x.id}>
                <Link
                  href={href(x.id)}
                  aria-current={b?.id === x.id ? 'true' : undefined}
                  className={`grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 rounded-lg px-2 py-2 ${b?.id === x.id ? 'bg-brand-50 text-brand-900' : 'hover:bg-slate-50'}`}
                >
                  <span className="font-medium">{x.name}</span>
                  <span className="tabular text-slate-600">{n(x.items)}</span>
                  <span className="col-span-2 flex flex-wrap items-center gap-1 text-xs text-slate-600">
                    {x.name === UNKNOWN_BUILDING ? (
                      <Tag tone="bg-amber-50 text-amber-800">รอเจ้าหน้าที่ย้ายห้องไปอาคารที่ถูก</Tag>
                    ) : x.named ? null : (
                      <Tag>ชื่อจากไฟล์ ยังไม่ใช่ชื่อจริง</Tag>
                    )}
                    {x.org_abbr && <span>ดูแลโดย {x.org_abbr}</span>}
                    <span>· {n(x.rooms)} ห้อง</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>

        <Card title={b ? b.name : 'ห้อง'} className="min-w-0" right={b && <Link href={`/assets?loc=${b.id}`} className="py-1 text-xs text-brand-700 hover:underline">ดูทั้งอาคารในทะเบียน →</Link>}>
          {b ? (
            <>
              <p className="mb-3 text-sm text-slate-600">
                หน่วยงานที่ดูแล: {b.org_name ? <b className="text-slate-800">{b.org_abbr} · {b.org_name}</b> : <span className="text-amber-700">ยังไม่ได้ผูกสาขา</span>}
                {b.number && <> · เลขอาคาร {b.number}</>} · {n(b.items)} ชิ้น
              </p>
              <div className="table-scroll -mx-1 grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2 px-1 md:max-h-[65vh] md:overflow-y-auto">
                {rooms.map(r => (
                  <Link
                    key={r.id}
                    href={href(b.id, r.id)}
                    aria-current={rid === r.id ? 'true' : undefined}
                    className={`grid content-start gap-0.5 rounded-lg border px-3 py-2 ${rid === r.id ? 'border-brand-600 bg-brand-50 text-brand-900' : 'border-slate-200 hover:border-brand-600'}`}
                  >
                    <span className="break-words text-sm font-medium">{r.name}</span>
                    <span className="text-xs text-slate-500">
                      {n(r.items)} ชิ้น{/\(ชั้น /.test(r.name) && ' · รอเจ้าหน้าที่ดูชื่อ'}
                    </span>
                  </Link>
                ))}
                {noRoom > 0 && (
                  <Link
                    href={href(b.id, 'none')}
                    aria-current={rid === 'none' ? 'true' : undefined}
                    className={`grid content-start gap-0.5 rounded-lg border border-dashed px-3 py-2 ${rid === 'none' ? 'border-brand-600 bg-brand-50 text-brand-900' : 'border-slate-300 hover:border-brand-600'}`}
                  >
                    <span className="text-sm font-medium">ไม่ระบุห้อง</span>
                    <span className="text-xs text-slate-500">{n(noRoom)} ชิ้น</span>
                  </Link>
                )}
                {!rooms.length && !noRoom && <p className="text-sm text-slate-500">ยังไม่มีห้องและยังไม่มีของในอาคารนี้</p>}
              </div>
            </>
          ) : (
            <p className="text-sm text-slate-500">ยังไม่มีอาคาร</p>
          )}
        </Card>

        <Card title={roomName ? `${roomName}` : 'ของในห้อง'} className="min-w-0" right={b && placeId && roomCount > items.length && <span className="text-xs text-slate-500">แสดง {n(items.length)} จาก {n(roomCount)}</span>}>
          {!placeId ? (
            <p className="text-sm text-slate-500">เลือกห้องเพื่อดูว่ามีครุภัณฑ์อะไรบ้าง</p>
          ) : (
            <>
              {rid === 'none' && <p className="mb-2 text-xs text-slate-500">ของที่ไฟล์บอกแค่อาคาร (หรือแค่ชั้น) ไม่ได้บอกห้อง</p>}
              <ul className="table-scroll -mx-1 divide-y divide-slate-100 px-1 text-sm md:max-h-[65vh] md:overflow-y-auto">
                {items.map(a => (
                  <li key={a.id} className="py-2">
                    <Link href={`/assets/${a.id}`} className="block hover:text-brand-700">
                      <span className="line-clamp-2 font-medium">{a.name}</span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-2">
                        <RealCode code={a.legacy} k={a.real_k} n={a.real_n} eng={a.asset_code} className="font-mono text-[12px] text-slate-600" />
                        {a.status !== 'active' && <StatusBadge status={a.status} />}
                      </span>
                    </Link>
                  </li>
                ))}
                {!items.length && <li className="py-2 text-slate-500">ไม่มีของในห้องนี้</li>}
              </ul>
              {b && (
                <Link href={`/assets?loc=${placeId}${rid === 'none' ? '&here=1' : ''}`} className="mt-3 inline-block text-sm text-brand-700 hover:underline">
                  เปิดในทะเบียน ({n(roomCount)} ชิ้น) →
                </Link>
              )}
            </>
          )}
        </Card>
      </div>
    </>
  );
}
