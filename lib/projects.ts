// โครงการ (อาจารย์เรียก "กลุ่ม"): เงินก้อนเดียว ได้ของหลายรายการ คนละหมวดได้ · โครงการ › รายการจัดซื้อ › ชิ้น
// ปีงบ ประเภทงบ วิธีได้มา เลขสัญญา เป็นค่าของทั้งโครงการ แก้ที่โครงการแล้วทุกรายการเปลี่ยนตาม
// (ยังรอเจ้าหน้าที่พัสดุยืนยันว่ารายการในโครงการเดียวกันปีงบ/ประเภทงบต่างกันได้ไหม ถ้าได้ ค่อยให้รายการแก้ทับได้)
import { all, insert, one, run, tx } from './db';
import { checkBatch, MAX_QUANTITY, parseMoney, type LineInput, type Problem } from './entry-rules';
import { entryContext, fundId, insertPlans } from './asset-entry';
import { scopeSql, type Session } from './session';

const now = () => new Date().toISOString();
async function audit(actor: string, action: string, id: number, detail: unknown) {
  await run("INSERT INTO audit_log (at, actor, action, entity, entity_id, detail) VALUES (?, ?, ?, 'project', ?, ?)", now(), actor, action, id, JSON.stringify(detail));
}

export type ProjectRow = {
  id: number; name: string; fiscal_year: number | null; fund: string | null; method: string | null; contract_no: string | null;
  budget_satang: number | null; note: string | null; source: string; sheets: string | null; lines: number; pieces: number; total: number; cats: string | null;
};
const PROJECT_SELECT = (scope: string) => `
  SELECT p.id, p.name, p.fiscal_year, f.name AS fund, p.method, p.contract_no, p.budget_satang, p.note, p.source, p.sheets,
    COUNT(DISTINCT q.id) AS lines, COUNT(a.id) AS pieces, COALESCE(SUM(a.cost_satang), 0) AS total,
    string_agg(DISTINCT c.short::text, ',') AS cats
  FROM projects p LEFT JOIN fund_sources f ON f.id = p.fund_source_id
  LEFT JOIN acquisitions q ON q.project_id = p.id
  LEFT JOIN assets a ON a.acquisition_id = q.id AND ${scope}
  LEFT JOIN categories c ON c.id = a.category_id`;

export function listProjects(s: Session, f: { q?: string; year?: string }) {
  const scope = scopeSql(s);
  const where: string[] = [];
  const params: any[] = [...scope.params];
  if (f.q?.trim()) {
    where.push('p.name ILIKE ?');
    params.push(`%${f.q.trim()}%`);
  }
  if (f.year) {
    where.push('p.fiscal_year = ?');
    params.push(Number(f.year));
  }
  return all<ProjectRow>(
    `${PROJECT_SELECT(scope.sql)} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     GROUP BY p.id, f.name HAVING COUNT(a.id) > 0 OR p.source = 'web' ORDER BY p.fiscal_year IS NULL, p.fiscal_year DESC, total DESC`,
    ...params,
  );
}

export async function projectDetail(s: Session, id: number) {
  const scope = scopeSql(s);
  const p = await one<ProjectRow & { fund_source_id: number | null }>(`${PROJECT_SELECT(scope.sql).replace('SELECT p.id,', 'SELECT p.id, p.fund_source_id,')} WHERE p.id = ? GROUP BY p.id, f.name`, ...scope.params, id);
  if (!p) return null;
  // รายการจัดซื้อในโครงการ (1 แถว = ของ 1 ชนิด) · สถานที่: ที่ที่ชิ้นในรายการนั้นอยู่มากสุด
  const lines = await all<{ acq: number; name: string; cat: string; cat_code: string; unit: string | null; n: number; total: number; org: string; place: string | null; first_id: number }>(
    `SELECT q.id AS acq, MIN(a.name) AS name, c.short AS cat, c.code AS cat_code, MIN(a.unit_word) AS unit, COUNT(*) AS n, SUM(a.cost_satang) AS total,
       string_agg(DISTINCT o.abbr::text, ',') AS org, MIN(a.id) AS first_id,
       (SELECT l.path FROM assets x JOIN locations l ON l.id = x.location_id WHERE x.acquisition_id = q.id GROUP BY l.id ORDER BY COUNT(*) DESC LIMIT 1) AS place
     FROM acquisitions q JOIN assets a ON a.acquisition_id = q.id JOIN categories c ON c.id = a.category_id JOIN org_units o ON o.id = a.org_unit_id
     WHERE q.project_id = ? AND ${scope.sql} GROUP BY q.id, c.id ORDER BY c.code, MIN(a.source_sheet), MIN(a.source_row)`,
    id,
    ...scope.params,
  );
  const history = await all<{ at: string; actor: string; action: string; detail: string }>("SELECT at, actor, action, detail FROM audit_log WHERE entity = 'project' AND entity_id = ? ORDER BY id DESC", id);
  return { p, lines, history };
}

