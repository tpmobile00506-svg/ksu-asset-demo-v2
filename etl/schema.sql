-- โครงสร้างฐานข้อมูลตามแบบร่างของอาจารย์ (เดโม) · เขียนแบบ SQL มาตรฐาน ย้ายไป PostgreSQL ได้ตรงๆ
-- เงินเก็บเป็นสตางค์จำนวนเต็มทุกช่อง (_satang)

-- หน่วยงาน: มหาวิทยาลัย > คณะ/สำนัก > สาขา/งาน
CREATE TABLE org_units (
  id INTEGER PRIMARY KEY,
  parent_id INTEGER REFERENCES org_units(id),
  level TEXT NOT NULL CHECK (level IN ('university', 'faculty', 'branch')),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  abbr TEXT NOT NULL
);

-- สถานที่: วิทยาเขต > อาคาร > ห้อง (ไม่มีชั้น อาจารย์บอก 17 พ.ย. 2569 เลขห้องบอกชั้นอยู่แล้ว เช่น 1455 = อาคาร 14 ชั้น 5)
-- name = ชื่อที่แสดง · path = C/อาคาร/ห้อง ตามชื่อที่แสดง (เปลี่ยนตามเมื่อแก้ชื่อ ใช้กรองแบบ LIKE)
-- อาคาร: named = 1 เมื่อเจ้าหน้าที่กรอกชื่อจริงแล้ว (0 = ยังเป็นชื่อจากไฟล์ ซึ่งไม่ใช่ชื่อจริง) · org_unit_id = หน่วยงานที่ดูแล (1 อาคาร 1 หน่วย)
-- ห้อง: number = หมายเลขห้อง (ถ้ามี) · ลบแบบเก็บไว้ (deleted_at) ประวัติเก่ายังอ้างถึงได้ · อาคารที่รวมเข้าอาคารอื่น merged_into
CREATE TABLE locations (
  id INTEGER PRIMARY KEY,
  parent_id INTEGER REFERENCES locations(id),
  level TEXT NOT NULL CHECK (level IN ('campus', 'building', 'room')),
  name TEXT NOT NULL,
  path TEXT NOT NULL UNIQUE,
  number TEXT,
  org_unit_id INTEGER REFERENCES org_units(id),
  named INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT,
  merged_into INTEGER REFERENCES locations(id)
);
CREATE INDEX locations_parent ON locations(parent_id);
-- ชื่ออาคารทุกแบบที่เคยใช้ (ชื่อจากไฟล์ ชื่อเดิมก่อนแก้ ชื่ออาคารที่รวมเข้ามา) → อาคาร · ใช้หาอาคารเดิมตอนนำเข้าไฟล์ครั้งต่อไป
CREATE TABLE location_names (
  name TEXT PRIMARY KEY,
  location_id INTEGER NOT NULL REFERENCES locations(id)
);
-- ข้อความสถานที่เดิมในไฟล์ (เขียนต่างกันหลายแบบ) → ห้อง/อาคารที่จับคู่ได้
CREATE TABLE location_aliases (
  raw TEXT PRIMARY KEY,
  location_id INTEGER REFERENCES locations(id),
  confidence TEXT NOT NULL CHECK (confidence IN ('room', 'building', 'none')),
  rows INTEGER NOT NULL DEFAULT 0
);

-- หมวดครุภัณฑ์ (ชีตในไฟล์ = หมวดตามกรมบัญชีกลาง) และอายุการใช้งานที่ใช้คิดค่าเสื่อม
CREATE TABLE categories (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  short TEXT NOT NULL,
  life_years INTEGER NOT NULL
);

-- แหล่งเงิน + ปีงบประมาณ
CREATE TABLE fund_sources (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  confirmed INTEGER NOT NULL DEFAULT 0
);

-- โครงการ (อาจารย์เรียก "กลุ่ม": เงินก้อนเดียวได้ของหลายรายการ เช่น "ครุภัณฑ์ห้อง… ประกอบด้วย") · ผู้ใช้ให้ใช้คำว่าโครงการ 17 พ.ย. 2569
-- 1 โครงการมีได้หลายรายการจัดซื้อ คนละหมวดได้ (โต๊ะ + คอม) · ไฟล์ของเจ้าหน้าที่แยกชีตตามหมวด หัวโครงการชื่อเดียวกันหลายชีตรวมเป็นโครงการเดียว
-- ปีงบ ประเภทงบ วิธีได้มา เลขสัญญา: ค่าของทั้งโครงการ แก้ที่โครงการแล้วทุกรายการเปลี่ยนตาม (ค่าว่าง = รายการในโครงการไม่เหมือนกัน)
CREATE TABLE projects (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  fiscal_year INTEGER,
  fund_source_id INTEGER REFERENCES fund_sources(id),
  method TEXT,
  contract_no TEXT,
  budget_satang INTEGER, -- งบตามสัญญา (ไม่บังคับ) ใช้เทียบกับยอดของทุกรายการ
  note TEXT,
  source TEXT NOT NULL CHECK (source IN ('excel', 'web')),
  sheets TEXT, -- ชีตในไฟล์ที่เจอหัวโครงการนี้ คั่นด้วย ,
  created_at TEXT NOT NULL
);

