import assert from 'node:assert/strict';
import { test } from 'node:test';
import { damageYearChoices, fiscalYearOf, statusText } from '../lib/format.ts';

// ปีงบประมาณเริ่ม 1 ต.ค. · ค่าที่คาดหวังคิดด้วยมือ: ค.ศ. + 543 แล้ว +1 ถ้าเป็น ต.ค.–ธ.ค.
test('ปีงบประมาณจากวันที่', () => {
  assert.equal(fiscalYearOf(new Date(2026, 8, 30)), 2569); // 30 ก.ย. 2569 วันสุดท้ายของปีงบ 2569
  assert.equal(fiscalYearOf(new Date(2026, 9, 1)), 2570); // 1 ต.ค. 2569 วันแรกของปีงบ 2570
  assert.equal(fiscalYearOf(new Date(2026, 10, 15)), 2570); // 15 พ.ย. 2569 (วันประชุม)
  assert.equal(fiscalYearOf(new Date(2027, 0, 5)), 2570); // 5 ม.ค. 2570
});

test('ปีที่เลือกได้ตอนแจ้งชำรุด = ปีงบปัจจุบัน กับปีที่แล้ว', () => {
  assert.deepEqual(damageYearChoices(new Date(2026, 10, 15)), [2570, 2569]);
  assert.deepEqual(damageYearChoices(new Date(2026, 5, 1)), [2569, 2568]);
});

test('ป้ายสั้นประเภทงบในตาราง', async () => {
  const { fundShort } = await import('../lib/format.ts');
  assert.equal(fundShort('land'), 'แผ่นดิน');
  assert.equal(fundShort('income'), 'รายได้');
  assert.equal(fundShort('KSU3'), 'ไม่ทราบ (KSU3…)');
  assert.equal(fundShort('t:เงินบริจาค'), 'เงินบริจาค');
  assert.equal(fundShort('?'), null);
  assert.equal(fundShort(null), null);
});

// คอลัมน์ "สถานะ" ใน Excel ทะเบียน (10 ธ.ค. 2569): 1 แถว = 1 รายการจัดซื้อ อาจมีหลายชิ้นคนละสถานะ
test('สถานะของแถวใน Excel: สถานะเดียวทั้งแถว / ปนกันบอกจำนวน', () => {
  assert.equal(statusText({ active: 3 }), 'ใช้งาน');
  assert.equal(statusText({ active: 0, damaged: 1 }), 'ชำรุด');
  assert.equal(statusText({ active: 22, damaged: 1 }), 'ใช้งาน 22 · ชำรุด 1');
  assert.equal(statusText({ active: 1, repair: 1, missing: 2 }), 'ใช้งาน 1 · กำลังซ่อม 1 · ไม่พบ 2');
});
