import Link from 'next/link';
import type { ReactNode } from 'react';
import { STATUS } from '@/lib/format';

export function PageHeader({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="text-[1.85rem] font-bold leading-snug tracking-[-0.02em] text-slate-900">{title}</h1>
        {sub && <p className="mt-1 text-[13.5px] text-[#556987]">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
    </div>
  );
}

export function Card({ title, children, className = '', right }: { title?: ReactNode; children: ReactNode; className?: string; right?: ReactNode }) {
  return (
    <section className={`rounded-xl border border-slate-200/80 bg-white p-5 shadow-sm ${className}`}>
      {title && (
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900">{title}</h2>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

// การ์ดรายการยาว (แบบหน้าทะเบียน · ผู้ใช้ขอ 10 ธ.ค. 2569 ว่าไม่อยากเลื่อนทั้งหน้าจนสุด):
// หัวการ์ด (ชื่อ + จำนวน + ปุ่มเปลี่ยนหน้า) · เนื้อหาเลื่อนในกรอบของตัวเอง หัวตารางค้างไว้ · ท้ายการ์ด (ปุ่มเปลี่ยนหน้าอีกชุด)
// resetKey: เปลี่ยนหน้า/ตัวกรองแล้วกรอบกลับไปบนสุด · มือถือไม่ซ้อนกรอบเลื่อน (เลื่อนทั้งหน้าตามปกติ)
export function ScrollCard({ title, meta, tools, footer, children, resetKey, className = '', maxH = 'md:max-h-[calc(100vh-15rem)]' }: { title?: ReactNode; meta?: ReactNode; tools?: ReactNode; footer?: ReactNode; children: ReactNode; resetKey?: string; className?: string; maxH?: string }) {
  return (
    <section className={`overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-sm ${className}`}>
      {(title || meta || tools) && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-slate-100 px-5 py-3">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
            {title && <h2 className="text-base font-bold text-slate-900">{title}</h2>}
            {meta}
          </div>
          {tools}
        </div>
      )}
      <div key={resetKey} className={`table-scroll overflow-x-auto ${maxH} md:overflow-y-auto`}>
        {children}
      </div>
      {footer && <div className="border-t border-slate-100 px-5 py-3">{footer}</div>}
    </section>
  );
}

// ป้ายจำนวนบนหัวการ์ด เช่น "5,718 ชิ้น"
export function CountChip({ children }: { children: ReactNode }) {
  return <span className="tabular rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">{children}</span>;
}

export function Stat({ label, value, sub, tone = 'text-slate-900' }: { label: string; value: ReactNode; sub?: ReactNode; tone?: string }) {
  return (
    <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-sm">
      <div className="text-xs font-medium text-slate-600">{label}</div>
      <div className={`tabular mt-1 text-xl font-bold leading-tight ${tone}`}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-600">{sub}</div>}
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const s = STATUS[status] ?? { label: status, tone: 'bg-slate-100 text-slate-600 ring-slate-200' };
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${s.tone}`}>{s.label}</span>;
}

export function Tag({ children, tone = 'bg-slate-100 text-slate-700' }: { children: ReactNode; tone?: string }) {
  return <span className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-xs font-medium ${tone}`}>{children}</span>;
}

// เลขครุภัณฑ์จริง (อาจารย์: โชว์เลขที่ติดอยู่บนของ ไม่ใช่รหัส ENG)
// หลายชิ้นใช้เลขเดียวกันในไฟล์ → ป้าย "ชิ้นที่ k/n" · ไม่มีเลขในไฟล์ → ป้าย + รหัสในระบบตัวเล็ก
export function RealCode({ code, k, n, eng, className = 'font-mono text-[13px] font-semibold text-slate-800' }: { code: string | null; k?: number | null; n?: number | null; eng: string; className?: string }) {
  if (!code)
    return (
      <span className="inline-flex flex-col items-start gap-0.5">
        <Tag tone="bg-slate-100 text-slate-600">ไม่มีเลขในไฟล์</Tag>
        <span className="font-mono text-xs text-slate-500">รหัสในระบบ {eng}</span>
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

// แถบเปลี่ยนหน้าในการ์ดตาราง (แบบเว็บหลัก): "แสดง 1–50 จาก 5,718 ชิ้น" ทางซ้าย ปุ่มทางขวา · compact = ปุ่มอย่างเดียว (ใช้บนหัวการ์ด)
// scroll={false}: กดเปลี่ยนหน้าแล้วหน้าเว็บไม่เด้งขึ้นบนสุด เปลี่ยนแค่แถวในตาราง
export function TablePager({ page, pages, total, size, unit = 'รายการ', href, compact = false }: { page: number; pages: number; total: number; size: number; unit?: string; href: (p: number) => string; compact?: boolean }) {
  const from = total ? (page - 1) * size + 1 : 0;
  const to = Math.min(total, page * size);
  const b = 'tabular inline-flex h-8 min-w-8 items-center justify-center rounded-lg border px-2.5 text-xs font-medium';
  const link = (p: number, label: string, disabled: boolean, title: string) =>
    disabled ? (
      <span className={`${b} border-slate-200 text-slate-300`} aria-hidden>
        {label}
      </span>
    ) : (
      <Link scroll={false} href={href(p)} title={title} aria-label={title} className={`${b} border-slate-300 bg-white text-slate-700 shadow-sm hover:bg-slate-50`}>
        {label}
      </Link>
    );
  const buttons = pages > 1 && (
    <nav aria-label="เปลี่ยนหน้า" className="flex items-center gap-1.5">
      {link(1, '«', page === 1, 'หน้าแรก')}
      {link(page - 1, '‹ ก่อนหน้า', page === 1, 'หน้าก่อนหน้า')}
      <span className="tabular px-1.5 text-xs text-slate-600">
        หน้า <b className="text-slate-900">{page.toLocaleString('th-TH')}</b> / {pages.toLocaleString('th-TH')}
      </span>
      {link(page + 1, 'ถัดไป ›', page === pages, 'หน้าถัดไป')}
      {link(pages, '»', page === pages, 'หน้าสุดท้าย')}
    </nav>
  );
  if (compact) return buttons || null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-slate-600">
      <span className="tabular">
        แสดง <b className="text-slate-900">{from.toLocaleString('th-TH')}–{to.toLocaleString('th-TH')}</b> จาก <b className="text-slate-900">{total.toLocaleString('th-TH')}</b> {unit}
      </span>
      {buttons}
    </div>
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

export const btn = 'inline-flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50';
export const btnPrimary = `${btn} bg-[#2563eb] font-bold text-white shadow-sm hover:bg-[#1d4ed8]`;
// ปุ่มงานในแต่ละแถว (เช่น ส่งคณะกรรมการ): สีอ่อนกว่าปุ่มหลัก เพราะหน้าหนึ่งมีหลายสิบปุ่ม ปุ่มน้ำเงินเข้มเต็มหน้าทำให้ลายตา
export const btnSoft = `${btn} border border-blue-200 bg-blue-50 text-blue-700 hover:border-blue-300 hover:bg-blue-100`;
export const btnGhost = `${btn} border border-slate-200 bg-white text-slate-700 shadow-sm hover:bg-slate-50`;
export const input = 'min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm shadow-sm focus:border-blue-500 focus:outline-none focus:ring-3 focus:ring-blue-100';

// หน้าที่บทบาทนี้เข้าไม่ได้: มีหัวข้อใหญ่ (คนใช้โปรแกรมอ่านจอรู้ว่าอยู่หน้าไหน) + กล่องบอกเหตุผล
export function NoAccess({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <PageHeader title={title} />
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-amber-900">{children}</div>
    </>
  );
}

// ข้อความเมื่อทำรายการไม่ผ่านกฎ (ส่งกลับมาทาง ?error=)
export function ErrorBanner({ error }: { error?: string }) {
  if (!error) return null;
  return (
    <div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
      {error}
    </div>
  );
}