-- การได้มา: 1 แถวในไฟล์ต้นฉบับ = 1 รายการจัดซื้อ (ได้ครุภัณฑ์ 1 ชิ้นหรือหลายชิ้น) · อยู่ในโครงการได้ 1 โครงการ
CREATE TABLE acquisitions (
  id INTEGER PRIMARY KEY,
  project_id INTEGER REFERENCES projects(id),
  fiscal_year INTEGER,
  -- code_confirmed = อ่านจากหมายเลขแบบที่ยืนยันแล้ว (KSU1ปป/KSU2ปป) · code = อนุมานจากหมายเลขแบบอื่น รอยืนยัน
  -- entered = เจ้าหน้าที่กรอกเอง (เพิ่ม/แก้ในระบบ)
  year_source TEXT NOT NULL CHECK (year_source IN ('code_confirmed', 'code', 'unknown', 'entered')),
  method TEXT,
  contract_no TEXT,
  received_date TEXT,
  total_satang INTEGER NOT NULL,
  fund_source_id INTEGER REFERENCES fund_sources(id),
  source_sheet TEXT NOT NULL,
  source_row INTEGER NOT NULL,
  photo TEXT -- รูปที่ใช้ร่วมกันทั้งรายการจัดซื้อ (ชิ้นไหนมีรูปของตัวเองใช้รูปของตัวเอง) · ไฟล์ใน data/uploads
);
CREATE INDEX acquisitions_project ON acquisitions(project_id);

-- ชุด / ล็อตจัดซื้อ / โครงการ (parent) → ราคารวมทั้งชุด
CREATE TABLE asset_groups (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('lot', 'kit', 'project')),
  name TEXT NOT NULL,
  total_satang INTEGER,
  source_sheet TEXT NOT NULL,
  source_row INTEGER NOT NULL
);

-- ครุภัณฑ์: 1 แถว = 1 ชิ้น
CREATE TABLE assets (
  id INTEGER PRIMARY KEY,
  asset_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category_id INTEGER NOT NULL REFERENCES categories(id),
  org_unit_id INTEGER NOT NULL REFERENCES org_units(id),
  shared_with TEXT,
  location_id INTEGER REFERENCES locations(id),
  location_raw TEXT,
  custodian TEXT,
  -- cancelled = ยกเลิกเพราะบันทึกผิด (ไม่ลบจริง ไม่นับในทะเบียน/รายงาน แต่ประวัติยังอยู่)
  status TEXT NOT NULL CHECK (status IN ('active', 'damaged', 'missing', 'pending_disposal', 'disposed', 'converted', 'cancelled')),
  cost_satang INTEGER NOT NULL,
  cost_source TEXT NOT NULL CHECK (cost_source IN ('row', 'lot', 'kit', 'zero', 'unknown')),
  acquisition_id INTEGER REFERENCES acquisitions(id),
  group_id INTEGER REFERENCES asset_groups(id),
  piece_no INTEGER NOT NULL DEFAULT 1,
  piece_count INTEGER NOT NULL DEFAULT 1,
  unit_word TEXT,
  source_sheet TEXT NOT NULL,
  source_row INTEGER NOT NULL,
  photo TEXT -- รูปของชิ้นนี้ 1 รูป (อาจารย์: รายการละ 1 รูป ไม่เกิน 4 MB) · ย่อด้านยาวไม่เกิน 1600 px ลบพิกัดแล้ว
);
CREATE INDEX assets_org ON assets(org_unit_id);
CREATE INDEX assets_cat ON assets(category_id);
CREATE INDEX assets_loc ON assets(location_id);
CREATE INDEX assets_status ON assets(status);

