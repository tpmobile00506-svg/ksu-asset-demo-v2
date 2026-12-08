import assert from 'node:assert/strict';
import { test } from 'node:test';
import { budgetState, seqCodes } from '../lib/entry-rules.ts';

// หน้าเพิ่มครุภัณฑ์หน้าเดียว (18 พ.ย. 2569) · ค่าที่คาดหวังคิดเองด้วยมือ
test('เลขครุภัณฑ์นับต่อจากเลขชิ้นแรก', () => {
  assert.deepEqual(seqCodes('KSU169-1630-060-008-028(001)', 3), ['KSU169-1630-060-008-028(001)', 'KSU169-1630-060-008-029(001)', 'KSU169-1630-060-008-030(001)']);
  assert.deepEqual(seqCodes('KSU-099', 2), ['KSU-099', 'KSU-100']); // เติมศูนย์เท่าเดิม 3 หลัก
  assert.deepEqual(seqCodes(' KSU-7 ', 1), ['KSU-7']);
  assert.equal(seqCodes('ABC', 2), null); // ท้ายไม่ใช่ตัวเลข นับต่อไม่ได้
  assert.equal(seqCodes('KSU-12a', 2), null);
});

test('แถบงบโครงการ: เหลือ / ครบ / เกิน', () => {
  // งบ 300,000 บาท · ของเดิม 186,200 · ใส่ใหม่ 100,000 → รวม 286,200 เหลือ 13,800
  assert.deepEqual(budgetState(30_000_000, 18_620_000, 10_000_000), { total: 28_620_000, left: 1_380_000, state: 'left' });
  // ใส่ใหม่ 113,800 → รวม 300,000 พอดี
  assert.deepEqual(budgetState(30_000_000, 18_620_000, 11_380_000), { total: 30_000_000, left: 0, state: 'full' });
  // ใส่ใหม่ 113,800.01 → เกิน 0.01 บาท (1 สตางค์)
  assert.deepEqual(budgetState(30_000_000, 18_620_000, 11_380_001), { total: 30_000_001, left: -1, state: 'over' });
});
