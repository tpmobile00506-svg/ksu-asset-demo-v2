// กฎตรวจ "เพิ่มครุภัณฑ์" ใช้ร่วมกันทั้งฟอร์มและไฟล์ Excel · ฟังก์ชันล้วน ไม่แตะฐานข้อมูล (เทสต์ได้ตรงๆ)
// เงินคิดเป็นสตางค์จำนวนเต็มทุกขั้น · 1 ชิ้น = 1 แถวในทะเบียน
import { codeFormat, expandRange, normalizeBranch, yearFromCode, type CodeFormat } from '../etl/rules';

export type EntryKind = 'single' | 'lot' | 'kit';
// ข้อมูล 1 รายการจัดซื้อ ตามที่ผู้ใช้กรอก (ยังเป็นข้อความ)
export type LineInput = {
  row?: number; // แถวในไฟล์ Excel (ฟอร์มไม่มี)
  fiscalYear: string;
  fund: string;
  method: string;
  contractNo: string;
  receivedDate: string;
  kind: EntryKind;
  name: string;
  category: string;
  quantity: string;
  unitWord: string;
  unitPrice: string | number; // Excel ส่งเป็นตัวเลขได้
  branch: string;
  location: string; // ข้อความ (Excel) หรือว่าง
  locationId?: number | null; // เลือกจากรายการ (ฟอร์ม)
  custodian: string;
  legacyCode: string;
  kitItems: string; // ของในชุด คั่นด้วย ; หรือขึ้นบรรทัดใหม่ (1 ชุด = 1 ชิ้น 1 เลข ของในชุดเป็นแค่รายละเอียด)
  legacyCodes?: string[]; // ฟอร์ม: เลขรายชิ้นที่หน้าเว็บแตกให้แล้ว (นับต่อจากเลขแรก / วางทีละบรรทัด) ต้องครบตามจำนวน
  projectId?: number | null; // ฟอร์ม: ใส่เข้าโครงการ (ปีงบ/ประเภทงบใช้ของโครงการ)
};
export type Problem = { row?: number; level: 'error' | 'warning'; field: string; message: string };
export type PlannedPiece = { name: string; cost: number; legacy: string | null; legacyExact: boolean; pieceNo: number };
export type PlannedLine = {
  row?: number;
  fiscalYear: number;
  fund: string;
  method: string | null;
  contractNo: string | null;
  receivedDate: string | null;
  kind: EntryKind;
  name: string;
  categoryId: number;
  categoryCode: string;
  orgId: number;
  orgAbbr: string;
  locationId: number | null;
  locationRaw: string | null;
  custodian: string | null;
  unitWord: string | null;
  legacyFormat: CodeFormat;
  total: number;
  pieces: PlannedPiece[];
  kitItems: string[]; // ของในชุด → เก็บเป็นรายละเอียดของชิ้น (asset_notes kind = kit)
};
export type EntryContext = {
  reportYear: number;
  categories: { id: number; code: string; short: string; name: string }[];
  orgs: { id: number; code: string; abbr: string; name: string }[];
  codeTaken: (code: string) => boolean; // หมายเลขเดิมนี้มีในทะเบียนแล้วไหม
  resolveLocation: (raw: string) => { id: number | null; label: string | null };
};

export const FIELD_LABEL: Record<string, string> = {
  fiscalYear: 'ปีงบประมาณ',
  fund: 'ประเภทงบ',
  name: 'ชื่อรายการ',
  category: 'หมวด',
  quantity: 'จำนวน',
  unitPrice: 'ราคาต่อหน่วย',
  branch: 'สาขา / หน่วยงาน',
  location: 'สถานที่',
  legacyCode: 'หมายเลขเดิม',
  kitItems: 'ของในชุด',
  receivedDate: 'วันที่ตรวจรับ',
};
export const MAX_QUANTITY = 500;