-- รหัสเดิมทุกแบบ (1 ชิ้นมีได้หลายรหัส) ใช้ค้นย้อนหลัง
CREATE TABLE asset_legacy_codes (
  asset_id INTEGER NOT NULL REFERENCES assets(id),
  code TEXT NOT NULL,
  format TEXT NOT NULL,
  exact INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX legacy_code ON asset_legacy_codes(code);
CREATE INDEX legacy_asset ON asset_legacy_codes(asset_id);

-- เลขครุภัณฑ์จริงที่แสดงผล (อาจารย์: โชว์เลขจริงที่ติดอยู่บนของ ส่วนรหัส ENG เป็นคีย์ในระบบ)
-- 1 ชิ้นใช้หมายเลขแรกของชิ้นนั้น · ถ้าในไฟล์หลายชิ้นใช้เลขเดียวกัน บอกว่าเป็นชิ้นที่ k จาก n
-- ไม่นับรายการที่ยกเลิก (บันทึกผิด)
CREATE VIEW asset_real AS
SELECT x.asset_id, x.code,
  ROW_NUMBER() OVER (PARTITION BY x.code ORDER BY a.source_sheet, a.source_row, a.piece_no, a.id) AS k,
  COUNT(*) OVER (PARTITION BY x.code) AS n
FROM asset_legacy_codes x JOIN assets a ON a.id = x.asset_id
WHERE a.status <> 'cancelled' AND x.rowid = (SELECT MIN(y.rowid) FROM asset_legacy_codes y WHERE y.asset_id = x.asset_id);

-- หมายเหตุเดิม (เก็บครบ) + สิ่งที่แยกออกมาเป็นข้อมูลมีโครงสร้าง
CREATE TABLE asset_notes (
  asset_id INTEGER NOT NULL REFERENCES assets(id),
  text TEXT NOT NULL,
  kind TEXT NOT NULL
);

-- การเคลื่อนย้าย: โอน / ย้ายห้อง / เปลี่ยนผู้ถือครอง (มีเลขหนังสืออ้างอิง)
CREATE TABLE movements (
  id INTEGER PRIMARY KEY,
  asset_id INTEGER NOT NULL REFERENCES assets(id),
  kind TEXT NOT NULL CHECK (kind IN ('transfer', 'room', 'holder', 'history')),
  from_org_unit_id INTEGER,
  to_org_unit_id INTEGER,
  from_location_id INTEGER,
  to_location_id INTEGER,
  from_custodian TEXT,
  to_custodian TEXT,
  doc_ref TEXT,
  note TEXT,
  status TEXT NOT NULL CHECK (status IN ('requested', 'approved', 'rejected', 'done')),
  requested_by TEXT NOT NULL,
  decided_by TEXT,
  created_at TEXT NOT NULL,
  decided_at TEXT
);

-- ตรวจนับประจำปี + ผลรายชิ้น (พบ/ไม่พบ/ชำรุด + รูปถ่าย + GPS)
CREATE TABLE inventory_rounds (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  fiscal_year INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open', 'closed')),
  created_at TEXT NOT NULL
);
CREATE TABLE inventory_checks (
  round_id INTEGER NOT NULL REFERENCES inventory_rounds(id),
  asset_id INTEGER NOT NULL REFERENCES assets(id),
  result TEXT NOT NULL CHECK (result IN ('found', 'missing', 'damaged')),
  photo TEXT,
  lat REAL,
  lng REAL,
  checked_by TEXT NOT NULL,
  checked_at TEXT NOT NULL,
  note TEXT,
  PRIMARY KEY (round_id, asset_id)
);

-- จำหน่าย: ชำรุด → คณะกรรมการตรวจสอบ → อนุมัติ → จำหน่าย (ขาย/แลกเปลี่ยน/โอน/แปรสภาพ/ทำลาย)
CREATE TABLE disposal_cases (
  id INTEGER PRIMARY KEY,
  asset_id INTEGER NOT NULL REFERENCES assets(id),
  stage TEXT NOT NULL CHECK (stage IN ('reported', 'committee', 'approved', 'disposed', 'cancelled')),
  method TEXT CHECK (method IN ('sell', 'exchange', 'transfer', 'convert', 'destroy')),
  reported_year INTEGER,
  reason TEXT,
  doc_ref TEXT,
  committee_result TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE disposal_events (
  case_id INTEGER NOT NULL REFERENCES disposal_cases(id),
  stage TEXT NOT NULL,
  actor TEXT NOT NULL,
  note TEXT,
  at TEXT NOT NULL
);

-- ประวัติทุกการเปลี่ยนแปลง
CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id INTEGER,
  detail TEXT
);

-- แถวที่ระบบแก้เองไม่ได้ ต้องให้คนตรวจ (เป้าหมาย: เหลือให้น้อยที่สุด)
CREATE TABLE data_issues (
  id INTEGER PRIMARY KEY,
  sheet TEXT NOT NULL,
  row INTEGER NOT NULL,
  kind TEXT NOT NULL,
  message TEXT NOT NULL,
  asset_id INTEGER REFERENCES assets(id)
);

-- ตัวเลขสรุปจากการนำเข้า (ใช้ในหน้า "แก้ปัญหาข้อมูล")
CREATE TABLE etl_stats (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- บันทึกการดำเนินการ: โน้ตที่เจ้าหน้าที่จด (จากไฟล์เดิม หรือเพิ่มในเว็บ) · แก้/ลบไม่ได้ เขียนผิดให้เขียนใหม่ต่อท้าย
-- types = ประเภทคั่นด้วย , (history,reason,order,todo,place,fix,doc,entry,detail,other) · ข้อความเดียวมีได้หลายประเภท
-- status: งานค้างเริ่มที่ open ปิดแล้วเป็น done (ต้องเขียนว่าทำอะไรไป) · บันทึกที่ไม่ใช่งานค้าง = none
CREATE TABLE asset_logs (
  id INTEGER PRIMARY KEY,
  asset_id INTEGER NOT NULL REFERENCES assets(id),
  text TEXT NOT NULL,
  types TEXT NOT NULL,
  years TEXT,
  people TEXT,
  source TEXT NOT NULL CHECK (source IN ('excel', 'web')),
  source_ref TEXT,
  status TEXT NOT NULL DEFAULT 'none' CHECK (status IN ('none', 'open', 'done')),
  done_note TEXT,
  done_by TEXT,
  done_at TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX asset_logs_asset ON asset_logs(asset_id);
CREATE INDEX asset_logs_status ON asset_logs(status);
