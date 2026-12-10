// จัดการสาขาและหมวดครุภัณฑ์ (หน้าตั้งค่า · ผู้ใช้ขอ 10 ธ.ค. 2569 ให้แอดมินเพิ่ม/แก้ได้ทั้งสาขาและหมวด)
// ทุกคำสั่งทำใน transaction เดียวและเขียนประวัติ (audit_log) ทุกครั้ง
// กติกา:
// - รหัสสาขา (อังกฤษ เช่น CPE) และรหัสหมวด (เลข 2 หลัก เช่น 01) ตั้งตอนเพิ่ม แก้ภายหลังไม่ได้
//   เพราะรหัสหมวดอยู่ในหมายเลขครุภัณฑ์ที่ออกไปแล้ว (ENG-หมวด-ปีงบ-ลำดับ) และรหัสสาขาใช้ในลิงก์ตัวกรอง
// - ลบได้เฉพาะสาขา/หมวดที่ยังไม่มีอะไรใช้อยู่ (ไม่มีครุภัณฑ์ อาคาร หรือคำขอโอนอ้างถึง) จึงไม่มีข้อมูลหาย
// - แถวของระบบแก้/ลบไม่ได้: สาขา UNK "ไม่ทราบสาขา (รอตรวจ)" · หมวด 00 "ยังไม่ระบุหมวด" แก้ได้แค่อายุการใช้งาน
import { all, insert, one, run, tx } from './db';

const now = () => new Date().toISOString();
const need = (ok: unknown, message: string) => {
  if (!ok) throw new Error(message);
};
const clean = (v: string, max: number) => v.replace(/\s+/g, ' ').trim().slice(0, max);
async function audit(actor: string, action: string, entity: 'org_unit' | 'category', id: number, detail: unknown) {
  await run('INSERT INTO audit_log (at, actor, action, entity, entity_id, detail) VALUES (?, ?, ?, ?, ?, ?)', now(), actor, action, entity, id, JSON.stringify(detail));
}

export const SYSTEM_BRANCH = 'UNK';
export const SYSTEM_CATEGORY = '00';

// ---------- สาขา / หน่วยงาน ----------
type Branch = { id: number; code: string; abbr: string; name: string; level: string };
export type BranchRow = Branch & { pieces: number; buildings: number; moves: number };

export const listBranches = () =>
  all<BranchRow>(
    `SELECT o.id, o.code, o.abbr, o.name, o.level,
       (SELECT COUNT(*) FROM assets a WHERE a.org_unit_id = o.id)::int pieces,
       (SELECT COUNT(*) FROM locations l WHERE l.org_unit_id = o.id)::int buildings,
       (SELECT COUNT(*) FROM movements m WHERE m.from_org_unit_id = o.id OR m.to_org_unit_id = o.id)::int moves
     FROM org_units o WHERE o.level = 'branch' ORDER BY (o.code = 'UNK'), o.id`,
  );

async function checkBranchText(abbr: string, name: string, selfId: number | null) {
  need(abbr, 'กรอกตัวย่อสาขา เช่น วค');
  need(name.length >= 3, 'กรอกชื่อเต็มของสาขา/หน่วยงาน');
  const dupAbbr = await one<{ name: string }>("SELECT name FROM org_units WHERE level = 'branch' AND abbr = ? AND id <> ?", abbr, selfId ?? -1);
  need(!dupAbbr, `ตัวย่อ "${abbr}" ซ้ำกับ ${dupAbbr?.name}`);
  const dupName = await one("SELECT 1 FROM org_units WHERE level = 'branch' AND name = ? AND id <> ?", name, selfId ?? -1);
  need(!dupName, `มีสาขาชื่อ "${name}" อยู่แล้ว`);
}

