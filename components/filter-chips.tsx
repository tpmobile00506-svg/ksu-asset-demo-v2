// chips ของหน้าทะเบียน (18 พ.ย. 2569 อาจารย์ขอในคลิป · ตามตัวอย่าง 12 ที่ผู้ใช้ตกลง)
// - chips สาขา + chips หมวด เลือกได้หลายอันพร้อมกัน · ตัวเลขในวงเล็บ = จำนวนชิ้น (facetCounts ใน lib/queries.ts)
// - ผู้รับผิดชอบสาขา/หัวหน้าสาขา/คนตรวจนับ ไม่เห็นแถวสาขา (เห็นแค่สาขาตัวเอง) แต่ใช้ chips หมวดได้
// - แถว "กรองอยู่" กด × เอาตัวกรองออกทีละอัน
// chips เป็นลิงก์ธรรมดา (หน้าเว็บคำนวณที่เซิร์ฟเวอร์) ไม่ต้องใช้ JavaScript ฝั่งเครื่อง
import Link from 'next/link';
import { Check, X } from 'lucide-react';
import { n } from '@/lib/format';
import { listParam, type Filters } from '@/lib/queries';

// ลิงก์หน้าทะเบียนพร้อมตัวกรองเดิม เปลี่ยนเฉพาะช่องที่ให้มา (ว่าง = เอาช่องนั้นออก) · กลับไปหน้า 1 เสมอ
export function assetsHref(f: Filters, patch: Partial<Record<keyof Filters, string | undefined>>) {
  const next: Record<string, string | undefined> = { ...f, ...patch, page: undefined };
  const p = new URLSearchParams(Object.entries(next).filter(([, v]) => v) as [string, string][]);
  const qs = p.toString();
  return qs ? `/assets?${qs}` : '/assets';
}
// กด chip = ใส่/เอาออกจากรายการที่เลือก
const toggled = (list: string[], code: string) => (list.includes(code) ? list.filter(x => x !== code) : [...list, code]).join(',');

type Item = { code: string; label: string; title?: string };

export function FacetChips({ title, facet, items, counts, total, f }: { title: string; facet: 'org' | 'cat'; items: Item[]; counts: Record<string, number>; total: number; f: Filters }) {
  const picked = listParam(f[facet]);
  return (
    <div className="grid gap-1.5 border-t border-dashed border-slate-200 pt-2.5 sm:grid-cols-[3.5rem_minmax(0,1fr)]">
      <span className="pt-1 text-xs font-semibold text-slate-500">{title}</span>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`เลือก${title} (ได้หลายอัน)`}>
        <Chip href={assetsHref(f, { [facet]: undefined })} on={!picked.length} label="ทั้งหมด" count={total} strong />
        {items.map(it => {
          const c = counts[it.code] ?? 0;
          const on = picked.includes(it.code);
          // ของที่ไม่มีเลยในทะเบียน (เช่น "ไม่ทราบสาขา") ไม่ต้องขึ้น ยกเว้นเลือกอยู่
          if ((it.code === 'UNK' || it.code === '00') && !c && !on) return null;
          return <Chip key={it.code} href={assetsHref(f, { [facet]: toggled(picked, it.code) || undefined })} on={on} label={it.label} title={it.title} count={c} />;
        })}
        <span className="ml-1 text-[11px] text-slate-400">กดได้หลาย{title}</span>
      </div>
    </div>
  );
}

function Chip({ href, on, label, title, count, strong }: { href: string; on: boolean; label: string; title?: string; count: number; strong?: boolean }) {
  const tone = on
    ? 'border-brand-600 bg-brand-600 text-white'
    : count
      ? 'border-slate-200 bg-white text-slate-700 hover:border-brand-600/50'
      : 'border-dashed border-slate-200 bg-white text-slate-400';
  return (
    <Link
      href={href}
      scroll={false}
      title={title}
      aria-label={`${label} ${n(count)} ชิ้น${on ? ' (เลือกอยู่)' : ''}`}
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[13px] ${strong ? 'font-semibold' : ''} ${tone}`}
    >
      {on && <Check size={13} strokeWidth={3} aria-hidden />}
      {label} <span className={on ? 'text-white/80' : 'text-slate-500'}>({n(count)})</span>
    </Link>
  );
}

// แถว "กรองอยู่": ป้ายที่ไม่มี href = ลบไม่ได้ (เช่น สาขาของผู้รับผิดชอบสาขา)
export type ActiveTag = { label: string; href?: string };
export function ActiveFilters({ tags, clearHref }: { tags: ActiveTag[]; clearHref: string }) {
  if (!tags.length) return null;
  const removable = tags.filter(t => t.href).length;
  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[13px]" aria-label="ตัวกรองที่ใช้อยู่">
      <span className="text-xs text-slate-500">กรองอยู่:</span>
      {tags.map(t =>
        t.href ? (
          <Link key={t.label} href={t.href} scroll={false} aria-label={`เอาตัวกรอง ${t.label} ออก`} className="inline-flex items-center gap-1 rounded-full bg-brand-50 py-0.5 pl-2.5 pr-1.5 text-brand-700 hover:bg-brand-100">
            {t.label}
            <X size={13} aria-hidden />
          </Link>
        ) : (
          <span key={t.label} className="rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-600">
            {t.label}
          </span>
        ),
      )}
      {removable > 1 && (
        <Link href={clearHref} className="ml-1 text-xs text-brand-700 underline underline-offset-2">
          ล้างทั้งหมด
        </Link>
      )}
    </div>
  );
}
