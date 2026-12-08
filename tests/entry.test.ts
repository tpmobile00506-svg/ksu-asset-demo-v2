import assert from 'node:assert/strict';
import { test } from 'node:test';
import ExcelJS from 'exceljs';
import { checkBatch, checkLine, findCategory, normalizeDate, parseMoney, rowsToInputs, TEMPLATE_COLUMNS, type EntryContext, type LineInput } from '../lib/entry-rules.ts';

// ค่าที่คาดหวังทุกข้อคิดด้วยมือ · ใช้ข้อมูลประกอบจำลอง (ไม่แตะฐานข้อมูล)
const ctx: EntryContext = {
  reportYear: 2569,
  categories: [
    { id: 1, code: '01', short: 'สำนักงาน', name: 'ครุภัณฑ์สำนักงาน' },
    { id: 2, code: '02', short: 'คอมพิวเตอร์', name: 'ครุภัณฑ์คอมพิวเตอร์' },
    { id: 13, code: '00', short: 'ไม่ระบุ', name: 'ยังไม่ระบุหมวด' },
  ],
  orgs: [
    { id: 3, code: 'CPE', abbr: 'วค', name: 'สาขาวิชาวิศวกรรมคอมพิวเตอร์' },
    { id: 7, code: 'IE', abbr: 'วอ', name: 'สาขาวิชาวิศวกรรมอุตสาหการ' },
  ],
  codeTaken: c => c === 'KSU168-1630-071-100-001(001)',
  resolveLocation: raw => (raw === 'อ.14 ห้อง 1431' ? { id: 55, label: raw } : { id: null, label: null }),
};
const base: LineInput = {
  fiscalYear: '2569',
  fund: 'งบรายได้',
  method: 'ซื้อ',
  contractNo: '028/2569',
  receivedDate: '',
  kind: 'single',
  name: 'เครื่องพิมพ์ HP',
  category: '02',
  quantity: '1',
  unitWord: 'เครื่อง',
  unitPrice: '8,900',
  branch: 'วค',
  location: '',
  custodian: '',
  legacyCode: '',
  kitItems: '',
};
const errors = (r: { problems: { level: string; message: string }[] }) => r.problems.filter(p => p.level === 'error').map(p => p.message);

test('เงิน: ข้อความ/ตัวเลข → สตางค์ · ทศนิยมเกิน 2 และติดลบไม่รับ', () => {
  assert.deepEqual(parseMoney('25,000.00'), { satang: 2500000, error: null });
  assert.deepEqual(parseMoney('1,435'), { satang: 143500, error: null });
  assert.deepEqual(parseMoney(60230.3), { satang: 6023030, error: null });
  assert.deepEqual(parseMoney('0.5'), { satang: 50, error: null });
  assert.equal(parseMoney('12.345').error, 'ราคามีทศนิยมได้ไม่เกิน 2 ตำแหน่ง');
  assert.equal(parseMoney(12.345).error, 'ราคามีทศนิยมได้ไม่เกิน 2 ตำแหน่ง');
  assert.equal(parseMoney('-5').error, 'ราคาต้องเป็นตัวเลขไม่ติดลบ เช่น 25,000.00');
  assert.equal(parseMoney('1,23,4').error, 'ราคาต้องเป็นตัวเลขไม่ติดลบ เช่น 25,000.00');
  assert.equal(parseMoney('').error, 'กรอกราคา');
});

test('หมวด: รับ 02 / 2 / ชื่อสั้น / ชื่อเต็ม · 00 เลือกไม่ได้', () => {
  assert.equal(findCategory('02', ctx.categories)?.id, 2);
  assert.equal(findCategory('2', ctx.categories)?.id, 2);
  assert.equal(findCategory('02 คอมพิวเตอร์', ctx.categories)?.id, 2);
  assert.equal(findCategory('คอมพิวเตอร์', ctx.categories)?.id, 2);
  assert.equal(findCategory('ครุภัณฑ์คอมพิวเตอร์', ctx.categories)?.id, 2);
  assert.equal(findCategory('00', ctx.categories), null);
  assert.equal(findCategory('99', ctx.categories), null);
});

test('ชิ้นเดียว: 8,900 บาท 1 ชิ้น · สาขาเขียนแบบเดิมก็ได้', () => {
  const r = checkLine({ ...base, branch: 'วค.' }, ctx);
  assert.deepEqual(errors(r), []);
  assert.equal(r.plan!.total, 890000);
  assert.equal(r.plan!.orgId, 3);
  assert.deepEqual(r.plan!.pieces.map(p => p.cost), [890000]);
});

test('หลายชิ้น: 25,000 × 3 = 75,000 · หมายเลขเป็นช่วงแตกเป็นรายชิ้น', () => {
  const r = checkLine({ ...base, kind: 'lot', quantity: '3', unitPrice: '25,000.00', legacyCode: 'KSU169-1630-071-100-015(001-003)', location: 'อ.14 ห้อง 1431' }, ctx);
  assert.deepEqual(errors(r), []);
  assert.equal(r.plan!.kind, 'lot');
  assert.equal(r.plan!.total, 7500000);
  assert.deepEqual(r.plan!.pieces.map(p => p.cost), [2500000, 2500000, 2500000]);
  assert.deepEqual(r.plan!.pieces.map(p => p.legacy), ['KSU169-1630-071-100-015(001)', 'KSU169-1630-071-100-015(002)', 'KSU169-1630-071-100-015(003)']);
  assert.equal(r.plan!.locationId, 55);
});