// เงินบาท (ข้อความหรือตัวเลขจาก Excel) → สตางค์ · ทศนิยมเกิน 2 ตำแหน่ง/ติดลบ = ผิด
export function parseMoney(v: unknown): { satang: number | null; error: string | null } {
  if (v === null || v === undefined || String(v).trim() === '') return { satang: null, error: 'กรอกราคา' };
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || v < 0) return { satang: null, error: 'ราคาต้องเป็นตัวเลขไม่ติดลบ' };
    const s = Math.round(v * 100);
    if (Math.abs(s - v * 100) > 1e-6) return { satang: null, error: 'ราคามีทศนิยมได้ไม่เกิน 2 ตำแหน่ง' };
    return { satang: s, error: null };
  }
  const t = String(v).trim().replace(/\s/g, '');
  if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/.test(t)) return { satang: null, error: 'ราคาต้องเป็นตัวเลขไม่ติดลบ เช่น 25,000.00' };
  const [whole, frac = ''] = t.replace(/,/g, '').split('.');
  if (frac.length > 2) return { satang: null, error: 'ราคามีทศนิยมได้ไม่เกิน 2 ตำแหน่ง' };
  const satang = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  if (!Number.isSafeInteger(satang)) return { satang: null, error: 'ราคาสูงเกินไป' };
  return { satang, error: null };
}

// หมวด: รับ "02" / "2" / "คอมพิวเตอร์" / "ครุภัณฑ์คอมพิวเตอร์"
export function findCategory(raw: string, cats: EntryContext['categories']) {
  const t = raw.trim();
  if (!t) return null;
  if (/^\d{1,2}$/.test(t)) return cats.find(c => c.code === t.padStart(2, '0') && c.code !== '00') ?? null;
  const head = t.match(/^(\d{2})\b/);
  if (head) return cats.find(c => c.code === head[1] && c.code !== '00') ?? null;
  return cats.find(c => c.code !== '00' && (c.short === t || c.name === t || c.name === `ครุภัณฑ์${t}`)) ?? null;
}
// สาขา: รับรหัส (CPE) ตัวย่อ (วค) หรือคำที่เขียนต่างกัน (วอ. / ออบแบบ) ด้วยตัวแปลงตัวเดียวกับตอนนำเข้าไฟล์อาจารย์
export function findOrg(raw: string, orgs: EntryContext['orgs']) {
  const t = raw.trim();
  if (!t) return null;
  const direct = orgs.find(o => o.code === t || o.abbr === t);
  if (direct) return direct;
  const code = normalizeBranch(t).code;
  return code ? (orgs.find(o => o.code === code) ?? null) : null;
}
// เลขครุภัณฑ์ชิ้นถัดไป: นับต่อจากเลขกลุ่มสุดท้าย (เติมศูนย์เท่าเลขแรก) เช่น …-001(030) → …-002(030) · ท้ายไม่ใช่ตัวเลข = null
// ใช้ทั้งหน้าเพิ่มครุภัณฑ์ (เครื่องผู้ใช้) และเทสต์ · เซิร์ฟเวอร์ตรวจซ้ำ/มีในทะเบียนแล้วอีกชั้น (checkLine)
export function seqCodes(first: string, n: number): string[] | null {
  const m = first.trim().match(/^(.*-)(\d+)(\(\d+\))?$/);
  if (!m) return null;
  const start = Number(m[2]);
  return Array.from({ length: n }, (_, i) => `${m[1]}${String(start + i).padStart(m[2].length, '0')}${m[3] ?? ''}`);
}

// แถบงบโครงการ: งบ · ของเดิมในโครงการ · ใส่ครั้งนี้ → เหลือ / ครบ / เกิน (สตางค์ทั้งหมด)
export function budgetState(budget: number, already: number, adding: number) {
  const total = already + adding;
  return { total, left: budget - total, state: total < budget ? 'left' : total === budget ? 'full' : 'over' } as const;
}

export const splitKitItems = (raw: string) =>
  raw
    .split(/[;\n]/)
    .map(s => s.trim())
    .filter(Boolean);

// ตรวจ 1 รายการ → แผนที่จะบันทึก (ถ้าไม่มีข้อผิด) + ปัญหาที่พบ
// ข้อความสถานที่ที่ใช้จับคู่ห้อง (ตัวเตรียมข้อมูลฝั่งฐานข้อมูลใช้ตัวเดียวกัน จะได้หาเจอตรงกัน)
export const locationText = (input: Pick<LineInput, 'location'>) => String(input.location ?? '').trim().slice(0, 200);

