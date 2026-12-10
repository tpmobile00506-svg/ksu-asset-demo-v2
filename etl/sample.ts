// ข้อมูลจำลองสำหรับเว็บออนไลน์ที่เปิดให้คนอื่นดู (ผู้ใช้สั่ง 10 ธ.ค. 2569): ไม่มีข้อมูลจริงของคณะเลย
// อาคาร 2 หลัง อาคารละ 1 ห้อง · ครุภัณฑ์ 10 ชิ้น (7 รายการ) · โครงการ 1 โครงการ · ผู้ถือครองเป็นชื่อสมมุติ
// npm run db:sample · ล้างข้อมูลทั้งหมดในฐานข้อมูล DATABASE_URL ก่อน แล้วใส่ข้อมูลจำลอง (ห้ามชี้ไปฐานข้อมูลที่มีข้อมูลจริง)
import 'dotenv/config';
import { createBase, resetData } from './base.ts';
import { all, disconnect, one, run, tx } from '../lib/db.ts';
import { addRoom, saveBuilding } from '../lib/places-admin.ts';
import { saveEntries, type EntryInput, type EntryLine } from '../lib/projects.ts';

const ACTOR = 'ระบบ (ข้อมูลจำลอง)';
const org = async (code: string) => (await one<{ id: number }>('SELECT id FROM org_units WHERE code = ?', code))!.id;
const line = (name: string, category: string, quantity: number, unitWord: string, unitPrice: number, branch: string, locationId: number, custodian: string): EntryLine => ({
  name, category, quantity: String(quantity), unitWord, unitPrice: String(unitPrice), branch, locationId, custodian, legacyCodes: [], kit: false, kitItems: '',
});

// กันรันใส่ฐานข้อมูลที่มีของจริงโดยไม่ตั้งใจ (ของจริงมีหลายพันชิ้น)
const existing = (await one<{ n: number }>('SELECT COUNT(*) AS n FROM assets'))?.n ?? 0;
if (existing > 50 && process.argv[2] !== '--force') {
  console.error(`ฐานข้อมูลนี้มีครุภัณฑ์ ${existing} ชิ้น ดูเหมือนข้อมูลจริง ไม่ล้างให้ (ถ้าแน่ใจ ใส่ --force)`);
  await disconnect();
  process.exit(1);
}

await tx(async () => {
  await resetData();
  await createBase();
}, { timeout: 120000 });

const b1 = await saveBuilding(ACTOR, null, { name: 'อาคารตัวอย่าง 1', number: '1', orgId: await org('CPE') });
const b2 = await saveBuilding(ACTOR, null, { name: 'อาคารตัวอย่าง 2', number: '2', orgId: await org('EE') });
const r1 = await addRoom(ACTOR, b1, '101', 'ห้องปฏิบัติการคอมพิวเตอร์');
const r2 = await addRoom(ACTOR, b2, '201', 'ห้องปฏิบัติการไฟฟ้า');

const base = { projectId: null, budget: '', branch: '', locationId: null, confirmOver: false } as const;
const batches: EntryInput[] = [
  {
    ...base, mode: 'new', name: 'โครงการจัดซื้อครุภัณฑ์ห้องปฏิบัติการคอมพิวเตอร์ (ตัวอย่าง)', budget: '120000',
    fiscalYear: '2569', fund: 'เงินงบประมาณแผ่นดิน', method: 'เฉพาะเจาะจง', contractNo: 'ตัวอย่าง 1/2569', receivedDate: '2026-03-16',
    lines: [
      line('เครื่องคอมพิวเตอร์ตั้งโต๊ะ', '02', 3, 'เครื่อง', 24500, 'CPE', r1, 'อาจารย์ตัวอย่าง 1'),
      line('เครื่องพิมพ์เลเซอร์ขาวดำ', '02', 1, 'เครื่อง', 8900, 'CPE', r1, 'อาจารย์ตัวอย่าง 1'),
      line('เครื่องฉายภาพโปรเจกเตอร์', '03', 1, 'เครื่อง', 32000, 'CPE', r1, 'อาจารย์ตัวอย่าง 1'),
    ],
  },
  {
    ...base, mode: 'none', name: '',
    fiscalYear: '2568', fund: 'เงินรายได้', method: 'เฉพาะเจาะจง', contractNo: '', receivedDate: '2025-07-01',
    lines: [
      line('โต๊ะปฏิบัติการไฟฟ้า', '06', 2, 'ตัว', 15000, 'EE', r2, 'อาจารย์ตัวอย่าง 2'),
      line('ออสซิลโลสโคปดิจิทัล', '04', 1, 'เครื่อง', 45000, 'EE', r2, 'อาจารย์ตัวอย่าง 2'),
      line('เครื่องจ่ายไฟกระแสตรง', '05', 1, 'เครื่อง', 12500, 'EE', r2, 'อาจารย์ตัวอย่าง 2'),
      line('ตู้เก็บเอกสารเหล็ก', '01', 1, 'ตู้', 4500, 'EE', r2, 'อาจารย์ตัวอย่าง 2'),
    ],
  },
];
for (const b of batches) {
  const r = await saveEntries(ACTOR, b);
  if (!r.ok) throw new Error('ใส่ข้อมูลจำลองไม่สำเร็จ: ' + r.problems.filter(p => p.level === 'error').map(p => p.message).join(' · '));
}
await run("INSERT INTO audit_log (at, actor, action, entity, detail) VALUES (?, 'ระบบ', 'สร้างข้อมูลจำลอง', 'etl', ?)", new Date().toISOString(), 'อาคาร 2 หลัง ห้อง 2 ห้อง ครุภัณฑ์ 10 ชิ้น');

const rows = await all<{ code: string; name: string; place: string | null }>(
  'SELECT a.asset_code AS code, a.name, l.path AS place FROM assets a LEFT JOIN locations l ON l.id = a.location_id ORDER BY a.id',
);
console.log(`ใส่ข้อมูลจำลองแล้ว: ครุภัณฑ์ ${rows.length} ชิ้น`);
for (const r of rows) console.log(' ', r.code, r.name, '·', r.place);
await disconnect();
