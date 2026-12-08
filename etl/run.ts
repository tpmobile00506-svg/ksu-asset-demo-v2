// นำเข้าไฟล์ "ครุภัณฑ์คงเหลือ" ของงานพัสดุ → ฐานข้อมูลตามแบบร่างของอาจารย์ (PostgreSQL ใน DATABASE_URL)
// รันซ้ำได้: ล้างข้อมูลเดิมทุกตารางแล้วสร้างใหม่ทุกครั้ง ใน transaction เดียว (ไฟล์ Excel ต้นฉบับไม่ถูกแก้)
// อ่านไฟล์ = etl/parse.ts · เขียนฐานข้อมูล = etl/write.ts (หน้านำเข้าในเว็บใช้ 2 ไฟล์นี้ร่วมกัน)
// npm run etl [-- ไฟล์.xlsx]
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { readWorkbook } from './read.ts';
import { codeFormat, sheetKind, type BranchCode } from './rules.ts';
import { createBase, resetData } from './base.ts';
import { parseSheets, type Piece } from './parse.ts';
import { writePieces } from './write.ts';
import { tidyFloorSuffix, UNKNOWN_BUILDING } from './places.ts';
import { disconnect, one, run, tx } from '../lib/db.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
// ไฟล์ Excel ของคณะไม่อยู่ใน git (มีข้อมูลจริง) · วางเองที่ data/source/
const SOURCE_DIR = path.join(ROOT, 'data', 'source');
const found = fs.existsSync(SOURCE_DIR) ? fs.readdirSync(SOURCE_DIR).find(f => f.endsWith('.xlsx')) : undefined;
const SOURCE = process.argv[2] ?? (found ? path.join(SOURCE_DIR, found) : '');
if (!SOURCE) {
  console.error('ไม่พบไฟล์ Excel: วางไฟล์ครุภัณฑ์คงเหลือ (.xlsx) ไว้ที่ data/source/ หรือสั่ง npm run etl -- ไฟล์.xlsx · ไม่มีไฟล์ใช้ npm run db:empty');
  process.exit(1);
}
const REPORT_YEAR = 2569;

// ---------- อ่านไฟล์ ----------
const started = Date.now();
const sheets = await readWorkbook(SOURCE);
const { pieces, finalPieces, groups, issues, count, sheetTotal, sheetRows, advisorRows, advisorSatang } = parseSheets(sheets, REPORT_YEAR);

