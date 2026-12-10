import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSheets, type Piece } from '../etl/parse.ts';
import { diffOf, isStaffWorkbook, matchPieces, newCodesIn, type Existing } from '../lib/staff-match.ts';
import { expandSpan } from '../etl/rules.ts';

// นำเข้าไฟล์แบบของเจ้าหน้าที่ทั้งไฟล์ (15 พ.ย. 2569): ของที่มีแล้วข้าม · ของใหม่นำเข้า · ที่ต่างแสดงเฉยๆ
// ค่าที่คาดหวังคิดด้วยมือจากข้อมูลตัวอย่างในแต่ละเทส

const header = [
  { row: 1, v: ['มหาวิทยาลัยกาฬสินธุ์'] },
  { row: 4, v: ['ลำดับ', 'หมายเลขครุภัณฑ์', 'รายการ', 'จำนวน', 'ราคาต่อหน่วย', 'จำนวนเงิน', 'หมายเหตุ', 'สาขา'] },
  { row: 5, v: ['คณะวิศวกรรมศาสตร์และเทคโนโลยีอุตสาหกรรม   ครุภัณฑ์สำนักงาน'] },
];

test('รู้ว่าเป็นไฟล์แบบเจ้าหน้าที่ (หัวตาราง ลำดับ | หมายเลขครุภัณฑ์) ไม่ใช่แม่แบบของระบบ', () => {
  assert.equal(isStaffWorkbook([{ name: 'สำนักงาน', rows: header }]), true);
  assert.equal(isStaffWorkbook([{ name: 'รายการ', rows: [{ row: 1, v: ['ปีงบประมาณ*', 'ประเภทงบ*', 'วิธีได้มา'] }] }]), false);
});

test('อ่านชีตแบบเจ้าหน้าที่: ข้ามหัวกระดาษ ยอดยกไป รวม · 1 แถวจำนวน 2 = 2 ชิ้น แบ่งเงินเท่ากัน', () => {
  const p = parseSheets(
    [
      {
        name: 'สำนักงาน',
        rows: [
          ...header,
          { row: 6, v: [1, 'KSU166-1610-071-117-001', 'โต๊ะทำงาน', 2, 1500, 3000, 'อ.14 ห้อง 1431', 'วค'] },
          { row: 7, v: [2, 'KSU266-1610-071-089-001', 'เก้าอี้', 1, 990.5, 990.5, 'อ.14 ห้อง 1432', 'วอ'] },
          { row: 8, v: [null, null, 'ยอดยกไป', null, null, 3990.5] },
          { row: 9, v: ['รวม', '(สามพันเก้าร้อยเก้าสิบบาทห้าสิบสตางค์)', null, null, null, 3990.5] },
        ],
      },
    ],
    2570,
  );
  // 3,000 บาท / 2 ชิ้น = 1,500 บาท = 150,000 สตางค์ · 990.50 บาท = 99,050 สตางค์
  assert.deepEqual(
    p.finalPieces.map(x => [x.name, x.cost, x.category, x.branch, x.fund]),
    [
      ['โต๊ะทำงาน', 150000, '01', 'CPE', 'land'],
      ['โต๊ะทำงาน', 150000, '01', 'CPE', 'land'],
      ['เก้าอี้', 99050, '01', 'IE', 'income'],
    ],
  );
  assert.equal(p.sheetTotal.get('สำนักงาน'), 399050);
});

test('หมายเลขใหม่ของระบบในไฟล์ (ไฟล์ที่ส่งออกจากเว็บ): ช่วง "ถึง" แตกเป็นรายชิ้น', () => {
  assert.deepEqual(newCodesIn('ENG-01-2560-0001 ถึง ENG-01-2560-0003'), ['ENG-01-2560-0001', 'ENG-01-2560-0002', 'ENG-01-2560-0003']);
  assert.deepEqual(newCodesIn('ENG-02-0000-0031'), ['ENG-02-0000-0031']);
  assert.deepEqual(newCodesIn('KSU166-1610-071-117-001'), []);
});

// ชิ้นจากไฟล์แบบย่อ (เฉพาะช่องที่ใช้เทียบ)
const piece = (o: Partial<Piece> & { code?: string; exact?: boolean }): Piece =>
  ({
    name: 'โต๊ะ', cost: 100000, category: '01', branch: 'CPE', status: 'active', locationRaw: 'อ.14', sheet: 'สำนักงาน', row: 6, pieceNo: 1, rowCode: o.code ?? '',
    legacy: o.code ? [{ code: o.code, format: 'ksu', exact: o.exact ?? true }] : [{ code: '', format: 'none', exact: false }],
    ...o,
  }) as Piece;
const asset = (id: number, o: Partial<Existing>): Existing => ({
  id, assetCode: `ENG-01-2566-${String(id).padStart(4, '0')}`, name: 'โต๊ะ', cost: 100000, status: 'active', org: 'CPE', locationRaw: 'อ.14', category: '01', sheet: 'สำนักงาน', group: '', exact: [], loose: [], ...o,
});