// แก้ค่าของทั้งโครงการ → ทุกรายการในโครงการเปลี่ยนตาม (ต้องมีเหตุผล เก็บค่าเดิม → ค่าใหม่)
export async function updateProject(actor: string, id: number, input: { name: string; fiscalYear: string; fund: string; method: string; contractNo: string; budget: string; reason: string }) {
  const p = await one<{ id: number; name: string; fiscal_year: number | null; fund_source_id: number | null; method: string | null; contract_no: string | null; budget_satang: number | null }>(
    'SELECT * FROM projects WHERE id = ?',
    id,
  );
  if (!p) throw new Error('ไม่พบโครงการ');
  const name = input.name.replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!name) throw new Error('กรอกชื่อโครงการ');
  const fy = input.fiscalYear.trim() ? Number(input.fiscalYear) : null;
  if (fy !== null && (!Number.isInteger(fy) || fy < 2500 || fy > 2600)) throw new Error('ปีงบต้องเป็นปี พ.ศ. 4 หลัก เช่น 2568');
  let budget: number | null = null;
  if (input.budget.trim()) {
    const m = parseMoney(input.budget);
    if (m.error) throw new Error(`งบตามสัญญา: ${m.error}`);
    budget = m.satang;
  }
  const reason = input.reason.trim();
  if (reason.length < 5) throw new Error('พิมพ์เหตุผลอย่างน้อย 5 ตัวอักษร');
  const fund = input.fund.trim() ? await fundId(input.fund.trim()) : null;
  const method = input.method.trim().slice(0, 60) || null;
  const contract = input.contractNo.trim().slice(0, 80) || null;
  const changes: Record<string, [unknown, unknown]> = {};
  if (p.name !== name) changes.ชื่อ = [p.name, name];
  if (p.fiscal_year !== fy) changes.ปีงบ = [p.fiscal_year, fy];
  const fundName = async (fid: number | null) => (fid ? ((await one<{ name: string }>('SELECT name FROM fund_sources WHERE id = ?', fid))?.name ?? null) : null);
  if (p.fund_source_id !== fund) changes.ประเภทงบ = [await fundName(p.fund_source_id), await fundName(fund)];
  if ((p.method ?? null) !== method) changes.วิธีได้มา = [p.method, method];
  if ((p.contract_no ?? null) !== contract) changes.เลขสัญญา = [p.contract_no, contract];
  const bahtText = (st: number | null) => (st === null ? null : (st / 100).toLocaleString('en-US', { minimumFractionDigits: 2 }));
  if ((p.budget_satang ?? null) !== budget) changes.งบตามสัญญา = [bahtText(p.budget_satang), bahtText(budget)];
  if (!Object.keys(changes).length) throw new Error('ยังไม่ได้แก้อะไร');
  return tx(async () => {
    await run('UPDATE projects SET name = ?, fiscal_year = ?, fund_source_id = ?, method = ?, contract_no = ?, budget_satang = ? WHERE id = ?', name, fy, fund, method, contract, budget, id);
    // ค่าที่แก้ใช้กับทุกรายการในโครงการ (ไม่แตะช่องที่ไม่ได้แก้)
    if ('ปีงบ' in changes) await run("UPDATE acquisitions SET fiscal_year = ?, year_source = 'entered' WHERE project_id = ?", fy, id);
    if ('ประเภทงบ' in changes) await run('UPDATE acquisitions SET fund_source_id = ? WHERE project_id = ?', fund, id);
    if ('วิธีได้มา' in changes) await run('UPDATE acquisitions SET method = ? WHERE project_id = ?', method, id);
    if ('เลขสัญญา' in changes) await run('UPDATE acquisitions SET contract_no = ? WHERE project_id = ?', contract, id);
    const lines = (await one<{ n: number }>('SELECT COUNT(*) n FROM acquisitions WHERE project_id = ?', id))!.n;
    await audit(actor, 'แก้ข้อมูลโครงการ', id, { changes, reason, lines });
    return lines;
  });
}

