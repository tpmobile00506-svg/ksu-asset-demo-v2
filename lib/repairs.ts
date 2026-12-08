// งานซ่อม (18 พ.ย. 2569 ผู้ใช้เลือก: แจ้งซ่อม → กำลังซ่อม → ซ่อมเสร็จ ไม่ต้องรออนุมัติ · ตาราง repairs ใน etl/upgrades.ts)
// ระหว่างซ่อม สถานะของชิ้นยังเป็น active · "กำลังซ่อม" = มีแถวซ่อมที่ยังไม่มีผล
import { all, one } from './db';
import { parseMoney } from './entry-rules';

// เงื่อนไข SQL "ชิ้นนี้กำลังซ่อม" ใช้ต่อท้าย FROM ที่ตั้งชื่อตาราง assets ว่า a
export const REPAIRING = `(a.status = 'active' AND EXISTS (SELECT 1 FROM repairs rp WHERE rp.asset_id = a.id AND rp.result IS NULL))`;

export type Repair = {
  id: number;
  asset_id: number;
  symptom: string | null;
  shop: string | null;
  reported_by: string;
  reported_at: string;
  result: 'fixed' | 'failed' | null;
  cost_satang: number;
  note: string | null;
  done_date: string | null;
  done_by: string | null;
  done_at: string | null;
};

// ที่ยังไม่เสร็จขึ้นก่อน แล้วเรียงใหม่ → เก่า
export const repairsOf = (assetId: number) =>
  all<Repair>('SELECT * FROM repairs WHERE asset_id = ? ORDER BY (result IS NULL) DESC, reported_at DESC, id DESC', assetId);
export const openRepair = (assetId: number) => one<Repair>('SELECT * FROM repairs WHERE asset_id = ? AND result IS NULL', assetId);

// วันที่ตามเวลาไทย (ปปปป-ดด-วว) · ใช้เทียบวันแจ้งซ่อมกับวันซ่อมเสร็จ
export const bkkDate = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' });
// ปปปป-ดด-วว → "5 ส.ค. 2568"
export const thaiDate = (ymd: string) =>
  new Date(`${ymd}T12:00:00+07:00`).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Bangkok' });

// ตรวจฟอร์มซ่อมเสร็จ/ซ่อมไม่ได้ (ไม่แตะฐานข้อมูล ทดสอบได้ใน tests/repairs.test.ts)
// ค่าซ่อม: ว่าง = 0 บาท · วันที่เสร็จ: ต้องเป็นวันที่จริง ไม่ก่อนวันแจ้งซ่อม และไม่เกินวันนี้
export function checkFinish(input: { cost: string; date: string }, reportedYmd: string, todayYmd: string): { costSatang: number; doneDate: string } {
  const costText = input.cost.trim();
  let costSatang = 0;
  if (costText) {
    const m = parseMoney(costText);
    if (m.error) throw new Error(`ค่าซ่อม: ${m.error}`);
    costSatang = m.satang!;
  }
  const date = input.date.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || bkkDate(new Date(`${date}T12:00:00+07:00`)) !== date) throw new Error('เลือกวันที่ซ่อมเสร็จ');
  if (date < reportedYmd) throw new Error('วันที่ซ่อมเสร็จต้องไม่ก่อนวันที่แจ้งซ่อม');
  if (date > todayYmd) throw new Error('วันที่ซ่อมเสร็จต้องไม่เกินวันนี้');
  return { costSatang, doneDate: date };
}
