// เขียนชิ้นครุภัณฑ์ที่อ่านจากไฟล์ของงานพัสดุ (etl/parse.ts) ลงฐานข้อมูล
// ใช้ร่วมกัน 2 ที่: สร้างเดโมใหม่ทั้งหมด (etl/run.ts) และนำเข้าแถวใหม่จากหน้าเว็บ (lib/staff-import.ts)
// หน่วยงาน/หมวด/ประเภทงบ/สถานที่ ค้นจากฐานข้อมูลก่อน ไม่มีจึงสร้าง · เลขรหัสใหม่ต่อจากเลขล่าสุดที่มีอยู่
import { insert, one, run } from '../lib/db';
import { cleanPlace, newAssetCode, noteFacts, parseLocation, unknownFundName } from './rules';
import { branchNote, classifyNote, isNoteWorthy, normalizeNote } from './note-types';
import { placeOf } from './places';
import type { Acq, Group, Issue, Piece } from './parse';

export type WriteOptions = {
  now: string;
  logBy: string; // ผู้บันทึกในบันทึกการดำเนินการที่มาจากโน้ตในไฟล์
  audit?: { actor: string; action: string; source: string }; // หน้าเว็บ: ประวัติรายชิ้น
  existingGroupIds?: Map<Group, number>; // หน้าเว็บ: ของใหม่ใต้โครงการ/ชุดเดิม → ผูกเข้ากลุ่มเดิมในระบบ ไม่สร้างซ้ำ
  freshBuild?: boolean; // สร้างเดโมทั้งไฟล์: ห้องชื่อเดียวกันคนละชั้นยังไม่รวม (ดู findRoom)
};
export type Written = { acquisitionId: number; name: string; ids: number[]; codes: string[]; total: number };

