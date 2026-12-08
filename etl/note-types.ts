// บันทึกการดำเนินการ: จัดประเภทข้อความที่เจ้าหน้าที่จดไว้ (โน้ตนอกตารางใน Excel และบันทึกที่เพิ่มในเว็บ)
// ฟังก์ชันล้วน ใช้ทั้งตอนนำเข้าไฟล์และในหน้าเว็บ · ข้อความเดียวมีได้หลายประเภท
import { BRANCH_NOTES, HIDDEN_OVERRIDES, HIDDEN_PEOPLE, NOTE_OVERRIDES, hashText } from './note-overrides';

export type LogType = 'history' | 'reason' | 'order' | 'todo' | 'place' | 'fix' | 'doc' | 'entry' | 'detail' | 'other';
export const LOG_TYPES: { key: LogType; label: string; help: string; tone: string }[] = [
  { key: 'history', label: 'ประวัติ', help: 'เรื่องที่เกิดขึ้นแล้ว: รับโอน ย้าย แทงชำรุด นำกลับมาใช้ จำหน่าย', tone: 'bg-sky-50 text-sky-700' },
  { key: 'reason', label: 'สาเหตุ', help: 'ทำไมถึงเป็นแบบนั้น (เนื่องจาก / เพราะ)', tone: 'bg-violet-50 text-violet-700' },
  { key: 'order', label: 'คำสั่ง/ข้อตกลง', help: 'ใครให้ทำอะไร หรือตกลงกันไว้ว่าอย่างไร', tone: 'bg-indigo-50 text-indigo-700' },
  { key: 'todo', label: 'งานค้าง', help: 'ยังต้องทำหรือต้องตรวจอีก (ปิดได้เมื่อทำแล้ว)', tone: 'bg-amber-50 text-amber-800' },
  { key: 'place', label: 'ที่อยู่/ผู้ดูแลจริง', help: 'ของอยู่ที่ไหนจริง อยู่กับใคร แยกกี่ตัวต่อห้อง', tone: 'bg-emerald-50 text-emerald-700' },
  { key: 'fix', label: 'เลขผิด/แก้ข้อมูล', help: 'หมายเลขผิด ซ้ำ ไม่มีหมายเลข หรือแก้ข้อมูลในทะเบียน', tone: 'bg-rose-50 text-rose-700' },
  { key: 'doc', label: 'เอกสาร/สัญญา/โครงการ', help: 'เลขหนังสือ สัญญาซื้อ ชื่อโครงการจัดซื้อ', tone: 'bg-slate-100 text-slate-700' },
  { key: 'entry', label: 'บันทึกการลงข้อมูล', help: 'บันทึกของคนกรอกไฟล์ เช่น เริ่มลงข้อมูลปีไหน ลงตามคอมเมนต์ของใคร', tone: 'bg-slate-100 text-slate-500' },
  { key: 'detail', label: 'รายละเอียดเพิ่ม', help: 'ส่วนประกอบ ยี่ห้อ หรือข้อความต่อจากชื่อรายการ', tone: 'bg-teal-50 text-teal-700' },
  { key: 'other', label: 'อื่นๆ', help: 'ยังจัดไม่ได้', tone: 'bg-slate-100 text-slate-500' },
];
export const LOG_TYPE_LABEL = Object.fromEntries(LOG_TYPES.map(t => [t.key, t.label])) as Record<LogType, string>;
export const isLogType = (v: string): v is LogType => LOG_TYPES.some(t => t.key === v);

