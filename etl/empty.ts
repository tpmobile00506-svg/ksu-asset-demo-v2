// สร้างเว็บเปล่า (ผู้ใช้สั่ง 17 พ.ย. 2569): ไม่มีครุภัณฑ์ อาคาร ห้อง โครงการ ประวัติ ตรวจนับ ชำรุด/จำหน่าย
// เหลือแค่ข้อมูลตั้งต้น: สาขา 8 หน่วย (+ "ไม่ทราบสาขา") · หมวด 12 หมวด · ประเภทงบ
// อาคาร/ห้อง: เจ้าหน้าที่เพิ่มเองในหน้า "อาคารและห้อง" หรือได้มาตอนนำเข้าไฟล์ของงานพัสดุ
// npm run db:empty · ล้างข้อมูลในฐานข้อมูล DATABASE_URL ทั้งหมด · อยากได้ข้อมูลจากไฟล์กลับมา: npm run etl
import 'dotenv/config';
import { createBase, resetData } from './base.ts';
import { disconnect, one, run, tx } from '../lib/db.ts';

await tx(async () => {
  await resetData();
  await createBase();
  await run("INSERT INTO audit_log (at, actor, action, entity, detail) VALUES (?, 'ระบบ', 'สร้างเว็บเปล่า', 'etl', ?)", new Date().toISOString(), 'ไม่มีครุภัณฑ์');
});
const count = async (sql: string) => (await one<{ n: number }>(sql))!.n;
console.log('สร้างเว็บเปล่าแล้ว (ฐานข้อมูลใน DATABASE_URL)');
console.log(
  `ครุภัณฑ์ ${await count('SELECT COUNT(*) AS n FROM assets')} · อาคาร/ห้อง ${await count('SELECT COUNT(*) AS n FROM locations')} · โครงการ ${await count('SELECT COUNT(*) AS n FROM projects')}`,
  `· สาขา ${await count("SELECT COUNT(*) AS n FROM org_units WHERE level = 'branch' AND code <> 'UNK'")} · หมวด ${await count("SELECT COUNT(*) AS n FROM categories WHERE code <> '00'")} · ประเภทงบ ${await count('SELECT COUNT(*) AS n FROM fund_sources')}`,
);
await disconnect();
