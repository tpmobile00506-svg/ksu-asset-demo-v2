// อ่านไฟล์ "ครุภัณฑ์คงเหลือ" ของงานพัสดุ → ชิ้นครุภัณฑ์ กลุ่ม และปัญหาที่ต้องให้คนตรวจ (ยังไม่เขียนฐานข้อมูล)
// ใช้ร่วมกัน 2 ที่: สคริปต์สร้างเดโม (etl/run.ts) และหน้านำเข้าไฟล์แบบของเจ้าหน้าที่ (lib/staff-import.ts)
// โค้ดย้ายมาจาก etl/run.ts ทั้งก้อน (15 พ.ย. 2569) กติกาการอ่านเหมือนเดิมทุกข้อ
import type { Cell, RawSheet } from './read';
import {
  CATEGORIES,
  categoryFromName,
  categoryOfSheet,
  classSegment,
  codeFamily,
  codeFormat,
  expandRange,
  fundFromCode,
  normalizeBranch,
  sheetKind,
  sheetYear,
  splitEvenly,
  toSatang,
  yearFromCode,
  type BranchCode,
  type CodeFormat,
  type YearFromCode,
} from './rules';

const UNIT_WORDS = /^(ตัว|เครื่อง|ตู้|จอ|คัน|ชุด|อัน|ชิ้น|โต๊ะ|เตียง|ลำ|หลัง|แผ่น|ใบ|กล่อง|ตัว\s*)$/;

// ---------- ข้อมูลระหว่างอ่าน ----------
export type Legacy = { code: string; format: CodeFormat; exact: boolean };
export type Piece = {
  name: string;
  category: string;
  branch: BranchCode | null;
  shared: BranchCode[];
  branchRaw: string;
  locationRaw: string;
  notes: string[];
  unitWord: string | null;
  status: 'active' | 'damaged' | 'missing' | 'pending_disposal' | 'disposed' | 'converted';
  cost: number;
  costSource: 'row' | 'lot' | 'kit' | 'zero' | 'unknown';
  legacy: Legacy[];
  rowCode: string;
  year: YearFromCode | null;
  fund: string | null;
  pieceNo: number;
  pieceCount: number;
  sheet: string;
  row: number;
  origin?: string; // ชีตที่อ่านเจอชิ้นนี้ (ไม่เปลี่ยนแม้ย้ายไปอยู่กับทะเบียน)
  originCost?: number; // ราคาตามแถวในชีตต้นทาง ก่อนย้ายเข้าล็อต (ใช้เทียบยอดชีตต้นทาง)
  acq: Acq;
  group: Group | null;
  // หัวโครงการที่ชิ้นนี้อยู่ใต้ (ชีตทะเบียน) แม้อยู่ในล็อต/ชุด · group เก็บได้แค่กลุ่มเดียว ของในล็อตเลยเคยหลุดจากโครงการ
  project: Group | null;
  disposal: { stage: 'reported' | 'committee' | 'disposed'; method: string | null; year: number | null; reason: string } | null;
  numbered: boolean;
};
export type Acq = { sheet: string; row: number; total: number; year: YearFromCode | null; fund: string | null };
export type Group = {
  kind: 'lot' | 'kit' | 'project';
  name: string;
  total: number | null;
  qty: number | null;
  unit: number | null;
  sheet: string;
  row: number;
  members: Piece[];
  consumed: number;
  open: boolean;
  acq: Acq;
  branchRaw: string;
  locationRaw: string;
  headerTotal?: number | null;
};
export type Issue = { sheet: string; row: number; kind: string; message: string; piece?: Piece };
// เจ้าหน้าที่บอกเองว่าแถวนี้คืออะไร (หน้านำเข้า) · ใช้เมื่อระบบอ่านผิดประเภท
export type RowOverride = 'item' | 'heading' | 'cont' | 'skip';
export type ParseOptions = { overrides?: Record<string, RowOverride> };
// ส่วนของไฟล์ที่ระบบไม่ได้อ่านเป็นครุภัณฑ์ (แจ้งเจ้าหน้าที่ ไม่ข้ามเงียบ)
export type NotRead = { sheet: string; row: number | null; kind: 'above-header' | 'right-side' | 'no-header'; text: string };
// ค่าดิบของแถวครุภัณฑ์ เรียงตามคอลัมน์มาตรฐาน A–H (ใช้ตรวจรายแถวตอนนำเข้า)
export type RowInfo = { sheet: string; row: number; cells: string[]; qty: number | null; unit: number | null; total: number | null; rawUnit: string; rawTotal: string; pieces: number };
export const rowKey = (sheet: string, row: number) => `${sheet}:${row}`;

const str = (c: Cell) => (c === null || c === undefined ? '' : String(c).replace(/\s+/g, ' ').trim());
const num = (c: Cell): number | null => {
  if (typeof c === 'number') return c;
  if (typeof c === 'string' && /^[\d,]+(\.\d+)?$/.test(c.trim())) return Number(c.replace(/,/g, ''));
  return null;
};
const looksLikeCode = (s: string) =>
  !!s && (codeFormat(s) !== 'other' || (/\d/.test(s) && /[-/().]/.test(s) && !/[ก-๙]{5,}/.test(s)));
