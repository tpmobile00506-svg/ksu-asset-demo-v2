// เพิ่ม / แก้ไข / ยกเลิกครุภัณฑ์ ฝั่งฐานข้อมูล · ทุกคำสั่งทำใน transaction เดียว และเขียนประวัติทุกครั้ง
import { all, insert, one, run, tx } from './db';
import { placeOf } from '../etl/places';
import { REPORT_YEAR } from './format';
import { cleanPlace, codeFormat, newAssetCode, parseLocation, splitEvenly } from '../etl/rules';
import { locationText, type EntryContext, type LineInput, type PlannedLine } from './entry-rules';

const now = () => new Date().toISOString();
async function audit(actor: string, action: string, assetId: number, detail: unknown) {
  await run("INSERT INTO audit_log (at, actor, action, entity, entity_id, detail) VALUES (?, ?, ?, 'asset', ?, ?)", now(), actor, action, assetId, JSON.stringify(detail));
}

// ---------- ข้อมูลประกอบการตรวจ ----------
// inputs = แถวที่จะตรวจ: หาห้องจากข้อความสถานที่ไว้ก่อน (ฐานข้อมูลเป็น async แต่ตัวตรวจใน entry-rules เป็นแบบธรรมดา)
export async function entryContext(inputs: Pick<LineInput, 'location' | 'locationId'>[] = []): Promise<EntryContext> {
  const codes = new Set((await all<{ code: string }>('SELECT code FROM asset_legacy_codes WHERE exact = 1')).map(r => r.code));
  const places = new Map<string, { id: number | null; label: string | null }>();
  for (const input of inputs) {
    const t = locationText(input);
    if (t && !input.locationId && !places.has(t)) places.set(t, await resolveLocation(t));
  }
  return {
    reportYear: REPORT_YEAR,
    categories: await all('SELECT id, code, short, name FROM categories ORDER BY code'),
    orgs: await all("SELECT id, code, abbr, name FROM org_units WHERE level = 'branch' AND code <> 'UNK' ORDER BY id"),
    codeTaken: c => codes.has(c),
    resolveLocation: raw => places.get(raw) ?? { id: null, label: null },
  };
}
// ข้อความสถานที่ → ห้องในระบบ: เคยเจอข้อความนี้ในไฟล์เดิม หรือแยกอาคาร/ห้องแล้วตรงกับที่มีอยู่ (etl/places.ts)
export async function resolveLocation(raw: string): Promise<{ id: number | null; label: string | null }> {
  const key = cleanPlace(raw);
  if (!key) return { id: null, label: null };
  const alias = await one<{ location_id: number | null }>('SELECT location_id FROM location_aliases WHERE raw = ?', key);
  if (alias?.location_id) return { id: alias.location_id, label: key };
  const id = await placeOf(parseLocation(key), false);
  return id ? { id, label: key } : { id: null, label: null };
}
// รายการอาคาร/ห้องให้เลือกในฟอร์ม (ไม่รวมที่ลบแล้ว)
export const placeOptions = () =>
  all<{ id: number; path: string }>("SELECT id, path FROM locations WHERE level IN ('building', 'room') AND deleted_at IS NULL ORDER BY path");
// ตัวเลือกประเภทงบ: ที่ยืนยันแล้วก่อน (แผ่นดิน / รายได้) ตามด้วยที่เคยพิมพ์เอง
export const fundNames = async () =>
  (await all<{ name: string }>("SELECT name FROM fund_sources WHERE confirmed = 1 OR code ILIKE 't:%' ORDER BY confirmed DESC, name")).map(r => r.name);
