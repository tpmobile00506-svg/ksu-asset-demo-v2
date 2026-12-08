-- index ให้คอลัมน์ที่โยงไปตารางอื่น (foreign key) ที่ยังไม่มี index
-- ตอนใช้ SQLite ในเครื่องไม่รู้สึก แต่ PostgreSQL ต้องอ่านทั้งตารางทุกครั้ง เช่น รายชื่อโครงการหน้าเพิ่มครุภัณฑ์ 0.37 วิ → 0.015 วิ
CREATE INDEX assets_acq ON assets (acquisition_id);
CREATE INDEX assets_group ON assets (group_id);
CREATE INDEX acquisitions_fund ON acquisitions (fund_source_id);
CREATE INDEX asset_notes_asset ON asset_notes (asset_id);
CREATE INDEX location_aliases_location ON location_aliases (location_id);
CREATE INDEX disposal_events_case ON disposal_events (case_id);
CREATE INDEX disposal_cases_asset ON disposal_cases (asset_id);
CREATE INDEX locations_merged_into ON locations (merged_into);
CREATE INDEX locations_org ON locations (org_unit_id);
CREATE INDEX data_issues_asset ON data_issues (asset_id);
CREATE INDEX projects_fund ON projects (fund_source_id);
CREATE INDEX org_units_parent ON org_units (parent_id);
CREATE INDEX location_names_location ON location_names (location_id);
CREATE INDEX movements_asset ON movements (asset_id);
CREATE INDEX inventory_checks_asset ON inventory_checks (asset_id);
CREATE INDEX audit_log_entity ON audit_log (entity, entity_id);
