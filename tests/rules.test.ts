import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  expandRange,
  fundFromCode,
  noteFacts,
  normalizeBranch,
  parseLocation,
  splitEvenly,
  toSatang,
  yearFromCode,
  codeFormat,
  categoryFromName,
  codeFamily,
} from '../etl/rules.ts';
import { depreciate } from '../lib/depreciation.ts';

// ค่าที่คาดหวังทุกข้อคิดด้วยมือจากตัวอย่างจริงในไฟล์ของอาจารย์

test('เงิน: ทศนิยมจาก Excel → สตางค์จำนวนเต็ม · แบ่งยอดแล้วรวมกลับครบ', () => {
  assert.equal(toSatang(60230.3), 6023030);
  assert.equal(toSatang('1,435'), 143500);
  assert.equal(toSatang(null), null);
  // 1,000.00 บาท แบ่ง 3 ชิ้น: 333.34 + 333.33 + 333.33 = 1,000.00
  assert.deepEqual(splitEvenly(100000, 3), [33334, 33333, 33333]);
});

test('สาขา: เขียนต่างกัน → หน่วยมาตรฐาน · ของใช้ร่วม · ที่ไม่รู้จักต้องให้คนตรวจ', () => {
  assert.equal(normalizeBranch('วอ.').code, 'IE');
  assert.equal(normalizeBranch('สนง.คณบดี').code, 'OFF');
  assert.equal(normalizeBranch('ออบแบบ').code, 'DES');
  assert.equal(normalizeBranch('โลจิส').code, 'LOG');
  assert.deepEqual(normalizeBranch('วค/วฟ'), { code: 'CPE', shared: ['EE'], raw: 'วค/วฟ' });
  assert.equal(normalizeBranch('อว').code, null);
});

test('หมายเลขเดิม: รูปแบบ และปีงบที่ได้มา (อนุมาน)', () => {
  assert.equal(codeFormat('KSU169-1630-071-100-015(015)'), 'ksu');
  assert.equal(codeFormat('4154-4331-025-80-1-1'), 'gov4');
  assert.equal(codeFormat('255-034-01-01.76-38-96'), 'gov3');
  assert.equal(codeFormat('วข.กส.36/2 7110-019-001-003'), 'college');
  assert.equal(codeFormat('*ไม่กำหนดหมายเลข'), 'none');
  assert.equal(yearFromCode('KSU166-1620-071-115-001(032)')?.year, 2566);
  // แบบ KSU ยืนยันแล้ว (ผู้ใช้ 14 พ.ย. 2569) · แบบอื่นยังเป็นการอนุมาน
  assert.equal(yearFromCode('KSU166-1620-071-115-001(032)')?.confirmed, true);
  assert.equal(yearFromCode('KSU266-1610-071-089-032(012)')?.year, 2566);
  assert.equal(yearFromCode('4253-4331-071-213-1-10(10-10)')?.confirmed, false);
  assert.equal(yearFromCode('4253-4331-071-213-1-10(10-10)')?.year, 2553);
  assert.equal(yearFromCode('254-034-01-01.94-1-4')?.year, 2554);
  assert.equal(yearFromCode('วข.กส.36/2 7110-019-001-003')?.year, 2536);
  assert.equal(yearFromCode('มกส.01-02-471/54')?.year, 2554);
  // 291… → 2591 เกินปีรายงาน 2569 = ไม่ใช่ปี
  assert.equal(yearFromCode('291-01-006-002/7'), null);
});

test('หมายเลขชุดเดียวกัน: ตัดเลขชิ้นท้ายออก (ใช้จับชิ้นที่ขาดของล็อต)', () => {
  // เก้าอี้ SUN ล็อต 35 ตัว: ตัวที่ 035 กับตัวที่ 031 เป็นชุดเดียวกัน
  assert.equal(codeFamily('KSU266-1610-071-117-035(035)'), 'KSU266-1610-071-117-#(035)');
  assert.equal(codeFamily('KSU266-1610-071-117-031(035)'), codeFamily('KSU266-1610-071-117-035(035)'));
  // โปรเจกเตอร์ 2 เครื่อง: -3(2) กับ -4(2)
  assert.equal(codeFamily('KSU161-2.09-067-55-4(2)'), 'KSU161-2.09-067-55-#(2)');
  // คนละล็อต (จำนวนในวงเล็บต่างกัน) ไม่ใช่ชุดเดียวกัน
  assert.notEqual(codeFamily('KSU266-1610-071-117-035(035)'), codeFamily('KSU266-1610-071-117-035(036)'));
});

test('ช่วงหมายเลข: แตกเป็นรายชิ้นเฉพาะเมื่อจำนวนตรงกับช่วง', () => {
  const chairs = expandRange('4159-4332-071-116-1(50)ถึง-50(50)', 50)!;
  assert.equal(chairs.length, 50);
  assert.equal(chairs[0], '4159-4332-071-116-1(50)');
  assert.equal(chairs[49], '4159-4332-071-116-50(50)');
  assert.equal(expandRange('4253-4331-071-199-1-23(23-23)', 23)![1], '4253-4331-071-199-2-23(23-23)');
  assert.deepEqual(expandRange('วข.กส.41/2 5210-008-0005(01-02)', 2), ['วข.กส.41/2 5210-008-0005(01)', 'วข.กส.41/2 5210-008-0005(02)']);
  // ช่วง 001–020 แต่จำนวน 10 → ไม่แตก (ใช้หมายเลขแถวร่วมกัน)
  assert.equal(expandRange('วข.กส.47/1 6695-039-0002(001-020)', 10), null);
  assert.equal(expandRange('KSU260-2.10-071-130-1(60)', 28), null);
});

