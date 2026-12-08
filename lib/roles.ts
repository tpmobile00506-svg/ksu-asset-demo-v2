// บทบาทและสิทธิ์ของโหมดสาธิต (ฟังก์ชันล้วน ไม่แตะฐานข้อมูลหรือคุกกี้ · เทสได้ตรงๆ)
// 18 พ.ย. 2569: เพิ่มกลุ่มผู้ใช้ที่สรุปจากคลิปเสียงอาจารย์ (7 กลุ่ม) + หัวหน้าสาขา (อาจารย์ที่ปรึกษาเป็นหัวหน้าสาขา)
// สิทธิ์ที่อาจารย์ยังไม่ได้บอก ทำแบบปลอดภัยไว้ก่อน คือดูอย่างเดียว และเขียนไว้ใน can ให้เห็นบนหัวเว็บ

export type RoleKey = 'public' | 'exec' | 'head' | 'branch' | 'counter' | 'holder' | 'faculty' | 'univ' | 'admin';
export type Who = { role: RoleKey; branch: string; holder: string };

export const ROLES: Record<RoleKey, { label: string; can: string[] }> = {
  // คนทั่วไป = อาจารย์แต่ละสาขา (ผู้ใช้บอก 18 พ.ย. 2569) → เห็นแค่สาขาตัวเอง ดูอย่างเดียว
  public: { label: 'อาจารย์ประจำสาขา (คนทั่วไป)', can: ['ดูทะเบียนและภาพรวมของสาขาตัวเอง', 'ดาวน์โหลด Excel ของสาขา', 'ดูอย่างเดียว'] },
  exec: { label: 'ผู้บริหาร (คณบดี / รองคณบดี)', can: ['ดูภาพรวมและรายงานทั้งคณะ', 'ดูอย่างเดียว'] },
  head: { label: 'หัวหน้าสาขา', can: ['ดูภาพรวม ทะเบียน และรายงานของสาขาตัวเอง', 'ดูอย่างเดียว (รอยืนยันกับอาจารย์)'] },
  branch: {
    label: 'ผู้รับผิดชอบสาขา / อาจารย์ที่ดูแลครุภัณฑ์',
    can: ['ดูของสาขาตัวเอง', 'ขอโอน/ย้าย', 'แจ้งชำรุด', 'ตรวจนับ', 'เพิ่มห้องและแก้ชื่ออาคาร/ห้องที่สาขาดูแล'],
  },
  counter: { label: 'คนตรวจนับ', can: ['ตรวจนับของสาขาที่ได้รับมอบ', 'ดูของสาขานั้น'] },
  holder: { label: 'ผู้ถือครอง', can: ['ดูของที่ตัวเองถือครอง', 'แจ้งชำรุด', 'ยืนยันว่ายังมีของ'] },
  faculty: { label: 'เจ้าหน้าที่พัสดุคณะ', can: ['ดูทั้งคณะ', 'อนุมัติโอน/ย้าย', 'ส่งเรื่องเข้าคณะกรรมการ', 'เปิดรอบตรวจนับ'] },
  univ: { label: 'เจ้าหน้าที่พัสดุมหาวิทยาลัย', can: ['ดูทุกคณะ', 'อนุมัติจำหน่าย', 'ตั้งค่าอายุการใช้งาน'] },
  admin: { label: 'ผู้ดูแลระบบ (Admin)', can: ['ดูทั้งคณะ', 'จัดการหมวดและอายุการใช้งาน', 'ไม่แก้ข้อมูลครุภัณฑ์'] },
};
// ลำดับในช่อง "ดูในฐานะ": จากดูอย่างเดียว → คนจัดการ
export const ROLE_ORDER: RoleKey[] = ['public', 'exec', 'head', 'branch', 'counter', 'holder', 'faculty', 'univ', 'admin'];
export const isRole = (v: string): v is RoleKey => v in ROLES;

// เห็นแค่ของสาขาตัวเอง (ต้องเลือกสาขาในโหมดสาธิต)
export const branchScoped = (role: RoleKey) => role === 'public' || role === 'head' || role === 'branch' || role === 'counter';
// เพิ่ม แก้ไข นำเข้า ยกเลิกรายการ (ไม่ต้องอนุมัติ)
export const canManageAssets = (s: { role: RoleKey }) => s.role === 'faculty' || s.role === 'univ';
// ขอโอน/ย้าย แจ้งชำรุด (กับของในขอบเขตของตัวเอง)
export const canRequest = (s: { role: RoleKey }) => canManageAssets(s) || s.role === 'branch' || s.role === 'holder';
// บันทึกผลตรวจนับ (กับของในขอบเขตของตัวเอง)
export const canCheck = (s: { role: RoleKey }) => canRequest(s) || s.role === 'counter';
// ข้อมูลพื้นฐาน: หมวดและอายุการใช้งาน (คลิป: "admin ก็มีหน้าที่ทำหมวด")
export const canSetup = (s: { role: RoleKey }) => s.role === 'univ' || s.role === 'admin';
// อาคารและห้อง: พัสดุแก้ได้ทุกอาคาร · ผู้รับผิดชอบสาขาเพิ่มห้องและแก้ชื่อได้เฉพาะอาคารที่สาขาตัวเองดูแล (ผู้ใช้ตกลง 18 พ.ย. 2569)
export const placeEdit = (s: { role: RoleKey }): 'all' | 'own' | null => (canManageAssets(s) ? 'all' : s.role === 'branch' ? 'own' : null);
