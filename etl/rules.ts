// กฎแปลงข้อมูลจากไฟล์ Excel ของงานพัสดุ → ข้อมูลมีโครงสร้าง (ฟังก์ชันล้วน ทดสอบแยกได้)
// ทุกกฎที่ "เดา" ความหมาย ต้องบอกในผลลัพธ์ว่าเดาจากอะไร เพื่อให้หน้าเว็บแสดงว่า "รอยืนยัน"

// ---------- เงิน: สตางค์จำนวนเต็มเสมอ ----------
export function toSatang(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(String(value).replace(/[,\s]/g, ''));
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100);
}
// แบ่งยอดให้ n ส่วน รวมกลับเท่าเดิมทุกสตางค์ (เศษไปอยู่ส่วนแรกๆ)
export function splitEvenly(total: number, n: number): number[] {
  if (n <= 0) return [];
  const base = Math.floor(total / n),
    extra = total - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < extra ? 1 : 0));
}

// ---------- สาขา (8 หน่วยตามเอกสารตัวย่อของเจ้าหน้าที่พัสดุ) ----------
export const BRANCHES = [
  { code: 'CPE', abbr: 'วค', name: 'สาขาวิชาวิศวกรรมคอมพิวเตอร์' },
  { code: 'EE', abbr: 'วฟ', name: 'สาขาวิชาวิศวกรรมไฟฟ้า' },
  { code: 'AGE', abbr: 'คจก', name: 'สาขาวิชาวิศวกรรมเครื่องจักรกลเกษตร' },
  { code: 'ME', abbr: 'วคม', name: 'สาขาวิชาวิศวกรรมเครื่องกลและเมคคาทรอนิกส์' },
  { code: 'IE', abbr: 'วอ', name: 'สาขาวิชาวิศวกรรมอุตสาหการ' },
  { code: 'LOG', abbr: 'วล', name: 'สาขาวิชาวิศวกรรมโลจิสติกส์และเทคโนโลยีขนส่ง' },
  { code: 'DES', abbr: 'ออกแบบ', name: 'สาขาวิชานวัตกรรมการออกแบบและสถาปัตยกรรม' },
  { code: 'OFF', abbr: 'สนง', name: 'สำนักงานคณบดี' },
] as const;
export type BranchCode = (typeof BRANCHES)[number]['code'];

function identifyBranch(text: string): BranchCode | null {
  const t = text.replace(/\./g, ' ');
  const word = (codes: string) => new RegExp('(^|[^\\p{L}\\p{N}])(' + codes + ')(?=$|[^\\p{L}\\p{N}])', 'u').test(t);
  if (word('วคม|วศค|มค') || /เครื่องกล|เมคคา|หุ่นยนต์/.test(t)) return 'ME';
  if (word('สนง|สนอ|ควอ|สนงควอ') || /สนง|สำนักงาน|คณบดี|ส่วนกลาง|สโมสร/.test(t)) return 'OFF';
  if (word('วฟ') || /ไฟฟ้า/.test(t)) return 'EE';
  if (word('วค') || /คอมพิว|วิศวะคอม/.test(t)) return 'CPE';
  if (word('วอ') || /อุตสาหการ|การผลิต|ช่างกล/.test(t)) return 'IE';
  if (word('วล|วย') || /โลจิส|ขนส่ง/.test(t)) return 'LOG';
  if (word('คจก') || /เกษตร/.test(t)) return 'AGE';
  if (word('นอส') || /ออกแบบ|ออบแบบ|สถาปัตย/.test(t)) return 'DES';
  return null;
}
// ช่องสาขา → สาขามาตรฐาน · เขียนหลายสาขา (วค/วฟ) = ของใช้ร่วม: สาขาแรกเป็นเจ้าของ ที่เหลือเก็บใน shared
export function normalizeBranch(raw: string): { code: BranchCode | null; shared: BranchCode[]; raw: string } {
  const text = (raw ?? '').trim();
  if (!text) return { code: null, shared: [], raw: text };
  const parts = text
    .split(/[/,+]|และ/)
    .map(p => identifyBranch(p.trim()))
    .filter((x): x is BranchCode => !!x);
  const unique = [...new Set(parts)];
  if (unique.length) return { code: unique[0], shared: unique.slice(1), raw: text };
  const whole = identifyBranch(text);
  return { code: whole, shared: [], raw: text };
}

