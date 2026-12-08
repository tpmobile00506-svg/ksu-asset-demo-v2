-- ทำให้ view เลขครุภัณฑ์จริง (asset_real) เร็วขึ้น ผลลัพธ์เหมือนเดิมทุกแถว
-- เดิมใช้ x.id = (SELECT MIN(y.id) ...) ตัววางแผนของ PostgreSQL เดาว่าได้แค่ ~28 แถว (จริง 5,671)
-- เลยเลือก nested loop ตอน JOIN กับรายการครุภัณฑ์ → หน้ารายการ/หน้าแรกช้า ~0.7 วินาที
-- เปลี่ยนเป็น NOT EXISTS (ไม่มีรหัสเดิมที่ id น้อยกว่า = แถวแรกของชิ้นนั้น) ได้ hash anti join เหลือ ~15 ms
CREATE OR REPLACE VIEW asset_real AS
SELECT x.asset_id, x.code,
  ROW_NUMBER() OVER (PARTITION BY x.code ORDER BY a.source_sheet, a.source_row, a.piece_no, a.id) AS k,
  COUNT(*) OVER (PARTITION BY x.code) AS n
FROM asset_legacy_codes x JOIN assets a ON a.id = x.asset_id
WHERE a.status <> 'cancelled'
  AND NOT EXISTS (SELECT 1 FROM asset_legacy_codes y WHERE y.asset_id = x.asset_id AND y.id < x.id);
