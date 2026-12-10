// เทียบชิ้นที่อ่านจากไฟล์ของงานพัสดุ กับครุภัณฑ์ที่มีในระบบแล้ว (ฟังก์ชันล้วน ไม่แตะฐานข้อมูล)
// ใช้ตอนเจ้าหน้าที่อัปโหลดไฟล์ "ครุภัณฑ์คงเหลือ" ทั้งไฟล์ซ้ำทุกปี: ของที่มีแล้วข้าม · ของใหม่นำเข้า · ที่ต่างแสดงให้ดูเฉยๆ ไม่แก้
import type { RawSheet } from '../etl/read';
import type { Piece } from '../etl/parse';
import { expandSpan, sheetKind } from '../etl/rules';

// ไฟล์แบบของเจ้าหน้าที่: มีชีตที่หัวตาราง (ใน 12 แถวแรก) ขึ้นด้วย "ลำดับ | หมายเลขครุภัณฑ์"
export const isStaffWorkbook = (sheets: RawSheet[]) =>
  sheets.some(s => s.rows.slice(0, 12).some(r => /ลำดับ/.test(String(r.v[0] ?? '')) && /หมายเลข/.test(String(r.v[1] ?? ''))));

export type Existing = {
  id: number;
  assetCode: string;
  name: string;
  cost: number;
  status: string;
  org: string;
  locationRaw: string | null;
  place?: string; // สถานที่แบบที่ไฟล์ส่งออกจากระบบเขียน (ห้องมาตรฐาน) · ไฟล์ส่งออกที่เอากลับมานำเข้าจะได้ไม่ขึ้นว่าต่าง
  category: string;
  sheet: string;
  group: string; // "ชนิด|ชื่อ" ของโครงการ/ล็อต/ชุดที่อยู่ ('' = ไม่อยู่ในกลุ่ม)
  exact: string[]; // หมายเลขเดิมรายชิ้น
  loose: string[]; // หมายเลขเดิมแบบช่วงที่แตกรายชิ้นไม่ได้ (ทุกชิ้นในแถวใช้ข้อความเดียวกัน)
};
export type MatchHow = 'code' | 'range' | 'new-code' | 'sheet-name-price' | 'name-price';
export type Match = { piece: Piece; asset: Existing | null; how: MatchHow | null };

// หมายเลขใหม่ของระบบในไฟล์ (ไฟล์ที่ส่งออกจากเว็บ เอากลับมาอัปโหลด): "ENG-01-2560-0001" หรือ "ENG-01-2560-0001 ถึง ENG-01-2560-0028"
const ENG = /ENG-\d{2}-\d{4}-(\d{4})/g;
export function newCodesIn(code: string): string[] {
  const found = [...code.matchAll(ENG)];
  if (found.length === 1) return [found[0][0]];
  if (found.length === 2 && found[0][0].slice(0, 12) === found[1][0].slice(0, 12)) {
    const prefix = found[0][0].slice(0, 12);
    const out: string[] = [];
    for (let n = Number(found[0][1]); n <= Number(found[1][1]) && out.length < 5000; n++) out.push(prefix + String(n).padStart(4, '0'));
    return out;
  }
  return found.map(f => f[0]);
}