// ---------- หมวด: ชีตในไฟล์ = หมวดครุภัณฑ์ตามกรมบัญชีกลาง ----------
// อายุการใช้งาน = ค่าตั้งต้นของเดโม (ยังไม่ได้ยืนยันกับงานบัญชี) แก้ได้ที่หน้า "ตั้งค่า"
export const CATEGORIES = [
  { code: '01', short: 'สำนักงาน', name: 'ครุภัณฑ์สำนักงาน', life: 8, sheet: /^สำนักงาน/ },
  { code: '02', short: 'คอมพิวเตอร์', name: 'ครุภัณฑ์คอมพิวเตอร์', life: 5, sheet: /^คอม/ },
  { code: '03', short: 'โฆษณาฯ', name: 'ครุภัณฑ์โฆษณาและเผยแพร่', life: 5, sheet: /^โฆษณา/ },
  { code: '04', short: 'วิทยาศาสตร์ฯ', name: 'ครุภัณฑ์วิทยาศาสตร์และการแพทย์', life: 8, sheet: /^วิทยาศาสตร์/ },
  { code: '05', short: 'ไฟฟ้าฯ', name: 'ครุภัณฑ์ไฟฟ้าและวิทยุ', life: 8, sheet: /^ไฟฟ้า/ },
  { code: '06', short: 'การศึกษา', name: 'ครุภัณฑ์การศึกษา', life: 8, sheet: /^การศึกษา/ },
  { code: '07', short: 'การเกษตร', name: 'ครุภัณฑ์การเกษตร', life: 8, sheet: /^เกษตร/ },
  { code: '08', short: 'โรงงาน', name: 'ครุภัณฑ์โรงงาน', life: 10, sheet: /^โรงงาน/ },
  { code: '09', short: 'งานบ้านงานครัว', name: 'ครุภัณฑ์งานบ้านงานครัว', life: 5, sheet: /^งานครัว/ },
  { code: '10', short: 'สำรวจ', name: 'ครุภัณฑ์สำรวจ', life: 8, sheet: /^สำรวจ/ },
  { code: '11', short: 'ยานพาหนะ', name: 'ครุภัณฑ์ยานพาหนะและขนส่ง', life: 8, sheet: /^ยานพาหนะ/ },
  { code: '12', short: 'ไม่มีตัวตน', name: 'สินทรัพย์ไม่มีตัวตน (โปรแกรมคอมพิวเตอร์)', life: 5, sheet: /^ไม่มีตัวตน/ },
] as const;
export const categoryOfSheet = (sheet: string) => CATEGORIES.find(c => c.sheet.test(sheet.trim())) ?? null;
// เดาหมวดจากชื่อรายการ (ใช้กับรายการในชีตชำรุดที่หมายเลขไม่บอกหมวด) · ผลเดาต้องให้คนตรวจ
const NAME_RULES: [RegExp, string][] = [
  [/คอมพิวเตอร์|คอมฯ|โน[๊้]ตบุ[๊้]?ค|notebook|monitor|จอคอม|สำรองไฟ|ups|syndome|เครื่องพิมพ์|printer|optiplex/i, '02'],
  [/โปรเจค|projector|ไมโครโฟน|ลำโพง|ขยายเสียง|กล้อง|มัลติมิ?เดีย/i, '03'],
  [/ผ้าม่าน|ม่าน|ตู้เย็น|หม้อ|เตาไฟฟ้า/, '09'],
  [/แทรกเตอร์|รถไถ|เครื่องยนต์|ดีเซล|แก๊สโซลีน|คูโบต้า/, '07'],
  [/เครื่องกลึง|เครื่องไส|เจียร|มิลลิ่ง|เครื่องมิล|แกะสลัก|ปั๊มโลหะ|เครื่องเจาะ|เครื่องเชื่อม|หัวจับ|ไมโครมิเตอร์|เวอร์เนีย|วัดความเรียบ|วัดความแข็ง|ล้อวัด/, '08'],
  [/เครื่องชั่ง|กระบอกตวง|วัดอุณหภูมิ|วัดคุณภาพน้ำ/, '04'],
  [/ชุดทดลอง|ชุดสาธิต|ชุดฝึก|หุ่นยนต์|ไฮดรอ|hidrolic|นิวเม|เมติกส์/i, '06'],
  [/ไฟฟ้า|ขึ้นเสา|ควบคุมไฟ/, '05'],
  [/เก้าอี้|โต๊ะ|ตู้เก็บ|ตู้เอกสาร|ปรับอากาศ|ทำความเย็น|พัดลม|กระเบื้อง/, '01'],
];
export const categoryFromName = (name: string) => NAME_RULES.find(([re]) => re.test(name ?? ''))?.[1] ?? null;
export type SheetKind = 'register' | 'damaged' | 'converted' | 'skip';
export function sheetKind(sheet: string): SheetKind {
  const s = sheet.trim();
  if (/ชำรุด/.test(s)) return 'damaged';
  if (/วัสดุฝึก/.test(s)) return 'converted';
  if (categoryOfSheet(s)) return 'register';
  return 'skip';
}
// ปีที่ชีตชำรุดระบุ (ชำรุด งปม2569 / งปม 2568 / งปม67 / ปี 66)
export function sheetYear(sheet: string): number | null {
  const m = sheet.match(/(25\d{2}|\d{2})\s*$/);
  if (!m) return null;
  return m[1].length === 4 ? Number(m[1]) : 2500 + Number(m[1]);
}

