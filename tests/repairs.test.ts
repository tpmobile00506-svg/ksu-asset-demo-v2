import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bkkDate, checkFinish, thaiDate } from '../lib/repairs.ts';

// งานซ่อม (18 พ.ย. 2569) · ค่าที่คาดหวังคิดเองด้วยมือ ไม่ได้ลอกผลจากโค้ด
// แจ้งซ่อมวันที่ 10 พ.ย. 2026 · วันนี้ 18 พ.ย. 2026
const REPORTED = '2026-11-10';
const TODAY = '2026-11-18';
const ok = (cost: string, date = TODAY) => checkFinish({ cost, date }, REPORTED, TODAY);

test('ค่าซ่อม: ว่าง = 0 · คิดเป็นสตางค์จำนวนเต็ม', () => {
  assert.equal(ok('').costSatang, 0);
  assert.equal(ok('0').costSatang, 0);
  assert.equal(ok('850').costSatang, 85_000); // 850 × 100
  assert.equal(ok('850.5').costSatang, 85_050); // 850 × 100 + 50
  assert.equal(ok('1,250.75').costSatang, 125_075); // 1,250 × 100 + 75
});

test('ค่าซ่อมผิดรูป → แจ้งเตือน ไม่บันทึก', () => {
  assert.throws(() => ok('12.345'), /ทศนิยม/);
  assert.throws(() => ok('-5'), /ค่าซ่อม/);
  assert.throws(() => ok('สามร้อย'), /ค่าซ่อม/);
});

test('วันที่ซ่อมเสร็จ: ตั้งแต่วันแจ้งถึงวันนี้', () => {
  assert.equal(ok('', '2026-11-10').doneDate, '2026-11-10'); // วันเดียวกับวันแจ้งได้
  assert.equal(ok('', '2026-11-18').doneDate, '2026-11-18'); // วันนี้ได้
  assert.throws(() => ok('', '2026-11-09'), /ไม่ก่อนวันที่แจ้งซ่อม/);
  assert.throws(() => ok('', '2026-11-19'), /ไม่เกินวันนี้/);
  assert.throws(() => ok('', '2026-02-30'), /เลือกวันที่/); // ไม่มีวันที่ 30 ก.พ.
  assert.throws(() => ok('', ''), /เลือกวันที่/);
});

test('วันที่ตามเวลาไทย', () => {
  // 17 พ.ย. 18:30 UTC + 7 ชม. = 18 พ.ย. 01:30 เวลาไทย
  assert.equal(bkkDate(new Date('2026-11-17T18:30:00Z')), '2026-11-18');
  assert.equal(bkkDate(new Date('2026-11-17T16:59:00Z')), '2026-11-17'); // 23:59 เวลาไทย
  assert.equal(thaiDate('2025-08-05'), '5 ส.ค. 2568'); // ค.ศ. 2025 + 543
});