// กฎจากคำในข้อความ (ใช้เมื่อไม่มีในตารางที่ตรวจด้วยมือ)
const RULES: [LogType, RegExp][] = [
  ['history', /รับโอน|ย้ายมาจาก|ปี\s?\d+\s?ย้ายไป|แทงชำรุด(ปี|ใน|แล้ว)|สาขา\S*แทงชำรุด|นำกลับมาใช|นำกับคืน|นำกลับคืน|จำหน่ายแล้ว|ขายทอดตลาด|บริจาค|ชื่ออันเดิม|รื้อถอน|พบซาก|^\*?\*?เดิมมี|ชำรุดแล้ว|ซื้ออุปกรณ์|ชื้ออุปกรณ์|มาพร้อม|ปรับใหม่แล้ว/],
  ['reason', /เนื่องจาก|เพราะ|จึง|ครบกำหนด|ใช้งานไม่ได้|ใช้งานได้อยู่แต่|ใช้ได้แต่/],
  ['order', /ให้(?!บริการ)|จะขอ|จะให้|ขอให้|ขอย้าย|ยังให้คง|หารือ/],
  ['todo', /ทวนสอบ(?!ข้อมูลแล้ว)|ตรวจสอบ|ยืนยัน|ถาม|หาซาก|ต้องหา|อีกครั้ง|อีกรอบ|หรือไม่|ทำไม|ขอดูต้นเรื่อง|ดูที่|อยาลืม|อย่าลืม/],
  ['place', /อยู่กับ|อยู่ตึก|อยู่อ\.|อยู่ |อยู่สาขา|ห้อง|อาคาร|ตึก|ใต้อาคาร|ศูนย์คอม|=\s?\d+\s?ตัว|\d+\s?ตัว\s?และ|ช๊อป|^\d+ ตัว$|^[ก-๙]{2,6}\s?\d+\s?ตัว$|มีแต่/],
  ['fix', /เลขที่|เลขครุภัณฑ์|ซ้ำ|ลำดับที่|แก้ไข|ปรับข้อมูล|ไม่มีหมายเลข|ไม่มีหก|เรียงเลข|เขียนหมายเลข|เขียนไม่|หมายเลขครุภัณห์|^\d{4}-\d{4}-|สลับกับ|ไม่ตรงกับ|ลงหมวด|คงเหลือ \d+ ตัว/],
  ['doc', /หนังสือ|สัญญา|พส\s?-?\d*|ลว\.?\s?\d|ลงวันที่|ตำบลกาฬสินธุ์/],
  ['entry', /ลงข้อมูล|คีย์ข้อมูล|คอมเม้น|เริ่มข้อมูล|เพื่อใส่แล้ว|ไม่นำรวม|รายการชำรุด\s?ปี|^\+$|หมวด\(กลุ่ม|พี่[ก-๙]{1,4}เขียน|ปรับข้อมูลให้ตรงแล้ว|แก้ไขแล้ว/],
  ['detail', /ครุภัณฑ์ประกอบ|ไลน์เซ็น|ยี่ห้อ|ชุดทดลอง|ศึกษาการ|ตำบลกาฬสินธุ์|ลิขสิทธิ์|^รายละเอียดเพิ่ม:/],
];
// ผลตรวจคำเดียวจากชีตชำรุด (ชำรุด / ไม่พบ …) = เรื่องที่เกิดขึ้นแล้ว
const CHECK_RESULT = /^(ชำรุด|ชรุด|ชำรุด\d{2}|ไม่พบ|ไม่เจอ|หาไม่เจอ|ไม่เจอร์\/ชำรุด)$/;
// ไม่ใช่บันทึก: หน่วยนับ ตัวเลขลอยๆ สูตรเสีย
const NOT_A_NOTE = /^(ตัว|ชุด|เครื่อง|ดครื่อง|ครื่อง|จอ|คัน|ตู้|อัน|งาน|เมคคา|คจก|#REF!|[\d.,]+)$/;

export const normalizeNote = (text: string) => text.replace(/\s+/g, ' ').trim();
export const isNoteWorthy = (text: string) => {
  const t = normalizeNote(text);
  return t.length > 0 && !NOT_A_NOTE.test(t);
};

// "อ." และ "พี่" อยู่ติดคำก่อนหน้าได้ · "อ " (เว้นวรรค) ต้องไม่อยู่ท้ายคำอื่น (กัน "หาไม่เจอ ต้อง…")
const PERSON = /(?:(?<![ก-๙])อ\s|อ\.\s?|พี่)([ก-๙]{2,})/g;
const NOT_PERSON = /^(โรงงาน|การผลิต|ปฏิบัติ|เครื่อง|คอม|สนง|ไฟฟ้า|พส)/;
export function peopleIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(PERSON)) {
    if (NOT_PERSON.test(m[1])) continue;
    const name = m[1].replace(/(แจ้ง|จะ|จำ|ด้วย|ปจ้ง|และ|เขียน|ยัง|ให้|พบ|ไว้|อีก|ตรวจ).*$/, '');
    const who = `${m[0].startsWith('พี่') ? 'พี่' : 'อ.'}${name}`;
    if (name.length >= 2 && !out.includes(who)) out.push(who);
  }
  for (const [len, h, teacher] of HIDDEN_PEOPLE) {
    for (let i = 0; i + len <= text.length; i++) {
      const w = text.slice(i, i + len);
      if (hashText(w) !== h) continue;
      const who = teacher ? `อ.${w.slice(1)}` : w;
      if (!out.includes(who)) out.push(who);
      break;
    }
  }
  return out;
}
// ปีงบที่พูดถึง: "ปี69" "งปม 67" "ปีงบประมาณ 2567" → พ.ศ. 4 หลัก
export function yearsIn(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/(?:งปม|ปีงปม|ปีงบประมาณ|ปี)\s?(\d{2,4})/g)) {
    let y = Number(m[1]);
    if (y < 100) y += 2500;
    if (y >= 2550 && y <= 2575 && !out.includes(y)) out.push(y);
  }
  return out;
}

export function classifyNote(text: string): { types: LogType[]; years: number[]; people: string[] } {
  const t = normalizeNote(text);
  let types: LogType[] | undefined = NOTE_OVERRIDES[t];
  if (!types) {
    const h = hashText(t);
    types = HIDDEN_OVERRIDES.find(([len, hh]) => len === t.length && hh === h)?.[2];
  }
  // ข้อความยาวที่ตรวจไว้: เทียบจากต้นข้อความ
  if (!types) for (const [k, v] of Object.entries(NOTE_OVERRIDES)) if (k.length > 40 && t.startsWith(k)) types = v;
  if (!types) for (const [len, h, v] of HIDDEN_OVERRIDES) if (len > 40 && t.length > len && hashText(t.slice(0, len)) === h) types = v;
  if (!types) types = CHECK_RESULT.test(t) ? ['history'] : RULES.filter(([, rx]) => rx.test(t)).map(([k]) => k);
  if (!types.length) types = ['other'];
  return { types: [...types], years: yearsIn(t), people: peopleIn(t) };
}

// ช่องสาขาที่เขียนข้อความต่อท้าย เช่น "วฟ (อยู่กับ อ.สมชาย)" → บันทึก "อยู่กับ อ.สมชาย"
export function branchNote(raw: string): string | null {
  const t = normalizeNote(raw);
  const hit = BRANCH_NOTES[t];
  if (hit) return hit[1];
  return t.match(/^\S+?\s?\((อยู่กับ[^()]+)\)$/)?.[1] ?? null;
}