export async function addBranch(actor: string, input: { code: string; abbr: string; name: string }) {
  return tx(async () => {
    const code = input.code.trim().toUpperCase();
    const abbr = clean(input.abbr, 12);
    const name = clean(input.name, 120);
    need(/^[A-Z][A-Z0-9]{1,7}$/.test(code), 'รหัสสาขาใช้ตัวอังกฤษพิมพ์ใหญ่/ตัวเลข 2–8 ตัว ขึ้นต้นด้วยตัวอักษร เช่น CHE');
    need(!(await one('SELECT 1 FROM org_units WHERE code = ?', code)), `รหัส ${code} มีอยู่แล้ว`);
    await checkBranchText(abbr, name, null);
    const faculty = await one<{ id: number }>("SELECT id FROM org_units WHERE level = 'faculty' ORDER BY id LIMIT 1");
    need(faculty, 'ไม่พบคณะในระบบ');
    const id = await insert("INSERT INTO org_units (parent_id, level, code, abbr, name) VALUES (?, 'branch', ?, ?, ?)", faculty!.id, code, abbr, name);
    await audit(actor, 'เพิ่มสาขา', 'org_unit', id, { code, abbr, name });
    return { id, abbr };
  });
}

export async function editBranch(actor: string, id: number, input: { abbr: string; name: string }) {
  return tx(async () => {
    const b = await one<Branch>("SELECT * FROM org_units WHERE id = ? AND level = 'branch'", id);
    need(b, 'ไม่พบสาขา');
    need(b!.code !== SYSTEM_BRANCH, '"ไม่ทราบสาขา" เป็นแถวของระบบ แก้ไม่ได้');
    const abbr = clean(input.abbr, 12);
    const name = clean(input.name, 120);
    if (abbr === b!.abbr && name === b!.name) return { changed: false, abbr };
    await checkBranchText(abbr, name, id);
    await run('UPDATE org_units SET abbr = ?, name = ? WHERE id = ?', abbr, name, id);
    await audit(actor, 'แก้สาขา', 'org_unit', id, { from: { abbr: b!.abbr, name: b!.name }, to: { abbr, name } });
    return { changed: true, abbr };
  });
}

export async function deleteBranch(actor: string, id: number) {
  return tx(async () => {
    const b = (await listBranches()).find(x => x.id === id);
    need(b, 'ไม่พบสาขา');
    need(b!.code !== SYSTEM_BRANCH, '"ไม่ทราบสาขา" เป็นแถวของระบบ ลบไม่ได้');
    need(!b!.pieces, `ลบไม่ได้: มีครุภัณฑ์ของ ${b!.abbr} อยู่ ${b!.pieces.toLocaleString('th-TH')} ชิ้น ให้ย้ายไปสาขาอื่นก่อน`);
    need(!b!.buildings, `ลบไม่ได้: ${b!.abbr} ยังเป็นผู้ดูแลอาคาร ${b!.buildings} อาคาร (เปลี่ยนที่หน้าจัดการอาคารและห้อง)`);
    need(!b!.moves, `ลบไม่ได้: มีประวัติคำขอโอนที่อ้างถึง ${b!.abbr}`);
    await run('DELETE FROM org_units WHERE id = ?', id);
    await audit(actor, 'ลบสาขา', 'org_unit', id, { code: b!.code, abbr: b!.abbr, name: b!.name });
    return { abbr: b!.abbr };
  });
}

// ---------- หมวดครุภัณฑ์ ----------
type Category = { id: number; code: string; short: string; name: string; life_years: number };
export type CategoryRow = Category & { pieces: number };

export const listCategories = () =>
  all<CategoryRow>('SELECT c.*, (SELECT COUNT(*) FROM assets a WHERE a.category_id = c.id)::int pieces FROM categories c ORDER BY c.code');

// รหัสถัดไปที่ยังว่าง (เติมให้ในช่องตอนเพิ่มหมวด แก้เองได้)
export async function nextCategoryCode() {
  const used = new Set((await all<{ code: string }>('SELECT code FROM categories')).map(r => r.code));
  for (let i = 1; i < 100; i++) {
    const c = String(i).padStart(2, '0');
    if (!used.has(c)) return c;
  }
  return '';
}

