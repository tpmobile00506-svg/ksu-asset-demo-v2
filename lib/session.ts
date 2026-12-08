// โหมดสาธิต: เลือกบทบาทได้เลยไม่ต้องใช้รหัสผ่าน (เดโมในเครื่องเท่านั้น ระบบจริงต้องมีการเข้าสู่ระบบ)
// บทบาทและสิทธิ์อยู่ที่ lib/roles.ts (ฟังก์ชันล้วน) · ไฟล์นี้อ่านคุกกี้ + เงื่อนไข SQL ตามขอบเขต
import { cookies } from 'next/headers';
import { ROLES, branchScoped, isRole, type RoleKey } from './roles';

export { ROLES, ROLE_ORDER, branchScoped, canCheck, canManageAssets, canRequest, canSetup, placeEdit, type RoleKey } from './roles';

export type Session = { role: RoleKey; branch: string; holder: string; label: string };
export async function session(): Promise<Session> {
  const c = await cookies();
  const v = c.get('demo_role')?.value ?? '';
  const role: RoleKey = isRole(v) ? v : 'faculty';
  const branch = c.get('demo_branch')?.value || 'CPE';
  const holder = c.get('demo_holder')?.value || '';
  return { role, branch, holder, label: ROLES[role].label };
}
// เงื่อนไข SQL ตามขอบเขตของบทบาท (ใช้ต่อท้าย WHERE ของตาราง assets alias a)
// หัวหน้าสาขา / ผู้รับผิดชอบสาขา / คนตรวจนับ = ของสาขาตัวเอง · ผู้ถือครอง = ของที่ถือ · ที่เหลือเห็นทั้งหมด
// รายการที่ยกเลิก (บันทึกผิด) ไม่นับทุกที่ ยกเว้นหน้ารายละเอียดและตอนกรองดูรายการที่ยกเลิก
export function scopeSql(s: Session, opts: { includeCancelled?: boolean } = {}): { sql: string; params: any[] } {
  const live = opts.includeCancelled ? '' : " AND a.status <> 'cancelled'";
  if (branchScoped(s.role)) return { sql: `a.org_unit_id = (SELECT id FROM org_units WHERE code = ?)${live}`, params: [s.branch] };
  if (s.role === 'holder') return { sql: `a.custodian = ?${live}`, params: [s.holder] };
  return { sql: `1 = 1${live}`, params: [] };
}
