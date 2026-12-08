import assert from 'node:assert/strict';
import { test } from 'node:test';
import { branchNote, classifyNote, isNoteWorthy, peopleIn, yearsIn } from '../etl/note-types.ts';

// ค่าที่คาดหวังมาจากการอ่านข้อความจริงในไฟล์ทีละข้อ (ตรวจกับผู้ใช้ 15 พ.ย. 2569)

test('โน้ต OPTIMAX: รายละเอียดเพิ่ม + ประวัติ + คำสั่ง/ข้อตกลง · ปี 2569 · ชื่อคน', () => {
  const r = classifyNote('เป็นครุภัณฑ์ประกอบ ในปี69 สาขาคอมแทงชำรุด คอมพิวเตอร์ OPTIMAX รุ่น MAX SERIES จำนวน 14 เครื่อง แต่พี่สมศรียังให้คงจำงนเงินเอาไว้');
  assert.deepEqual(r.types.sort(), ['detail', 'history', 'order']);
  assert.deepEqual(r.years, [2569]);
  assert.deepEqual(r.people, ['พี่สมศรี']);
});

test('งานค้าง / ที่อยู่ / เอกสาร จากข้อความจริง', () => {
  assert.deepEqual(classifyNote('ชำรุด/รอยืนยันอีกครั้งก่อน').types, ['todo']);
  assert.deepEqual(classifyNote('นำกับคืน อยู่ตึก ไฟฟ้า (รูปเม็ดยา)').types, ['history', 'place']);
  assert.deepEqual(classifyNote('รับโอนจาก สนง อธก หนังสือ พส545-67 ลว 23 กย67').types, ['history', 'doc']);
  // ข้อความที่ไม่มีในตารางตรวจมือ: ใช้กฎจากคำ
  assert.deepEqual(classifyNote('ทวนสอบจำนวนอีกครั้งกับสาขา').types, ['todo']);
  assert.deepEqual(classifyNote('xyz').types, ['other']);
  // จำนวนที่อยู่แต่ละสาขา เช่น "วค 6 ตัว" = ที่อยู่/ผู้ดูแลจริง
  assert.deepEqual(classifyNote('วค 6 ตัว').types, ['place']);
  // ผลตรวจคำเดียวจากชีตชำรุด = เรื่องที่เกิดขึ้นแล้ว
  assert.deepEqual(classifyNote('ไม่เจอ').types, ['history']);
});

test('คนที่พูดถึง: "อ." "พี่" ได้ · เลขหนังสือ พส / คำท้าย ไม่ใช่ชื่อ', () => {
  assert.deepEqual(peopleIn('รับโอนจาก สนง อธก หนังสือ พส545-67'), []);
  assert.deepEqual(peopleIn('ถามอ.มานีอีกครั้ง'), ['อ.มานี']);
  assert.deepEqual(peopleIn('หาไม่เจอ ต้องหาซากเพื่อแทงชำรุด'), []);
  assert.deepEqual(peopleIn('ขอให้แทงชำรุดและเอาซากพัสดุมาจาก อ.สมชาย และ อ.สมศรี'), ['อ.สมชาย', 'อ.สมศรี']);
  assert.deepEqual(peopleIn('***ในรายการซ่อมแอร์ อ มานะแจ้งว่ามี2ยี่ห้อ'), ['อ.มานะ']);
  assert.deepEqual(peopleIn('มาพร้อมเครื่อง CNC อยู่อ.โรงงาน 1 เครื่อง'), []);
});

test('ปีที่พูดถึง: ปี69 / งปม 67 / ปีงบประมาณ 2567 → พ.ศ. 4 หลัก', () => {
  assert.deepEqual(yearsIn('ปี69 ให้แทงชำรุดด้วย'), [2569]);
  assert.deepEqual(yearsIn('แทงชำรุดในปี67 เนื่องจากในปี 66ไม่หลักฐาน'), [2567, 2566]);
  assert.deepEqual(yearsIn('ปรับปรุงอาคารcomplex ในปีงบประมาณ 2567'), [2567]);
  // "ปี 70" = 2570 อยู่ในช่วงที่รับ (2550–2575) · ตัวเลขอื่นไม่ใช่ปี
  assert.deepEqual(yearsIn('ไม่มีหมายเลขครุภัณฑ์ในปี 70ให้ไปหาซาก'), [2570]);
  assert.deepEqual(yearsIn('สัญญาซื้อ 028/2566'), []);
});

test('ไม่ใช่บันทึก: หน่วยนับ ตัวเลขลอยๆ สูตรเสีย · ช่องสาขาที่มีข้อความต่อท้าย', () => {
  assert.equal(isNoteWorthy('ตัว'), false);
  assert.equal(isNoteWorthy('18700'), false);
  assert.equal(isNoteWorthy('#REF!'), false);
  assert.equal(isNoteWorthy('ชำรุด'), true);
  assert.equal(branchNote('วฟ (อยู่กับ อ.สมชาย)'), 'อยู่กับ อ.สมชาย');
  assert.equal(branchNote('คจก.ปี69 หาซากมาเพแทงชำรุด'), 'ปี69 หาซากมาเพแทงชำรุด');
  assert.equal(branchNote('วค'), null);
});
