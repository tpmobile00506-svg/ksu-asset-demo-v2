import { FUNDS } from '../etl/rules';

export const REPORT_YEAR = 2569;
// แสดงค่าเสื่อมราคาบนหน้าเว็บไหม (18 พ.ย. 2569 อาจารย์: ค่าเสื่อมเอาไว้ทีหลัง → ซ่อนในหน้าแรกกับหน้ารายงาน) · true = แสดงกลับ
// สูตร (lib/depreciation.ts) กับไฟล์ Excel ค่าเสื่อม (/api/export/depreciation.xlsx) ยังอยู่
export const SHOW_DEPRECIATION = false;
// เลขครุภัณฑ์จริงแบบข้อความล้วน (ที่ที่ใช้ป้ายไม่ได้ เช่น ข้อความแจ้งผล) · ดู RealCode ใน components/ui.tsx
export const realCodeText = (code: string | null | undefined, k: number | null | undefined, n: number | null | undefined, eng: string) =>
  code ? ((n ?? 1) > 1 ? `${code} (ชิ้นที่ ${k}/${n})` : code) : `ไม่มีเลขในไฟล์ · ${eng}`;
// ป้ายสั้นของประเภทงบในตาราง: แผ่นดิน / รายได้ / ไม่ทราบ (KSU3…) · พิมพ์เอง = ข้อความที่พิมพ์
export const fundShort = (code: string | null | undefined) =>
  !code || code === '?' ? null : FUNDS[code]?.short ?? (code.startsWith('t:') ? code.slice(2) : `ไม่ทราบ (${code}…)`);
// ปีงบประมาณ (พ.ศ.) ของวันที่: เริ่ม 1 ต.ค. เช่น 15 พ.ย. 2569 → ปีงบ 2570
export const fiscalYearOf = (d: Date) => d.getFullYear() + 543 + (d.getMonth() >= 9 ? 1 : 0);
// ปีที่เลือกได้ตอนแจ้งชำรุด: ปีงบปัจจุบัน + ปีที่แล้ว (ช่วง ต.ค.–พ.ย. ยังรวบรวมบัญชีชำรุดของปีที่เพิ่งจบ)
export const damageYearChoices = (d: Date) => [fiscalYearOf(d), fiscalYearOf(d) - 1];
export const baht = (satang: number | null | undefined) =>
  satang === null || satang === undefined
    ? '—'
    : (satang / 100).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const millions = (satang: number) => (satang / 1e8).toLocaleString('th-TH', { maximumFractionDigits: 1 });
export const n = (x: number | null | undefined) => (x ?? 0).toLocaleString('th-TH');
export const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
// คีย์ค้นหมายเลข: ตัวพิมพ์เล็ก ตัดช่องว่าง ขีด จุด ทับ วงเล็บ → พิมพ์แค่ตัวเลขก็เจอ เช่น 2691610059 เจอ KSU269-1610-059-…
// (ฝั่งฐานข้อมูลตัดชุดเดียวกันใน keySql ของ lib/queries.ts)
export const codeKey = (s: string) => s.toLowerCase().replace(/[\s\-()./]/g, '');

export const STATUS: Record<string, { label: string; tone: string }> = {
  active: { label: 'ใช้งาน', tone: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  // กำลังซ่อม: ไม่ใช่สถานะในตาราง assets (ยังเป็น active) ดูจากงานซ่อมที่ยังไม่เสร็จ (lib/repairs.ts) · ใช้กับป้ายและช่องกรองสถานะ
  repair: { label: 'กำลังซ่อม', tone: 'bg-orange-50 text-orange-800 ring-orange-200' },
  damaged: { label: 'ชำรุด', tone: 'bg-amber-50 text-amber-800 ring-amber-200' },
  missing: { label: 'ไม่พบ', tone: 'bg-rose-50 text-rose-700 ring-rose-200' },
  pending_disposal: { label: 'รอจำหน่าย', tone: 'bg-orange-50 text-orange-800 ring-orange-200' },
  disposed: { label: 'จำหน่ายแล้ว', tone: 'bg-slate-100 text-slate-600 ring-slate-200' },
  converted: { label: 'แปรสภาพเป็นวัสดุฝึก', tone: 'bg-slate-100 text-slate-600 ring-slate-200' },
  cancelled: { label: 'ยกเลิก (บันทึกผิด)', tone: 'bg-slate-100 text-slate-600 ring-slate-300 line-through' },
};
export const COST_SOURCE: Record<string, string> = {
  row: 'ราคาตามแถวในไฟล์',
  lot: 'ราคาต่อหน่วยจากหัวกลุ่มจัดซื้อ',
  kit: 'แบ่งจากราคารวมของชุด',
  zero: 'ราคา 0 ในไฟล์',
  unknown: 'ไม่มีราคาในไฟล์',
};
export const DISPOSAL_STAGE: Record<string, string> = {
  reported: 'แจ้งชำรุด',
  committee: 'คณะกรรมการตรวจสอบ',
  approved: 'อนุมัติจำหน่าย',
  disposed: 'จำหน่ายแล้ว',
  cancelled: 'ยกเลิก',
};
export const DISPOSAL_METHOD: Record<string, string> = {
  sell: 'ขาย',
  exchange: 'แลกเปลี่ยน',
  transfer: 'โอน',
  convert: 'แปรสภาพ',
  destroy: 'ทำลาย',
};
export const MOVE_KIND: Record<string, string> = {
  transfer: 'โอนระหว่างหน่วยงาน',
  room: 'ย้ายห้อง',
  holder: 'เปลี่ยนผู้ถือครอง',
  history: 'ประวัติจากหมายเหตุเดิม',
};
export const MOVE_STATUS: Record<string, string> = {
  requested: 'รออนุมัติ',
  approved: 'อนุมัติแล้ว',
  rejected: 'ไม่อนุมัติ',
  done: 'บันทึกแล้ว',
};
// วันเวลาแบบไทย (พ.ศ.) เวลาประเทศไทย · ไม่มีค่า = —
export const thaiDateTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', dateStyle: 'medium', timeStyle: 'short' }) : '—';

// ใช้ตอนส่งออก Excel และตอนเทียบไฟล์ส่งออกที่เอากลับมานำเข้า (lib/staff-import) ต้องตรงกัน
// สถานที่: ห้องมาตรฐานในระบบ · ถ้าระบบยังจับอาคารไม่ได้ ใช้ข้อความเดิมในไฟล์
export const placeText = (path: string | null, raw: string | null) =>
  (path && !path.includes('ไม่ระบุอาคาร') ? path.replace(/^C\//, '').split('/').join(' ') : (raw ?? path?.replace(/^C\//, '').split('/').join(' '))) ?? '';

// สถานะของ 1 แถวใน Excel ทะเบียน (1 แถว = 1 รายการจัดซื้อ อาจมีหลายชิ้น): สถานะเดียวกันทั้งแถว → "ชำรุด" · ปนกัน → "ใช้งาน 22 · ชำรุด 1"
export function statusText(counts: Partial<Record<'active' | 'repair' | 'damaged' | 'missing' | 'pending_disposal', number>>): string {
  const parts = (['active', 'repair', 'damaged', 'missing', 'pending_disposal'] as const).flatMap(k => (Number(counts[k] ?? 0) > 0 ? [[STATUS[k].label, Number(counts[k])] as const] : []));
  if (parts.length === 1) return parts[0][0];
  return parts.map(([label, n]) => `${label} ${n}`).join(' · ');
}
