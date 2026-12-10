// หน้าโครงการ: รายการทั้งหมดในโครงการ (คนละหมวดได้) + ยอดรวม · เจ้าหน้าที่แก้ค่าของทั้งโครงการได้ครั้งเดียว มีผลทุกรายการ
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ListChecks, Pencil, Plus } from 'lucide-react';
import { Card, ErrorBanner, PageHeader, Tag, btnGhost, btnPrimary, input } from '@/components/ui';
import { projectDetail } from '@/lib/projects';
import { placeLabel } from '@/lib/queries';
import { baht, n } from '@/lib/format';
import { all } from '@/lib/db';
import { canManageAssets, session } from '@/lib/session';
import { updateProjectAction } from '@/app/project-actions';

// สีของหมวด (แยกหมวดในแถบสัดส่วน) · ไม่ได้ใช้สีบอกความหมายอื่น
const CAT_COLOR: Record<string, string> = {
  '01': '#5b8def', '02': '#2f9e77', '03': '#d08a2c', '04': '#c2417a', '05': '#8b5cf6', '06': '#e05252',
  '07': '#65a30d', '08': '#64748b', '09': '#0891b2', '10': '#a16207', '11': '#475569', '12': '#9333ea',
};
const label = 'mb-1 block text-xs font-medium text-slate-600';

