// ตรวจไฟล์แบบงานพัสดุก่อนนำเข้า (ฟังก์ชันล้วน ไม่แตะฐานข้อมูล) · แผนรวม 15 พ.ย. 2569 ตัวเลือก ก. ทุกข้อ
// - รายแถว: หมายเลขอยู่ผิดช่อง · จำนวนกับราคาสลับ · จำนวน/ราคาผิดรูปแบบ → ห้ามนำเข้า (แก้ใน Excel)
//           แถวเดียว ≥ 100 ชิ้น · จำนวน × ราคา ≠ ยอดเงิน · สาขาหลายสาขา/ไม่รู้จัก → ต้องยืนยัน
// - ทั้งไฟล์: ของใหม่ที่หน้าตาเหมือนของเดิมที่หายจากไฟล์ · ของใหม่เยอะผิดปกติ → ต้องยืนยัน
// - โครงการ: ของใหม่ใต้โครงการ/ชุดเดิม ผูกเข้ากลุ่มเดิมในระบบ · ของใหม่ท้ายชีตบอกว่านับเข้าโครงการไหน
import { rowKey, strictCode, type Group, type Piece, type RowInfo } from '../etl/parse';
import { BRANCHES, splitEvenly, type BranchCode } from '../etl/rules';
import type { Existing, Match } from './staff-match';

export const BIG_ROW = 100; // แถวเดียวได้ตั้งแต่ 100 ชิ้น ต้องยืนยัน
export const MANY_PIECES = 100; // ของใหม่ทั้งไฟล์เกิน 100 ชิ้น
export const MANY_SHARE = 0.05; // หรือเกิน 5% ของไฟล์
const COL = ['ลำดับ', 'หมายเลขครุภัณฑ์', 'รายการ', 'จำนวน', 'ราคาต่อหน่วย', 'จำนวนเงิน', 'หมายเหตุ', 'สาขา'];
const LETTER = 'ABCDEFGH';
const baht = (n: number) => n.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export type BlockKind = 'swap' | 'qty-swap' | 'qty-format' | 'price-format';
export type Block = { key: string; sheet: string; row: number; kind: BlockKind; title: string; why: string; cells: string[]; hi: number[]; pieces: number };
export type ConfirmKind = 'same' | 'price' | 'branch' | 'big-row' | 'many';
export type Confirm = {
  key: string;
  sheet: string | null;
  row: number | null;
  kind: ConfirmKind;
  title: string;
  why: string;
  choices: [string, string][];
  alt?: Record<string, number>; // ยอดเงินรวมของแถว (สตางค์) ตามตัวเลือก
};

// จัดกลุ่มชิ้นตามแถวในไฟล์
export function byRow(pieces: Piece[]) {
  const m = new Map<string, Piece[]>();
  for (const p of pieces) {
    const k = rowKey(p.sheet, p.row);
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(p);
  }
  return m;
}
const blankish = (s: string) => !s || /^[-–—]$/.test(s.trim());
const tooPrecise = (x: number) => Math.abs(x * 100 - Math.round(x * 100)) > 1e-6;