export function matchPieces(pieces: Piece[], existing: Existing[]): Match[] {
  const used = new Set<Existing>();
  const index = (key: (a: Existing) => string[]) => {
    const m = new Map<string, Existing[]>();
    for (const a of existing) for (const k of key(a)) m.set(k, [...(m.get(k) ?? []), a]);
    return m;
  };
  const byExact = index(a => a.exact);
  const byLoose = index(a => a.loose);
  const byNewCode = index(a => [a.assetCode]);
  const noCode = existing.filter(a => !a.exact.length && !a.loose.length);
  const bySheetSig = new Map<string, Existing[]>();
  const bySig = new Map<string, Existing[]>();
  for (const a of noCode) {
    bySheetSig.set(`${a.sheet}|${a.name}|${a.cost}`, [...(bySheetSig.get(`${a.sheet}|${a.name}|${a.cost}`) ?? []), a]);
    bySig.set(`${a.name}|${a.cost}`, [...(bySig.get(`${a.name}|${a.cost}`) ?? []), a]);
  }
  const take = (list: Existing[] | undefined) => {
    const a = list?.find(x => !used.has(x));
    if (a) used.add(a);
    return a ?? null;
  };
  return pieces.map(p => {
    // หมายเลขใหม่ของระบบ (ไฟล์ที่ส่งออกจากเว็บ): ชิ้นที่ n ของแถว = รหัสลำดับที่ n
    const newCodes = newCodesIn(p.rowCode);
    if (newCodes.length) {
      const a = take(byNewCode.get(newCodes[Math.min(p.pieceNo, newCodes.length) - 1]));
      return { piece: p, asset: a, how: a ? 'new-code' : null };
    }
    const exact = p.legacy.filter(l => l.exact && l.code).map(l => l.code);
    const loose = p.legacy.filter(l => !l.exact && l.code).map(l => l.code);
    for (const c of exact) {
      const a = take(byExact.get(c)) ?? take(byLoose.get(c));
      if (a) return { piece: p, asset: a, how: 'code' as const };
    }
    for (const c of loose) {
      const a = take(byLoose.get(c)) ?? take(byExact.get(c));
      if (a) return { piece: p, asset: a, how: 'range' as const };
    }
    // ไฟล์ที่ส่งออกจากระบบเขียนช่วงเป็น "หมายเลขชิ้นแรก ถึง หมายเลขชิ้นสุดท้าย" → แตกเป็นรายชิ้น แล้วหาด้วยหมายเลขของชิ้นที่ n
    // (ระบบเก็บหมายเลขรายชิ้นไว้ · ถ้าไม่ทำ ไฟล์ส่งออกที่เอากลับมานำเข้าจะกลายเป็นของใหม่ซ้ำ 2 พันกว่าชิ้น · พบ 10 ธ.ค. 2569)
    // อ่านจากข้อความในช่องหมายเลขตรงๆ เพราะตัวอ่านไฟล์อาจแตกช่วงแบบนี้ผิด (เช่น "วข.กส.35/1 3431-001-001 ถึง วข.กส.35/1 3431-001-002")
    const span = expandSpan(p.rowCode, p.pieceCount);
    if (span) {
      // ชิ้นที่ n ใช้หมายเลขที่ n ก่อน · ไม่เจอค่อยใช้ชิ้นที่ยังเหลือในช่วงเดียวกัน (ไฟล์เดิมบางแถวเขียนหมายเลขซ้ำ เช่น 007 สองชิ้น ไม่มี 008)
      const a = take(byExact.get(span[p.pieceNo - 1])) ?? span.reduce<Existing | null>((hit, c) => hit ?? take(byExact.get(c)), null);
      if (a) return { piece: p, asset: a, how: 'range' as const };
    }
    if (exact.length || loose.length) return { piece: p, asset: null, how: null };
    // ไม่มีหมายเลข: ชีตเดียวกัน + ชื่อ + ราคา · ไม่เจอค่อยดูชื่อ + ราคา (ของที่เพิ่มในเว็บ)
    const a1 = take(bySheetSig.get(`${p.sheet}|${p.name}|${p.cost}`));
    if (a1) return { piece: p, asset: a1, how: 'sheet-name-price' as const };
    const a2 = take(bySig.get(`${p.name}|${p.cost}`));
    return { piece: p, asset: a2, how: a2 ? ('name-price' as const) : null };
  });
}

// ช่องที่ต่างกันระหว่างไฟล์กับระบบ (แสดงให้ดู ไม่แก้)
export type DiffField = 'name' | 'cost' | 'branch' | 'location' | 'status' | 'category' | 'group';
// fromSystem: ไฟล์ที่ส่งออกจากระบบนี้เอง ไม่มีข้อมูลโครงการ/ชุด และสถานะ → ไม่นับว่าต่าง (ไม่งั้นขึ้นว่าต่างหลายพันแถว ทั้งที่ไม่ได้แก้อะไร)
export function diffOf(p: Piece, a: Existing, opts: { fromSystem?: boolean } = {}): { field: DiffField; system: string; file: string }[] {
  const out: { field: DiffField; system: string; file: string }[] = [];
  const add = (field: DiffField, system: unknown, file: unknown) => {
    const s = String(system ?? '').trim();
    const f = String(file ?? '').trim();
    if (s !== f) out.push({ field, system: s, file: f });
  };
  add('name', a.name, p.name);
  add('cost', a.cost, p.cost);
  add('branch', a.org, p.branch ?? 'UNK');
  if (!(a.place && a.place.trim() === String(p.locationRaw ?? '').trim())) add('location', a.locationRaw, p.locationRaw);
  if (!opts.fromSystem) add('status', a.status, p.status);
  // ชีตชำรุดในไฟล์ส่งออก: ตัวอ่านไฟล์เดาหมวดจากชื่อรายการ (ไม่ได้อ่านคอลัมน์หมวด) → ไม่นับ ไม่งั้นขึ้นว่าหมวดต่างเป็นร้อยแถว
  if (!(opts.fromSystem && sheetKind(p.sheet) === 'damaged')) add('category', a.category, p.category);
  if (!opts.fromSystem) add('group', a.group, p.group ? `${p.group.kind}|${p.group.name}` : '');
  return out;
}
