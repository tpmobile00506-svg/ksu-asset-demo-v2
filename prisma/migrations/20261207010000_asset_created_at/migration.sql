-- เวลาที่ครุภัณฑ์แต่ละชิ้นเข้ามาในระบบ (อาจารย์ขอให้มีในไฟล์ Excel ที่ส่งออก 7 ธ.ค. 2569)
-- เก็บเป็นข้อความ ISO แบบ UTC เหมือนช่องเวลาอื่นในระบบ · ฐานข้อมูลใส่ให้เองตอนเพิ่มแถว (นำเข้าไฟล์ / เพิ่มในเว็บ)
ALTER TABLE assets ADD COLUMN created_at TEXT;
-- ของที่มีอยู่แล้ว: เวลาจากประวัติของชิ้นนั้น · ไม่มีประวัติ = เวลาที่นำเข้าไฟล์ · ไม่มีทั้งคู่ = ตอนนี้
UPDATE assets a SET created_at = COALESCE(
  (SELECT MIN(l.at) FROM audit_log l WHERE l.entity = 'asset' AND l.entity_id = a.id),
  (SELECT MIN(l.at) FROM audit_log l WHERE l.entity = 'etl'),
  to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
ALTER TABLE assets ALTER COLUMN created_at SET DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
ALTER TABLE assets ALTER COLUMN created_at SET NOT NULL;