// ---------- เขียนฐานข้อมูล ----------
const now = new Date().toISOString();
await tx(
  async () => {
await resetData();
await createBase(); // สาขา + หมวด + ประเภทงบ (ชุดเดียวกับเว็บเปล่า)
const W = await writePieces(finalPieces, groups.filter(g => g.members.length), issues, { now, logBy: 'นำเข้าจากไฟล์เดิม', freshBuild: true });
// ห้องที่ใส่ชั้นต่อท้ายไว้ แต่ไม่ซ้ำกับห้องอื่นในอาคาร → ตัดชั้นออก
await tidyFloorSuffix();
// หน่วยงานที่ดูแลอาคาร: เติมให้ก่อนจากสาขาที่มีของในอาคารมากสุด (เจ้าหน้าที่เปลี่ยนได้ในหน้าจัดการอาคาร/ห้อง)
await run(
  `UPDATE locations SET org_unit_id = (
    SELECT a.org_unit_id FROM assets a JOIN locations x ON x.id = a.location_id JOIN org_units o ON o.id = a.org_unit_id
    WHERE (x.id = locations.id OR x.parent_id = locations.id) AND o.code <> 'UNK'
    GROUP BY a.org_unit_id ORDER BY COUNT(*) DESC, a.org_unit_id LIMIT 1)
  WHERE level = 'building' AND name <> ?`,
  UNKNOWN_BUILDING,
);
await run("INSERT INTO audit_log (at, actor, action, entity, detail) VALUES (?, 'ระบบ', 'นำเข้าข้อมูลจากไฟล์', 'etl', ?)", now, path.basename(SOURCE));

// ---------- ตัวเลขสรุปสำหรับหน้า "แก้ปัญหาข้อมูล" ----------
const reg = finalPieces.filter(p => sheetKind(p.sheet) === 'register');
const branchRaws = new Map<string, { code: BranchCode | null; shared: BranchCode[]; rows: number }>();
const countOf = async (sql: string) => (await one<{ n: number }>(sql))!.n;
const sum = (l: Piece[]) => l.reduce((s, p) => s + p.cost, 0);
const formats = new Map<string, number>();
const rowKey = new Set<string>();
for (const p of reg) {
  const k = `${p.sheet}:${p.row}`;
  if (rowKey.has(k)) continue;
  rowKey.add(k);
  formats.set(codeFormat(p.rowCode), (formats.get(codeFormat(p.rowCode)) ?? 0) + 1);
}
for (const p of finalPieces) {
  const r = branchRaws.get(p.branchRaw) ?? { code: p.branch, shared: p.shared, rows: 0 };
  r.rows++;
  branchRaws.set(p.branchRaw, r);
}
const stats: Record<string, unknown> = {
  source: path.basename(SOURCE),
  builtAt: now,
  seconds: (Date.now() - started) / 1000,
  counts: Object.fromEntries(count),
  advisor: { rows: advisorRows, satang: advisorSatang },
  register: { rows: rowKey.size, pieces: reg.length, satang: sum(reg) },
  allPieces: { pieces: finalPieces.length, satang: sum(finalPieces) },
  costSources: Object.fromEntries(['row', 'lot', 'kit', 'zero', 'unknown'].map(k => [k, finalPieces.filter(p => p.costSource === k).length])),
  groups: Object.fromEntries(['lot', 'kit', 'project'].map(k => [k, { groups: groups.filter(g => g.kind === k && g.members.length).length, members: groups.filter(g => g.kind === k).reduce((s, g) => s + g.members.length, 0) }])),
  formats: Object.fromEntries(formats),
  years: {
    known: finalPieces.filter(p => p.year).length,
    confirmed: finalPieces.filter(p => p.year?.confirmed).length,
    total: finalPieces.length,
    byRule: Object.fromEntries([...new Set(finalPieces.map(p => p.year?.rule ?? 'ไม่ทราบ'))].map(r => [r, finalPieces.filter(p => (p.year?.rule ?? 'ไม่ทราบ') === r).length])),
  },
  branches: [...branchRaws].map(([raw, r]) => ({ raw, code: r.code, shared: r.shared, rows: r.rows })).sort((a, b) => b.rows - a.rows),
  locations: {
    variants: await countOf('SELECT COUNT(*) AS n FROM location_aliases'),
    room: await countOf("SELECT COUNT(*) AS n FROM location_aliases WHERE confidence = 'room'"),
    building: await countOf("SELECT COUNT(*) AS n FROM location_aliases WHERE confidence = 'building'"),
    none: await countOf("SELECT COUNT(*) AS n FROM location_aliases WHERE confidence = 'none'"),
    places: await countOf('SELECT COUNT(*) AS n FROM locations'),
  },
  notes: { custodians: W.custodians, docRefs: W.docRefs, histories: W.histories },
  statuses: Object.fromEntries(['active', 'damaged', 'missing', 'converted'].map(s => [s, finalPieces.filter(p => p.status === s).length])),
  issues: Object.fromEntries([...new Set(issues.map(i => i.kind))].map(k => [k, issues.filter(i => i.kind === k).length])),
  // เทียบยอด "รวม" ท้ายชีตในไฟล์ กับยอดในระบบ ทีละชีต (แยกสาเหตุที่ต่าง)
  reconcile: (() => {
    const byFinal = new Map<string, number>(),
      byOrigin = new Map<string, number>();
    for (const p of finalPieces) byFinal.set(p.sheet, (byFinal.get(p.sheet) ?? 0) + p.cost);
    for (const p of pieces) byOrigin.set(p.origin ?? p.sheet, (byOrigin.get(p.origin ?? p.sheet) ?? 0) + (p.originCost ?? p.cost));
    return [...new Set([...sheetTotal.keys(), ...sheetRows.keys()])].map(sheet => {
      const register = sheetKind(sheet) === 'register';
      // ล็อตที่หัวกลุ่มระบุจำนวนมากกว่ารายการที่มีจริง (ไฟล์ยังคิดเงินเต็มจำนวน)
      const shortLots = groups
        .filter(g => g.sheet === sheet && g.kind === 'lot' && g.qty && g.members.length && g.consumed < g.qty)
        .map(g => ({ name: g.name, row: g.row, qty: g.qty!, have: g.consumed, missing: (g.qty! - g.consumed) * (g.unit ?? 0) }));
      return {
        sheet,
        register,
        fileTotal: sheetTotal.get(sheet) ?? null,
        fileRows: sheetRows.get(sheet) ?? 0,
        // ทะเบียน: ชิ้นที่อยู่ในชีตนี้ตอนจบ · ชีตชำรุด/แปรสภาพ: ทุกชิ้นที่อ่านเจอในชีตนี้ (รวมที่ไปติดกับชิ้นในทะเบียน)
        system: (register ? byFinal : byOrigin).get(sheet) ?? 0,
        movedToRegister: register ? 0 : (byOrigin.get(sheet) ?? 0) - (byFinal.get(sheet) ?? 0),
        shortLots,
      };
    });
  })(),
};
for (const [k, v] of Object.entries(stats)) await run('INSERT INTO etl_stats (key, value) VALUES (?, ?)', k, JSON.stringify(v));

const baht = (s: number) => (s / 100).toLocaleString('th-TH', { minimumFractionDigits: 2 });
console.log(`นำเข้า ${path.basename(SOURCE)} → PostgreSQL ใน ${stats.seconds} วินาที`);
console.log(`ทะเบียนหลัก: ${rowKey.size} แถว → ${reg.length} ชิ้น · ${baht(sum(reg))} บาท`);
console.log(`แบบอาจารย์ (แถวมีลำดับ): ${advisorRows} แถว · ${baht(advisorSatang)} บาท`);
console.log(`ทั้งหมด (รวมชำรุด/แปรสภาพ): ${finalPieces.length} ชิ้น · ${baht(sum(finalPieces))} บาท`);
console.log('สถานะ:', JSON.stringify(stats.statuses), '· ที่มาราคา:', JSON.stringify(stats.costSources));
console.log('กลุ่ม:', JSON.stringify(stats.groups));
console.log('ปีจากหมายเลข:', `${(stats.years as any).known}/${(stats.years as any).total}`, '· สถานที่:', JSON.stringify(stats.locations));
console.log('ต้องให้คนตรวจ:', issues.length, JSON.stringify(stats.issues));
console.log('ตัวนับ:', JSON.stringify(stats.counts));
console.log('บันทึกการดำเนินการ:', W.logCount, 'รายการ');
  },
  { timeout: 10 * 60_000 },
);
await disconnect();