export default async function ProjectPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string; error?: string; saved?: string }> }) {
  const id = Number((await params).id);
  const sp = await searchParams;
  const s = await session();
  const d = await projectDetail(s, id);
  if (!d) notFound();
  const { p, lines, history } = d;
  const pieces = lines.reduce((t, l) => t + l.n, 0);
  const total = lines.reduce((t, l) => t + l.total, 0);
  const byCat = new Map<string, { name: string; n: number; total: number }>();
  for (const l of lines) {
    const c = byCat.get(l.cat_code) ?? { name: l.cat, n: 0, total: 0 };
    c.n += l.n;
    c.total += l.total;
    byCat.set(l.cat_code, c);
  }
  const cats = [...byCat].sort((a, b) => b[1].total - a[1].total);
  const funds = await all<{ name: string }>("SELECT name FROM fund_sources WHERE confirmed = 1 OR code ILIKE 't:%' ORDER BY confirmed DESC, name");
  const staff = canManageAssets(s);
  const editing = staff && sp.edit === '1';
  const facts: [string, string][] = [
    ['ปีงบ', p.fiscal_year ? String(p.fiscal_year) : 'รายการในโครงการปีไม่เหมือนกัน'],
    ['ประเภทงบ', p.fund ?? 'ไม่เหมือนกัน / ยังไม่ทราบ'],
    ['วิธีได้มา', p.method ?? '—'],
    ['เลขที่สัญญา / หนังสือ', p.contract_no ?? 'ยังไม่มีในไฟล์'],
    ['ยอดรวม', `${baht(total)} บาท`],
    ['รายการ / ชิ้น', `${n(lines.length)} รายการ · ${n(pieces)} ชิ้น`],
  ];
  if (p.budget_satang !== null) facts.push(['งบตามสัญญา', `${baht(p.budget_satang)} บาท${p.budget_satang === total ? ' (ตรงกับยอดรวม)' : ` (ต่าง ${baht(Math.abs(p.budget_satang - total))})`}`]);

  return (
    <>
      <div className="mb-2 text-sm">
        <Link href="/projects" className="inline-flex min-h-9 items-center rounded-md text-brand-700 hover:underline">
          ← โครงการ
        </Link>
      </div>
      <PageHeader
        title={p.name}
        sub={
          p.sheets && p.sheets.includes(',')
            ? `ในไฟล์ของเจ้าหน้าที่ โครงการนี้อยู่ ${p.sheets.split(',').length} ชีต (${p.sheets.split(',').join(', ')}) เพราะไฟล์แยกชีตตามหมวด ระบบรวมเป็นโครงการเดียว`
            : p.source === 'web'
              ? 'เพิ่มในระบบ'
              : p.sheets
                ? `จากชีต ${p.sheets} ในไฟล์ของเจ้าหน้าที่`
                : undefined
        }
        actions={
          <>
            <Link href={`/assets?project=${p.id}`} className={btnGhost}>
              ดูในทะเบียน
            </Link>
            {staff && (
              <>
                <Link href={`/projects/${p.id}?edit=1`} className={btnGhost}>
                  <Pencil size={15} /> แก้ข้อมูลโครงการ
                </Link>
                {/* ของใหม่ → หน้าเพิ่มครุภัณฑ์หน้าเดียว (เลือกโครงการนี้ไว้ให้) · ของที่มีอยู่ → เลือกหลายชิ้นใส่เข้าโครงการ */}
                <Link href={`/projects/${p.id}/add-existing`} className={btnGhost}>
                  <ListChecks size={15} /> ใส่ของที่มีอยู่
                </Link>
                <Link href={`/assets/new?project=${p.id}`} className={btnPrimary}>
                  <Plus size={16} /> เพิ่มของเข้าโครงการนี้
                </Link>
              </>
            )}
          </>
        }
      />
      <ErrorBanner error={sp.error} />
      {sp.saved && <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{sp.saved}</div>}

      {editing && (
        <Card title="แก้ข้อมูลโครงการ" className="mb-4">
          <form action={updateProjectAction} className="grid gap-3 text-sm">
            <input type="hidden" name="id" value={p.id} />
            <label className="grid content-start">
              <span className={label}>ชื่อโครงการ *</span>
              <input name="name" defaultValue={p.name} required maxLength={300} className={input} />
            </label>
            <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <label className="grid content-start">
                <span className={label}>ปีงบ</span>
                <input name="fiscal_year" defaultValue={p.fiscal_year ?? ''} inputMode="numeric" maxLength={4} placeholder="2568" className={input} />
              </label>
              <label className="grid content-start">
                <span className={label}>ประเภทงบ</span>
                <input name="fund" defaultValue={p.fund ?? ''} list="fund-list" maxLength={120} className={input} />
                <datalist id="fund-list">
                  {funds.map(f => (
                    <option key={f.name} value={f.name} />
                  ))}
                </datalist>
              </label>
              <label className="grid content-start">
                <span className={label}>วิธีได้มา</span>
                <input name="method" defaultValue={p.method ?? ''} maxLength={60} className={input} />
              </label>
              <label className="grid content-start">
                <span className={label}>เลขที่สัญญา / หนังสือ</span>
                <input name="contract_no" defaultValue={p.contract_no ?? ''} maxLength={80} className={input} />
              </label>
              <label className="grid content-start">
                <span className={label}>งบตามสัญญา (บาท)</span>
                <input name="budget" defaultValue={p.budget_satang !== null ? (p.budget_satang / 100).toFixed(2) : ''} inputMode="decimal" placeholder="ไม่บังคับ" className={`${input} text-right`} />
              </label>
            </div>
            <label className="grid content-start">
              <span className={label}>เหตุผล * (เก็บไว้ในประวัติ)</span>
              <input name="reason" required minLength={5} maxLength={300} placeholder="ใส่เลขสัญญาตามเอกสาร" className={input} />
            </label>
            <p className="text-xs text-slate-500">
              ช่องที่แก้มีผลกับทั้ง {n(lines.length)} รายการ {n(pieces)} ชิ้นในโครงการนี้ · ช่องที่ไม่ได้แก้ไม่เปลี่ยน
            </p>
            <div className="flex gap-2">
              <button className={btnPrimary}>บันทึก</button>
              <Link href={`/projects/${p.id}`} className={btnGhost}>
                ยกเลิก
              </Link>
            </div>
          </form>
        </Card>
      )}

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {facts.map(([k, v]) => (
          <div key={k} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="text-xs font-medium text-slate-500">{k}</div>
            <div className="mt-1 font-semibold text-slate-900">{v}</div>
          </div>
        ))}
      </div>

      <Card title="แยกตามหมวด" className="mb-4">
        <div className="mb-3 flex h-3 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
          {cats.map(([code, c]) => (
            <span key={code} style={{ width: `${total ? (c.total / total) * 100 : 0}%`, background: CAT_COLOR[code] ?? '#94a3b8' }} />
          ))}
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          {cats.map(([code, c]) => (
            <span key={code} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-3 py-1">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: CAT_COLOR[code] ?? '#94a3b8' }} />
              <b className="font-semibold">{c.name}</b> · {n(c.n)} ชิ้น · {baht(c.total)}
            </span>
          ))}
        </div>
      </Card>

      <Card title="รายการในโครงการ" className="mb-4">
        {/* รายการยาวเลื่อนในกรอบ หัวตาราง + แถวรวมค้างไว้ */}
        <div className="table-scroll -mx-1 overflow-x-auto px-1 md:max-h-[min(62vh,600px)] md:overflow-y-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="text-left text-xs text-slate-600">
              <tr className="border-b border-slate-200">
                <th className="py-2 pr-3">รายการ</th>
                <th className="py-2 pr-3">หมวด</th>
                <th className="py-2 pr-3 text-right">จำนวน</th>
                <th className="py-2 pr-3 text-right">ราคารวม (บาท)</th>
                <th className="py-2 pr-3">สาขา</th>
                <th className="py-2">อยู่ที่</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {lines.map(l => (
                <tr key={l.acq}>
                  <td className="max-w-[340px] py-2 pr-3 align-top">
                    <Link href={`/assets/${l.first_id}`} className="line-clamp-2 py-0.5 text-brand-700 hover:underline">
                      {l.name}
                    </Link>
                  </td>
                  <td className="py-2 pr-3 align-top">
                    <Tag>{l.cat}</Tag>
                  </td>
                  <td className="tabular py-2 pr-3 text-right align-top">
                    {n(l.n)} {l.unit ?? ''}
                  </td>
                  <td className="tabular py-2 pr-3 text-right align-top">{baht(l.total)}</td>
                  <td className="py-2 pr-3 align-top">{l.org}</td>
                  <td className="py-2 align-top text-slate-600">{l.place ? placeLabel(l.place) : '—'}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-200 font-semibold">
                <td className="py-2 pr-3" colSpan={2}>
                  รวม
                </td>
                <td className="tabular py-2 pr-3 text-right">{n(pieces)}</td>
                <td className="tabular py-2 pr-3 text-right">{baht(total)}</td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>

      <Card title="ประวัติ">
        {history.length ? (
          <ul className="divide-y divide-slate-100 text-sm">
            {history.map((h, i) => {
              const d = JSON.parse(h.detail ?? '{}');
              return (
                <li key={i} className="py-2">
                  <div className="text-xs text-slate-500">
                    {new Date(h.at).toLocaleString('th-TH')} · {h.actor}
                  </div>
                  <div>
                    {h.action}
                    {d.changes &&
                      Object.entries(d.changes as Record<string, [unknown, unknown]>).map(([k, [a, b]]) => (
                        <span key={k} className="ml-2 text-slate-600">
                          {k}: {String(a ?? '—')} → {String(b ?? '—')}
                        </span>
                      ))}
                    {d.lines !== undefined && <span className="ml-2 text-slate-600">({n(d.lines)} รายการ)</span>}
                  </div>
                  {d.reason && <div className="text-xs text-slate-500">เหตุผล: {d.reason}</div>}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">ยังไม่มีการแก้ไขในระบบ (สร้างจากไฟล์ของเจ้าหน้าที่ 29 ต.ค. 2569)</p>
        )}
      </Card>
    </>
  );
}
