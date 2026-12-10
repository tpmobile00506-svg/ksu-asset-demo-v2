-- ไฟล์ที่ผู้ใช้อัปโหลด (รูปถ่าย · ไฟล์ Excel ที่รอนำเข้า) เก็บในฐานข้อมูลแบบเว็บหลัก
-- เพราะเว็บบน Vercel เขียนลงดิสก์ไม่ได้ (ไฟล์หายเมื่อเครื่องเปลี่ยน) · name = ชื่อที่ระบบตั้งเอง เช่น asset-12-1765400000000.webp, imports/<token>.xlsx
CREATE TABLE stored_files (
  name TEXT PRIMARY KEY,
  mime TEXT NOT NULL,
  bytes BYTEA NOT NULL,
  created_at TEXT NOT NULL
);
