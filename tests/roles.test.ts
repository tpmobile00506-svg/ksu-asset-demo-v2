import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ROLES, ROLE_ORDER, branchScoped, canCheck, canManageAssets, canRequest, canSetup, placeEdit, type RoleKey } from '../lib/roles.ts';

// สิทธิ์ตามบทบาท (18 พ.ย. 2569): 7 กลุ่มจากคลิปเสียงอาจารย์ + หัวหน้าสาขา + ผู้ถือครองเดิม
// ค่าที่คาดหวังเขียนเองตามที่ตกลง ไม่ได้ลอกผลจากโค้ด: แถว = บทบาท · คอลัมน์ = [ดูแค่สาขา, จัดการครุภัณฑ์, ขอโอน/แจ้งชำรุด, ตรวจนับ, ตั้งค่าหมวด, อาคารและห้อง]
const expected: Record<RoleKey, [boolean, boolean, boolean, boolean, boolean, 'all' | 'own' | null]> = {
  // คนทั่วไป = อาจารย์แต่ละสาขา: เห็นแค่สาขาตัวเอง ดูอย่างเดียว (ผู้ใช้เลือก 18 พ.ย. 2569 · เดิมดูได้ทั้งคณะ)
  public: [true, false, false, false, false, null],
  exec: [false, false, false, false, false, null],
  head: [true, false, false, false, false, null],
  branch: [true, false, true, true, false, 'own'],
  counter: [true, false, false, true, false, null],
  holder: [false, false, true, true, false, null],
  faculty: [false, true, true, true, false, 'all'],
  univ: [false, true, true, true, true, 'all'],
  admin: [false, false, false, false, true, null],
};

test('ตารางสิทธิ์ทุกบทบาท ตรงกับที่ตกลง', () => {
  for (const role of ROLE_ORDER) {
    const s = { role };
    assert.deepEqual(
      [branchScoped(role), canManageAssets(s), canRequest(s), canCheck(s), canSetup(s), placeEdit(s)],
      expected[role],
      `บทบาท ${role} (${ROLES[role].label})`,
    );
  }
});

test('ช่อง "ดูในฐานะ" มีครบ 9 บทบาท ไม่ซ้ำ และทุกบทบาทมีชื่อกับคำอธิบาย', () => {
  assert.equal(ROLE_ORDER.length, 9);
  assert.equal(new Set(ROLE_ORDER).size, 9);
  assert.deepEqual([...ROLE_ORDER].sort(), Object.keys(ROLES).sort());
  for (const r of ROLE_ORDER) assert.ok(ROLES[r].label && ROLES[r].can.length > 0, r);
});