export function checkLine(input: LineInput, ctx: EntryContext): { plan: PlannedLine | null; problems: Problem[] } {
  const problems: Problem[] = [];
  const err = (field: string, message: string) => problems.push({ row: input.row, level: 'error', field, message });
  const warn = (field: string, message: string) => problems.push({ row: input.row, level: 'warning', field, message });
  const s = (v: unknown, max = 200) => String(v ?? '').trim().slice(0, max);

  const name = s(input.name);
  if (!name) err('name', 'กรอกชื่อรายการ');
  const fiscalYear = Number(s(input.fiscalYear));
  if (!Number.isInteger(fiscalYear) || fiscalYear < 2500 || fiscalYear > ctx.reportYear + 1)
    err('fiscalYear', `ปีงบประมาณต้องเป็นปี พ.ศ. 2500–${ctx.reportYear + 1}`);
  const fund = s(input.fund, 120);
  if (!fund) err('fund', 'กรอกประเภทงบ');
  const cat = findCategory(s(input.category), ctx.categories);
  if (!cat) err('category', s(input.category) ? `ไม่รู้จักหมวด "${s(input.category)}" (ใช้ 01–12)` : 'เลือกหมวด');
  const org = findOrg(s(input.branch), ctx.orgs);
  if (!org) err('branch', s(input.branch) ? `ไม่รู้จักสาขา "${s(input.branch)}"` : 'เลือกสาขา / หน่วยงาน');
  const qtyText = s(input.quantity);
  const quantity = Number(qtyText);
  if (!/^\d+$/.test(qtyText) || quantity < 1 || quantity > MAX_QUANTITY) err('quantity', `จำนวนต้องเป็นจำนวนเต็ม 1–${MAX_QUANTITY}`);
  const price = parseMoney(typeof input.unitPrice === 'number' ? input.unitPrice : s(input.unitPrice, 40));
  if (price.error) err('unitPrice', price.error);
  else if (price.satang === 0) warn('unitPrice', 'ราคา 0 บาท (ค่าเสื่อมจะเป็น 0)');
  const receivedDate = s(input.receivedDate, 20) || null;
  if (receivedDate && !/^\d{4}-\d{2}-\d{2}$/.test(receivedDate)) err('receivedDate', 'วันที่ต้องอยู่ในรูป ปปปป-ดด-วว');

  // ไม่มี "ลักษณะรายการ" แล้ว (17 พ.ย. 2569 อาจารย์: 1 เลข = 1 ชิ้น): ใส่จำนวน → แยกเป็นทีละชิ้น ชิ้นละ 1 เลข
  // ชุด = 1 ชิ้น 1 เลข · ของในชุด (จอ; CPU …) เป็นแค่รายละเอียด ไม่แตกเป็นชิ้นใหม่ (เดิมแตกชิ้นย่อยแล้วใช้เลขเดียวกัน)
  const kitItems = splitKitItems(s(input.kitItems, 2000));
  const isKit = input.kind === 'kit' || kitItems.length > 0;
  const kind: EntryKind = quantity > 1 ? 'lot' : 'single';
  const pieceCount = Number.isInteger(quantity) && quantity > 0 ? quantity : 0;

  // หมายเลข: 1 ชิ้น = 1 หมายเลข · ฟอร์มส่งเลขรายชิ้นมาเลย (ต้องครบตามจำนวน) · Excel หลายชิ้นใส่เป็นช่วงที่จำนวนตรงกัน
  const list = (input.legacyCodes ?? []).map(c => s(c, 120)).filter(Boolean);
  const legacyRaw = list[0] ?? s(input.legacyCode, 120);
  let codes: string[] = [];
  if (list.length && pieceCount > 0) {
    if (list.length !== pieceCount) err('legacyCode', `ใส่หมายเลข ${list.length} เลข แต่มี ${pieceCount} ชิ้น ต้องเท่ากัน หรือเว้นว่างไว้ใส่ทีหลัง`);
    else if (new Set(list).size !== list.length) err('legacyCode', `หมายเลข ${list.find((c, i) => list.indexOf(c) !== i)} ซ้ำกันเองในรายการนี้`);
    else codes = list;
  } else if (legacyRaw && pieceCount > 0) {
    if (pieceCount === 1) codes = [legacyRaw];
    else {
      const r = expandRange(legacyRaw, pieceCount);
      if (r) codes = r;
      else err('legacyCode', `มี ${pieceCount} ${isKit ? 'ชุด' : 'ชิ้น'} แต่หมายเลขไม่เป็นช่วงที่จำนวนตรงกัน เช่น …(001-${String(pieceCount).padStart(3, '0')})`);
    }
  }
  if (codes.length) {
    for (const c of codes) if (ctx.codeTaken(c)) err('legacyCode', `หมายเลข ${c} มีในทะเบียนแล้ว`);
    const y = yearFromCode(legacyRaw);
    if (y && Number.isInteger(fiscalYear) && y.year !== fiscalYear)
      warn('legacyCode', `ปีจากหมายเลข (${y.year}) ไม่ตรงกับปีงบที่กรอก (${fiscalYear})`);
  }

  // สถานที่: เลือกจากรายการ หรือข้อความที่ระบบจับคู่ห้องให้ (จับคู่ไม่ได้ = เก็บข้อความไว้ก่อน)
  let locationId = input.locationId ?? null;
  let locationRaw: string | null = null;
  const locText = locationText(input);
  if (!locationId && locText) {
    const hit = ctx.resolveLocation(locText);
    locationId = hit.id;
    locationRaw = locText;
    if (!hit.id) warn('location', `ไม่พบ "${locText}" ในรายการห้อง เก็บเป็นข้อความไว้ก่อน`);
  }

  if (problems.some(p => p.level === 'error')) return { plan: null, problems };
  const unit = price.satang!;
  const total = unit * quantity;
  const pieces: PlannedPiece[] = [];
  for (let i = 0; i < quantity; i++) pieces.push({ name, cost: unit, legacy: codes[i] ?? null, legacyExact: true, pieceNo: i + 1 });
  return {
    plan: {
      row: input.row,
      fiscalYear,
      fund,
      method: s(input.method, 60) || null,
      contractNo: s(input.contractNo, 80) || null,
      receivedDate,
      kind,
      name,
      categoryId: cat!.id,
      categoryCode: cat!.code,
      orgId: org!.id,
      orgAbbr: org!.abbr,
      locationId,
      locationRaw,
      custodian: s(input.custodian, 120) || null,
      unitWord: s(input.unitWord, 30) || (isKit ? 'ชุด' : null),
      legacyFormat: codeFormat(legacyRaw),
      total,
      pieces,
      kitItems,
    },
    problems,
  };
}