// เปลี่ยนกติกา 17 พ.ย. 2569 (อาจารย์: 1 เลข = 1 ชิ้น · ผู้ใช้ตกลงตามตัวอย่าง): ชุด = 1 ชิ้น 1 เลข ของในชุดเป็นรายละเอียด
// เดิมเทสต์นี้คาดว่า 2 ชุด × ชุดละ 3 ชิ้นย่อย = 6 ชิ้นใช้เลขชุดร่วมกัน
test('ชุด: 2 ชุด × 1,000 บาท มีของในชุด 3 อย่าง → 2 ชิ้น ชุดละ 1 เลข 1,000 บาท · ของในชุดเก็บเป็นรายละเอียด', () => {
  const r = checkLine({ ...base, kind: 'kit', name: 'ชุดทดลอง', quantity: '2', unitPrice: '1000', kitItems: 'จอ; CPU; เมาส์', legacyCode: 'KSU169-1630-071-100-030(001-002)' }, ctx);
  assert.deepEqual(errors(r), []);
  assert.equal(r.plan!.total, 200000);
  assert.deepEqual(r.plan!.pieces.map(p => p.cost), [100000, 100000]);
  assert.deepEqual(r.plan!.pieces.map(p => p.name), ['ชุดทดลอง', 'ชุดทดลอง']);
  assert.deepEqual(r.plan!.pieces.map(p => p.legacy), ['KSU169-1630-071-100-030(001)', 'KSU169-1630-071-100-030(002)']);
  assert.equal(r.plan!.pieces[0].legacyExact, true);
  assert.deepEqual(r.plan!.kitItems, ['จอ', 'CPU', 'เมาส์']);
});

test('เลขรายชิ้นจากฟอร์ม: ต้องครบตามจำนวน ไม่ซ้ำกันเอง ไม่ซ้ำกับทะเบียน', () => {
  const codes = ['KSU269-1640-071-274-001(003)', 'KSU269-1640-071-274-002(003)', 'KSU269-1640-071-274-003(003)'];
  const ok = checkLine({ ...base, quantity: '3', legacyCodes: codes }, ctx);
  assert.deepEqual(errors(ok), []);
  assert.deepEqual(ok.plan!.pieces.map(p => [p.pieceNo, p.legacy, p.cost]), [[1, codes[0], 890000], [2, codes[1], 890000], [3, codes[2], 890000]]);
  assert.deepEqual(errors(checkLine({ ...base, quantity: '3', legacyCodes: codes.slice(0, 2) }, ctx)), ['ใส่หมายเลข 2 เลข แต่มี 3 ชิ้น ต้องเท่ากัน หรือเว้นว่างไว้ใส่ทีหลัง']);
  assert.deepEqual(errors(checkLine({ ...base, quantity: '2', legacyCodes: [codes[0], codes[0]] }, ctx)), [`หมายเลข ${codes[0]} ซ้ำกันเองในรายการนี้`]);
  assert.deepEqual(errors(checkLine({ ...base, quantity: '1', legacyCodes: ['KSU168-1630-071-100-001(001)'] }, ctx)), ['หมายเลข KSU168-1630-071-100-001(001) มีในทะเบียนแล้ว']);
  // ไม่ใส่เลข = ได้ชิ้นที่ยังไม่มีเลข (ใส่ทีหลังในหน้าแก้ไข)
  assert.deepEqual(checkLine({ ...base, quantity: '2', legacyCodes: [] }, ctx).plan!.pieces.map(p => p.legacy), [null, null]);
});

test('ข้อผิด: ต้องแก้ก่อนบันทึก', () => {
  assert.deepEqual(errors(checkLine({ ...base, branch: 'อว' }, ctx)), ['ไม่รู้จักสาขา "อว"']);
  assert.deepEqual(errors(checkLine({ ...base, quantity: '0' }, ctx)), ['จำนวนต้องเป็นจำนวนเต็ม 1–500']);
  assert.deepEqual(errors(checkLine({ ...base, fiscalYear: '2026' }, ctx)), ['ปีงบประมาณต้องเป็นปี พ.ศ. 2500–2570']);
  assert.deepEqual(errors(checkLine({ ...base, legacyCode: 'KSU168-1630-071-100-001(001)' }, ctx)), ['หมายเลข KSU168-1630-071-100-001(001) มีในทะเบียนแล้ว']);
  // 3 ชิ้นแต่ใส่หมายเลขเดียว
  assert.deepEqual(errors(checkLine({ ...base, kind: 'lot', quantity: '3', legacyCode: 'KSU169-1630-071-100-015(001)' }, ctx)), [
    'มี 3 ชิ้น แต่หมายเลขไม่เป็นช่วงที่จำนวนตรงกัน เช่น …(001-003)',
  ]);
  // ชุดมีของในชุดอย่างเดียวหรือไม่ใส่ก็ได้แล้ว (เดิมบังคับอย่างน้อย 2 ชิ้นย่อย เพราะแตกเป็นชิ้น)
  assert.deepEqual(errors(checkLine({ ...base, kind: 'kit', kitItems: 'จอ' }, ctx)), []);
  assert.deepEqual(errors(checkLine({ ...base, fund: '', name: '' }, ctx)), ['กรอกชื่อรายการ', 'กรอกประเภทงบ']);
});

