import assert from 'node:assert/strict';
import { test } from 'node:test';
import { listParam } from '../lib/queries.ts';

// chips หน้าทะเบียน (18 พ.ย. 2569): สาขา/หมวดหลายอันอยู่ในช่องเดียวของ URL คั่นด้วยจุลภาค · ค่าที่คาดหวังเขียนเอง
test('อ่านค่าหลายอันจาก URL', () => {
  assert.deepEqual(listParam(undefined), []);
  assert.deepEqual(listParam(''), []);
  assert.deepEqual(listParam('CPE'), ['CPE']);
  assert.deepEqual(listParam('CPE,EE'), ['CPE', 'EE']);
  assert.deepEqual(listParam(' CPE , EE ,'), ['CPE', 'EE']); // ช่องว่างและจุลภาคเกินไม่นับ
});
