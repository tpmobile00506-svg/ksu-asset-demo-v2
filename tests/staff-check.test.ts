import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSheets, type Piece } from '../etl/parse.ts';
import { applyDecisions, atSheetTail, groupLinks, manyConfirm, rowChecks, sameCandidates, sameConfirm, byRow, type ExistingGroup } from '../lib/staff-check.ts';
import type { Existing, Match } from '../lib/staff-match.ts';

// ตรวจไฟล์งานพัสดุก่อนนำเข้า (แผนรวม 15 พ.ย. 2569 ตัวเลือก ก.) · ค่าที่คาดหวังคิดด้วยมือจากข้อมูลในแต่ละเทส

const header = [
  { row: 1, v: ['มหาวิทยาลัยกาฬสินธุ์'] },
  { row: 4, v: ['ลำดับ', 'หมายเลขครุภัณฑ์', 'รายการ', 'จำนวน', 'ราคาต่อหน่วย', 'จำนวนเงิน', 'หมายเหตุ', 'สาขา'] },
];
const code = (n: number) => `KSU166-1610-071-117-${String(n).padStart(3, '0')}`;
const sheet = (rows: { row: number; v: unknown[] }[], name = 'สำนักงาน') => ({ name, rows: [...header, ...rows] as any });
const parse = (rows: { row: number; v: unknown[] }[], overrides = {}) => parseSheets([sheet(rows)], 2570, { overrides });

test('รายแถว: ต้องแก้ในไฟล์ (สลับช่อง · จำนวนกับราคาสลับ · จำนวน/ราคาผิดรูปแบบ) และต้องยืนยัน (ชิ้นเยอะ · ยอดไม่ตรง · หลายสาขา)', () => {
  const p = parse([
    { row: 6, v: [1, 'โต๊ะทำงาน', code(1), 1, 1500, 1500, 'อ.14', 'วค'] }, // หมายเลขอยู่ช่องรายการ
    { row: 7, v: [2, code(2), 'เก้าอี้', 400, 925, 370000, 'อ.14', 'วค'] }, // 400 × 925 = 370,000 ถูกจริง → แค่ยืนยัน
    { row: 8, v: [3, code(3), 'พัดลม', 925, 400, 370000, 'อ.14', 'วค'] }, // จำนวน 925 > 100 และราคา 400 < 925 → สลับ
    { row: 9, v: [4, code(4), 'ตู้', 1.5, 1000, 1500, 'อ.14', 'วค'] }, // จำนวนไม่ใช่จำนวนเต็ม
    { row: 10, v: [5, code(5), 'โคมไฟ', 1, 'หนึ่งพัน', 1000, 'อ.14', 'วค'] }, // ราคาไม่ใช่ตัวเลข
    { row: 11, v: [6, code(6), 'ชั้นวาง', 2, 1000.555, 2001.11, 'อ.14', 'วค'] }, // ทศนิยม 3 ตำแหน่ง
    { row: 12, v: [7, code(7), 'จอ', 2, 3000, 5000, 'อ.14', 'วค'] }, // 2 × 3,000 = 6,000 ≠ 5,000
    { row: 13, v: [8, code(8), 'เครื่องพิมพ์', 1, 4000, 4000, 'อ.14', 'วค/วฟ'] }, // 2 สาขา
    { row: 14, v: [9, code(9), 'สแกนเนอร์', 1, 2000, '-', 'อ.14', 'วค'] }, // "-" = ว่าง ไม่ผิด
    { row: 15, v: [10, code(10), 'ลำโพง', 1, -500, -500, 'อ.14', 'วค'] }, // ราคาติดลบ
  ]);
  const { blocks, confirms } = rowChecks(p.finalPieces, p.rowInfo);
  assert.deepEqual(
    blocks.map(b => [b.row, b.kind, b.hi]),
    [
      [6, 'swap', [1, 2]],
      [8, 'qty-swap', [3, 4]],
      [9, 'qty-format', [3]],
      [10, 'price-format', [4]],
      [11, 'price-format', [4]],
      [15, 'price-format', [4]],
    ],
  );
  assert.equal(blocks[0].title, 'หมายเลขกับรายการน่าจะสลับกัน');
  assert.equal(blocks[1].pieces, 925);
  assert.equal(blocks[5].why, 'ราคาติดลบ');
  assert.deepEqual(
    confirms.map(c => c.key),
    ['big-row:สำนักงาน:7', 'price:สำนักงาน:12', 'branch:สำนักงาน:13'],
  );
  // ยอดเงิน 5,000 = 500,000 สตางค์ · 2 × 3,000 = 6,000 = 600,000 สตางค์
  assert.deepEqual(confirms[1].alt, { f: 500000, e: 600000 });
  assert.equal(confirms[2].title, 'ระบุไว้หลายสาขา: "วค/วฟ"');
  assert.equal(confirms[2].choices.length, 8);
});