// เลขลำดับล่าสุดของรหัสใหม่ต่อ หมวด-ปี (ใช้แสดงตัวอย่างรหัสในฟอร์ม)
export async function lastSeq(categoryCode: string, year: number): Promise<number> {
  const prefix = `ENG-${categoryCode}-${year}-`;
  return (
    (await one<{ m: number | null }>('SELECT MAX(CAST(substr(asset_code, ?::int) AS INTEGER)) AS m FROM assets WHERE asset_code ILIKE ?', prefix.length + 1, prefix + '%'))?.m ?? 0
  );
}
export async function fundId(name: string): Promise<number> {
  // พิมพ์สั้นๆ ก็ได้: มีคำว่า แผ่นดิน / รายได้ → ประเภทงบที่ยืนยันแล้ว · ชื่อที่มีอยู่แล้ว (รวมกลุ่มที่ยังไม่ทราบ) ใช้ของเดิม
  const alias = /แผ่นดิน/.test(name) ? 'land' : /รายได้/.test(name) ? 'income' : null;
  const code = alias ?? `t:${name}`;
  const hit = await one<{ id: number }>('SELECT id FROM fund_sources WHERE code = ? OR name = ? ORDER BY code = ? DESC LIMIT 1', code, name, code);
  if (hit) return hit.id;
  return Number(await insert('INSERT INTO fund_sources (code, name, confirmed) VALUES (?, ?, 0)', code, name));
}