// แถวยอดยกไป/ยอดยกมา/รวม (รวมที่พิมพ์ผิด เช่น "ยอยดยกไป")
const CARRY = /ย[ อดย]*ก\s*(ไป|มา)|^รวม/;
// บรรทัดที่มีเลขข้อนำหน้า เช่น "3. ตู้เหล็ก…" "1.4 ตู้ควบคุม" "(2) ม่าน…" = ของย่อยในชุด หรือหัวข้อย่อยของรายการที่ตามมา
// ไม่ใช่ชื่อโครงการ (แก้ 17 พ.ย. 2569: เดิมกลายเป็น "โครงการ" ขยะราว 25 อัน และของที่ตามมาถูกนับเข้าโครงการผิด)
const SUB_LINE = /^\s*(?:\(\d{1,2}\)|\d{1,2}(?:\.\d{1,2})+(?=\s)|\d{1,2}(?:\.\d{1,2})*\.)/;
const subText = (s: string) => s.replace(SUB_LINE, '').replace(/\s+/g, ' ').trim();
// หมายเลขครุภัณฑ์รูปแบบที่รู้จักจริง (เข้มกว่า looksLikeCode) · ใช้จับหมายเลขที่อยู่ผิดช่อง
export const strictCode = (s: string) => ['ksu', 'gov4', 'gov3', 'college', 'mks'].includes(codeFormat(s ?? ''));
// หัวตาราง: หาคอลัมน์จากชื่อ ไม่ยึดตำแหน่ง · คืนลำดับคอลัมน์จริงของ ลำดับ หมายเลข รายการ จำนวน ราคาต่อหน่วย จำนวนเงิน หมายเหตุ สาขา
const HEAD: RegExp[] = [/^ลำดับ/, /^หมายเลข/, /^รายการ/, /^จำนวน$/, /^ราคาต่อหน่วย/, /^จำนวนเงิน/, /^(หมายเหตุ|สถานที่)/, /^สาขา/];
export function headerColumns(v: Cell[]): number[] | null {
  const labels = v.map(c => str(c).replace(/\s+/g, ''));
  const at = (re: RegExp) => labels.findIndex(l => re.test(l));
  const found = HEAD.map(at);
  // แบบเดิม: "ลำดับ" ในคอลัมน์ A และ "หมายเลข" ในคอลัมน์ B
  const classic = /ลำดับ/.test(labels[0] ?? '') && /หมายเลข/.test(labels[1] ?? '');
  if (!classic && (found[0] < 0 || found[1] < 0 || found[2] < 0)) return null;
  return found.map((i, k) => (i >= 0 ? i : k));
}
const IDENTITY = [0, 1, 2, 3, 4, 5, 6, 7];
// เรียงค่าในแถวให้อยู่ตำแหน่งมาตรฐาน A–H แล้วต่อด้วยคอลัมน์ที่เหลือ (โน้ตนอกตาราง)
function canonical(v: Cell[], cols: number[]): Cell[] {
  if (cols.every((c, i) => c === i)) return v;
  const used = new Set(cols);
  return [...cols.map(c => v[c] ?? null), ...v.map((x, i) => (used.has(i) ? undefined : x)).filter((x): x is Cell => x !== undefined).slice(0, Math.max(0, v.length - 8))];
}

