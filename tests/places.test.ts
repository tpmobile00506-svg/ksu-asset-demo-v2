import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildingNumber, isNumberedRoom, roomNameOf } from '../etl/places.ts';
import { parseLocation } from '../etl/rules.ts';

// อาคาร + ห้อง ไม่มีชั้น (อาจารย์บอก 17 พ.ย. 2569: 1455 = อาคาร 14 ชั้น 5 เลขห้องบอกอยู่แล้ว)
// ค่าที่คาดหวังคิดด้วยมือจากข้อความสถานที่แบบที่เจอในไฟล์

test('ห้องมีหมายเลข: ชั้นไหนก็เป็นห้องเดียวกัน ไม่ใส่ชั้นในชื่อ', () => {
  assert.equal(roomNameOf({ room: '1022', floor: '2' }), 'ห้อง 1022');
  assert.equal(roomNameOf({ room: '1022', floor: null }), 'ห้อง 1022');
  assert.equal(roomNameOf({ room: 'MT201', floor: null }), 'ห้อง MT201');
  // ชื่อที่มีเลขห้องอยู่ด้วย = ห้องเดียวกันทุกชั้น
  assert.equal(roomNameOf({ room: 'ห้องพักอาจารย์ 1021', floor: '2' }), 'ห้องพักอาจารย์ 1021');
});

test('ห้องมีแต่ชื่อ และไฟล์บอกชั้น: ใส่ชั้นท้ายชื่อไว้ก่อน (คนละชั้นอาจเป็นคนละห้อง)', () => {
  assert.equal(roomNameOf({ room: 'ห้องพักอาจารย์', floor: '3' }), 'ห้องพักอาจารย์ (ชั้น 3)');
  assert.equal(roomNameOf({ room: 'ห้องพักอาจารย์', floor: null }), 'ห้องพักอาจารย์');
  assert.equal(roomNameOf({ room: null, floor: '2' }), null);
});

test('ข้อความในไฟล์ → อาคาร + ชื่อห้อง', () => {
  const name = (raw: string) => {
    const p = parseLocation(raw);
    return [p.building, roomNameOf(p)];
  };
  assert.deepEqual(name('อ.14 ห้อง1455(เขียนแบบ)'), ['อาคาร 14', 'ห้อง 1455']);
  assert.deepEqual(name('อ.14 ชั้น 2'), ['อาคาร 14', null]); // บอกแค่ชั้น = อยู่ระดับอาคาร (ไม่ระบุห้อง)
});

test('เลขอาคาร / ห้องมีหมายเลข', () => {
  assert.equal(buildingNumber('อาคาร 14'), '14');
  assert.equal(buildingNumber('อาคารออกแบบ'), null);
  assert.equal(isNumberedRoom('1455'), true);
  assert.equal(isNumberedRoom('PE203'), true);
  assert.equal(isNumberedRoom('ห้องคอม'), false);
});