test('คำเตือน: บันทึกได้ แต่บอกให้รู้', () => {
  const r = checkLine({ ...base, fiscalYear: '2568', legacyCode: 'KSU169-1630-071-100-020(001)', location: 'ห้องเก็บของหลังตึก' }, ctx);
  assert.deepEqual(errors(r), []);
  assert.deepEqual(
    r.problems.map(p => p.message),
    ['ปีจากหมายเลข (2569) ไม่ตรงกับปีงบที่กรอก (2568)', 'ไม่พบ "ห้องเก็บของหลังตึก" ในรายการห้อง เก็บเป็นข้อความไว้ก่อน'],
  );
  assert.equal(r.plan!.locationId, null);
  assert.equal(r.plan!.locationRaw, 'ห้องเก็บของหลังตึก');
});

test('ทั้งไฟล์: หมายเลขซ้ำกันเองในไฟล์ = ต้องแก้ · นับชิ้นและเงินเฉพาะแถวที่ผ่าน', () => {
  const r = checkBatch(
    [
      { ...base, row: 2, legacyCode: 'KSU169-1630-071-100-020(001)' },
      { ...base, row: 3, kind: 'lot', quantity: '2', unitPrice: '100', legacyCode: 'KSU169-1630-071-100-040(001-002)' },
      { ...base, row: 4, legacyCode: 'KSU169-1630-071-100-020(001)' },
    ],
    ctx,
  );
  assert.equal(r.errors, 1);
  assert.deepEqual(r.problems.map(p => [p.row, p.message]), [[4, 'หมายเลข KSU169-1630-071-100-020(001) ซ้ำกับแถว 2 ในไฟล์นี้']]);
  assert.equal(r.pieces, 3); // แถว 2 (1 ชิ้น) + แถว 3 (2 ชิ้น)
  assert.equal(r.total, 890000 + 20000);
});

test('วันที่: รับ พ.ศ. หรือ ค.ศ. → ค.ศ. ปปปป-ดด-วว', () => {
  assert.equal(normalizeDate('2569-11-10'), '2026-11-10');
  assert.equal(normalizeDate('2026-1-5'), '2026-01-05');
});

test('แม่แบบ Excel: อ่านหัวตาราง ข้ามแถวว่าง · หัวตารางผิดแจ้งคอลัมน์', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('รายการ');
  ws.addRow(TEMPLATE_COLUMNS.map(c => c.header));
  ws.addRow([2569, 'งบรายได้', 'ซื้อ', '028/2569', new Date(Date.UTC(2026, 10, 10)), 'โน้ตบุ๊ก', '02', 3, 'เครื่อง', 25000, 'วค', 'อ.14 ห้อง 1431', '', 'KSU169-1630-071-100-015(001-003)', '']);
  ws.addRow([]);
  ws.addRow([2569, 'งบแผ่นดิน', '', '', '', 'ชุดคอม', '02', 1, 'ชุด', 30000, 'วอ', '', '', '', 'จอ; CPU']);
  const back = new ExcelJS.Workbook();
  await back.xlsx.load((await wb.xlsx.writeBuffer()) as any);
  const rows: { row: number; values: unknown[] }[] = [];
  back.getWorksheet('รายการ')!.eachRow({ includeEmpty: false }, (row, i) => rows.push({ row: i, values: TEMPLATE_COLUMNS.map((_, c) => row.getCell(c + 1).value) }));
  const { inputs, headerError } = rowsToInputs(rows);
  assert.equal(headerError, null);
  assert.deepEqual(inputs.map(i => i.row), [2, 4]);
  assert.equal(inputs[0].receivedDate, '2026-11-10');
  assert.equal(inputs[0].unitPrice, 25000);
  assert.equal(inputs[1].kind, 'kit');
  const r = checkBatch(inputs, ctx);
  assert.equal(r.errors, 0);
  assert.equal(r.pieces, 3 + 1); // ชุดคอม 1 ชุด = 1 ชิ้น (เดิม 2 ชิ้นย่อย = 2 ชิ้น)
  assert.equal(r.total, 7500000 + 3000000);

  rows[0].values[5] = 'รายการ';
  assert.match(rowsToInputs(rows).headerError!, /^หัวตารางไม่ตรงแม่แบบ \(คอลัมน์ที่ 6 ควรเป็น "ชื่อรายการ\*"\)/);
});
