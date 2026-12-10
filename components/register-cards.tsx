// การ์ดสรุป 4 ใบบนหน้าทะเบียน (อาจารย์ขอ 17 พ.ย. 2569 · ไอคอน สี และคำแบบหน้าภาพรวมของเว็บจริง ตามตัวอย่างที่ผู้ใช้ดูแล้ว)
// ตัวเลขนับตามสิทธิ์ของบทบาทและตัวกรองเดียวกับตาราง (ไม่ตามช่องสถานะ) · กดการ์ด 1–3 = กรองสถานะ กดซ้ำ = ยกเลิก
// การ์ดที่ 3 "ชำรุด / กำลังซ่อม" แบบเว็บจริง (มีงานซ่อมแล้ว 18 พ.ย. 2569) · นับชำรุด + กำลังซ่อม + รอจำหน่าย + ไม่พบ
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Check, FileCheck2, Package, TriangleAlert } from 'lucide-react';
import { baht, n } from '@/lib/format';
import type { Filters, RegisterCards } from '@/lib/queries';
import { assetsHref } from '@/components/filter-chips';

const pct1 = (a: number, b: number) => (b ? ((a / b) * 100).toFixed(1) : '0.0');

// ลิงก์กลับหน้าทะเบียนพร้อมตัวกรองเดิม เปลี่ยนแค่สถานะ (กลับไปหน้า 1)
const withStatus = (f: Filters, status: string | null) => assetsHref(f, { status: status ?? undefined });

function Card({ href, active, icon, tone, text = 'text-slate-900', subText = 'text-slate-600', title, value, sub }: { href: string; active?: boolean; icon: ReactNode; tone: string; text?: string; subText?: string; title: string; value: string; sub: string }) {
  return (
    <Link
      href={href}
      aria-current={active ? 'true' : undefined}
      className={`flex min-w-0 items-center gap-3 rounded-xl border bg-white px-3 py-2.5 shadow-sm transition hover:border-brand-300 ${active ? 'border-brand-600 ring-2 ring-brand-100' : 'border-slate-200'}`}
    >
      <span className={`hidden h-9 w-9 shrink-0 items-center justify-center rounded-full sm:flex ${tone}`}>{icon}</span>
      <span className="min-w-0">
        <span className="block text-xs font-medium text-slate-600">{title}</span>
        <span className={`block text-lg font-bold leading-tight ${text}`}>{value}</span>
        <span className={`block truncate text-xs ${subText}`}>{sub}</span>
      </span>
    </Link>
  );
}

// ใช้ทั้งหน้าทะเบียน (กรองตามที่ค้น) และหน้าแรก (f = {} ทั้งหมดตามสิทธิ์) · className = ระยะห่างของแต่ละหน้า
export function RegisterCardsRow({ c, f, className = 'mb-3' }: { c: RegisterCards; f: Filters; className?: string }) {
  const toggle = (status: string) => withStatus(f, f.status === status ? null : status);
  const problem = c.damaged + c.repair + c.pending + c.missing;
  const waiting = c.moves + c.disposals;
  // คำขอ: มีแต่คำขอโอน/ย้าย → หน้าโอน/ย้าย · อื่นๆ → หน้าจำหน่ายที่ขั้นคณะกรรมการตรวจสอบ
  const waitingHref = c.moves && !c.disposals ? '/movements' : '/disposals?stage=committee';
  return (
    <div className={`${className} grid grid-cols-2 gap-2 sm:gap-2.5 lg:grid-cols-4`} aria-label="สรุปตามที่ค้น">
      <Card
        href={toggle('live')}
        active={f.status === 'live'}
        icon={<Package size={18} />}
        tone="bg-blue-50 text-blue-600"
        title="ครุภัณฑ์ที่ใช้อยู่"
        value={`${n(c.live)} ชิ้น`}
        sub={`มูลค่ารวม ${baht(c.value)} บาท`}
      />
      <Card
        href={toggle('active')}
        active={f.status === 'active'}
        icon={<Check size={18} strokeWidth={3} />}
        tone="bg-emerald-50 text-emerald-600"
        text="text-emerald-700"
        subText="text-emerald-800"
        title="ปกติ"
        value={`${n(c.active)} ชิ้น`}
        sub={`${pct1(c.active, c.live)}% ของทั้งหมด`}
      />
      <Card
        href={toggle('problem')}
        active={f.status === 'problem'}
        icon={<TriangleAlert size={18} />}
        tone="bg-rose-50 text-rose-600"
        text="text-rose-700"
        subText="text-rose-800"
        title="ชำรุด / กำลังซ่อม"
        value={`${n(problem)} ชิ้น`}
        sub={`ชำรุด ${n(c.damaged)} · กำลังซ่อม ${n(c.repair)} · รอจำหน่าย ${n(c.pending)}${c.missing ? ` · ไม่พบ ${n(c.missing)}` : ''}`}
      />
      <Card
        href={waitingHref}
        icon={<FileCheck2 size={18} />}
        tone="bg-amber-50 text-amber-600"
        text="text-amber-700"
        subText="text-amber-800"
        title="คำขอรออนุมัติ"
        value={`${n(waiting)} คำขอ`}
        sub={`โอนย้าย ${n(c.moves)} · จำหน่าย ${n(c.disposals)}`}
      />
    </div>
  );
}