test('หัวตารางสลับช่องทั้งคอลัมน์ (รายการมาก่อนหมายเลข): อ่านตามหัวตาราง ไม่นับว่าสลับ', () => {
  const p = parseSheets(
    [
      {
        name: 'สำนักงาน',
        rows: [
          { row: 4, v: ['ลำดับ', 'รายการ', 'หมายเลขครุภัณฑ์', 'จำนวน', 'ราคาต่อหน่วย', 'จำนวนเงิน', 'หมายเหตุ', 'สาขา'] },
          { row: 5, v: [1, 'โต๊ะ', code(1), 1, 1500, 1500, 'อ.14', 'วค'] },
        ],
      },
    ],
    2570,
  );
  assert.deepEqual(
    p.finalPieces.map(x => [x.name, x.rowCode, x.cost]),
    [['โต๊ะ', code(1), 150000]],
  );
  assert.equal(rowChecks(p.finalPieces, p.rowInfo).blocks.length, 0);
});

test('ระบบไม่ได้อ่าน: หมายเลขเหนือหัวตาราง · หมายเลขนอกตารางทางขวา · ชีตไม่มีหัวตาราง', () => {
  const p = parseSheets(
    [
      {
        name: 'สำนักงาน',
        rows: [
          { row: 2, v: [null, code(99), 'โต๊ะ'] },
          ...header.slice(1),
          { row: 6, v: [1, code(1), 'ตู้', 1, 1000, 1000, 'อ.14', 'วค'] },
          { row: 7, v: [null, null, null, null, null, null, null, null, code(98)] },
        ],
      },
      { name: 'ของใหม่69', rows: [{ row: 1, v: ['ลำดับที่', 'ชื่อ'] }, { row: 2, v: [1, 'โต๊ะ'] }] },
    ],
    2570,
  );
  assert.deepEqual(p.notRead, [
    { sheet: 'สำนักงาน', row: 2, kind: 'above-header', text: `${code(99)} | โต๊ะ` },
    { sheet: 'สำนักงาน', row: 7, kind: 'right-side', text: code(98) },
    { sheet: 'ของใหม่69', row: null, kind: 'no-header', text: 'หาหัวตาราง (ลำดับ | หมายเลขครุภัณฑ์) ไม่เจอ มีข้อมูล 2 แถว' },
  ]);
  // หมายเลขทางขวาเก็บเป็นโน้ตของแถวบน
  assert.ok(p.finalPieces[0].notes.includes(code(98)));
});

test('เปลี่ยนประเภทแถว: ข้าม · หัวโครงการ · บรรทัดต่อ · ครุภัณฑ์', () => {
  const rows = [
    { row: 6, v: [1, 'โต๊ะทำงาน', code(1), 1, 1500, 1500, 'อ.14', 'วค'] },
    { row: 7, v: [2, code(12), 'โครงการปรับปรุงห้องแล็บ', 1, 0, 0] },
    { row: 8, v: [3, code(13), 'ออสซิลโลสโคป', 1, 20000, 20000, 'อ.14', 'วค'] },
    { row: 9, v: [4, code(14), 'แถวต่อ', 1, 100, 100] },
    { row: 10, v: [null, 'โต๊ะพับ'] },
  ];
  const p = parse(rows, { 'สำนักงาน:6': 'skip', 'สำนักงาน:7': 'heading', 'สำนักงาน:9': 'cont', 'สำนักงาน:10': 'item' });
  assert.deepEqual(
    p.finalPieces.map(x => [x.row, x.name, x.group?.name ?? null]),
    [
      [8, 'ออสซิลโลสโคป', 'โครงการปรับปรุงห้องแล็บ'],
      [10, 'โต๊ะพับ', 'โครงการปรับปรุงห้องแล็บ'],
    ],
  );
  assert.ok(p.finalPieces[0].notes.includes(`รายละเอียดเพิ่ม: 4 ${code(14)} แถวต่อ 1 100 100`));
  // ไม่เปลี่ยน: แถว 6 สลับช่อง (ยังเป็นครุภัณฑ์) · แถว 10 เป็นหัวโครงการ
  const d = parse(rows);
  assert.deepEqual(
    d.finalPieces.map(x => x.row),
    [6, 7, 8, 9],
  );
  assert.ok(d.groups.some(g => g.kind === 'project' && g.name === 'โต๊ะพับ' && g.row === 10));
});