// ---------- หน้าเพิ่มครุภัณฑ์หน้าเดียว (18 พ.ย. 2569 ตามตัวอย่าง 15) ----------
// ไม่อยู่ในโครงการ / โครงการที่มีอยู่ / สร้างโครงการใหม่ + หลายรายการ (การ์ด) คนละหมวดได้ · แทนหน้าเพิ่มโครงการแบบตารางเดิม
// รายการในโครงการใช้ปีงบ ประเภทงบ วิธีได้มา เลขสัญญา ของโครงการ · วันที่ตรวจรับเป็นของการเพิ่มครั้งนี้
export type EntryLine = {
  name: string; category: string; quantity: string; unitWord: string; unitPrice: string;
  branch: string; locationId: number | null; custodian: string; legacyCodes: string[]; kit: boolean; kitItems: string;
};
export type EntryInput = {
  mode: 'none' | 'old' | 'new';
  projectId: number | null; // mode = old
  name: string; // ชื่อโครงการ (mode = new)
  fiscalYear: string; fund: string; method: string; contractNo: string; receivedDate: string;
  budget: string; // งบโครงการ (mode = new · ไม่บังคับ)
  branch: string; locationId: number | null; // ค่าเริ่มต้นของทุกรายการ
  lines: EntryLine[];
  confirmOver: boolean; // ยอดรวมเกินงบโครงการ ต้องยืนยัน
};
export type EntryResult = {
  ok: boolean; problems: Problem[]; projectId: number | null; firstId: number | null;
  lines: number; pieces: number; total: number; over: { budget: number; total: number } | null;
  acquisitionIds: number[]; // ตามลำดับการ์ด (บันทึกสำเร็จ) · ใช้ใส่รูปของแต่ละรายการ
};