// ---------- หมายเลขครุภัณฑ์เดิม: รูปแบบ ปีที่ได้มา และรหัสกลุ่มย่อย ----------
export type CodeFormat = 'ksu' | 'gov4' | 'gov3' | 'college' | 'mks' | 'short' | 'none' | 'other';
export const CODE_FORMATS: Record<CodeFormat, string> = {
  ksu: 'KSU… (รูปแบบใหม่ของมหาวิทยาลัย)',
  gov4: '4154-4331-… (4 หลักขึ้นต้น)',
  gov3: '255-034-… (3 หลักขึ้นต้น)',
  college: 'วข.กส. … (สมัยวิทยาลัย)',
  mks: 'มกส. …',
  short: 'เลขสั้น เช่น 5/2524',
  none: 'ไม่มีหมายเลข',
  other: 'รูปแบบอื่น',
};
export function codeFormat(code: string): CodeFormat {
  const c = (code ?? '').trim();
  if (!c || /ไม่มี|ไม่กำหนด/.test(c)) return 'none';
  if (/^KSU/i.test(c)) return 'ksu';
  if (/^\d{4}-\d{4}-/.test(c)) return 'gov4';
  if (/^\d{3}-\d{2,3}-/.test(c)) return 'gov3';
  if (/^วข/.test(c)) return 'college';
  if (/^มกส/.test(c)) return 'mks';
  if (/^\d{1,4}\/\d{2,4}$/.test(c)) return 'short';
  return 'other';
}
const plausible = (y: number, maxYear: number) => (y >= 2500 && y <= maxYear ? y : null);
// ปีงบที่ได้มา อ่านจากหมายเลข · คืน rule ที่ใช้ เพื่อแสดงที่มา
// KSU + เลข 1 หลัก + ปป (KSU1/2/3): ปป = ปีงบที่ได้มา (ผู้ใช้ยืนยัน 14 พ.ย. 2569) · รูปแบบอื่นยังเป็นการอนุมาน รอเจ้าหน้าที่ยืนยัน
export type YearFromCode = { year: number; rule: string; confirmed: boolean };
export function yearFromCode(code: string, maxYear = 2569): YearFromCode | null {
  const c = (code ?? '').trim();
  let m: RegExpMatchArray | null;
  if ((m = c.match(/^KSU\s*([1-9])(\d{2})/i))) {
    const y = plausible(2500 + Number(m[2]), maxYear);
    return y ? { year: y, rule: 'KSU' + m[1] + 'ปป', confirmed: true } : null;
  }
  if ((m = c.match(/^4([1-4])(\d{2})-\d{4}-/))) {
    const y = plausible(2500 + Number(m[2]), maxYear);
    return y ? { year: y, rule: '4' + m[1] + 'ปป-', confirmed: false } : null;
  }
  if ((m = c.match(/^2(\d{2})-\d{2,3}-/))) {
    const y = plausible(2500 + Number(m[1]), maxYear);
    return y ? { year: y, rule: '2ปป-', confirmed: false } : null;
  }
  if ((m = c.match(/^วข\.?\s*กส\.?\s*(\d{2})\s*\//))) {
    const y = plausible(2500 + Number(m[1]), maxYear);
    return y ? { year: y, rule: 'วข.กส.ปป/', confirmed: false } : null;
  }
  if ((m = c.match(/^มกส.*\/(\d{2})\s*$/))) {
    const y = plausible(2500 + Number(m[1]), maxYear);
    return y ? { year: y, rule: 'มกส…/ปป', confirmed: false } : null;
  }
  if ((m = c.match(/^\d{1,4}\/(25\d{2})$/))) {
    const y = plausible(Number(m[1]), maxYear);
    return y ? { year: y, rule: 'เลข/ปปปป', confirmed: false } : null;
  }
  return null;
}
// ประเภทงบที่ยืนยันแล้ว: KSU1ปป = เงินงบประมาณแผ่นดิน · KSU2ปป = เงินรายได้ (เจ้าหน้าที่พัสดุคณะยืนยัน ประชุม 15 พ.ย. 2569)
export const FUNDS: Record<string, { name: string; short: string }> = {
  land: { name: 'เงินงบประมาณแผ่นดิน', short: 'แผ่นดิน' },
  income: { name: 'เงินรายได้', short: 'รายได้' },
};
// ประเภทงบจากหมายเลข · KSU3… และหลักที่ 2 ของ 41…/42… ยังไม่ทราบความหมาย → แยกกลุ่มไว้ ไม่เดา
export function fundFromCode(code: string): string | null {
  const c = (code ?? '').trim();
  const k = c.match(/^KSU\s*([1-9])\d{2}/i);
  if (k) return k[1] === '1' ? 'land' : k[1] === '2' ? 'income' : `KSU${k[1]}`;
  const f = c.match(/^4([1-4])\d{2}-\d{4}-/);
  return f ? `4${f[1]}` : null;
}
// ชื่อของกลุ่มที่ยังไม่ทราบ (เช่น KSU3 / 41)
export const unknownFundName = (key: string) => `ยังไม่ทราบประเภทงบ (หมายเลขขึ้นต้น ${key}…)`;
// รหัสกลุ่มย่อยในหมายเลข (เช่น -071- โต๊ะ/เก้าอี้, -060- คอมพิวเตอร์) ใช้จัดหมวดให้รายการในชีตชำรุด
export function classSegment(code: string): string | null {
  const c = (code ?? '').trim();
  const m = c.match(/^(?:KSU\s*\d{3}|\d{4})-[\d.]+-(\d{3})-/i);
  return m ? m[1] : null;
}

// ---------- ช่วงรหัส: แตกเป็นหมายเลขรายชิ้น (เฉพาะที่จำนวนตรงกับช่วง) ----------
const pad = (n: number, width: number) => String(n).padStart(width, '0');
// หมายเลขชุดเดียวกัน (ล็อตเดียวกัน) = ตัดเลขชิ้นท้ายสุดออก เช่น KSU266-1610-071-117-035(035) → KSU266-1610-071-117-#(035)
export const codeFamily = (code: string) => code.replace(/\s+/g, '').replace(/\d+(\(\d+\))$/, '#$1');

export function expandRange(code: string, quantity: number): string[] | null {
  const c = (code ?? '').trim().replace(/\s+/g, ' ');
  if (quantity < 2) return null;
  const fits = (from: number, to: number) => to - from + 1 === quantity;
  let m: RegExpMatchArray | null;
  // …-1(50)ถึง-50(50)  /  …-1(2)ถึง-2(2)
  if ((m = c.match(/^(.*-)(\d+)\((\d+)\)\s*ถึง\s*-?(\d+)\(\3\)$/))) {
    const [, head, a, total, b] = m;
    if (fits(+a, +b)) return Array.from({ length: quantity }, (_, i) => `${head}${+a + i}(${total})`);
  }
  // …-1-23(23-23)  →  …-i-23(23-23)
  if ((m = c.match(/^(.*-)1-(\d+)\((\d+)-(\d+)\)$/)) && +m[2] === quantity) {
    const [, head, n, x, y] = m;
    return Array.from({ length: quantity }, (_, i) => `${head}${i + 1}-${n}(${x}-${y})`);
  }
  // …(001-020)  /  …-001ถึง010  /  …001-010
  if ((m = c.match(/^(.*?)(\d+)\s*(?:-|ถึง)\s*(\d+)(\)?)$/))) {
    const [, head, a, b, tail] = m;
    if (fits(+a, +b) && a.length === b.length && a.length >= 2)
      return Array.from({ length: quantity }, (_, i) => `${head}${pad(+a + i, a.length)}${tail}`);
  }
  return null;
}

// ช่วงแบบเขียนเต็มสองฝั่ง "หมายเลขชิ้นแรก ถึง หมายเลขชิ้นสุดท้าย" (แบบที่ไฟล์ส่งออกจากระบบเขียน)
// เช่น "…-213-1(2) ถึง …-213-2(2)" / "…-199-1-23(23-23) ถึง …-199-23-23(23-23)"
// สองฝั่งต้องเหมือนกันทุกตัว ต่างกันแค่ตัวเลขชุดเดียว และนับได้ตรงจำนวนชิ้นพอดี ไม่งั้นไม่แตก
// ใช้ตอนจับคู่ไฟล์ที่นำเข้ากับของในระบบเท่านั้น (lib/staff-match) ไม่ได้ใช้ตอนอ่านไฟล์สร้างฐานข้อมูล
export function expandSpan(code: string, quantity: number): string[] | null {
  const side = (code ?? '').trim().replace(/\s+/g, ' ').split(/\s*ถึง\s*/);
  if (side.length !== 2 || !side[0] || !side[1] || quantity < 2) return null; // หมายเลขเดิมบางแบบมีเว้นวรรค เช่น "วข.กส.35/1 3431-001-001"
  const a = side[0].split(/(\d+)/);
  const b = side[1].split(/(\d+)/);
  if (a.length !== b.length) return null;
  const diff = a.flatMap((x, i) => (x !== b[i] ? [i] : []));
  if (diff.length !== 1 || diff[0] % 2 !== 1) return null; // ตำแหน่งคี่ของ split = ชุดตัวเลข
  const at = diff[0];
  const from = Number(a[at]);
  if (Number(b[at]) - from + 1 !== quantity) return null;
  return Array.from({ length: quantity }, (_, k) => a.map((x, j) => (j === at ? pad(from + k, a[at].length) : x)).join(''));
}

// ---------- สถานที่: ข้อความอิสระ → อาคาร > ชั้น > ห้อง ----------
export type ParsedLocation = {
  building: string | null;
  floor: string | null;
  room: string | null;
  confidence: 'room' | 'building' | 'none';
};
// ชื่ออาคารที่เขียนแบบไม่มีเลข (เรียงจากเฉพาะเจาะจงไปทั่วไป) · ชื่อมาตรฐานเป็นข้อเสนอ ต้องให้งานอาคารสถานที่ยืนยัน
const NAMED_BUILDINGS: [RegExp, string][] = [
  [/หลังอาคาร\s*14|ซ[๊็]?อ[บป]|ช็อป|shop/i, 'อาคารช็อป (หลังอาคาร 14)'],
  [/ปฏิบัติการวิศวกรรมการผลิต|วิศวกรรมการผลิต/, 'อาคารปฏิบัติการวิศวกรรมการผลิต'],
  [/โรง\s*ง?าน.{0,4}(วิศวะ?\s*คอม|สาขาคอม|วิศวคอม)|โรงงานวิศวกรรมคอม/, 'อาคารโรงงานวิศวกรรมคอมพิวเตอร์'],
  [/ยานยนต์สมัยใหม่/, 'อาคารยานยนต์สมัยใหม่'],
  [/เชื่อม/, 'อาคารปฏิบัติการงานเชื่อมและโลหะไฟฟ้า'],
  [/ช่างกล/, 'อาคารปฏิบัติการช่างกลโรงงาน'],
  [/โรง\s*ง?าน/, 'อาคารโรงงาน (ตรงข้ามประมง)'],
  [/วิศวกรรมกลาง/, 'อาคารวิศวกรรมกลาง'],
  [/ปฏิบัติการกลาง|ปฏิบัต[ิ]?การ\s*(ควอ|\(|ฯ?\s*$)|ปฏิบัตการ/, 'อาคารปฏิบัติการกลาง'],
  [/ปฏิบัติการวิศวกรรม/, 'อาคารปฏิบัติการวิศวกรรม'],
  [/อาคารวิศวกรรมไฟฟ้า|ปฏิบัติการฯ?\s*ไฟฟ้า/, 'อาคารวิศวกรรมไฟฟ้า'],
  [/complex/i, 'อาคาร Complex'],
  [/เครื่องจักรกลเกษตร|จักรกลเกษตร/, 'อาคารเครื่องจักรกลเกษตร'],
  [/สโมสร/, 'อาคารสโมสรนักศึกษา'],
  [/เรียนรวม/, 'อาคารเรียนรวม'],
  [/พืชศาสตร์/, 'อาคารพืชศาสตร์'],
  [/โรงอาหาร/, 'โรงอาหาร ควอ.'],
  [/ศูนย์วิจัย/, 'ศูนย์วิจัย ภูสิงห์'],
  [/ออกแบบ/, 'อาคารออกแบบ'],
  [/อ\.?\s*คอม/, 'อาคารคอมพิวเตอร์'],
  [/สนง\.?\s*(คณบดี|ควอ)|สำนักงานคณบดี|คณบดี/, 'สำนักงานคณบดี'],
];
export function cleanPlace(raw: string): string {
  return (raw ?? '')
    .replace(/\s+/g, ' ')
    .replace(/ปฎิ/g, 'ปฏิ')
    .replace(/อาจาย์/g, 'อาจารย์')
    .replace(/ห้อ(?=\s*\d|\s*[A-Za-z])/g, 'ห้อง')
    .replace(/ห้อง\s*ห้อง/g, 'ห้อง')
    .replace(/ขั้น(?=\s*\d)/g, 'ชั้น')
    .trim();
}
export function parseLocation(raw: string): ParsedLocation {
  const t = cleanPlace(raw);
  if (!t) return { building: null, floor: null, room: null, confidence: 'none' };
  let building: string | null = null;
  let num: string | null = null;
  const numbered = /หลังอาคาร/.test(t) ? null : t.match(/(?:^|[^ก-๙])(?:อ\.?|อาคาร)\s*(\d{1,2})(?!\d)/);
  if (numbered) {
    num = numbered[1];
    building = `อาคาร ${num}`;
  } else {
    for (const [re, name] of NAMED_BUILDINGS)
      if (re.test(t)) {
        building = name;
        break;
      }
  }
  let room: string | null = null;
  const roomNo = t.match(/ห้อง\s*([A-Za-z]{0,3}\s*\d{2,4}[A-Za-z]?)/);
  if (roomNo) room = roomNo[1].replace(/\s+/g, '').toUpperCase();
  else {
    const named = t.match(/(ห้อง\s*[ก-๙A-Za-z][^,()]*|Lab\s*[^,()]+|Coworking[^,()]*)/i);
    if (named)
      room = named[1]
        .replace(/ชั้น\s*\d+/, '')
        .replace(/\s*(?:อ\.|อาคาร)\s*\S*.*$/, '')
        .replace(/\s+/g, ' ')
        .trim();
    // เหลือแค่คำว่า "ห้อง" = ไม่รู้ว่าห้องไหน
    if (room && room.replace(/^ห้อง\s*/, '').length < 2) room = null;
  }
  // ห้อง 4 หลักขึ้นต้น 14 (เช่น ห้องประชุมพิกุลทอง 1422) อยู่อาคาร 14
  if (!building) {
    const r4 = t.match(/(?:^|\D)(14\d{2})(?!\d)/);
    if (r4) {
      building = 'อาคาร 14';
      num = '14';
      room = room && !/^\d/.test(room) ? r4[1] : room ?? r4[1];
    }
  }
  let floor: string | null = null;
  const fl = t.match(/ชั้น\s*(\d{1,2})/);
  if (fl && Number(fl[1]) >= 1 && Number(fl[1]) <= 9) floor = String(Number(fl[1]));
  // เลขห้องขึ้นต้นด้วยเลขอาคาร ตัวถัดไปคือชั้น เช่น อ.14 ห้อง 1431 → ชั้น 3 · อาคาร 4 ห้อง 421 → ชั้น 2
  else if (room && num && /^\d+$/.test(room) && room.startsWith(num) && room.length > num.length + 1)
    floor = room.charAt(num.length);
  const confidence = building && room ? 'room' : building ? 'building' : 'none';
  return { building, floor, room, confidence };
}

// ---------- หมายเหตุ: แยกข้อมูลที่ควรมีโครงสร้าง ----------
export type NoteFacts = {
  custodian: string | null;
  docRefs: string[];
  movement: string | null;
  damaged: boolean;
  missing: boolean;
};
export function noteFacts(texts: string[]): NoteFacts {
  const all = texts.filter(Boolean).join(' · ');
  const holder = all.match(/(?:อยู่กับ|ผู้ถือครอง|ผู้รับผิดชอบ|ใช้งานโดย)\s*[:：]?\s*((?:อ\.|อาจารย์|ผศ\.|รศ\.|ดร\.|นาย|นาง(?:สาว)?|น\.ส\.)?\s*[ก-๙]+)/);
  const docRefs = [
    ...all.matchAll(/(พส\s*[-–]?\s*\d*\s*\/\s*25\d{2}|อว\s*\d+(?:\.\d+)*\s*\/\s*\d+|ที่\s*[ก-ฮ]{1,4}\.?\s*\d+(?:\.\d+)*\s*\/\s*\d+)/g),
  ].map(m => m[1].replace(/\s+/g, ''));
  const move = all.match(/((?:รับ)?(?:โอน|ย้าย)[^·]*|เดิม(?:อยู่|ห้อง|เป็นของ)[^·]*|รายการเดิมเลขที่[^·]*)/);
  return {
    custodian: holder ? holder[1].replace(/\s+/g, ' ').trim() : null,
    docRefs: [...new Set(docRefs)],
    movement: move ? move[1].trim().slice(0, 200) : null,
    damaged: /แทงชำรุด|ชำรุด|ใช้งานไม่ได้|เสื่อมสภาพ/.test(all),
    missing: /ไม่เจอ|ไม่พบ|หาไม่เจอ|สูญหาย/.test(all),
  };
}

// ---------- รหัสครุภัณฑ์มาตรฐานใหม่ (ข้อเสนอ) ----------
// ENG-{หมวด 2 หลัก}-{ปีงบ 4 หลัก หรือ 0000 ถ้าไม่ทราบ}-{ลำดับ 4 หลัก}
export const newAssetCode = (category: string, year: number | null, seq: number) =>
  `ENG-${category}-${year ?? '0000'}-${String(seq).padStart(4, '0')}`;