// ตรวจทั้งชุด (ไฟล์ Excel) · หมายเลขเดิมซ้ำกันเองในไฟล์ก็ผิด
export function checkBatch(inputs: LineInput[], ctx: EntryContext) {
  const seen = new Map<string, number | undefined>();
  const plans: PlannedLine[] = [];
  const problems: Problem[] = [];
  for (const input of inputs) {
    const r = checkLine(input, ctx);
    problems.push(...r.problems);
    if (!r.plan) continue;
    let dup = false;
    for (const p of r.plan.pieces) {
      if (!p.legacy || !p.legacyExact) continue;
      if (seen.has(p.legacy)) {
        problems.push({ row: input.row, level: 'error', field: 'legacyCode', message: `หมายเลข ${p.legacy} ซ้ำกับแถว ${seen.get(p.legacy)} ในไฟล์นี้` });
        dup = true;
      }
    }
    if (dup) continue;
    for (const p of r.plan.pieces) if (p.legacy && p.legacyExact) seen.set(p.legacy, input.row);
    plans.push(r.plan);
  }
  const errors = problems.filter(p => p.level === 'error').length;
  return {
    plans,
    problems,
    errors,
    warnings: problems.length - errors,
    pieces: plans.reduce((t, p) => t + p.pieces.length, 0),
    total: plans.reduce((t, p) => t + p.total, 0),
  };
}