export async function saveEntries(actor: string, input: EntryInput): Promise<EntryResult> {
  const problems: Problem[] = [];
  const fail = (message: string, field = '') => problems.push({ level: 'error', field, message });
  const existing = input.mode === 'old' && input.projectId ? await one<{ id: number; name: string; fiscal_year: number | null; fund: string | null; method: string | null; contract_no: string | null; budget_satang: number | null }>(
    'SELECT p.id, p.name, p.fiscal_year, f.name AS fund, p.method, p.contract_no, p.budget_satang FROM projects p LEFT JOIN fund_sources f ON f.id = p.fund_source_id WHERE p.id = ?',
    input.projectId,
  ) : null;
  if (input.mode === 'old' && !existing) fail('เลือกโครงการ', 'project');
  const head = existing
    ? { name: existing.name, fiscalYear: String(existing.fiscal_year ?? ''), fund: existing.fund ?? '', method: existing.method ?? input.method.trim(), contractNo: existing.contract_no ?? input.contractNo.trim() }
    : { name: input.name.replace(/\s+/g, ' ').trim().slice(0, 300), fiscalYear: input.fiscalYear.trim(), fund: input.fund.trim(), method: input.method.trim(), contractNo: input.contractNo.trim() };
  if (input.mode === 'new' && !head.name) fail('กรอกชื่อโครงการ', 'projectName');
  if (existing && !head.fiscalYear) fail('โครงการนี้ยังไม่มีปีงบ (รายการในโครงการปีไม่เหมือนกัน) แก้ปีงบที่หน้าโครงการก่อน', 'fiscalYear');
  if (existing && !head.fund) fail('โครงการนี้ยังไม่มีประเภทงบ แก้ที่หน้าโครงการก่อน', 'fund');
  if (!input.lines.length) fail('ต้องมีอย่างน้อย 1 รายการ');
  if (input.lines.length > 50) fail('เพิ่มได้ครั้งละไม่เกิน 50 รายการ');
  let budget: number | null = existing?.budget_satang ?? null;
  if (input.mode === 'new' && input.budget.trim()) {
    const m = parseMoney(input.budget);
    if (m.error) fail(`งบโครงการ: ${m.error}`, 'budget');
    else budget = m.satang;
  }
  // แต่ละรายการใช้กติกาเดียวกับการเพิ่มทีละรายการ (หมวด จำนวน ราคา เลขครุภัณฑ์) · row = ลำดับการ์ด
  const inputs: LineInput[] = input.lines.map((l, i) => ({
    row: i + 1,
    fiscalYear: head.fiscalYear,
    fund: head.fund,
    method: head.method,
    contractNo: head.contractNo,
    receivedDate: input.receivedDate.trim(),
    kind: l.kit ? 'kit' : 'single',
    name: l.name,
    category: l.category,
    quantity: l.quantity,
    unitWord: l.unitWord,
    unitPrice: l.unitPrice,
    branch: l.branch || input.branch,
    location: '',
    locationId: l.locationId ?? input.locationId,
    custodian: l.custodian,
    legacyCode: '',
    legacyCodes: l.legacyCodes,
    kitItems: l.kit ? l.kitItems : '',
  }));
  const batch = checkBatch(inputs, await entryContext(inputs));
  problems.push(...batch.problems.map(p => ({ ...p, message: p.row ? `รายการที่ ${p.row}: ${p.message}` : p.message })));
  // เกินงบโครงการ: ต้องติ๊กยืนยัน (ยังไม่ครบงบไม่ต้อง เพราะเพิ่มทีละส่วนได้ · แถบงบบอกยอดที่เหลืออยู่แล้ว)
  const already = existing ? (await one<{ t: number }>("SELECT COALESCE(SUM(a.cost_satang), 0) t FROM assets a JOIN acquisitions q ON q.id = a.acquisition_id WHERE q.project_id = ? AND a.status <> 'cancelled'", existing.id))!.t : 0;
  const total = batch.total;
  const over = budget !== null && already + total > budget ? { budget, total: already + total } : null;
  if (over && !input.confirmOver) fail('ยอดรวมเกินงบโครงการ ติ๊กยืนยันก่อน หรือแก้ราคา', 'budget');
  const result = (ok: boolean, projectId: number | null, firstId: number | null, acquisitionIds: number[] = []) => ({ ok, problems, projectId, firstId, lines: batch.plans.length, pieces: batch.pieces, total, over, acquisitionIds });
  if (problems.some(p => p.level === 'error')) return result(false, null, null);

  const projectId =
    input.mode === 'none'
      ? null
      : (existing?.id ??
        Number(
          await insert(
            "INSERT INTO projects (name, fiscal_year, fund_source_id, method, contract_no, budget_satang, source, created_at) VALUES (?, ?, ?, ?, ?, ?, 'web', ?)",
            head.name, Number(head.fiscalYear), await fundId(head.fund), head.method || null, head.contractNo || null, budget, now(),
          ),
        ));
  try {
    const created = await insertPlans(batch.plans, { sheet: 'เพิ่มในระบบ', byRow: false, projectId }, actor);
    if (projectId)
      await audit(actor, existing ? 'เพิ่มรายการเข้าโครงการ' : 'สร้างโครงการ', projectId, {
        lines: created.length, pieces: created.reduce((t, c) => t + c.ids.length, 0), total, confirmOver: !!over,
      });
    // บันทึกได้ = ทุกการ์ดผ่าน (มีปัญหาแม้การ์ดเดียวจะไม่บันทึกเลย) · created เรียงตามการ์ด
    return result(true, projectId, created[0]?.ids[0] ?? null, created.map(c => c.acquisitionId));
  } catch (e) {
    // สร้างโครงการแล้วแต่ใส่รายการไม่สำเร็จ → ลบโครงการเปล่าทิ้ง ไม่ให้ค้าง
    if (projectId && !existing) await run('DELETE FROM projects WHERE id = ?', projectId);
    throw e;
  }
}
export { MAX_QUANTITY };