test('สถานที่: ข้อความอิสระ → อาคาร / ชั้น / ห้อง', () => {
  assert.deepEqual(parseLocation('อ.14 ห้อง 1431'), { building: 'อาคาร 14', floor: '3', room: '1431', confidence: 'room' });
  assert.deepEqual(parseLocation('อาคาร 3 ห้อง312'), { building: 'อาคาร 3', floor: '1', room: '312', confidence: 'room' });
  assert.deepEqual(parseLocation('อ14 ห้อง1444'), { building: 'อาคาร 14', floor: '4', room: '1444', confidence: 'room' });
  assert.equal(parseLocation('อ.ปฎิบัติการกลาง สนง.คณะ').building, 'อาคารปฏิบัติการกลาง');
  assert.equal(parseLocation('อาคารวิศวกรรมกลาง ห้อง Coworking ชั้น 1').room, 'ห้อง Coworking');
  assert.equal(parseLocation('อาคารวิศวกรรมกลาง ห้อง Coworking ชั้น 1').floor, '1');
  assert.deepEqual(parseLocation('ห้องปฏิบัติการAI 2'), { building: null, floor: null, room: 'ห้องปฏิบัติการAI 2', confidence: 'none' });
  assert.equal(parseLocation('ห้องประชุมพิกุลแก้ว อาคาร 14').room, 'ห้องประชุมพิกุลแก้ว');
});

test('หมายเหตุ: แยกผู้ถือครอง เลขหนังสือ ประวัติโอน', () => {
  const f = noteFacts(['อยู่กับ อ.สมชาย และจะหาซากมาให้', 'พส-/2567 ลง 25 เมย 67 รายงานผลสอบข้อเท็จจริง']);
  assert.equal(f.custodian, 'อ.สมชาย');
  assert.deepEqual(f.docRefs, ['พส-/2567']);
  assert.equal(noteFacts(['รับโอนจาก สนง อธก']).movement, 'รับโอนจาก สนง อธก');
  assert.equal(noteFacts(['ไม่เจอ']).missing, true);
});

test('หมวดของรายการชำรุดที่หมายเลขไม่บอก: เดาจากชื่อ', () => {
  assert.equal(categoryFromName('เครื่องคอมพิวเตอร์โน๊ตบุ๊ค Dell'), '02');
  assert.equal(categoryFromName('เครื่องฉายโปรเจคเตอร์ Acer'), '03');
  assert.equal(categoryFromName('เครื่องกลึงขนาดเล็ก'), '08');
  assert.equal(categoryFromName('อะไรก็ไม่รู้'), null);
});

test('ค่าเสื่อมรายปี เส้นตรง ซาก 1 บาท (คิดมือ)', () => {
  // เก้าอี้ 1,435 บาท อายุ 8 ปี ได้มาปีงบ 2566: ต่อปี (143,500 − 100) ÷ 8 = 17,925 สตางค์ = 179.25 บาท
  // ถึงปีงบ 2569 ใช้ 4 ปี (2566–2569): สะสม 71,700 สตางค์ = 717 บาท · สุทธิ 1,435 − 717 = 718 บาท
  const chair = depreciate(143500, 2566, 8, 2569)!;
  assert.equal(chair.annual, 17925);
  assert.equal(chair.yearsUsed, 4);
  assert.equal(chair.accumulated, 71700);
  assert.equal(chair.book, 71800);
  // ครบอายุแล้ว เหลือ 1 บาท
  assert.equal(depreciate(100000, 2560, 5, 2569)!.book, 100);
  // เศษสตางค์รวมไปปีสุดท้าย: 1,000.01 บาท อายุ 3 ปี → (100,001 − 100) = 99,901 · ปีละ 33,300 · ปีสุดท้าย 33,301
  const odd = depreciate(100001, 2567, 3, 2569)!;
  assert.deepEqual(odd.schedule.map(y => y.depreciation), [33300, 33300, 33301]);
  assert.equal(odd.book, 100);
  // ราคาไม่เกิน 1 บาท ไม่คิดค่าเสื่อม · ไม่รู้ปีที่ได้มา คิดไม่ได้
  assert.equal(depreciate(50, 2560, 5, 2569)!.book, 50);
  assert.equal(depreciate(100000, null, 5, 2569), null);
});

// ประเภทงบจากหมายเลข: ยืนยันแล้ว KSU1 = แผ่นดิน, KSU2 = รายได้ (15 พ.ย. 2569) · ที่ยังไม่ทราบแยกกลุ่ม ไม่เดา
test('ประเภทงบจากหมายเลข KSU', () => {
  assert.equal(fundFromCode('KSU166-1610-001-001-1(1)'), 'land');
  assert.equal(fundFromCode('KSU 166-1610-001-001-1(1)'), 'land');
  assert.equal(fundFromCode('KSU266-1610-071-117-035(035)'), 'income');
  assert.equal(fundFromCode('KSU361-1.01-071-174-20(30)'), 'KSU3');
  assert.equal(fundFromCode('4151-4332-040-100-1-1'), '41');
  assert.equal(fundFromCode('วข.กส.48/1 6660-024-0002'), null);
  assert.equal(fundFromCode(''), null);
});