// ---------- บันทึกรายการที่ตรวจผ่านแล้ว ----------
export type Created = { acquisitionId: number; name: string; ids: number[]; codes: string[]; total: number };
// projectId = ใส่ทุกรายการเข้าโครงการนี้ (หน้าเพิ่มทั้งโครงการ)
export async function insertPlans(plans: PlannedLine[], source: { sheet: string; byRow: boolean; projectId?: number | null }, actor: string): Promise<Created[]> {
  return tx(async () => {
    const out: Created[] = [];
    const seq = new Map<string, number>();
    for (const p of plans) {
      const acq = Number(
        await insert(
          `INSERT INTO acquisitions (project_id, fiscal_year, year_source, method, contract_no, received_date, total_satang, fund_source_id, source_sheet, source_row)
           VALUES (?, ?, 'entered', ?, ?, ?, ?, ?, ?, ?)`,
          source.projectId ?? null, p.fiscalYear, p.method, p.contractNo, p.receivedDate, p.total, await fundId(p.fund), source.sheet, p.row ?? 0,
        ),
      );
      // ฟอร์ม: ใช้เลขรายการจัดซื้อเป็น "แถว" ให้หาชิ้นพี่น้องเจอ · Excel: ใช้แถวในไฟล์
      const srcRow = source.byRow && p.row ? p.row : acq;
      if (!source.byRow) await run('UPDATE acquisitions SET source_row = ? WHERE id = ?', acq, acq);
      const group =
        p.kind === 'single'
          ? null
          : Number(await insert('INSERT INTO asset_groups (kind, name, total_satang, source_sheet, source_row) VALUES (?, ?, ?, ?, ?)', p.kind, p.name, p.total, source.sheet, srcRow));
      const key = `${p.categoryCode}-${p.fiscalYear}`;
      if (!seq.has(key)) seq.set(key, await lastSeq(p.categoryCode, p.fiscalYear));
      const ids: number[] = [];
      const codes: string[] = [];
      for (const piece of p.pieces) {
        const n = seq.get(key)! + 1;
        seq.set(key, n);
        const code = newAssetCode(p.categoryCode, p.fiscalYear, n);
        const id = Number(
          await insert(
            `INSERT INTO assets (asset_code, name, category_id, org_unit_id, location_id, location_raw, custodian, status, cost_satang, cost_source,
               acquisition_id, group_id, piece_no, piece_count, unit_word, source_sheet, source_row)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            code, piece.name, p.categoryId, p.orgId, p.locationId, p.locationRaw, p.custodian, piece.cost,
            p.kind === 'single' ? 'row' : p.kind, acq, group, piece.pieceNo, p.pieces.length, p.unitWord, source.sheet, srcRow,
          ),
        );
        if (piece.legacy) await run('INSERT INTO asset_legacy_codes (asset_id, code, format, exact) VALUES (?, ?, ?, ?)', id, piece.legacy, codeFormat(piece.legacy), piece.legacyExact ? 1 : 0);
        // ชุด: ของในชุดเป็นรายละเอียดของชิ้นนี้ (ไม่แตกเป็นชิ้นใหม่)
        if (p.kitItems.length) await run("INSERT INTO asset_notes (asset_id, text, kind) VALUES (?, ?, 'kit')", id, `ของในชุด: ${p.kitItems.join('; ')}`);
        ids.push(id);
        codes.push(code);
      }
      for (const id of ids)
        await audit(actor, 'เพิ่มครุภัณฑ์', id, { source: source.sheet, row: p.row ?? null, acquisition: acq, pieces: ids.length, codes: `${codes[0]}${codes.length > 1 ? ` ถึง ${codes[codes.length - 1]}` : ''}` });
      out.push({ acquisitionId: acq, name: p.name, ids, codes, total: p.total });
    }
    return out;
  });
}

// ---------- แก้ไข (ต้องมีเหตุผล · เก็บค่าเดิม → ค่าใหม่) ----------
export type AssetEdit = {
  name: string;
  categoryId: number;
  unitWord: string | null;
  legacyCode: string | null;
  applyAll: boolean; // ใช้ชื่อ/หมวด/หน่วยนับกับทุกชิ้นในรายการจัดซื้อเดียวกัน
  fiscalYear: number | null;
  fund: string | null;
  method: string | null;
  contractNo: string | null;
  receivedDate: string | null;
};
export function editableAsset(id: number) {
  return one<{
    id: number; asset_code: string; name: string; status: string; category_id: number; unit_word: string | null; cost_satang: number;
    acquisition_id: number; fiscal_year: number | null; year_source: string; fund: string | null; method: string | null; contract_no: string | null; received_date: string | null;
    legacy: string | null; legacy_count: number; siblings: number; acq_total: number; org_code: string;
  }>(
    `SELECT a.id, a.asset_code, a.name, a.status, a.category_id, a.unit_word, a.cost_satang, a.acquisition_id,
       q.fiscal_year, q.year_source, f.name AS fund, q.method, q.contract_no, q.received_date,
       (SELECT code FROM asset_legacy_codes x WHERE x.asset_id = a.id ORDER BY id LIMIT 1) AS legacy,
       (SELECT COUNT(*) FROM asset_legacy_codes x WHERE x.asset_id = a.id) AS legacy_count,
       (SELECT COUNT(*) FROM assets s WHERE s.acquisition_id = a.acquisition_id AND s.status <> 'cancelled') AS siblings,
       (SELECT COALESCE(SUM(s.cost_satang), 0) FROM assets s WHERE s.acquisition_id = a.acquisition_id AND s.status <> 'cancelled') AS acq_total,
       o.code AS org_code
     FROM assets a JOIN acquisitions q ON q.id = a.acquisition_id LEFT JOIN fund_sources f ON f.id = q.fund_source_id
     JOIN org_units o ON o.id = a.org_unit_id WHERE a.id = ?`,
    id,
  );
}
export async function applyEdit(id: number, e: AssetEdit, reason: string, actor: string): Promise<number> {
  const before = await editableAsset(id);
  if (!before) throw new Error('ไม่พบครุภัณฑ์');
  if (before.status === 'cancelled') throw new Error('รายการนี้ถูกยกเลิกแล้ว คืนสถานะก่อนจึงแก้ได้');
  if (e.legacyCode && e.legacyCode !== before.legacy && await one('SELECT 1 FROM asset_legacy_codes WHERE code = ? AND exact = 1 AND asset_id <> ?', e.legacyCode, id))
    throw new Error(`หมายเลข ${e.legacyCode} มีครุภัณฑ์ชิ้นอื่นใช้อยู่แล้ว`);
  const cat = (cid: number) => one<{ code: string; short: string }>('SELECT code, short FROM categories WHERE id = ?', cid);
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  const diff = (label: string, from: unknown, to: unknown) => {
    if ((from ?? '') !== (to ?? '')) changes[label] = { from: from ?? null, to: to ?? null };
  };
  diff('ชื่อรายการ', before.name, e.name);
  diff('หมวด', (await cat(before.category_id))?.short, (await cat(e.categoryId))?.short);
  diff('หน่วยนับ', before.unit_word, e.unitWord);
  diff('หมายเลขเดิม', before.legacy, e.legacyCode);
  diff('ปีงบที่ได้มา', before.fiscal_year, e.fiscalYear);
  diff('ประเภทงบ', before.fund, e.fund);
  diff('วิธีได้มา', before.method, e.method);
  diff('เลขที่สัญญา/หนังสือ', before.contract_no, e.contractNo);
  diff('วันที่ตรวจรับ', before.received_date, e.receivedDate);
  if (Object.keys(changes).length === 0) return 0;
  const itemChanged = ['ชื่อรายการ', 'หมวด', 'หน่วยนับ'].some(k => k in changes);
  const targets =
    e.applyAll && itemChanged
      ? (await all<{ id: number }>("SELECT id FROM assets WHERE acquisition_id = ? AND status <> 'cancelled'", before.acquisition_id)).map(r => r.id)
      : [id];
  await tx(async () => {
    if (itemChanged)
      for (const t of targets) await run('UPDATE assets SET name = ?, category_id = ?, unit_word = ? WHERE id = ?', e.name, e.categoryId, e.unitWord, t);
    if ('หมายเลขเดิม' in changes) {
      if (!e.legacyCode) await run('DELETE FROM asset_legacy_codes WHERE id = (SELECT id FROM asset_legacy_codes WHERE asset_id = ? ORDER BY id LIMIT 1)', id);
      else if (before.legacy)
        await run('UPDATE asset_legacy_codes SET code = ?, format = ?, exact = 1 WHERE id = (SELECT id FROM asset_legacy_codes WHERE asset_id = ? ORDER BY id LIMIT 1)', e.legacyCode, codeFormat(e.legacyCode), id);
      else await run('INSERT INTO asset_legacy_codes (asset_id, code, format, exact) VALUES (?, ?, ?, 1)', id, e.legacyCode, codeFormat(e.legacyCode));
    }
    const acqChanged = ['ปีงบที่ได้มา', 'ประเภทงบ', 'วิธีได้มา', 'เลขที่สัญญา/หนังสือ', 'วันที่ตรวจรับ'].some(k => k in changes);
    if (acqChanged)
      await run(
        `UPDATE acquisitions SET fiscal_year = ?, year_source = CASE WHEN ? THEN 'entered' ELSE year_source END,
           fund_source_id = ?, method = ?, contract_no = ?, received_date = ? WHERE id = ?`,
        e.fiscalYear, 'ปีงบที่ได้มา' in changes ? 1 : 0, e.fund ? await fundId(e.fund) : null, e.method, e.contractNo, e.receivedDate, before.acquisition_id,
      );
    // ประวัติลงทุกชิ้นที่ได้รับผล (ข้อมูลการได้มาใช้ร่วมกันทั้งรายการจัดซื้อ)
    const affected = acqChanged
      ? (await all<{ id: number }>("SELECT id FROM assets WHERE acquisition_id = ? AND status <> 'cancelled'", before.acquisition_id)).map(r => r.id)
      : targets;
    for (const t of new Set([...affected, ...targets])) await audit(actor, 'แก้ไขข้อมูล', t, { changes, reason, from: before.asset_code });
  });
  return Object.keys(changes).length;
}

// ---------- ราคา: แก้ที่ราคารวมของรายการจัดซื้อ แล้วแบ่งใหม่ทุกชิ้นเท่ากัน ----------
export async function repriceAcquisition(assetId: number, newTotal: number, reason: string, actor: string) {
  const a = await editableAsset(assetId);
  if (!a) throw new Error('ไม่พบครุภัณฑ์');
  const pieces = await all<{ id: number; cost_satang: number }>(
    "SELECT id, cost_satang FROM assets WHERE acquisition_id = ? AND status <> 'cancelled' ORDER BY piece_no, id",
    a.acquisition_id,
  );
  if (pieces.length === 0) throw new Error('ไม่มีชิ้นที่ใช้งานในรายการจัดซื้อนี้');
  if (newTotal === a.acq_total) throw new Error('ราคารวมเท่าเดิม');
  const shares = splitEvenly(newTotal, pieces.length);
  await tx(async () => {
    await run('UPDATE acquisitions SET total_satang = ? WHERE id = ?', newTotal, a.acquisition_id);
    for (const [i, p] of pieces.entries()) {
      await run('UPDATE assets SET cost_satang = ? WHERE id = ?', shares[i], p.id);
      await audit(actor, 'แก้ราคา', p.id, { reason, acquisitionTotal: { from: a.acq_total, to: newTotal }, cost: { from: p.cost_satang, to: shares[i] }, pieces: pieces.length });
    }
  });
  return { pieces: pieces.length, shares };
}

// ---------- ยกเลิก (บันทึกผิด) / คืนสถานะ · ไม่ลบจริง ----------
export async function cancelAssets(assetId: number, whole: boolean, reason: string, actor: string): Promise<number> {
  const a = await editableAsset(assetId);
  if (!a) throw new Error('ไม่พบครุภัณฑ์');
  const ids = whole
    ? (await all<{ id: number }>("SELECT id FROM assets WHERE acquisition_id = ? AND status <> 'cancelled'", a.acquisition_id)).map(r => r.id)
    : [assetId];
  for (const id of ids) {
    const s = (await one<{ status: string; asset_code: string }>('SELECT status, asset_code FROM assets WHERE id = ?', id))!;
    if (s.status === 'cancelled') throw new Error(`${s.asset_code} ถูกยกเลิกอยู่แล้ว`);
    if (await one("SELECT 1 FROM movements WHERE asset_id = ? AND status = 'requested'", id)) throw new Error(`${s.asset_code} มีคำขอโอน/ย้ายค้างอยู่ จัดการคำขอก่อน`);
    if (await one("SELECT 1 FROM disposal_cases WHERE asset_id = ? AND stage NOT IN ('disposed', 'cancelled')", id)) throw new Error(`${s.asset_code} มีเรื่องจำหน่ายค้างอยู่`);
    if (['disposed', 'converted'].includes(s.status)) throw new Error(`${s.asset_code} จำหน่าย/แปรสภาพแล้ว ยกเลิกไม่ได้`);
  }
  await tx(async () => {
    for (const id of ids) {
      const prev = (await one<{ status: string }>('SELECT status FROM assets WHERE id = ?', id))!.status;
      await run("UPDATE assets SET status = 'cancelled' WHERE id = ?", id);
      await audit(actor, 'ยกเลิกรายการ (บันทึกผิด)', id, { reason, from: prev, pieces: ids.length });
    }
  });
  return ids.length;
}
export async function restoreAsset(assetId: number, reason: string, actor: string) {
  const s = await one<{ status: string }>('SELECT status FROM assets WHERE id = ?', assetId);
  if (!s) throw new Error('ไม่พบครุภัณฑ์');
  if (s.status !== 'cancelled') throw new Error('รายการนี้ไม่ได้ถูกยกเลิก');
  // คืนเป็นสถานะก่อนถูกยกเลิก (ดูจากประวัติ) · หาไม่เจอ = ใช้งาน
  const last = await one<{ detail: string }>("SELECT detail FROM audit_log WHERE entity = 'asset' AND entity_id = ? AND action = 'ยกเลิกรายการ (บันทึกผิด)' ORDER BY id DESC LIMIT 1", assetId);
  const prev = (last ? JSON.parse(last.detail)?.from : null) ?? 'active';
  const to = ['active', 'damaged', 'missing', 'pending_disposal'].includes(prev) ? prev : 'active';
  await tx(async () => {
    await run('UPDATE assets SET status = ? WHERE id = ?', to, assetId);
    await audit(actor, 'คืนสถานะรายการที่ยกเลิก', assetId, { reason, to });
  });
}