// ---------- แม่แบบ Excel: 1 แถว = 1 รายการจัดซื้อ ----------
export const TEMPLATE_SHEET = 'รายการ';
export const TEMPLATE_COLUMNS: { key: keyof LineInput; header: string; width: number; note: string; alias?: string }[] = [
  { key: 'fiscalYear', header: 'ปีงบประมาณ*', width: 12, note: 'ปี พ.ศ. เช่น 2569' },
  { key: 'fund', header: 'ประเภทงบ*', alias: 'แหล่งเงิน*', width: 20, note: 'เงินงบประมาณแผ่นดิน หรือ เงินรายได้' },
  { key: 'method', header: 'วิธีได้มา', width: 12, note: 'เช่น ซื้อ / รับบริจาค / รับโอน' },
  { key: 'contractNo', header: 'เลขที่สัญญา/หนังสือ', width: 18, note: '' },
  { key: 'receivedDate', header: 'วันที่ตรวจรับ', width: 14, note: 'วันที่ใน Excel หรือ 2569-11-10' },
  { key: 'name', header: 'ชื่อรายการ*', width: 40, note: 'ชื่อชุด ถ้าเป็นชุด' },
  { key: 'category', header: 'หมวด*', width: 10, note: '01–12 ดูชีต "หมวดและสาขา"' },
  { key: 'quantity', header: 'จำนวน*', width: 9, note: 'จำนวนชิ้น (หรือจำนวนชุด)' },
  { key: 'unitWord', header: 'หน่วยนับ', width: 10, note: 'เช่น เครื่อง / ตัว / ชุด' },
  { key: 'unitPrice', header: 'ราคาต่อหน่วย (บาท)*', width: 18, note: 'ต่อชิ้น หรือต่อชุด · ทศนิยมไม่เกิน 2' },
  { key: 'branch', header: 'สาขา*', width: 10, note: 'ตัวย่อ เช่น วค / วอ / สนง' },
  { key: 'location', header: 'สถานที่ (อาคาร ห้อง)', width: 22, note: 'เช่น อ.14 ห้อง 1431' },
  { key: 'custodian', header: 'ผู้ถือครอง', width: 16, note: '' },
  { key: 'legacyCode', header: 'หมายเลข KSU/หมายเลขเดิม', width: 34, note: 'หลายชิ้นใส่เป็นช่วง เช่น …(001-003)' },
  { key: 'kitItems', header: 'ของในชุด (คั่นด้วย ;)', alias: 'ชิ้นย่อยในชุด (คั่นด้วย ;)', width: 34, note: 'เฉพาะชุด เช่น จอ; CPU · 1 ชุด = 1 ชิ้น 1 เลข' },
];

// ค่าในเซลล์ Excel (ExcelJS) → ข้อความ · วันที่ → ปปปป-ดด-วว (ค.ศ. ตาม Excel)
export function cellText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    const o = v as Record<string, any>;
    if ('result' in o) return cellText(o.result);
    if ('richText' in o) return (o.richText as { text: string }[]).map(t => t.text).join('');
    if ('text' in o) return String(o.text);
    return '';
  }
  return String(v);
}
// วันที่: รับ ค.ศ. หรือ พ.ศ. (ปีเกิน 2400 ถือเป็น พ.ศ. แปลงเป็น ค.ศ.)
export function normalizeDate(raw: string): string {
  const t = raw.trim();
  const m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return t;
  const y = Number(m[1]) > 2400 ? Number(m[1]) - 543 : Number(m[1]);
  return `${y}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}

// แถวจากชีต (แถวที่ 1 = หัวตาราง) → รายการที่จะตรวจ · แถวว่างข้าม
export function rowsToInputs(rows: { row: number; values: unknown[] }[]): { inputs: LineInput[]; headerError: string | null } {
  const header = rows.find(r => r.row === 1);
  const got = TEMPLATE_COLUMNS.map((_, i) => cellText(header?.values[i]).trim());
  const bad = TEMPLATE_COLUMNS.findIndex((c, i) => got[i] !== c.header && got[i] !== c.alias); // alias = หัวคอลัมน์ของแม่แบบรุ่นก่อน
  if (!header || bad >= 0)
    return { inputs: [], headerError: `หัวตารางไม่ตรงแม่แบบ (คอลัมน์ที่ ${bad + 1} ควรเป็น "${TEMPLATE_COLUMNS[Math.max(bad, 0)].header}") · ดาวน์โหลดแม่แบบใหม่แล้วกรอกตามนั้น` };
  const inputs: LineInput[] = [];
  for (const r of rows) {
    if (r.row === 1) continue;
    const cells = TEMPLATE_COLUMNS.map((c, i) => (c.key === 'unitPrice' && typeof r.values[i] === 'number' ? r.values[i] : cellText(r.values[i]).trim()));
    if (cells.every(v => v === '' || v === null)) continue;
    const get = (key: keyof LineInput) => cells[TEMPLATE_COLUMNS.findIndex(c => c.key === key)] as any;
    const kitItems = String(get('kitItems') ?? '');
    inputs.push({
      row: r.row,
      fiscalYear: String(get('fiscalYear')),
      fund: String(get('fund')),
      method: String(get('method')),
      contractNo: String(get('contractNo')),
      receivedDate: normalizeDate(String(get('receivedDate'))),
      kind: splitKitItems(kitItems).length ? 'kit' : 'lot',
      name: String(get('name')),
      category: String(get('category')),
      quantity: String(get('quantity')),
      unitWord: String(get('unitWord')),
      unitPrice: get('unitPrice'),
      branch: String(get('branch')),
      location: String(get('location')),
      custodian: String(get('custodian')),
      legacyCode: String(get('legacyCode')),
      kitItems,
    });
  }
  return { inputs, headerError: null };
}
