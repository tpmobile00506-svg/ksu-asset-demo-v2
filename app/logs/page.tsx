import Link from 'next/link';
import { Search } from 'lucide-react';
import { Card, CountChip, ErrorBanner, PageHeader, ScrollCard, TablePager, Tag, btnGhost, btnPrimary, input } from '@/components/ui';
import { LogMeta, TodoState, TypeChips } from '@/components/log-parts';
import { LOG_TYPES } from '@/etl/note-types';
import { logGroups, logSummary, type LogFilters } from '@/lib/log-queries';
import { orgUnits } from '@/lib/queries';
import { canManageAssets, session } from '@/lib/session';
import { n, realCodeText } from '@/lib/format';

export default async function Logs({ searchParams }: { searchParams: Promise<LogFilters & { error?: string; saved?: string }> }) {
  const { error, saved, ...f } = await searchParams;
  const s = await session();
  const sum = await logSummary(s);
  const r = await logGroups(s, f);
  const qs = (p: Partial<LogFilters>) => {
    const u = new URLSearchParams(Object.entries({ ...f, page: undefined, ...p }).filter(([, v]) => v) as [string, string][]);
    const q = u.toString();
    return `/logs${q ? `?${q}` : ''}`;
  };
  const here = qs({ page: f.page });
  const pg = (p: number) => qs({ page: String(p) });
  const tab = (key: string | undefined, label: string, count: number) => (
    <Link
      href={qs({ status: key })}
      className={`rounded-lg px-3.5 py-2 text-sm font-medium ${f.status === key || (!f.status && !key) ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
    >
      {label} <span className="tabular opacity-80">{n(count)}</span>
    </Link>
  );
  return (
    <>
      <PageHeader
        title="บันทึกการดำเนินการ"
        sub="โน้ตที่เจ้าหน้าที่จดไว้ (จากไฟล์เดิมและที่เพิ่มในเว็บ) แยกตามเรื่อง · ข้อความเดียวกันที่ติดหลายชิ้นรวมเป็นแถวเดียว · แก้/ลบไม่ได้"
      />
      <ErrorBanner error={error} />
      {saved && <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{saved}</div>}

      <div className="mb-3 flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1 sm:inline-flex">
        {tab(undefined, 'ทั้งหมด', sum.total)}
        {tab('open', 'งานค้างที่ยังไม่ปิด', sum.open)}
        {tab('done', 'งานค้างที่ปิดแล้ว', sum.done)}
      </div>

      <Card className="mb-4">
        <div className="mb-3 flex flex-wrap gap-1.5">
          {LOG_TYPES.map(t => {
            const on = f.type === t.key;
            return (
              <Link
                key={t.key}
                href={qs({ type: on ? undefined : t.key })}
                title={t.help}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium ring-1 ${on ? 'ring-brand-600' : 'ring-transparent'} ${t.tone}`}
              >
                {t.label} <span className="tabular font-normal">{n(sum.byType[t.key] ?? 0)}</span>
              </Link>
            );
          })}
        </div>
        <form className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_12rem_9rem_10rem_auto]" action="/logs">
          {f.status && <input type="hidden" name="status" value={f.status} />}
          {f.type && <input type="hidden" name="type" value={f.type} />}
          <label className="relative">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input name="q" defaultValue={f.q} placeholder="ค้นข้อความ ชื่อคน หมายเลข หรือชื่อครุภัณฑ์" className={`${input} pl-9`} />
          </label>
          <select name="org" defaultValue={f.org ?? ''} className={input} aria-label="สาขา">
            <option value="">ทุกสาขา</option>
            {(await orgUnits())
              .filter(o => o.code !== 'UNK')
              .map(o => (
                <option key={o.code} value={o.code}>
                  {o.abbr} · {o.name}
                </option>
              ))}
          </select>
          <select name="year" defaultValue={f.year ?? ''} className={input} aria-label="ปีที่พูดถึง">
            <option value="">ทุกปี</option>
            {sum.years.map(y => (
              <option key={y} value={y}>
                ปี {y}
              </option>
            ))}
          </select>
          <select name="source" defaultValue={f.source ?? ''} className={input} aria-label="ที่มา">
            <option value="">ทุกที่มา</option>
            <option value="excel">จากไฟล์เดิม</option>
            <option value="web">เพิ่มในเว็บ</option>
          </select>
          <div className="flex gap-2">
            <button className={btnPrimary}>กรอง</button>
            {(f.q || f.org || f.year || f.source || f.type) && (
              <Link href={qs({ q: undefined, org: undefined, year: undefined, source: undefined, type: undefined })} className={btnGhost}>
                ล้าง
              </Link>
            )}
          </div>
        </form>
      </Card>

      <ScrollCard
        title="รายการบันทึก"
        meta={
          <>
            <CountChip>{n(r.total)} เรื่อง</CountChip>
            <span className="text-[13px] text-slate-600">ข้อความเดียวกันนับเป็น 1 เรื่อง</span>
          </>
        }
        tools={<TablePager compact page={r.page} pages={r.pages} total={r.total} size={30} href={pg} />}
        footer={<TablePager page={r.page} pages={r.pages} total={r.total} size={30} unit="เรื่อง" href={pg} />}
        resetKey={here}
      >
        <ul className="divide-y divide-slate-100">
        {r.groups.map((g, i) => (
          <li key={i} className="px-5 py-4 hover:bg-slate-50/60">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <TypeChips types={g.types} />
              <span className="text-xs text-slate-500">
                {g.branches} · ติดอยู่ {n(g.n)} ชิ้น
              </span>
            </div>
            <div className="mt-1.5 text-[15px] text-slate-900">{g.text}</div>
            <LogMeta source={g.source} source_ref={g.n > 1 ? (g.ref ?? '').replace(/ แถว \d+.*$/, '') : g.ref} created_by={g.created_by} created_at={g.created_at} years={g.years} people={g.people} />
            {g.open > 0 && (
              <TodoState
                status="open"
                ids={g.pieces.filter(p => p.status === 'open').map(p => p.log_id)}
                canClose={canManageAssets(s)}
                back={here}
                label={g.open > 1 ? `ปิดงานค้างทั้ง ${n(g.open)} ชิ้น` : 'ปิดงานค้าง'}
              />
            )}
            {g.open === 0 && g.done > 0 && (
              <TodoState status="done" ids={[]} doneNote={g.pieces.find(p => p.status === 'done')?.done_note} doneBy={g.pieces.find(p => p.status === 'done')?.done_by} canClose={false} back={here} />
            )}
            <details className="mt-2 text-sm">
              <summary className="cursor-pointer py-2 text-xs text-brand-700 hover:underline">ดูครุภัณฑ์ {n(g.n)} ชิ้น</summary>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {g.pieces.map(p => (
                  <Link key={p.log_id} href={`/assets/${p.asset_id}#logs`} className="rounded-md bg-slate-100 px-2 py-1 text-xs hover:bg-slate-200" title={p.name}>
                    <span className="font-mono">{realCodeText(p.legacy, p.real_k, p.real_n, p.asset_code)}</span> {p.name.slice(0, 28)}
                    {p.status === 'open' && <Tag tone="ml-1 bg-amber-50 text-amber-800">ค้าง</Tag>}
                  </Link>
                ))}
                {g.n > g.pieces.length && <span className="text-xs text-slate-500">… อีก {n(g.n - g.pieces.length)} ชิ้น</span>}
              </div>
            </details>
          </li>
        ))}
        {r.groups.length === 0 && <li className="px-5 py-10 text-center text-sm text-slate-500">ไม่พบบันทึกตามตัวกรอง</li>}
        </ul>
      </ScrollCard>
    </>
  );
}