// ของในระบบแบบย่อ
const asset = (id: number, o: Partial<Existing>): Existing => ({
  id, assetCode: `ENG-01-2566-${String(id).padStart(4, '0')}`, name: 'โต๊ะ', cost: 100000, status: 'active', org: 'CPE', locationRaw: '', category: '01', sheet: 'สำนักงาน', group: '', exact: [], loose: [], ...o,
});
const piece = (o: Partial<Piece>): Piece => ({ name: 'โต๊ะ', cost: 100000, sheet: 'สำนักงาน', row: 20, locationRaw: '', branchRaw: 'วค', ...o }) as Piece;

test('ของใหม่ที่หน้าตาเหมือนของเดิมที่หายจากไฟล์: ชีตเดียวกัน ราคาเท่ากัน และชื่อ/ห้อง/หมายเลขตรง', () => {
  const P = piece({ row: 20, locationRaw: 'อ.14 ห้อง 1431' });
  const Q = piece({ row: 21, name: `โต๊ะ เดิม ${code(50)}`, cost: 50000, locationRaw: 'อ.15' });
  const X = piece({ row: 22 });
  const a = [
    asset(1, {}), // ชื่อเดียวกัน → ใช่
    asset(2, {}), // จับคู่กับแถวอื่นแล้ว → ไม่ใช่
    asset(3, { name: 'ตู้', locationRaw: 'อ.14 ห้อง 1431' }), // ห้องเดียวกัน → ใช่
    asset(4, { status: 'cancelled' }), // ยกเลิกแล้ว → ไม่ใช่
    asset(5, { sheet: 'คอมพิวเตอร์' }), // คนละชีต → ไม่ใช่
    asset(6, { name: 'โต๊ะไม้', cost: 120000 }), // ราคาไม่เท่า → ไม่ใช่
    asset(7, { cost: 50000, exact: [code(50)], locationRaw: 'อ.9' }), // หมายเลขอยู่ในข้อความของ Q → ใช่ (Q)
  ];
  const matches: Match[] = [
    { piece: P, asset: null, how: null },
    { piece: Q, asset: null, how: null },
    { piece: X, asset: a[1], how: 'code' },
  ];
  const r = sameCandidates(byRow([P, Q]), matches, a);
  assert.deepEqual(
    [...r].map(([k, hits]) => [k, hits.map(h => h.id)]),
    [
      ['สำนักงาน:20', [1, 3]],
      ['สำนักงาน:21', [7]],
    ],
  );
});

test('ของใหม่เยอะผิดปกติ: เกิน 100 ชิ้น หรือเกิน 5% ของไฟล์', () => {
  assert.equal(manyConfirm(101, 10000)?.key, 'many'); // 101 > 100
  assert.equal(manyConfirm(100, 10000), null); // 100 ไม่เกิน 100 · 5% ของ 10,000 = 500
  assert.equal(manyConfirm(6, 100)?.key, 'many'); // 5% ของ 100 = 5 · 6 > 5
  assert.equal(manyConfirm(5, 100), null);
  assert.equal(manyConfirm(0, 0), null);
});

