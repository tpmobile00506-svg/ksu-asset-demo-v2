import Link from 'next/link';
import type { ReactNode } from 'react';
import { STATUS } from '@/lib/format';

export function PageHeader({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
        {sub && <p className="mt-1 text-sm text-slate-600">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, children, className = '', right }: { title?: ReactNode; children: ReactNode; className?: string; right?: ReactNode }) {
  return (
    <section className={`rounded-2xl border border-slate-200 bg-white p-5 shadow-sm ${className}`}>
      {title && (
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="font-semibold text-slate-800">{title}</h2>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, sub, tone = 'text-slate-900' }: { label: string; value: ReactNode; sub?: ReactNode; tone?: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className={`tabular mt-1 text-2xl font-bold ${tone}`}>{value}</div>
      {sub && <div className="mt-1 text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const s = STATUS[status] ?? { label: status, tone: 'bg-slate-100 text-slate-600 ring-slate-200' };
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${s.tone}`}>{s.label}</span>;
}

export function Tag({ children, tone = 'bg-slate-100 text-slate-700' }: { children: ReactNode; tone?: string }) {
  return <span className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium ${tone}`}>{children}</span>;
}

// เลขครุภัณฑ์จริง (อาจารย์: โชว์เลขที่ติดอยู่บนของ ไม่ใช่รหัส ENG)
// หลายชิ้นใช้เลขเดียวกันในไฟล์ → ป้าย "ชิ้นที่ k/n" · ไม่มีเลขในไฟล์ → ป้าย + รหัสในระบบตัวเล็ก
export function RealCode({ code, k, n, eng, className = 'font-mono text-[13px] font-semibold text-slate-800' }: { code: string | null; k?: number | null; n?: number | null; eng: string; className?: string }) {
  if (!code)
    return (
      <span className="inline-flex flex-col items-start gap-0.5">
        <Tag tone="bg-slate-100 text-slate-600">ไม่มีเลขในไฟล์</Tag>
        <span className="font-mono text-[11px] text-slate-500">รหัสในระบบ {eng}</span>
      </span>
    );
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
      <span className={`break-all ${className}`}>{code}</span>
      {(n ?? 1) > 1 && (
        <Tag tone="bg-amber-50 text-amber-800">
          ชิ้นที่ {k}/{n}
        </Tag>
      )}
    </span>
  );
}

// แท่งแนวนอน: ความยาวตามสัดส่วนของค่ามากสุด
export function Bars({ rows, format, href }: { rows: { key: string; label?: string; value: number; sub?: string }[]; format: (v: number) => string; href?: (key: string) => string }) {
  const max = Math.max(1, ...rows.map(r => r.value));
  return (
    <ul className="space-y-2">
      {rows.map(r => {
        const body = (
          <>
            <div className="flex justify-between gap-2 text-sm">
              <span className="truncate text-slate-700">{r.label ?? r.key}</span>
              <span className="tabular shrink-0 font-medium text-slate-900">
                {format(r.value)}
                {r.sub && <span className="ml-1 text-xs font-normal text-slate-500">{r.sub}</span>}
              </span>
            </div>
            <div className="mt-1 h-2 rounded-full bg-slate-100">
              <div className="h-2 rounded-full bg-brand-600" style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }} />
            </div>
          </>
        );
        return <li key={r.key}>{href ? <Link href={href(r.key)} className="block rounded-lg hover:bg-slate-50">{body}</Link> : body}</li>;
      })}
    </ul>
  );
}

export function Pager({ page, pages, href }: { page: number; pages: number; href: (p: number) => string }) {
  if (pages <= 1) return null;
  const link = (p: number, label: string, disabled: boolean) =>
    disabled ? (
      <span className="rounded-lg px-3 py-1.5 text-slate-400">{label}</span>
    ) : (
      <Link href={href(p)} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 hover:bg-slate-50">
        {label}
      </Link>
    );
  return (
    <div className="mt-4 flex items-center justify-center gap-2 text-sm">
      {link(1, '« แรก', page === 1)}
      {link(page - 1, '‹ ก่อนหน้า', page === 1)}
      <span className="tabular px-2 text-slate-600">
        หน้า {page.toLocaleString('th-TH')} / {pages.toLocaleString('th-TH')}
      </span>
      {link(page + 1, 'ถัดไป ›', page === pages)}
      {link(pages, 'สุดท้าย »', page === pages)}
    </div>
  );
}

export const btn = 'inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-semibold transition';
export const btnPrimary = `${btn} bg-brand-600 text-white hover:bg-brand-700`;
export const btnGhost = `${btn} border border-slate-300 bg-white text-slate-700 hover:bg-slate-50`;
export const input = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100';

// ข้อความเมื่อทำรายการไม่ผ่านกฎ (ส่งกลับมาทาง ?error=)
export function ErrorBanner({ error }: { error?: string }) {
  if (!error) return null;
  return (
    <div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
      {error}
    </div>
  );
}