const life = (v: number) => {
  need(Number.isInteger(v) && v >= 1 && v <= 50, 'อายุการใช้งานต้องเป็นจำนวนเต็ม 1–50 ปี');
  return v;
};
async function checkCategoryText(short: string, name: string, selfId: number | null) {
  need(short, 'กรอกชื่อย่อหมวด เช่น คอมพิวเตอร์');
  need(name.length >= 3, 'กรอกชื่อเต็มของหมวด เช่น ครุภัณฑ์คอมพิวเตอร์');
  need(!(await one('SELECT 1 FROM categories WHERE short = ? AND id <> ?', short, selfId ?? -1)), `ชื่อย่อ "${short}" ซ้ำกับหมวดอื่น`);
  need(!(await one('SELECT 1 FROM categories WHERE name = ? AND id <> ?', name, selfId ?? -1)), `มีหมวด "${name}" อยู่แล้ว`);
}

export async function addCategory(actor: string, input: { code: string; short: string; name: string; life: number }) {
  return tx(async () => {
    const code = input.code.trim();
    const short = clean(input.short, 30);
    const name = clean(input.name, 120);
    need(/^\d{2}$/.test(code) && code !== SYSTEM_CATEGORY, 'รหัสหมวดเป็นเลข 2 หลัก 01–99 (ใช้ในหมายเลขครุภัณฑ์ ENG-หมวด-ปีงบ-ลำดับ)');
    need(!(await one('SELECT 1 FROM categories WHERE code = ?', code)), `รหัสหมวด ${code} มีอยู่แล้ว`);
    await checkCategoryText(short, name, null);
    const years = life(input.life);
    const id = await insert('INSERT INTO categories (code, short, name, life_years) VALUES (?, ?, ?, ?)', code, short, name, years);
    await audit(actor, 'เพิ่มหมวด', 'category', id, { code, short, name, life_years: years });
    return { id, name };
  });
}

export async function editCategory(actor: string, id: number, input: { short: string; name: string; life: number }) {
  return tx(async () => {
    const c = await one<Category>('SELECT * FROM categories WHERE id = ?', id);
    need(c, 'ไม่พบหมวด');
    const years = life(input.life);
    // หมวด 00 ของระบบ: แก้ได้แค่อายุการใช้งาน
    const short = c!.code === SYSTEM_CATEGORY ? c!.short : clean(input.short, 30);
    const name = c!.code === SYSTEM_CATEGORY ? c!.name : clean(input.name, 120);
    if (short === c!.short && name === c!.name && years === c!.life_years) return { changed: false, name };
    await checkCategoryText(short, name, id);
    await run('UPDATE categories SET short = ?, name = ?, life_years = ? WHERE id = ?', short, name, years, id);
    await audit(actor, 'แก้หมวด', 'category', id, { from: { short: c!.short, name: c!.name, life_years: c!.life_years }, to: { short, name, life_years: years } });
    return { changed: true, name };
  });
}

export async function deleteCategory(actor: string, id: number) {
  return tx(async () => {
    const c = (await listCategories()).find(x => x.id === id);
    need(c, 'ไม่พบหมวด');
    need(c!.code !== SYSTEM_CATEGORY, '"ยังไม่ระบุหมวด" เป็นแถวของระบบ ลบไม่ได้');
    need(!c!.pieces, `ลบไม่ได้: มีครุภัณฑ์ในหมวด ${c!.short} อยู่ ${c!.pieces.toLocaleString('th-TH')} ชิ้น`);
    await run('DELETE FROM categories WHERE id = ?', id);
    await audit(actor, 'ลบหมวด', 'category', id, { code: c!.code, short: c!.short, name: c!.name });
    return { name: c!.name };
  });
}