// maxYear = ปีงบสูงสุดที่ยอมรับเมื่ออ่านปีจากหมายเลข (สร้างเดโม: 2569 · หน้าเว็บ: ปีงบปัจจุบัน)
export function parseSheets(sheets: RawSheet[], maxYear: number, opts: ParseOptions = {}) {
  const overrides = opts.overrides ?? {};
  const notRead: NotRead[] = [];
  const rowInfo = new Map<string, RowInfo>();
  const issues: Issue[] = [];
  const pieces: Piece[] = [];
  const groups: Group[] = [];
  const count = new Map<string, number>();
  const bump = (k: string, n = 1) => count.set(k, (count.get(k) ?? 0) + n);
  const segmentVotes = new Map<string, Map<string, number>>();
  let advisorRows = 0,
    advisorSatang = 0;
  const sheetTotal = new Map<string, number>(); // แถว "รวม" ท้ายชีต
  const sheetRows = new Map<string, number>(); // ผลบวกคอลัมน์จำนวนเงินของแถวที่ไม่ใช่ยอดยก/รวม/ป้าย

  function legacyFor(code: string, n: number): Legacy[] {
    const format = codeFormat(code);
    if (format === 'none') return Array.from({ length: n }, () => ({ code: '', format, exact: false }));
    if (n === 1) return [{ code, format, exact: true }];
    const expanded = expandRange(code, n);
    if (expanded) {
      bump('rangeExpanded');
      return expanded.map(c => ({ code: c, format, exact: true }));
    }
    bump('rangeShared');
    return Array.from({ length: n }, () => ({ code, format, exact: false }));
  }

  function closeGroup(g: Group | null) {
    if (!g || !g.open) return;
    g.open = false;
    if (g.kind === 'project') {
      if (g.headerTotal) {
        const members = g.members.reduce((s, p) => s + p.cost, 0);
        if (Math.abs(members - g.headerTotal) > 100) {
          // ราคาหัวชุดไม่เท่าผลรวมรายการที่ตามมา = ไม่ใช่ยอดสรุป แต่เป็นครุภัณฑ์ของตัวเองที่ไม่มีหมายเลข (แก้ 15 พ.ย. 2569)
          // เช่น โรงงาน แถว 24 "ชุดปฏิบัติการทดสอบวัสดุ" 1,499,500 บาท ตามด้วยไมโครมิเตอร์ที่มีราคาของตัวเอง
          const n = g.qty && g.qty > 1 ? g.qty : 1;
          const costs = splitEvenly(g.headerTotal, n);
          for (let i = 0; i < n; i++)
            addPiece({
              name: g.name,
              category: currentCategory,
              branchRaw: g.branchRaw,
              locationRaw: g.locationRaw,
              notes: [],
              cost: costs[i],
              costSource: 'row',
              legacy: { code: '', format: 'none', exact: false },
              rowCode: '',
              pieceNo: i + 1,
              pieceCount: n,
              sheet: g.sheet,
              row: g.row,
              acq: g.acq,
              group: null,
              numbered: false,
            });
          bump('headerAsOwnAsset');
          issues.push({
            sheet: g.sheet,
            row: g.row,
            kind: 'no-code',
            message: `หัวชุด "${g.name}" ราคา ${(g.headerTotal / 100).toLocaleString('th-TH')} บาท ไม่เท่าผลรวมรายการที่ตามมา (${(members / 100).toLocaleString('th-TH')} บาท) จึงนับเป็นครุภัณฑ์ที่ยังไม่มีหมายเลข ${n} ชิ้น`,
          });
        } else bump('headerTotalMatched');
      }
      return;
    }
    if (!g.members.length) {
      // หัวกลุ่มมีราคาแต่ไม่มีรายการชิ้นตามมา = ตัวมันเองคือครุภัณฑ์ (ไม่มีหมายเลขในไฟล์)
      const n = g.kind === 'lot' && g.qty && g.qty > 1 ? g.qty : 1;
      const costs = splitEvenly(g.total ?? 0, n);
      for (let i = 0; i < n; i++)
        addPiece({
          name: g.name,
          category: currentCategory,
          branchRaw: g.branchRaw,
          locationRaw: g.locationRaw,
          notes: [],
          cost: costs[i],
          costSource: (g.total ?? 0) > 0 ? 'row' : 'zero',
          legacy: { code: '', format: 'none', exact: false },
          rowCode: '',
          pieceNo: i + 1,
          pieceCount: n,
          sheet: g.sheet,
          row: g.row,
          acq: g.acq,
          group: null,
          numbered: false,
        });
      issues.push({ sheet: g.sheet, row: g.row, kind: 'no-code', message: `หัวกลุ่ม "${g.name}" ไม่มีรายการหมายเลขตามมา สร้างเป็นครุภัณฑ์ ${n} ชิ้นที่ยังไม่มีหมายเลข` });
      return;
    }
    if (g.kind === 'lot' && g.qty && g.consumed !== g.qty)
      issues.push({
        sheet: g.sheet,
        row: g.row,
        kind: 'lot-count',
        message: `ล็อต "${g.name}" หัวกลุ่มระบุ ${g.qty} ชิ้น แต่มีรายการหมายเลข ${g.consumed} ชิ้น`,
      });
    if (g.kind === 'kit') {
      const unpriced = g.members.filter(p => p.costSource === 'kit');
      if (unpriced.length) {
        const costs = splitEvenly(g.total ?? 0, unpriced.length);
        unpriced.forEach((p, i) => (p.cost = costs[i]));
        if (unpriced.length > 1) bump('kitAllocated', unpriced.length);
      }
    }
  }

  let currentCategory = '01';
  let currentProject: Group | null = null;
  let currentRegister = false;
  function addPiece(p: Omit<Piece, 'shared' | 'branch' | 'status' | 'year' | 'fund' | 'disposal' | 'unitWord' | 'legacy' | 'project'> & {
    legacy: Legacy;
    unitWord?: string | null;
  }) {
    const b = normalizeBranch(p.branchRaw);
    const year = yearFromCode(p.rowCode, maxYear);
    const piece: Piece = {
      ...p,
      branch: b.code,
      shared: b.shared,
      status: 'active',
      legacy: p.legacy.code || p.legacy.format === 'none' ? [p.legacy] : [],
      year,
      fund: fundFromCode(p.rowCode),
      disposal: null,
      unitWord: p.unitWord ?? null,
      origin: p.sheet,
      project: currentRegister ? currentProject : null,
    };
    pieces.push(piece);
    if (piece.group) piece.group.members.push(piece);
    return piece;
  }

  function readSheet(sheet: RawSheet) {
    const hasHeader = sheet.rows.some(r => headerColumns(r.v));
    let kind = sheetKind(sheet.name);
    if (kind === 'skip' && hasHeader) kind = 'register'; // ชื่อชีตไม่ใช่หมวด แต่มีหัวตาราง → อ่าน (หมวดเดาจากหมายเลข/ชื่อทีหลัง)
    if (kind === 'skip') {
      bump('sheetsSkipped');
      const filled = sheet.rows.filter(r => r.v.some(x => str(x)));
      if (filled.length) notRead.push({ sheet: sheet.name, row: null, kind: 'no-header', text: `หาหัวตาราง (ลำดับ | หมายเลขครุภัณฑ์) ไม่เจอ มีข้อมูล ${filled.length} แถว` });
      return;
    }
    if (!hasHeader && sheet.rows.some(r => r.v.some(x => str(x))))
      notRead.push({ sheet: sheet.name, row: null, kind: 'no-header', text: 'หาหัวตาราง (ลำดับ | หมายเลขครุภัณฑ์) ไม่เจอ ทั้งชีตไม่ได้อ่าน' });
    bump('sheets');
    const cat = categoryOfSheet(sheet.name);
    currentCategory = cat?.code ?? '00';
    currentProject = null;
    currentRegister = kind === 'register';
    let header = false;
    let group: Group | null = null;
    let branchContext = '';
    let lastRowPieces: Piece[] = [];
    // แถว "จำนวน N + หมายเลขแรก" ที่อาจมีหมายเลขของชิ้นที่ 2..N เขียนแยกบรรทัดตามมา (ดูกติกาที่แถวครุภัณฑ์)
    let chain: { pieces: Piece[]; next: number; family: string } | null = null;
    const convertedYear = (() => {
      const t = sheet.rows.find(r => /ณ\s*วันที่/.test(str(r.v[0])));
      const m = t && str(t.v[0]).match(/(25\d{2})/);
      return m ? Number(m[1]) : null;
    })();

    let cols = IDENTITY;
    // แถวก่อนหน้าเป็นอะไร (ไว้ดูว่าบรรทัดเลขข้อเป็นของย่อยของรายการข้างบน) · หัวโครงการล่าสุด (ไว้ต่อชื่อบรรทัดที่ 2)
    let prevKind: 'item' | 'group' | 'heading' | null = null;
    let lastHeading: { group: Group; row: number } | null = null;
    let rowBefore = -1;
    // บรรทัดเลขข้อเป็นหัวข้อของรายการที่ตามมาไหม: แถวถัดไปเป็นครุภัณฑ์ที่ชื่อตรงกัน หรือเลขข้อต่อกัน (3. → 3.1)
    const labelsNext = (i: number, text: string) => {
      for (const r of sheet.rows.slice(i + 1, i + 4)) {
        const [, nb, nc] = canonical(r.v, cols).map(str);
        if ((!nb && !nc) || CARRY.test(nb) || CARRY.test(nc)) continue;
        if (!looksLikeCode(nb)) return false;
        const lead = text.match(/^\s*\(?(\d{1,2})/)?.[1];
        const a = subText(text);
        const b = subText(nc);
        return (!!lead && new RegExp(`^\\s*${lead}\\.\\d`).test(nc)) || (a.length >= 6 && b.length >= 6 && (a.startsWith(b) || b.startsWith(a)));
      }
      return false;
    };
    for (let ri = 0; ri < sheet.rows.length; ri++) {
      const { row, v: raw } = sheet.rows[ri];
      bump('rowsRead');
      if (!header) {
        const found = headerColumns(raw);
        if (found) {
          header = true;
          cols = found;
        } else if (raw.some(x => strictCode(str(x))))
          notRead.push({ sheet: sheet.name, row, kind: 'above-header', text: raw.map(str).filter(Boolean).join(' | ').slice(0, 160) });
        bump('rowsMeta');
        continue;
      }
      const v = canonical(raw, cols);
      const before = rowBefore;
      rowBefore = row;
      const [A, B, C, D, E, F, G, H, I] = v;
      const sA = str(A),
        sB = str(B),
        sC = str(C);
      const ov = overrides[rowKey(sheet.name, row)];
      if (ov === 'skip') {
        bump('rowsOverrideSkip');
        continue;
      }
      if (ov === 'cont') {
        const more = v.slice(0, 8).map(str).filter(Boolean).join(' ');
        if (more && lastRowPieces.length) lastRowPieces.forEach(p => p.notes.push('รายละเอียดเพิ่ม: ' + more));
        bump('rowsOverrideCont');
        continue;
      }
      // แถวยอดยกไป/ยอดยกมา/รวม ไม่ใช่ครุภัณฑ์
      const carry = CARRY;
      if ((carry.test(sB) || carry.test(sC) || /^รวม/.test(sA)) && num(D) === null) {
        if ((/^รวม/.test(sA) || /^รวม/.test(sB) || /^รวม/.test(sC)) && num(F) !== null) sheetTotal.set(sheet.name, toSatang(num(F))!);
        bump('rowsCarry');
        continue;
      }
      if (/^คณะ/.test(sA) && num(A) === null) {
        bump('rowsFacultyLabel');
        continue;
      }
      if (num(F)) sheetRows.set(sheet.name, (sheetRows.get(sheet.name) ?? 0) + toSatang(num(F))!);
      const seq = num(A);
      const numbered = seq !== null && Number.isInteger(seq);
      const qty = num(D);
      const unit = toSatang(num(E));
      let total = toSatang(num(F));
      if (total === null && qty !== null && unit !== null) total = Math.round(qty * unit);
      const priced = (total ?? 0) > 0 || (unit ?? 0) > 0;
      const codeLike = looksLikeCode(sB);
      const extra = v
        .slice(8)
        .map(str)
        .filter(Boolean);
      const unitWord = extra.find(x => UNIT_WORDS.test(x)) ?? null;
      const notes = extra.filter(x => x !== unitWord);
      const branchRaw = str(H) || branchContext;
      const locationRaw = str(G);

      const isHeading = !codeLike && qty === null && !priced;
      // เจ้าหน้าที่บอกว่าเป็นหัวโครงการ: ปิดกลุ่มเดิม แถวถัดไปเข้าโครงการนี้
      if (ov === 'heading') {
        chain = null;
        closeGroup(group);
        group = {
          kind: 'project',
          name: sC || sB || v.slice(0, 8).map(str).filter(Boolean).join(' '),
          total: null,
          qty: null,
          unit: null,
          sheet: sheet.name,
          row,
          members: [],
          consumed: 0,
          open: true,
          acq: { sheet: sheet.name, row, total: 0, year: null, fund: null },
          branchRaw,
          locationRaw,
        };
        groups.push(group);
        currentProject = group;
        prevKind = 'heading';
        lastHeading = null;
        bump('rowsOverrideHeading');
        continue;
      }
      if (ov !== 'item' && !numbered && !codeLike) {
        const name = sC || sB;
        if (!name) {
          if (notes.length && lastRowPieces.length) lastRowPieces.forEach(p => p.notes.push(...notes));
          if (notes.some(strictCode) || extra.some(x => strictCode(x)))
            notRead.push({ sheet: sheet.name, row, kind: 'right-side', text: extra.join(' | ').slice(0, 160) });
          bump('rowsEmptyish');
          continue;
        }
        if (qty !== null || priced) {
          chain = null;
          closeGroup(group);
          const g: Group = {
            kind: qty !== null && qty > 1 ? 'lot' : 'kit',
            name,
            total: total ?? 0,
            qty,
            unit: unit ?? (qty && total ? Math.round(total / qty) : null),
            sheet: sheet.name,
            row,
            members: [],
            consumed: 0,
            open: true,
            acq: { sheet: sheet.name, row, total: total ?? 0, year: null, fund: null },
            branchRaw,
            locationRaw,
          };
          groups.push(g);
          group = g;
          prevKind = 'group';
          lastHeading = null;
          bump('rowsGroupHeader');
          if (kind !== 'register') continue;
          advisorSatang += 0; // หัวกลุ่มไม่มีลำดับ: อาจารย์ไม่นับ
          continue;
        }
        if (!sB && sC && lastRowPieces.length && !str(H)) {
          lastRowPieces.forEach(p => p.notes.push('รายละเอียดเพิ่ม: ' + sC));
          bump('rowsContinuation');
          continue;
        }
        // หัวข้อ: ในชีตชำรุดเป็นชื่อสาขา · ในทะเบียนเป็นชื่อโครงการ/หมวดย่อย
        if (kind !== 'register' && /สาขา|สำนักงาน/.test(name) && normalizeBranch(name).code) {
          branchContext = name;
          bump('rowsBranchSection');
          continue;
        }
        const sub = SUB_LINE.test(name);
        // บรรทัดที่ 2 ของชื่อโครงการ (แถวติดกัน ยังไม่มีของ) เช่น "(มูลค่าอาคาร …)" "ประกอบด้วยครุภัณฑ์ 11 รายการ"
        // → ต่อเป็นชื่อเดียวกัน ไม่ใช่โครงการใหม่ (แก้ 17 พ.ย. 2569)
        if (!sub && lastHeading && lastHeading.row === before && lastHeading.group === group && group.open && !group.members.length) {
          group.name = `${group.name} ${name}`;
          if (branchRaw) group.branchRaw = branchRaw;
          if (locationRaw) group.locationRaw = locationRaw;
          lastHeading.row = row;
          bump('headingJoined');
          continue;
        }
        chain = null;
        closeGroup(group);
        group = {
          kind: 'project',
          name,
          total: null,
          qty: null,
          unit: null,
          sheet: sheet.name,
          row,
          members: [],
          consumed: 0,
          open: true,
          acq: { sheet: sheet.name, row, total: 0, year: null, fund: null },
          branchRaw,
          locationRaw,
        };
        groups.push(group);
        if (sub) {
          // บรรทัดเลขข้อ: ไม่เปลี่ยนโครงการ ของที่ตามมายังอยู่โครงการเดิม (กลุ่มยังทำงานเหมือนเดิม เงินและจำนวนชิ้นไม่เปลี่ยน)
          // อยู่ใต้รายการครุภัณฑ์และไม่ใช่หัวข้อของรายการที่ตามมา = ของย่อยในชุดนั้น เก็บเป็นรายละเอียดของรายการข้างบน
          if (prevKind === 'item' && lastRowPieces.length && !labelsNext(ri, name)) {
            lastRowPieces.forEach(p => p.notes.push('รายละเอียดเพิ่ม: ' + name));
            bump('rowsSubLine');
          } else bump('rowsSubLabel');
          lastHeading = null;
          continue;
        }
        currentProject = group;
        prevKind = 'heading';
        lastHeading = { group, row };
        bump('rowsHeading');
        continue;
      }
      if (ov !== 'item' && numbered && isHeading) {
        chain = null;
        closeGroup(group);
        group = {
          kind: 'project',
          name: sB || sC,
          total: null,
          qty: null,
          unit: null,
          sheet: sheet.name,
          row,
          members: [],
          consumed: 0,
          open: true,
          acq: { sheet: sheet.name, row, total: 0, year: null, fund: null },
          branchRaw,
          locationRaw,
        };
        groups.push(group);
        currentProject = group;
        prevKind = 'heading';
        lastHeading = { group, row };
        bump('rowsHeading');
        continue;
      }

      // ---------- แถวครุภัณฑ์ ----------
      bump('rowsItem');
      if (!numbered) bump('rowsItemNoSeq');
      const code = codeLike ? sB : '';
      const name = sC || (codeLike ? '' : sB) || '(ไม่มีชื่อรายการ)';
      const n = qty !== null && qty >= 1 ? Math.round(qty) : 1;
      // แถวเลขต่อท้าย (แก้ 17 พ.ย. 2569 ตามที่อาจารย์บอกว่า 1 เลข = 1 ชิ้น):
      // แถวก่อนหน้าเขียน "จำนวน N + หมายเลขแรก" แล้วแถวนี้เขียนหมายเลขชุดเดียวกัน 1 เลข ไม่มีราคา
      // = เลขจริงของชิ้นที่ 2..N ของแถวก่อนหน้า ไม่ใช่ชิ้นใหม่ (เดิมนับซ้ำเป็น N + (N−1) ชิ้น)
      const follow =
        !ov && kind === 'register' && chain !== null && n === 1 && !priced && !!code && codeFamily(code) === chain.family && chain.next < chain.pieces.length;
      if (qty !== null && qty > 1) {
        bump('rowsMulti');
        bump('piecesFromMulti', n);
      }
      if (qty === 0 && !follow) issues.push({ sheet: sheet.name, row, kind: 'qty-zero', message: `จำนวนเป็น 0 นับเป็น 1 ชิ้น (${code || name})` });
      if (kind === 'register' && numbered) {
        advisorRows++;
        advisorSatang += total ?? 0;
      }
      if (follow) {
        const c = chain!;
        const target = c.pieces[c.next++];
        target.legacy = [{ code, format: codeFormat(code), exact: true }];
        // ได้เลขครบทุกชิ้นแล้ว: ชิ้นแรกเป็นเจ้าของหมายเลขแรกคนเดียว
        if (c.next === c.pieces.length) c.pieces[0].legacy = c.pieces[0].legacy.map(l => ({ ...l, exact: true }));
        // แถวนี้เขียนสาขา/สถานที่ไว้เอง = ชิ้นนี้อยู่ที่อื่น ใช้ของแถวนี้ · ว่าง = ใช้ของแถวแรก
        if (str(H)) {
          const b = normalizeBranch(str(H));
          target.branchRaw = str(H);
          target.branch = b.code;
          target.shared = b.shared;
        }
        if (locationRaw) target.locationRaw = locationRaw;
        if (notes.length) target.notes.push(...notes);
        if (unitWord && !target.unitWord) target.unitWord = unitWord;
        bump('followCodesMerged');
        lastRowPieces = [target];
        prevKind = 'item';
        lastHeading = null;
        continue;
      }
      const ownPriced = (total ?? 0) > 0;
      let costs: number[];
      let costSource: Piece['costSource'];
      let inGroup: Group | null = null;
      let acq: Acq;
      if (group?.open && group.kind === 'lot' && !ownPriced && group.consumed + n <= (group.qty ?? 0)) {
        inGroup = group;
        costs = Array.from({ length: n }, () => group!.unit ?? 0);
        costSource = 'lot';
        group.consumed += n;
        acq = group.acq;
      } else if (group?.open && group.kind === 'kit' && !ownPriced) {
        inGroup = group;
        costs = Array.from({ length: n }, () => 0);
        costSource = 'kit';
        acq = group.acq;
      } else {
        // หัวชุดมีราคา แต่รายการแรกที่ตามมามีราคาของตัวเอง = หัวข้อสรุปของชุด ไม่ใช่ครุภัณฑ์อีกชิ้น
        // (ไม่นับเงินซ้ำ · เก็บยอดหัวชุดไว้เทียบกับผลรวมรายการย่อยตอนปิดกลุ่ม)
        if (group?.open && group.kind !== 'project' && !group.members.length && ownPriced) {
          group.headerTotal = group.total;
          group.kind = 'project';
          // หัวชุดที่มีเลขข้อนำหน้า (เช่น "2. ขนาด 8 นิ้ว") เป็นหัวข้อย่อย ไม่ใช่โครงการ: ของที่ตามมายังอยู่โครงการเดิม
          if (!SUB_LINE.test(group.name)) currentProject = group;
          bump('headerAsLabel');
        }
        if (group?.open && group.kind !== 'project') closeGroup(group);
        if (group?.open && group.kind === 'project') inGroup = group;
        costs = splitEvenly(total ?? 0, n);
        costSource = ownPriced ? 'row' : total === 0 || unit === 0 ? 'zero' : 'unknown';
        acq = { sheet: sheet.name, row, total: total ?? 0, year: null, fund: null };
      }
      const legacy = legacyFor(code, n);
      // ช่องสาขาว่าง: ใช้สาขาของหัวกลุ่ม/หัวข้อที่รายการนี้อยู่
      const rowBranch = str(H) || inGroup?.branchRaw || branchContext;
      if (!str(H) && rowBranch) bump('branchFromGroup', n);
      const made: Piece[] = [];
      for (let i = 0; i < n; i++)
        made.push(
          addPiece({
            name,
            category: currentCategory,
            branchRaw: rowBranch,
            locationRaw,
            notes: [...notes],
            unitWord,
            cost: costs[i],
            costSource,
            legacy: legacy[i],
            rowCode: code,
            pieceNo: i + 1,
            pieceCount: n,
            sheet: sheet.name,
            row,
            acq,
            group: inGroup,
            numbered,
          }),
        );
      if (!acq.year) {
        acq.year = yearFromCode(code, maxYear);
        acq.fund = fundFromCode(code);
      }
      lastRowPieces = made;
      prevKind = 'item';
      lastHeading = null;
      // เริ่มรอแถวเลขต่อท้าย: หลายชิ้น ใช้หมายเลขเดียวร่วมกัน (แตกช่วงไม่ได้) และไม่ได้อยู่ในล็อต/ชุด
      chain =
        n >= 2 && code && legacy.every(l => !l.exact) && (!inGroup || inGroup.kind === 'project') ? { pieces: made, next: 1, family: codeFamily(code) } : null;
      rowInfo.set(rowKey(sheet.name, row), {
        sheet: sheet.name,
        row,
        cells: v.slice(0, 8).map(str),
        qty,
        unit: num(E),
        total: num(F),
        rawUnit: str(E),
        rawTotal: str(F),
        pieces: n,
      });
      // ล็อตครบจำนวนตามหัวกลุ่มแล้ว: ปิดหลังใส่ชิ้นแล้วเท่านั้น
      if (inGroup?.kind === 'lot' && inGroup.open && inGroup.consumed >= (inGroup.qty ?? 0)) closeGroup(inGroup);
      // ชีตชำรุด/แปรสภาพ → สถานะตามชีต
      for (const p of made) {
        if (kind === 'damaged') {
          p.status = 'damaged';
          p.disposal = {
            stage: /คณะกรรมการ|ผลสอบ|สอบข้อเท็จจริง/.test(notes.join(' ')) ? 'committee' : 'reported',
            method: null,
            year: sheetYear(sheet.name),
            reason: notes.join(' · '), // ไม่มีโน้ต = ไม่ได้ระบุอาการ (ช่องว่าง เหมือนในไฟล์)
          };
        } else if (kind === 'converted') {
          p.status = 'converted';
          const y = notes.join(' ').match(/งปม\.?\s*(\d{2})/);
          p.disposal = {
            stage: 'disposed',
            method: 'convert',
            year: y ? 2500 + Number(y[1]) : convertedYear,
            reason: notes.join(' · ') || 'ค่าเสื่อมเหลือ 1 บาท เปลี่ยนเป็นวัสดุฝึก',
          };
        }
        // คำในหมายเหตุ (ชำรุด / ไม่เจอ …) ไม่เปลี่ยนสถานะแล้ว (ผู้ใช้สั่ง 15 พ.ย. 2569): เก็บเป็นบันทึกการดำเนินการแทน
        // เพราะหลายข้อความความหมายตรงข้าม เช่น "แทงชำรุดแต่สอบแล้วนำกลับมาใช้"
      }
      if (kind === 'register') {
        const seg = classSegment(code);
        if (seg) {
          const m = segmentVotes.get(seg) ?? new Map<string, number>();
          m.set(currentCategory, (m.get(currentCategory) ?? 0) + n);
          segmentVotes.set(seg, m);
        }
      }
    }
    closeGroup(group);
  }

  for (const s of sheets) readSheet(s);

  // รายการในชีตชำรุดที่ไม่รู้หมวด: ใช้รหัสกลุ่มย่อยในหมายเลข (-071-, -060- …) เทียบกับทะเบียนหลัก
  const segmentCategory = new Map<string, string>();
  for (const [seg, votes] of segmentVotes) segmentCategory.set(seg, [...votes].sort((a, b) => b[1] - a[1])[0][0]);
  const guessed = new Set<Piece>();
  for (const p of pieces.filter(x => x.category === '00')) {
    const seg = classSegment(p.rowCode);
    const c = (seg && segmentCategory.get(seg)) || null;
    if (c) {
      p.category = c;
      bump('categoryFromSegment');
      continue;
    }
    const byName = categoryFromName(p.name);
    if (byName) {
      p.category = byName;
      guessed.add(p);
      bump('categoryFromName');
    }
  }

  // รายการชำรุด/แปรสภาพที่หมายเลขตรงกับชิ้นในทะเบียนหลัก → ติดสถานะที่ชิ้นเดิม ไม่สร้างซ้ำ
  const registerByCode = new Map<string, Piece>();
  for (const p of pieces)
    if (sheetKind(p.sheet) === 'register') for (const l of p.legacy) if (l.exact && l.code) registerByCode.set(l.code, p);
  // หมายเลขชุดเดียวกัน = ตัดเลขชิ้นท้ายสุดออก เช่น KSU266-1610-071-117-035(035) → KSU266-1610-071-117-#(035)
  const familyOf = codeFamily;
  const lotByFamily = new Map<string, Group>();
  for (const g of groups)
    if (g.kind === 'lot' && sheetKind(g.sheet) === 'register' && g.qty && g.consumed < g.qty)
      for (const m of g.members) for (const l of m.legacy) if (l.exact && l.code && /\(\d+\)$/.test(l.code)) lotByFamily.set(familyOf(l.code), g);
  function fillLot(p: Piece, lot: Group, why: string) {
    p.originCost = p.cost;
    if (p.group && p.group !== lot) p.group.members = p.group.members.filter(m => m !== p);
    p.group = lot;
    p.acq = lot.acq;
    if (lot.unit) p.cost = lot.unit;
    p.costSource = 'lot';
    lot.members.push(p);
    lot.consumed += 1;
    issues.push({ sheet: p.origin ?? p.sheet, row: p.row, kind: 'lot-filled', message: `${why} → นับเป็นชิ้นที่ขาดของล็อต "${lot.name}" (${lot.qty} ชิ้น) ชีต ${lot.sheet} แถว ${lot.row}`, piece: p });
    if (lot.consumed === lot.qty) {
      const i = issues.findIndex(x => x.kind === 'lot-count' && x.sheet === lot.sheet && x.row === lot.row);
      if (i >= 0) issues.splice(i, 1);
    }
  }
  const lotFor = (p: Piece) => {
    const fam = p.legacy.find(l => l.exact && l.code && lotByFamily.has(familyOf(l.code)));
    const lot = fam ? lotByFamily.get(familyOf(fam.code))! : null;
    return lot && lot.consumed < (lot.qty ?? 0) && !lot.members.includes(p) ? lot : null;
  };
  for (const p of pieces) {
    if (sheetKind(p.sheet) !== 'register' || p.cost !== 0 || (p.group && p.group.kind !== 'project')) continue;
    const lot = lotFor(p);
    if (lot) {
      fillLot(p, lot, `${p.legacy[0]?.code} เขียนแยกไว้ที่แถว ${p.row} ไม่มีราคา`);
      bump('registerFilledLot');
    }
  }
  const finalPieces: Piece[] = [];
  for (const p of pieces) {
    if (sheetKind(p.sheet) !== 'register') {
      const same = p.legacy.find(l => l.exact && l.code && registerByCode.has(l.code));
      if (same) {
        const target = registerByCode.get(same.code)!;
        target.status = p.status;
        target.disposal = p.disposal;
        target.notes.push(...p.notes.map(n => `[${p.sheet}] ${n}`));
        bump('damagedMatchedRegister');
        continue;
      }
      // ไม่มีหมายเลขนี้ในทะเบียน แต่ล็อตในทะเบียนขาดชิ้นและหมายเลขเป็นชุดเดียวกัน → เป็นชิ้นที่ขาดของล็อต (แก้ 15 พ.ย. 2569)
      // เช่น เก้าอี้ SUN ล็อต 35 ตัวในทะเบียนมี 34 ตัว ตัวที่ 035 อยู่ในชีตชำรุด งปม67
      const lot = lotFor(p);
      if (lot) {
        p.notes = p.notes.map(n => `[${p.sheet}] ${n}`);
        fillLot(p, lot, `${p.legacy.find(l => l.exact)?.code} อยู่ในชีต ${p.sheet} แถว ${p.row} ไม่มีในทะเบียน`);
        p.sheet = lot.sheet;
        p.row = lot.row;
        bump('damagedFilledLot');
        finalPieces.push(p);
        continue;
      }
      bump(p.status === 'converted' ? 'convertedCreated' : 'damagedCreated');
    }
    finalPieces.push(p);
  }

  // รหัสซ้ำในทะเบียนหลัก
  const seenCode = new Map<string, Piece>();
  for (const p of finalPieces)
    for (const l of p.legacy)
      if (l.exact && l.code) {
        if (seenCode.has(l.code)) {
          issues.push({ sheet: p.sheet, row: p.row, kind: 'duplicate', message: `หมายเลขเดิม ${l.code} ซ้ำกับแถว ${seenCode.get(l.code)!.sheet}:${seenCode.get(l.code)!.row}`, piece: p });
          bump('duplicates');
        } else seenCode.set(l.code, p);
      }
  for (const p of finalPieces) {
    if (!p.branch) issues.push({ sheet: p.sheet, row: p.row, kind: 'branch', message: `ไม่รู้จักสาขา "${p.branchRaw}"`, piece: p });
    if (p.category === '00') issues.push({ sheet: p.sheet, row: p.row, kind: 'category', message: 'ไม่ทราบหมวด (รายการจากชีตชำรุด หมายเลขไม่มีรหัสกลุ่มย่อย)', piece: p });
    if (guessed.has(p)) issues.push({ sheet: p.sheet, row: p.row, kind: 'category-guess', message: `เดาหมวดจากชื่อรายการ "${p.name.slice(0, 40)}" → ${CATEGORIES.find(c => c.code === p.category)?.short}`, piece: p });
  }

  return { pieces, finalPieces, groups, issues, count, sheetTotal, sheetRows, advisorRows, advisorSatang, notRead, rowInfo };
}
export type Parsed = ReturnType<typeof parseSheets>;
