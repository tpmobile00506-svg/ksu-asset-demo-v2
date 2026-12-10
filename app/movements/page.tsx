import Link from 'next/link';
import { Card, ErrorBanner, PageHeader, RealCode, Tag, btnGhost, btnPrimary } from '@/components/ui';
import { all } from '@/lib/db';
import { REAL_COLS, REAL_JOIN, placeLabel } from '@/lib/queries';
import { MOVE_KIND, MOVE_STATUS } from '@/lib/format';
import { scopeSql, session } from '@/lib/session';
import { decideMovement } from '@/app/actions';

export default async function Movements({ searchParams }: { searchParams: Promise<{ error?: string; tab?: string }> }) {
  const { error, tab = 'requested' } = await searchParams;
  const s = await session();
  const scope = scopeSql(s);
  const where = tab === 'history' ? "m.kind = 'history'" : tab === 'requested' ? "m.status = 'requested'" : "m.kind <> 'history' AND m.status <> 'requested'";
  const rows = await all<any>(
    `SELECT m.*, a.asset_code, a.name, ${REAL_COLS}, fo.abbr AS from_org, tor.abbr AS to_org, fl.path AS from_loc, tl.path AS to_loc
     FROM movements m JOIN assets a ON a.id = m.asset_id ${REAL_JOIN}
     LEFT JOIN org_units fo ON fo.id = m.from_org_unit_id LEFT JOIN org_units tor ON tor.id = m.to_org_unit_id
     LEFT JOIN locations fl ON fl.id = m.from_location_id LEFT JOIN locations tl ON tl.id = m.to_location_id
     WHERE ${where} AND ${scope.sql} ORDER BY m.id DESC LIMIT 300`,
    ...scope.params,
  );
  const canDecide = s.role === 'faculty' || s.role === 'univ';
  const tabs = [
    ['requested', 'รออนุมัติ'],
    ['decided', 'พิจารณาแล้ว'],
    ['history', 'ประวัติจากหมายเหตุเดิม'],
  ];
  return (
    <>
      <PageHeader
        title="โอน / ย้ายห้อง / เปลี่ยนผู้ถือครอง"
        sub="ยื่นคำขอจากหน้าข้อมูลครุภัณฑ์ · เจ้าหน้าที่พัสดุคณะอนุมัติ แล้วทะเบียนเปลี่ยนให้ทันที · ทุกคำขอมีช่องเลขหนังสืออ้างอิง"
      />
      <ErrorBanner error={error} />
      <div className="mb-3 flex gap-2">
        {tabs.map(([k, label]) => (
          <Link key={k} href={`/movements?tab=${k}`} className={tab === k ? btnPrimary : btnGhost}>
            {label}
          </Link>
        ))}
      </div>
      <Card>
        {rows.length ? (
          <ul className="divide-y divide-slate-100">
            {rows.map(m => (
              <li key={m.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/assets/${m.asset_id}`} className="py-1 hover:underline">
                      <RealCode code={m.legacy} k={m.real_k} n={m.real_n} eng={m.asset_code} className="font-mono text-sm font-semibold text-brand-700" />
                    </Link>
                    <Tag>{MOVE_KIND[m.kind]}</Tag>
                    <Tag tone={m.status === 'requested' ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-700'}>{MOVE_STATUS[m.status]}</Tag>
                    {m.doc_ref && <Tag tone="bg-brand-50 text-brand-700">หนังสือ {m.doc_ref}</Tag>}
                  </div>
                  <div className="mt-0.5 text-sm text-slate-800">{m.name}</div>
                  <div className="mt-0.5 text-sm text-slate-600">
                    {m.kind === 'transfer' && `${m.from_org} → ${m.to_org}`}
                    {m.kind === 'room' && `${placeLabel(m.from_loc) ?? 'ไม่ระบุ'} → ${placeLabel(m.to_loc)}`}
                    {m.kind === 'holder' && `${m.from_custodian ?? 'ไม่ระบุ'} → ${m.to_custodian}`}
                    {m.kind === 'history' && m.note}
                    {m.kind !== 'history' && m.note && ` · ${m.note}`}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    {m.requested_by} · {new Date(m.created_at).toLocaleString('th-TH')}
                    {m.decided_by && ` · ${m.decided_by}`}
                  </div>
                </div>
                {m.status === 'requested' && canDecide && (
                  <form action={decideMovement} className="flex gap-2">
                    <input type="hidden" name="id" value={m.id} />
                    <input type="hidden" name="back" value="/movements" />
                    <button name="decision" value="approve" className={btnPrimary}>
                      อนุมัติ
                    </button>
                    <button name="decision" value="reject" className={btnGhost}>
                      ไม่อนุมัติ
                    </button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-8 text-center text-sm text-slate-500">
            ไม่มีรายการ · ลองเปิดครุภัณฑ์สักชิ้นแล้วกด "ส่งคำขอ" ในกล่อง "ขอเคลื่อนย้าย"
          </p>
        )}
      </Card>
    </>
  );
}
