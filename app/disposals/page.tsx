import Link from 'next/link';
import { ConfirmButton } from '@/components/confirm-button';
import { Card, CountChip, ErrorBanner, PageHeader, RealCode, ScrollCard, TablePager, Tag, btnGhost, btnSoft, input } from '@/components/ui';
import { REAL_COLS, REAL_JOIN } from '@/lib/queries';
import { all } from '@/lib/db';
import { DISPOSAL_METHOD, DISPOSAL_STAGE, baht, n } from '@/lib/format';
import { scopeSql, session } from '@/lib/session';
import { advanceDisposal } from '@/app/actions';

const STAGES = ['reported', 'committee', 'approved', 'disposed', 'cancelled'];
const WHO: Record<string, string> = {
  reported: 'พัสดุคณะส่งเข้าคณะกรรมการ',
  committee: 'คณะกรรมการตรวจสอบ → พัสดุ ม. บันทึกผล',
  approved: 'พัสดุ ม. บันทึกการจำหน่าย',
};
const yearLabel = (y: string) => (y === 'none' ? 'ไม่ทราบปี' : `ปีงบ ${y}`);

export default async function Disposals({ searchParams }: { searchParams: Promise<{ stage?: string; year?: string; page?: string; error?: string }> }) {
  const { stage = 'reported', year: rawYear = 'all', page: rawPage, error } = await searchParams;
  const year = /^(all|none|\d{4})$/.test(rawYear) ? rawYear : 'all';
  const s = await session();
  const scope = scopeSql(s);
  // สรุปแยกปีงบที่ลงบัญชีชำรุด (เหมือนชีต "ชำรุด งปม.." แต่ละปีในไฟล์ของเจ้าหน้าที่)
  const perYear = await all<{ y: number | null; stage: string; n: number; v: number }>(
    `SELECT d.reported_year y, d.stage, COUNT(*) n, SUM(a.cost_satang) v FROM disposal_cases d JOIN assets a ON a.id = d.asset_id
     WHERE ${scope.sql} GROUP BY d.reported_year, d.stage`,
    ...scope.params,
  );
  const years = [...new Set(perYear.map(r => (r.y === null ? 'none' : String(r.y))))].sort((a, b) => (a === 'none' ? 1 : b === 'none' ? -1 : Number(b) - Number(a)));
  const inYear = (r: { y: number | null }) => year === 'all' || (year === 'none' ? r.y === null : String(r.y) === year);
  const yearSql = year === 'all' ? '' : year === 'none' ? ' AND d.reported_year IS NULL' : ' AND d.reported_year = ?';
  const yearParams = year === 'all' || year === 'none' ? [] : [Number(year)];
  // แบ่งหน้าทีละ 50 เรื่อง (เดิมตัดที่ 200 แล้วเรื่องที่เหลือดูไม่ได้) · จำนวนทั้งหมดนับจากตารางสรุปด้านบน ไม่ต้องคิวรีเพิ่ม
  const SIZE = 50;
  const total = perYear.filter(r => r.stage === stage && inYear(r)).reduce((t, r) => t + r.n, 0);
  const pages = Math.max(1, Math.ceil(total / SIZE));
  const page = Math.min(pages, Math.max(1, Number(rawPage) || 1));
  const cases = await all<any>(
    `SELECT d.*, a.asset_code, a.name, a.cost_satang, o.abbr, a.source_sheet, ${REAL_COLS},
       (SELECT e.actor FROM disposal_events e WHERE e.case_id = d.id AND e.stage = 'reported' ORDER BY e.id LIMIT 1) AS reporter
     FROM disposal_cases d JOIN assets a ON a.id = d.asset_id JOIN org_units o ON o.id = a.org_unit_id ${REAL_JOIN}
     WHERE d.stage = ?${yearSql} AND ${scope.sql} ORDER BY d.reported_year DESC, a.asset_code LIMIT ? OFFSET ?`,
    stage,
    ...yearParams,
    ...scope.params,
    SIZE,
    (page - 1) * SIZE,
  );
  const canAct = (st: string) => (st === 'reported' ? ['faculty', 'univ'] : ['univ']).includes(s.role);
  const back = `/disposals?stage=${stage}&year=${year}${page > 1 ? `&page=${page}` : ''}`;
  const pg = (p: number) => `/disposals?stage=${stage}&year=${year}${p > 1 ? `&page=${p}` : ''}`;
  const href = (st: string, y: string) => `/disposals?stage=${st}&year=${y}`;
  const cell = (y: string, st?: string) =>
    perYear
      .filter(r => (y === 'none' ? r.y === null : String(r.y) === y) && (!st || r.stage === st))
      .reduce((t, r) => ({ n: t.n + r.n, v: t.v + r.v }), { n: 0, v: 0 });
  return (
    <>
      <PageHeader
        title="ชำรุด › คณะกรรมการตรวจสอบ › อนุมัติ › จำหน่าย"
        sub="แยกบัญชีชำรุดตามปีงบประมาณ เหมือนชีต “ชำรุด งปม..” ในไฟล์ของงานพัสดุ · วิธีจำหน่าย: ขาย / แลกเปลี่ยน / โอน / แปรสภาพ / ทำลาย"
      />
      <ErrorBanner error={error} />

      <Card
        title="บัญชีชำรุดแยกตามปีงบ"
        right={
          <a href="/api/export/damaged.xlsx" className={btnGhost}>
            ดาวน์โหลดรายงานแจ้งชำรุด (Excel แยกชีตตามปี)
          </a>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="text-left text-xs text-slate-500">
              <tr>
                <th className="py-1.5 pr-3 font-medium">ปีงบที่ลงบัญชี</th>
                {STAGES.map(st => (
                  <th key={st} className="py-1.5 pr-3 text-right font-medium">
                    {st === 'cancelled' ? 'ซ่อมได้' : DISPOSAL_STAGE[st]}
                  </th>
                ))}
                <th className="py-1.5 text-right font-medium">รวม (ชิ้น · บาท)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {years.map(y => {
                const t = cell(y);
                return (
                  <tr key={y} className={year === y ? 'bg-brand-50' : ''}>
                    <td className="py-0.5 pr-3">
                      <Link href={href(stage, y)} className="inline-flex min-h-8 items-center font-semibold text-brand-700 hover:underline">
                        {yearLabel(y)}
                      </Link>
                    </td>
                    {STAGES.map(st => {
                      const c = cell(y, st);
                      return (
                        <td key={st} className="tabular py-0.5 pr-3 text-right">
                          {c.n ? (
                            <Link href={href(st, y)} className="inline-flex min-h-8 min-w-8 items-center justify-end rounded-md px-1.5 hover:bg-brand-50 hover:underline">
                              {n(c.n)}
                            </Link>
                          ) : (
                            <span className="text-slate-500">–</span>
                          )}
                        </td>
                      );
                    })}
                    <td className="tabular py-1.5 text-right">
                      {n(t.n)} · {baht(t.v)}
                    </td>
                  </tr>
                );
              })}
              {!years.length && (
                <tr>
                  <td colSpan={STAGES.length + 2} className="py-6 text-center text-slate-500">
                    ยังไม่มีเรื่องชำรุด
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="my-4 flex flex-wrap items-center gap-2 text-sm">
        <span className="text-slate-600">แสดงปีงบ:</span>
        {['all', ...years].map(y => (
          <Link
            key={y}
            href={href(stage, y)}
            className={`rounded-full border px-3 py-1 ${year === y ? 'border-brand-600 bg-brand-50 font-semibold text-brand-700' : 'border-slate-200 bg-white hover:bg-slate-50'}`}
          >
            {y === 'all' ? 'ทุกปี' : yearLabel(y)}
          </Link>
        ))}
      </div>

      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
        {STAGES.map((st, i) => {
          const c = perYear.filter(r => r.stage === st && inYear(r)).reduce((t, r) => ({ n: t.n + r.n, v: t.v + r.v }), { n: 0, v: 0 });
          return (
            <Link
              key={st}
              href={href(st, year)}
              className={`rounded-xl border p-3 ${stage === st ? 'border-brand-600 bg-brand-50' : 'border-slate-200 bg-white hover:bg-slate-50'}`}
            >
              <div className="text-xs text-slate-600">{st === 'cancelled' ? 'ปิดเรื่อง' : `ขั้นที่ ${i + 1}`}</div>
              <div className="font-semibold">{st === 'cancelled' ? 'ซ่อมได้' : DISPOSAL_STAGE[st]}</div>
              <div className="tabular text-sm text-slate-700">
                {n(c.n)} ชิ้น · {baht(c.v)}
              </div>
            </Link>
          );
        })}
      </div>
      <ScrollCard
        title={`${stage === 'cancelled' ? 'ซ่อมได้' : DISPOSAL_STAGE[stage]} · ${year === 'all' ? 'ทุกปี' : yearLabel(year)}`}
        meta={
          <>
            <CountChip>{n(total)} ชิ้น</CountChip>
            {WHO[stage] && <span className="text-xs text-slate-500">ขั้นต่อไป: {WHO[stage]}</span>}
          </>
        }
        tools={<TablePager compact page={page} pages={pages} total={total} size={SIZE} href={pg} />}
        footer={
          <>
            <TablePager page={page} pages={pages} total={total} size={SIZE} unit="ชิ้น" href={pg} />
            {WHO[stage] && !canAct(stage) && (
              <p className="mt-2 text-xs text-slate-500">บทบาทปัจจุบันดูได้อย่างเดียว · ลองสลับเป็น "เจ้าหน้าที่พัสดุมหาวิทยาลัย" ที่แถบด้านบน</p>
            )}
          </>
        }
        resetKey={pg(page)}
      >
        <ul className="divide-y divide-slate-100">
          {cases.map(c => (
            <li key={c.id} className="grid gap-3 px-5 py-3 hover:bg-slate-50/60 lg:grid-cols-[1fr_auto] lg:items-center">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`/assets/${c.asset_id}`} className="py-1 hover:underline">
                    <RealCode code={c.legacy} k={c.real_k} n={c.real_n} eng={c.asset_code} className="font-mono text-sm font-semibold text-brand-700" />
                  </Link>
                  <Tag>{c.abbr}</Tag>
                  {c.reported_year && <Tag tone="bg-amber-50 text-amber-800">บัญชีชำรุดปีงบ {c.reported_year}</Tag>}
                  {c.method && <Tag tone="bg-slate-100 text-slate-700">วิธี {DISPOSAL_METHOD[c.method]}</Tag>}
                  {c.doc_ref && <Tag tone="bg-brand-50 text-brand-700">หนังสือ {c.doc_ref}</Tag>}
                </div>
                <div className="mt-0.5 text-sm">{c.name}</div>
                <div className="mt-0.5 text-xs text-slate-600">
                  ราคาทุน {baht(c.cost_satang)} บาท · {c.reason ?? <span className="text-slate-500">ไม่ได้ระบุอาการ</span>}
                  {c.committee_result && ` · มติ: ${c.committee_result}`}
                  {c.reporter && ` · แจ้งโดย ${c.reporter}`}
                </div>
              </div>
              {WHO[stage] && canAct(stage) && (
                <form action={advanceDisposal} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="id" value={c.id} />
                  <input type="hidden" name="back" value={back} />
                  {stage === 'committee' && <input name="note" placeholder="มติคณะกรรมการ" className={`${input} w-44`} />}
                  {stage === 'approved' && (
                    <select name="method" className={`${input} w-32`} defaultValue="" aria-label="วิธีจำหน่าย">
                      <option value="">วิธีจำหน่าย</option>
                      {Object.entries(DISPOSAL_METHOD).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  )}
                  {stage !== 'reported' && <input name="doc_ref" placeholder="เลขหนังสือ" className={`${input} w-32`} />}
                  {stage === 'approved' ? (
                    <ConfirmButton message="บันทึกว่าจำหน่ายแล้ว? ของชิ้นนี้จะออกจากทะเบียนที่ใช้อยู่" className={btnSoft}>
                      บันทึกจำหน่าย
                    </ConfirmButton>
                  ) : (
                    <button className={btnSoft}>{stage === 'reported' ? 'ส่งคณะกรรมการ' : 'เห็นควรจำหน่าย'}</button>
                  )}
                  {stage === 'committee' && (
                    <button name="decision" value="repairable" className={btnGhost}>
                      ซ่อมได้
                    </button>
                  )}
                </form>
              )}
            </li>
          ))}
          {!cases.length && <li className="py-8 text-center text-sm text-slate-500">ไม่มีเรื่องในขั้นนี้</li>}
        </ul>
      </ScrollCard>
    </>
  );
}