// ---------- รายแถว ----------
export function rowChecks(fresh: Piece[], info: Map<string, RowInfo>): { blocks: Block[]; confirms: Confirm[] } {
  const blocks: Block[] = [];
  const confirms: Confirm[] = [];
  for (const [k, ps] of byRow(fresh)) {
    const r = info.get(k);
    if (!r) continue; // ชิ้นจากหัวกลุ่ม (ไม่มีแถวครุภัณฑ์ของตัวเอง)
    const c = r.cells;
    const block = (kind: BlockKind, title: string, why: string, hi: number[]) =>
      blocks.push({ key: k, sheet: r.sheet, row: r.row, kind, title, why, cells: c, hi, pieces: ps.length });
    // หมายเลขอยู่ผิดช่อง: ช่องอื่นเป็นหมายเลขทั้งช่อง แต่ช่องหมายเลขไม่ใช่
    const moved = [2, 6, 7, 3, 4, 5].find(i => strictCode(c[i]));
    if (!strictCode(c[1]) && moved !== undefined) {
      block(
        'swap',
        `หมายเลขกับ${COL[moved]}น่าจะสลับกัน`,
        `ช่อง${COL[moved]} (${LETTER[moved]}) เป็นหมายเลขครุภัณฑ์ แต่ช่องหมายเลข (B) ${c[1] ? `เป็น "${c[1]}"` : 'ว่าง'} · ถ้านำเข้าตามนี้จะได้ครุภัณฑ์ที่ไม่มีหมายเลข`,
        [1, moved],
      );
      continue;
    }
    if (r.qty !== null && r.qty >= BIG_ROW && r.unit !== null && r.unit > 0 && r.unit < r.qty) {
      block('qty-swap', 'จำนวนกับราคาต่อหน่วยน่าจะสลับกัน', `จำนวน ${r.qty.toLocaleString('th-TH')} แต่ราคาต่อหน่วยแค่ ${baht(r.unit)} บาท · ถ้านำเข้าตามนี้ แถวเดียวจะได้ ${ps.length.toLocaleString('th-TH')} ชิ้น`, [3, 4]);
      continue;
    }
    if (r.qty !== null && (r.qty <= 0 || !Number.isInteger(r.qty))) {
      block('qty-format', 'จำนวนต้องเป็นจำนวนเต็มตั้งแต่ 1', `ช่องจำนวนเป็น ${r.qty}`, [3]);
      continue;
    }
    const bad = ([[4, r.unit, r.rawUnit], [5, r.total, r.rawTotal]] as const).find(([, x, raw]) => (x === null && !blankish(raw)) || (x !== null && (x < 0 || tooPrecise(x))));
    if (bad) {
      const [i, x, raw] = bad;
      block('price-format', `ช่อง${COL[i]}ไม่ถูกต้อง`, x === null ? `ไม่ใช่ตัวเลข: "${raw}"` : x < 0 ? 'ราคาติดลบ' : `ทศนิยมเกิน 2 ตำแหน่ง (${raw})`, [i]);
      continue;
    }
    // ---------- ต้องยืนยัน ----------
    if (ps.length >= BIG_ROW)
      confirms.push({ key: 'big-row:' + k, sheet: r.sheet, row: r.row, kind: 'big-row', title: `แถวเดียวได้ ${ps.length.toLocaleString('th-TH')} ชิ้น`, why: `${c[2] || c[1]} · จำนวน ${c[3]} · ราคาต่อหน่วย ${c[4]}`, choices: [['ok', 'จำนวนนี้ถูกต้อง']] });
    if (r.qty !== null && r.unit !== null && r.total !== null && Math.abs(Math.round(r.qty * r.unit * 100) - Math.round(r.total * 100)) > 1) {
      const e = Math.round(r.qty * r.unit * 100);
      const f = Math.round(r.total * 100);
      confirms.push({
        key: 'price:' + k,
        sheet: r.sheet,
        row: r.row,
        kind: 'price',
        title: 'จำนวน × ราคาต่อหน่วย ไม่เท่าจำนวนเงิน',
        why: `${c[2] || c[1]} · จำนวน ${c[3]} × ราคาต่อหน่วย ${baht(r.unit)} = ${baht(e / 100)} แต่ช่องจำนวนเงิน ${baht(r.total)}`,
        choices: [
          ['f', `ใช้จำนวนเงิน ${baht(r.total)}`],
          ['e', `ใช้ราคาต่อหน่วย × จำนวน = ${baht(e / 100)}`],
        ],
        alt: { f, e },
      });
    }
    const p0 = ps[0];
    if (!p0.branch || p0.shared.length)
      confirms.push({
        key: 'branch:' + k,
        sheet: r.sheet,
        row: r.row,
        kind: 'branch',
        title: p0.shared.length ? `ระบุไว้หลายสาขา: "${p0.branchRaw}"` : p0.branchRaw ? `ไม่รู้จักสาขา "${p0.branchRaw}"` : 'ไม่ได้ระบุสาขา',
        why: `${c[2] || c[1]} · เลือกสาขาเจ้าของ 1 สาขา`,
        choices: BRANCHES.map(b => [b.code, `${b.abbr} · ${b.name}`] as [string, string]),
      });
  }
  return { blocks, confirms };
}

