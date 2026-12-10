// รายการโครงการ · โครงการ = เงินก้อนเดียวได้ของหลายรายการ (คนละหมวดได้) · หัวโครงการชื่อเดียวกันในไฟล์หลายชีตรวมเป็นโครงการเดียว
import Link from 'next/link';
import { Plus } from 'lucide-react';
import { Card, CountChip, PageHeader, ScrollCard, Tag, btnGhost, btnPrimary, input } from '@/components/ui';
import { listProjects } from '@/lib/projects';
import { baht, n } from '@/lib/format';
import { canManageAssets, session } from '@/lib/session';

export default async function Projects({ searchParams }: { searchParams: Promise<{ q?: string; year?: string }> }) {
  const f = await searchParams;
  const s = await session();
  const rows = await listProjects(s, f);
  const years = [...new Set(rows.map(r => r.fiscal_year).filter((y): y is number => !!y))].sort((a, b) => b - a);
  return (
    <>
      <PageHeader
        title="โครงการ"
        sub="1 โครงการ = เงินก้อนเดียว ได้ครุภัณฑ์หลายรายการ คนละหมวดได้ (เช่น โต๊ะ + คอมพิวเตอร์) · ในไฟล์เดิมของจากโครงการเดียวกันกระจายหลายชีต ระบบรวมให้เป็นโครงการเดียว"
        actions={
          canManageAssets(s) && (
            <Link href="/assets/new?project=new" className={btnPrimary}>
              <Plus size={16} /> สร้างโครงการใหม่
            </Link>
          )
        }
      />
      <Card className="mb-4">
        <form action="/projects" className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_180px_auto]">
          <input name="q" defaultValue={f.q} placeholder="ค้นชื่อโครงการ" aria-label="ค้นชื่อโครงการ" className={input} />
          <select name="year" defaultValue={f.year ?? ''} aria-label="ปีงบ" className={input}>
            <option value="">ทุกปีงบ</option>
            {years.map(y => (
              <option key={y} value={y}>
                ปีงบ {y}
              </option>
            ))}
          </select>
          <div className="flex gap-2">
            <button className={btnPrimary}>ค้นหา</button>
            <Link href="/projects" className={btnGhost}>
              ล้าง
            </Link>
          </div>
        </form>
      </Card>
      <ScrollCard
        title="รายการโครงการ"
        meta={
          <>
            <CountChip>{n(rows.length)} โครงการ</CountChip>
            <span className="text-[13px] text-slate-600">
              {n(rows.reduce((t, r) => t + r.pieces, 0))} ชิ้น · ยอดรวม <b className="tabular text-slate-900">{baht(rows.reduce((t, r) => t + r.total, 0))}</b> บาท
            </span>
          </>
        }
        resetKey={`${f.q ?? ''}|${f.year ?? ''}`}
      >
        <table className="w-full min-w-[820px] text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-600">
            <tr>
              <th className="px-3 py-2.5">โครงการ</th>
              <th className="px-3 py-2.5">ปีงบ</th>
              <th className="px-3 py-2.5">หมวด</th>
              <th className="px-3 py-2.5 text-right">รายการ</th>
              <th className="px-3 py-2.5 text-right">ชิ้น</th>
              <th className="px-3 py-2.5 text-right">ยอดรวม (บาท)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map(r => (
              <tr key={r.id} className="hover:bg-slate-50">
                <td className="max-w-[420px] px-3 py-2 align-top">
                  <Link href={`/projects/${r.id}`} className="line-clamp-2 py-0.5 font-medium text-brand-700 hover:underline">
                    {r.name}
                  </Link>
                  {r.sheets && r.sheets.includes(',') && <div className="text-xs text-slate-500">รวมจาก {r.sheets.split(',').length} ชีตในไฟล์</div>}
                  {r.source === 'web' && <div className="text-xs text-slate-500">เพิ่มในระบบ</div>}
                </td>
                <td className="tabular px-3 py-2 align-top">{r.fiscal_year ?? <span className="whitespace-nowrap text-slate-500">ต่างกัน</span>}</td>
                <td className="px-3 py-2 align-top">
                  <span className="flex flex-wrap gap-1">
                    {(r.cats ?? '').split(',').filter(Boolean).map(c => (
                      <Tag key={c}>{c}</Tag>
                    ))}
                  </span>
                </td>
                <td className="tabular px-3 py-2 text-right align-top">{n(r.lines)}</td>
                <td className="tabular px-3 py-2 text-right align-top">{n(r.pieces)}</td>
                <td className="tabular px-3 py-2 text-right align-top">{baht(r.total)}</td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={6} className="px-3 py-10 text-center text-slate-500">
                  ไม่พบโครงการ
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </ScrollCard>
    </>
  );
}