test('ใช้คำตอบ: ยอดเงินตามที่เลือก · สาขาเจ้าของ · เป็นชิ้นเดิมไม่นำเข้า · ยังไม่ตอบ = นำเข้าไม่ได้', () => {
  const rows = [
    { row: 6, v: [1, code(7), 'จอ', 2, 3000, 5000, 'อ.14', 'วค'] },
    { row: 7, v: [2, code(8), 'เครื่องพิมพ์', 1, 4000, 4000, 'อ.14', 'วค/วฟ'] },
    { row: 8, v: [3, code(9), 'โต๊ะ', 1, 1000, 1000, 'อ.14', 'วค'] },
  ];
  const run = (decisions: Record<string, string>) => {
    const p = parse(rows);
    const fresh = p.finalPieces;
    const { confirms } = rowChecks(fresh, p.rowInfo);
    const row8 = fresh.find(x => x.row === 8)!;
    confirms.push(sameConfirm('สำนักงาน:8', row8, [asset(1, { cost: 100000 })]));
    return applyDecisions(fresh, confirms, decisions);
  };
  const all = { 'price:สำนักงาน:6': 'e', 'branch:สำนักงาน:7': 'IE', 'same:สำนักงาน:8': 'same' };
  const r = run(all);
  assert.equal(r.missing.length, 0);
  // 6,000 บาท = 600,000 สตางค์ แบ่ง 2 ชิ้น = 300,000 · แถว 8 ไม่นำเข้า
  assert.deepEqual(
    r.pieces.map(x => [x.row, x.cost, x.branch, x.shared]),
    [
      [6, 300000, 'CPE', []],
      [6, 300000, 'CPE', []],
      [7, 400000, 'IE', []],
    ],
  );
  assert.equal(r.pieces[0].acq.total, 600000);
  // เลือกยอดเงินในช่องจำนวนเงิน: 5,000 บาท แบ่ง 2 = 2,500 บาท = 250,000 สตางค์ · เป็นของใหม่ → นำเข้าแถว 8 ด้วย
  const f = run({ ...all, 'price:สำนักงาน:6': 'f', 'same:สำนักงาน:8': 'new' });
  assert.deepEqual(
    f.pieces.map(x => [x.row, x.cost]),
    [
      [6, 250000],
      [6, 250000],
      [7, 400000],
      [8, 100000],
    ],
  );
  const { 'branch:สำนักงาน:7': _, ...noBranch } = all;
  assert.deepEqual(
    run(noBranch).missing.map(c => c.key),
    ['branch:สำนักงาน:7'],
  );
  assert.deepEqual(
    run({ ...all, 'branch:สำนักงาน:7': 'XX' }).missing.map(c => c.key),
    ['branch:สำนักงาน:7'],
  );
});

test('โครงการ: ของใหม่ใต้หัวโครงการเดิมผูกเข้ากลุ่มเดิม (ชนิด+ชื่อ+ชีต) · ของท้ายชีตบอกว่านับเข้าโครงการสุดท้าย', () => {
  const p = parse([
    { row: 6, v: [null, 'โครงการจัดซื้อครุภัณฑ์ห้องประชุม'] },
    { row: 7, v: [1, code(1), 'โต๊ะประชุม', 1, 5000, 5000, 'อ.14', 'วค'] },
    { row: 8, v: [2, code(2), 'เก้าอี้ประชุม', 2, 1000, 2000, 'อ.14', 'วค'] },
    { row: 9, v: [null, 'โครงการ ข'] },
    { row: 10, v: [3, code(3), 'ไมโครโฟน', 1, 3000, 3000, 'อ.14', 'วค'] },
  ]);
  const existing: ExistingGroup[] = [
    { id: 11, kind: 'project', name: 'โครงการจัดซื้อครุภัณฑ์ห้องประชุม', sheet: 'คอมพิวเตอร์', maxRow: 50 }, // คนละชีต
    { id: 9, kind: 'project', name: 'โครงการจัดซื้อครุภัณฑ์ห้องประชุม', sheet: 'สำนักงาน', maxRow: 7 },
    { id: 12, kind: 'project', name: 'โครงการ ข', sheet: 'สำนักงาน', maxRow: 9 },
  ];
  const fresh = p.finalPieces.filter(x => x.row !== 7); // แถว 7 มีในระบบแล้ว
  const links = groupLinks(fresh, existing);
  const at = (row: number) => fresh.find(x => x.row === row)!;
  assert.equal(links.get(at(8).group!)?.id, 9);
  assert.equal(links.get(at(10).group!)?.id, 12);
  // แถว 8 ไม่ได้อยู่โครงการสุดท้ายของชีต · แถว 10 อยู่โครงการสุดท้าย และเลยแถวสุดท้ายที่มีในระบบ (9)
  assert.equal(atSheetTail(at(8), p.groups, links.get(at(8).group!)), false);
  assert.equal(atSheetTail(at(10), p.groups, links.get(at(10).group!)), true);
  // หัวโครงการที่ไม่มีในระบบ → ไม่ผูก
  assert.equal(groupLinks(fresh, existing.slice(0, 1)).size, 0);
});