test('จับคู่กับของที่มีแล้ว: หมายเลขรายชิ้น · หมายเลขซ้ำในไฟล์ · ช่วงที่แตกไม่ได้ · ไม่มีหมายเลข · หมายเลขใหม่', () => {
  const existing = [
    asset(1, { exact: ['A-1'] }),
    asset(2, { loose: ['R-1..3'] }),
    asset(3, { loose: ['R-1..3'] }),
    asset(4, { name: 'ตู้', cost: 250000 }),
    asset(5, { name: 'พัดลม', cost: 50000, sheet: 'เพิ่มในระบบ' }),
    asset(6, { assetCode: 'ENG-01-2560-0002' }),
  ];
  const r = matchPieces(
    [
      piece({ code: 'A-1' }), // 1 → ตรงหมายเลข
      piece({ code: 'A-1', row: 9 }), // หมายเลขซ้ำในไฟล์ ชิ้นในระบบถูกใช้แล้ว → ใหม่
      piece({ code: 'R-1..3', exact: false, pieceNo: 1 }), // 2
      piece({ code: 'R-1..3', exact: false, pieceNo: 2 }), // 3
      piece({ code: 'R-1..3', exact: false, pieceNo: 3 }), // ในระบบมีแค่ 2 ชิ้น → ใหม่
      piece({ name: 'ตู้', cost: 250000 }), // 4 → ชีต+ชื่อ+ราคา
      piece({ name: 'พัดลม', cost: 50000 }), // 5 → ชื่อ+ราคา (เพิ่มในเว็บ)
      piece({ name: 'พัดลม', cost: 50000 }), // ไม่มีอีกแล้ว → ใหม่
      piece({ code: 'ENG-01-2560-0001 ถึง ENG-01-2560-0002', exact: false, pieceNo: 2 }), // 6 → หมายเลขใหม่ชิ้นที่ 2
    ],
    existing,
  );
  assert.deepEqual(
    r.map(m => [m.asset?.id ?? null, m.how]),
    [[1, 'code'], [null, null], [2, 'range'], [3, 'range'], [null, null], [4, 'sheet-name-price'], [5, 'name-price'], [null, null], [6, 'new-code']],
  );
});

test('ช่องที่ต่างจากระบบ (แสดงให้ดู ไม่แก้): ห้อง และราคา', () => {
  const d = diffOf(piece({ locationRaw: 'อ.14 ห้อง 1440', cost: 150000 }), asset(1, { locationRaw: 'อ.14 ห้อง 1431' }));
  assert.deepEqual(d, [
    { field: 'cost', system: '100000', file: '150000' },
    { field: 'location', system: 'อ.14 ห้อง 1431', file: 'อ.14 ห้อง 1440' },
  ]);
});

// ไฟล์ทะเบียนที่ส่งออกจากเว็บ เอากลับมานำเข้า (10 ธ.ค. 2569): หมายเลขเขียนเป็น "ชิ้นแรก ถึง ชิ้นสุดท้าย" ต้องเจอของเดิม ไม่นับเป็นของใหม่
test('แตกช่วงแบบเขียนเต็มสองฝั่ง "หมายเลขชิ้นแรก ถึง หมายเลขชิ้นสุดท้าย"', () => {
  assert.deepEqual(expandSpan('4354-4331-071-213-1(2) ถึง 4354-4331-071-213-2(2)', 2), ['4354-4331-071-213-1(2)', '4354-4331-071-213-2(2)']);
  assert.deepEqual(expandSpan('X-199-1-23(23-23) ถึง X-199-3-23(23-23)', 3), ['X-199-1-23(23-23)', 'X-199-2-23(23-23)', 'X-199-3-23(23-23)']);
  // หมายเลขเดิมที่มีเว้นวรรคในตัว
  assert.deepEqual(expandSpan('วข.กส.35/1 3431-001-001 ถึง วข.กส.35/1 3431-001-002', 2), ['วข.กส.35/1 3431-001-001', 'วข.กส.35/1 3431-001-002']);
  assert.equal(expandSpan('A-1(5) ถึง A-5(5)', 4), null); // นับไม่ตรงจำนวน
  assert.equal(expandSpan('A-1(2) ถึง B-2(2)', 2), null); // ต่างกันมากกว่าเลขชุดเดียว
  assert.equal(expandSpan('A-1(2)', 2), null);
});

test('จับคู่ไฟล์ส่งออกที่เอากลับมา: ชิ้นที่ n = หมายเลขที่ n · หมายเลขในช่วงซ้ำกันก็ยังเจอครบ', () => {
  const existing = [
    asset(1, { exact: ['K-1(2)'] }),
    asset(2, { exact: ['K-2(2)'] }),
    asset(3, { exact: ['F-002(003)'] }),
    asset(4, { exact: ['F-002(003)'] }), // ไฟล์ต้นฉบับเขียนซ้ำ ไม่มี 003
  ];
  const code = (c: string, pieceNo: number, pieceCount: number) => ({ ...piece({ code: c, exact: false, pieceNo }), pieceCount });
  const r = matchPieces(
    [code('K-1(2) ถึง K-2(2)', 1, 2), code('K-1(2) ถึง K-2(2)', 2, 2), code('F-001(003) ถึง F-003(003)', 1, 3), code('F-001(003) ถึง F-003(003)', 2, 3), code('F-001(003) ถึง F-003(003)', 3, 3)],
    existing,
  );
  assert.deepEqual(r.map(m => m.asset?.id ?? null), [1, 2, 3, 4, null]);
});

test('ไฟล์ส่งออกจากระบบ: ไม่นับสถานะ/โครงการว่าต่าง · สถานที่แบบห้องมาตรฐานถือว่าตรง', () => {
  const a = asset(1, { locationRaw: 'อ.14 ห้อง 1431', place: 'อาคาร 14 ห้อง 1431', status: 'damaged', group: 'lot|ชุดโต๊ะ' });
  const p = piece({ locationRaw: 'อาคาร 14 ห้อง 1431' });
  assert.deepEqual(diffOf(p, a, { fromSystem: true }), []);
  assert.deepEqual(diffOf(p, a).map(d => d.field), ['status', 'group']);
});