// เรียกใน tx() ของผู้เรียก (สร้างเดโม / หน้านำเข้า) ทุกคำสั่งจึงอยู่ใน transaction เดียวกัน
export async function writePieces(pieces: Piece[], groups: Group[], issues: Issue[], o: WriteOptions) {
  const idOf = async (table: 'org_units' | 'categories', code: string) => {
    const r = await one<{ id: number }>(`SELECT id FROM ${table} WHERE code = ?`, code);
    if (!r) throw new Error(`ไม่พบรหัส ${code} ในตาราง ${table}`);
    return r.id;
  };
  const orgCache = new Map<string, number>();
  const orgId = async (code: string) => orgCache.get(code) ?? orgCache.set(code, await idOf('org_units', code)).get(code)!;
  const catCache = new Map<string, number>();
  const catId = async (code: string) => catCache.get(code) ?? catCache.set(code, await idOf('categories', code)).get(code)!;
  // ประเภทงบ: KSU1 = แผ่นดิน, KSU2 = รายได้ (มีในตารางแล้ว) · กลุ่มอื่นสร้างเมื่อเจอ และติดป้ายว่ายังไม่ทราบ
  const fundCache = new Map<string, number>();
  const fundOf = async (key: string) => {
    if (!fundCache.has(key)) {
      const hit = await one<{ id: number }>('SELECT id FROM fund_sources WHERE code = ?', key);
      fundCache.set(key, hit ? hit.id : await insert('INSERT INTO fund_sources (code, name, confirmed) VALUES (?, ?, 0)', key, unknownFundName(key)));
    }
    return fundCache.get(key)!;
  };
  // สถานที่: ข้อความเดิม → อาคาร + ห้อง (เก็บคู่ข้อความ→ห้อง ไว้ใน location_aliases) · ไม่มีชั้นแล้ว ดู etl/places.ts
  // รู้ห้องแต่ไม่รู้อาคาร (เช่น "ห้องปฏิบัติการAI 2") → เก็บไว้ใต้ "ไม่ระบุอาคาร" ให้เจ้าหน้าที่ย้ายไปอาคารที่ถูกทีหลัง
  // บอกแค่อาคาร/ชั้น ไม่บอกห้อง → อยู่ระดับอาคาร (หน้าอาคารแสดงเป็น "ไม่ระบุห้อง")
  async function locationOf(raw: string): Promise<number | null> {
    const key = cleanPlace(raw);
    if (!key) return null;
    const hit = await one<{ location_id: number | null }>('SELECT location_id FROM location_aliases WHERE raw = ?', key);
    if (hit) {
      await run('UPDATE location_aliases SET rows = rows + 1 WHERE raw = ?', key);
      return hit.location_id;
    }
    const p = parseLocation(key);
    const id = await placeOf(p, true, !o.freshBuild);
    await run('INSERT INTO location_aliases (raw, location_id, confidence, rows) VALUES (?, ?, ?, 1)', key, id, p.confidence);
    return id;
  }
  // เลขรหัสใหม่ ENG-หมวด-ปี-ลำดับ ต่อจากเลขล่าสุดของหมวด-ปีนั้น
  const seqByKey = new Map<string, number>();
  const nextSeq = async (category: string, year: number | null) => {
    const key = `${category}-${year ?? '0000'}`;
    if (!seqByKey.has(key)) {
      const prefix = newAssetCode(category, year, 1).replace(/\d+$/, '');
      const r = await one<{ m: number | null }>('SELECT MAX(CAST(substr(asset_code, ?::int) AS INTEGER)) AS m FROM assets WHERE asset_code ILIKE ?', prefix.length + 1, prefix + '%');
      seqByKey.set(key, r?.m ?? 0);
    }
    seqByKey.set(key, seqByKey.get(key)! + 1);
    return seqByKey.get(key)!;
  };

  const acqId = new Map<Acq, number>();
  const acqIns = (...v: unknown[]) =>
    insert("INSERT INTO acquisitions (project_id, fiscal_year, year_source, method, total_satang, fund_source_id, source_sheet, source_row) VALUES (?, ?, ?, 'ไม่ระบุในไฟล์', ?, ?, ?, ?)", ...v);
  // โครงการ: หัวโครงการชื่อเดียวกัน (ไม่นับช่องว่าง) คนละชีต = โครงการเดียว (ไฟล์แยกชีตตามหมวด ของจากโครงการเดียวกันเลยกระจายหลายชีต)
  // ชื่อสั้นๆ ทั่วไป (เช่น "รายการ") ไม่รวมข้ามชีต · มีโครงการชื่อนี้ในระบบแล้ว (นำเข้าจากหน้าเว็บ) → ใช้โครงการเดิม
  const projectKey = (g: Group) => {
    const k = g.name.replace(/\s+/g, '');
    return k.length >= 20 ? k : `${g.sheet}:${g.row}:${k}`;
  };
  const projectIds = new Map<string, number>();
  const projectSheets = new Map<number, Set<string>>();
  const projectOf = async (g: Group | null): Promise<number | null> => {
    if (!g) return null;
    const key = projectKey(g);
    if (!projectIds.has(key)) {
      const hit = await one<{ id: number }>("SELECT id FROM projects WHERE replace(name, ' ', '') = ? ORDER BY id LIMIT 1", g.name.replace(/\s+/g, ''));
      projectIds.set(key, hit ? hit.id : await insert("INSERT INTO projects (name, source, created_at) VALUES (?, 'excel', ?)", g.name, o.now));
    }
    const id = projectIds.get(key)!;
    (projectSheets.get(id) ?? projectSheets.set(id, new Set()).get(id)!).add(g.sheet);
    return id;
  };
  const groupId = new Map<Group, number>();
  for (const g of groups)
    groupId.set(g, await insert('INSERT INTO asset_groups (kind, name, total_satang, source_sheet, source_row) VALUES (?, ?, ?, ?, ?)', g.kind, g.name, g.total, g.sheet, g.row));
  const assetIns = (...v: unknown[]) =>
    insert(`INSERT INTO assets (asset_code, name, category_id, org_unit_id, shared_with, location_id, location_raw, custodian, status,
    cost_satang, cost_source, acquisition_id, group_id, piece_no, piece_count, unit_word, source_sheet, source_row)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, ...v);
  const legacyIns = (...v: unknown[]) => run('INSERT INTO asset_legacy_codes (asset_id, code, format, exact) VALUES (?, ?, ?, ?)', ...v);
  const noteIns = (...v: unknown[]) => run('INSERT INTO asset_notes (asset_id, text, kind) VALUES (?, ?, ?)', ...v);
  const logIns = (...v: unknown[]) =>
    run("INSERT INTO asset_logs (asset_id, text, types, years, people, source, source_ref, status, created_by, created_at) VALUES (?, ?, ?, ?, ?, 'excel', ?, ?, ?, ?)", ...v);
  const moveIns = (...v: unknown[]) =>
    run("INSERT INTO movements (asset_id, kind, doc_ref, note, status, requested_by, created_at) VALUES (?, 'history', ?, ?, 'done', 'นำเข้าจากหมายเหตุในไฟล์', ?)", ...v);
  const caseIns = (...v: unknown[]) => insert('INSERT INTO disposal_cases (asset_id, stage, method, reported_year, reason, doc_ref, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', ...v);
  const eventIns = (...v: unknown[]) => run('INSERT INTO disposal_events (case_id, stage, actor, note, at) VALUES (?, ?, ?, ?, ?)', ...v);
  const issueIns = (...v: unknown[]) => run('INSERT INTO data_issues (sheet, row, kind, message, asset_id) VALUES (?, ?, ?, ?, ?)', ...v);
  const auditIns = (...v: unknown[]) => run("INSERT INTO audit_log (at, actor, action, entity, entity_id, detail) VALUES (?, ?, ?, 'asset', ?, ?)", ...v);

  let logCount = 0;
  // โน้ต 1 ข้อความ → บันทึกการดำเนินการ 1 รายการของชิ้นนี้ (จัดประเภท ปี คนที่พูดถึง)
  async function addLog(assetId: number, text: string, ref: string, seen: Set<string>) {
    const t = normalizeNote(text);
    if (!isNoteWorthy(t) || seen.has(t)) return;
    seen.add(t);
    const c = classifyNote(t);
    await logIns(assetId, t, c.types.join(','), c.years.join(',') || null, c.people.join(', ') || null, ref, c.types.includes('todo') ? 'open' : 'none', o.logBy, o.now);
    logCount++;
  }
  const assetIdOf = new Map<Piece, number>();
  const written = new Map<number, Written>();
  let custodians = 0,
    docRefs = 0,
    histories = 0;
  for (const p of pieces) {
    const year = p.year?.year ?? null;
    const code = newAssetCode(p.category, year, await nextSeq(p.category, year));
    if (!acqId.has(p.acq)) {
      const ay = p.acq.year ?? p.year;
      acqId.set(p.acq, await acqIns(await projectOf(p.project), ay?.year ?? null, ay ? (ay.confirmed ? 'code_confirmed' : 'code') : 'unknown', p.acq.total, await fundOf(p.acq.fund ?? p.fund ?? '?'), p.acq.sheet, p.acq.row));
    }
    const facts = noteFacts(p.notes);
    if (facts.custodian) custodians++;
    const id = await assetIns(
        code,
        p.name,
        await catId(p.category),
        await orgId(p.branch ?? 'UNK'),
        p.shared.length ? p.shared.join(',') : null,
        await locationOf(p.locationRaw),
        p.locationRaw || null,
        facts.custodian,
        p.status,
        p.cost,
        p.costSource,
        acqId.get(p.acq)!,
        p.group ? (groupId.get(p.group) ?? o.existingGroupIds?.get(p.group) ?? null) : null,
        p.pieceNo,
        p.pieceCount,
        p.unitWord,
        p.sheet,
        p.row,
    );
    assetIdOf.set(p, id);
    const w = written.get(acqId.get(p.acq)!) ?? { acquisitionId: acqId.get(p.acq)!, name: p.name, ids: [], codes: [], total: 0 };
    w.ids.push(id);
    w.codes.push(code);
    w.total += p.cost;
    written.set(w.acquisitionId, w);
    for (const l of p.legacy) if (l.code) await legacyIns(id, l.code, l.format, l.exact ? 1 : 0);
    for (const n of p.notes) await noteIns(id, n, 'source');
    const seenLogs = new Set<string>();
    for (const n of p.notes) {
      // โน้ตจากชีตชำรุดที่ตรงกับชิ้นในทะเบียนมี [ชื่อชีต] นำหน้า
      const m = n.match(/^\[([^\]]+)\] ([\s\S]*)$/);
      await addLog(id, m ? m[2] : n, m ? `ชีต ${m[1]}` : `ชีต ${p.sheet} แถว ${p.row}`, seenLogs);
    }
    const bn = branchNote(p.branchRaw ?? '');
    if (bn) await addLog(id, bn, `ชีต ${p.sheet} แถว ${p.row} (ช่องสาขา)`, seenLogs);
    for (const r of facts.docRefs) {
      await noteIns(id, r, 'doc_ref');
      docRefs++;
    }
    if (facts.movement) {
      await moveIns(id, facts.docRefs[0] ?? null, facts.movement, o.now);
      histories++;
    }
    if (p.disposal) {
      const c = await caseIns(id, p.disposal.stage, p.disposal.method, p.disposal.year, p.disposal.reason || null, facts.docRefs[0] ?? null, o.now);
      await eventIns(c, 'reported', 'นำเข้าจากไฟล์', `จากชีต ${p.sheet}${p.disposal.year ? ` ปีงบ ${p.disposal.year}` : ''}`, o.now);
      if (p.disposal.stage !== 'reported') await eventIns(c, p.disposal.stage, 'นำเข้าจากไฟล์', p.disposal.reason, o.now);
    }
    if (o.audit) await auditIns(o.now, o.audit.actor, o.audit.action, id, JSON.stringify({ source: o.audit.source, sheet: p.sheet, row: p.row, code }));
  }
  for (const i of issues) await issueIns(i.sheet, i.row, i.kind, i.message, i.piece ? (assetIdOf.get(i.piece) ?? null) : null);
  // ค่าของทั้งโครงการ: ทุกรายการปีงบ/ประเภทงบเดียวกัน → ใช้ค่านั้น · ไม่เหมือนกัน → ว่าง (ให้เจ้าหน้าที่ดู)
  for (const [id, sheets] of projectSheets) {
    const old = (await one<{ sheets: string | null }>('SELECT sheets FROM projects WHERE id = ?', id))!;
    const all = new Set([...(old.sheets ? old.sheets.split(',') : []), ...sheets]);
    await run(
      `UPDATE projects SET sheets = ?,
         fiscal_year = (SELECT CASE WHEN COUNT(DISTINCT COALESCE(fiscal_year, -1)) = 1 THEN MAX(fiscal_year) END FROM acquisitions WHERE project_id = ?),
         fund_source_id = (SELECT CASE WHEN COUNT(DISTINCT COALESCE(fund_source_id, -1)) = 1 THEN MAX(fund_source_id) END FROM acquisitions WHERE project_id = ?)
       WHERE id = ?`,
      [...all].join(','), id, id, id,
    );
  }
  return { written: [...written.values()], assetIdOf, logCount, custodians, docRefs, histories };
}