// ---------- ทั้งไฟล์: ของใหม่ที่หน้าตาเหมือนของเดิมที่หายจากไฟล์ ----------
export function sameCandidates(rows: Map<string, Piece[]>, matches: Match[], existing: Existing[]): Map<string, Existing[]> {
  const matched = new Set(matches.filter(m => m.asset).map(m => m.asset!.id));
  const sheets = new Set(matches.map(m => m.piece.sheet));
  const missing = existing.filter(a => !matched.has(a.id) && sheets.has(a.sheet) && a.status !== 'cancelled');
  const out = new Map<string, Existing[]>();
  for (const [k, ps] of rows) {
    const p = ps[0];
    const text = `${p.name} ${p.locationRaw} ${p.branchRaw}`;
    const hits = missing.filter(
      a =>
        a.sheet === p.sheet &&
        a.cost === p.cost &&
        (a.name === p.name || (!!a.locationRaw && a.locationRaw === p.locationRaw) || [...a.exact, ...a.loose].some(code => !!code && text.includes(code))),
    );
    if (hits.length) out.set(k, hits);
  }
  return out;
}
export const sameConfirm = (k: string, p: Piece, hits: Existing[]): Confirm => ({
  key: 'same:' + k,
  sheet: p.sheet,
  row: p.row,
  kind: 'same',
  title: `อาจเป็นชิ้นเดิม: "${p.name}" ${baht(p.cost / 100)} บาท`,
  why: `หน้าตาเหมือน ${hits
    .slice(0, 3)
    .map(a => `${a.assetCode} "${a.name}"${a.locationRaw ? ` ${a.locationRaw}` : ''}`)
    .join(', ')}${hits.length > 3 ? ` และอีก ${hits.length - 3} ชิ้น` : ''} ซึ่งไม่เจอในไฟล์นี้ · อาจเป็นชิ้นเดิมที่หมายเลขหรือชื่อถูกแก้`,
  choices: [
    ['same', 'เป็นชิ้นเดิม · ไม่นำเข้า'],
    ['new', 'เป็นของใหม่ · นำเข้า'],
  ],
});
export const manyConfirm = (n: number, filePieces: number): Confirm | null =>
  n > MANY_PIECES || (filePieces > 0 && n > filePieces * MANY_SHARE)
    ? {
        key: 'many',
        sheet: null,
        row: null,
        kind: 'many',
        title: `ของใหม่ ${n.toLocaleString('th-TH')} ชิ้น เยอะผิดปกติ`,
        why: `เกิน ${MANY_PIECES} ชิ้น หรือเกิน ${MANY_SHARE * 100}% ของไฟล์ (${filePieces.toLocaleString('th-TH')} ชิ้น) · ตรวจว่าไม่ได้อัปโหลดผิดไฟล์ หรือหมายเลขไม่ได้เปลี่ยนรูปแบบทั้งไฟล์`,
        choices: [['ok', 'ตรวจแล้ว นำเข้าได้']],
      }
    : null;

// ---------- ใช้คำตอบของเจ้าหน้าที่ ----------
// คืนชิ้นที่จะนำเข้า + รายการเรื่องที่ยังไม่ได้ตอบ
export function applyDecisions(fresh: Piece[], confirms: Confirm[], decisions: Record<string, string>) {
  const missing = confirms.filter(c => !c.choices.some(([v]) => v === decisions[c.key]));
  const rows = byRow(fresh);
  const drop = new Set<string>();
  for (const c of confirms) {
    const d = decisions[c.key];
    const k = c.sheet !== null && c.row !== null ? rowKey(c.sheet, c.row) : '';
    const ps = rows.get(k) ?? [];
    if (c.kind === 'same' && d === 'same') drop.add(k);
    if (c.kind === 'price' && d && c.alt?.[d] !== undefined) {
      const costs = splitEvenly(c.alt[d], ps.length);
      ps.forEach((p, i) => (p.cost = costs[i]));
      if (ps[0] && ps[0].acq.row === c.row && ps[0].acq.sheet === c.sheet) ps[0].acq.total = c.alt[d];
    }
    if (c.kind === 'branch' && d && BRANCHES.some(b => b.code === d))
      for (const p of ps) {
        p.branch = d as BranchCode;
        p.shared = [];
      }
  }
  return { pieces: fresh.filter(p => !drop.has(rowKey(p.sheet, p.row))), missing };
}

// ---------- โครงการ/ชุด ----------
export type ExistingGroup = { id: number; kind: string; name: string; sheet: string; maxRow: number };
const gkey = (kind: string, name: string, sheet: string) => `${kind}|${name}|${sheet}`;
// ของใหม่ที่อยู่ใต้หัวโครงการ/ชุดเดิม → กลุ่มเดิมในระบบ (ชนิด + ชื่อหัว + ชีตเดียวกัน)
export function groupLinks(fresh: Piece[], existing: ExistingGroup[]): Map<Group, ExistingGroup> {
  const byKey = new Map<string, ExistingGroup>();
  for (const g of existing) if (!byKey.has(gkey(g.kind, g.name, g.sheet))) byKey.set(gkey(g.kind, g.name, g.sheet), g);
  const out = new Map<Group, ExistingGroup>();
  for (const p of fresh) if (p.group && !out.has(p.group)) {
    const hit = byKey.get(gkey(p.group.kind, p.group.name, p.group.sheet));
    if (hit) out.set(p.group, hit);
  }
  return out;
}
// ของใหม่ท้ายชีตที่ถูกนับเข้าโครงการสุดท้ายของชีต (ไฟล์ไม่มีจุดบอกว่าโครงการจบ)
export function atSheetTail(p: Piece, groups: Group[], link: ExistingGroup | undefined) {
  if (!p.group || p.group.kind !== 'project' || !link) return false;
  const last = groups.filter(g => g.sheet === p.group!.sheet && g.kind === 'project').sort((a, b) => b.row - a.row)[0];
  return last === p.group && p.row > link.maxRow;
}
