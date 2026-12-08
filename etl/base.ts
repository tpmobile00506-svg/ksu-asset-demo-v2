// ข้อมูลตั้งต้นของระบบ (ไม่ใช่ครุภัณฑ์): มหาวิทยาลัย > คณะ > สาขา · หมวด · ประเภทงบ
// ใช้ทั้งตอนสร้างจากไฟล์ (etl/run.ts) และตอนสร้างเว็บเปล่า (etl/empty.ts) · ตารางสร้างจาก prisma/migrations (npm run db:deploy)
import { all, insert, run } from '../lib/db';
import { BRANCHES, CATEGORIES, FUNDS } from './rules.ts';

// ล้างข้อมูลทุกตาราง (ยกเว้นตารางประวัติ migration ของ Prisma) และเริ่มเลข id ใหม่จาก 1
export async function resetData() {
  const tables = await all<{ t: string }>(
    "SELECT tablename AS t FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename",
  );
  if (tables.length) await run(`TRUNCATE ${tables.map(r => `"${r.t}"`).join(', ')} RESTART IDENTITY CASCADE`);
}

export async function createBase() {
  // หน่วยงาน
  const ksu = await insert("INSERT INTO org_units (parent_id, level, code, name, abbr) VALUES (NULL, 'university', 'KSU', 'มหาวิทยาลัยกาฬสินธุ์', 'มกส.')");
  const eng = await insert("INSERT INTO org_units (parent_id, level, code, name, abbr) VALUES (?, 'faculty', 'ENG', 'คณะวิศวกรรมศาสตร์และเทคโนโลยีอุตสาหกรรม', 'ควอ.')", ksu);
  const orgIns = (code: string, name: string, abbr: string) =>
    run("INSERT INTO org_units (parent_id, level, code, name, abbr) VALUES (?, 'branch', ?, ?, ?)", eng, code, name, abbr);
  for (const b of BRANCHES) await orgIns(b.code, b.name, b.abbr);
  await orgIns('UNK', 'ไม่ทราบสาขา (รอตรวจ)', '?');
  // หมวด
  const catIns = (code: string, name: string, short: string, life: number) =>
    run('INSERT INTO categories (code, name, short, life_years) VALUES (?, ?, ?, ?)', code, name, short, life);
  for (const c of CATEGORIES) await catIns(c.code, c.name, c.short, c.life);
  await catIns('00', 'ยังไม่ระบุหมวด', 'ไม่ระบุ', 5);
  // ประเภทงบที่ยืนยันแล้ว (กลุ่มที่ยังไม่ทราบ write.ts สร้างเมื่อเจอ)
  const fundIns = (code: string, name: string, confirmed: number) =>
    run('INSERT INTO fund_sources (code, name, confirmed) VALUES (?, ?, ?)', code, name, confirmed);
  await fundIns('?', 'ไม่ระบุ (หมายเลขไม่บอกประเภทงบ)', 0);
  for (const [code, f] of Object.entries(FUNDS)) await fundIns(code, f.name, 1);
}
