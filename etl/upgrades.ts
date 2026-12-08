// ตารางที่เพิ่มทีหลัง: รันซ้ำได้ (IF NOT EXISTS) จึงใช้ได้ทั้งฐานข้อมูลใหม่ (etl/base.ts) และฐานข้อมูลเดิมตอนเปิดเว็บ (lib/db.ts)
// เขียนแบบ SQL มาตรฐาน ย้ายไป PostgreSQL ได้ตรงๆ เหมือน schema.sql

// งานซ่อม (18 พ.ย. 2569 ผู้ใช้เลือก: แจ้งซ่อม → กำลังซ่อม → ซ่อมเสร็จ ไม่ต้องรออนุมัติ)
// 1 แถว = ซ่อม 1 ครั้ง · result ว่าง = กำลังซ่อม · fixed = ซ่อมเสร็จ · failed = ซ่อมไม่ได้ (ไปแจ้งชำรุดต่อ)
// สถานะของชิ้นยังเป็น active ระหว่างซ่อม "กำลังซ่อม" ดูจากแถวที่ยังไม่มีผล (REPAIRING ใน lib/repairs.ts)
// เงินเก็บเป็นสตางค์จำนวนเต็ม · 1 ชิ้นมีงานซ่อมที่ยังไม่เสร็จได้ครั้งละ 1 งาน (unique index แบบมีเงื่อนไข)
export const UPGRADES_SQL = `
CREATE TABLE IF NOT EXISTS repairs (
  id INTEGER PRIMARY KEY,
  asset_id INTEGER NOT NULL REFERENCES assets(id),
  symptom TEXT,
  shop TEXT,
  reported_by TEXT NOT NULL,
  reported_at TEXT NOT NULL,
  result TEXT CHECK (result IN ('fixed', 'failed')),
  cost_satang INTEGER NOT NULL DEFAULT 0 CHECK (cost_satang >= 0),
  note TEXT,
  done_date TEXT,
  done_by TEXT,
  done_at TEXT
);
CREATE INDEX IF NOT EXISTS repairs_asset ON repairs(asset_id);
CREATE UNIQUE INDEX IF NOT EXISTS repairs_one_open ON repairs(asset_id) WHERE result IS NULL;
`;
