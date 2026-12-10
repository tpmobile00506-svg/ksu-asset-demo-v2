// คำสั่งอ่านข้อมูลของทุกหน้า (ฝั่งเซิร์ฟเวอร์) · แบ่งหน้าที่ฐานข้อมูล รองรับระดับมหาวิทยาลัยหลายหมื่นชิ้น
import { all, one } from './db';
import { depreciate } from './depreciation';
import { REPORT_YEAR, codeKey } from './format';
import { scopeSql, type Session } from './session';
import { REPAIRING } from './repairs';

export type AssetRow = {
  id: number;
  asset_code: string;
  name: string;
  status: string;
  cost_satang: number;
  cost_source: string;
  category: string;
  category_code: string;
  life_years: number;
  org_abbr: string;
  org_code: string;
  org_name: string;
  location: string | null;
  location_raw: string | null;
  fiscal_year: number | null;
  fund_code: string | null;
  legacy: string | null;
  real_k: number | null;
  real_n: number | null;
  repairing: number; // 1 = กำลังซ่อม (มีงานซ่อมค้าง)
  piece_no: number;
  piece_count: number;
};

// เลขจริง + ชิ้นที่ k/n (view asset_real ใน etl/schema.sql) · ใช้ต่อท้าย FROM ที่ตั้งชื่อตาราง assets ว่า a
export const REAL_JOIN = 'LEFT JOIN asset_real rc ON rc.asset_id = a.id';
export const REAL_COLS = `(SELECT code FROM asset_legacy_codes x WHERE x.asset_id = a.id ORDER BY x.id LIMIT 1) AS legacy, rc.k AS real_k, rc.n AS real_n`;

const ASSET_SELECT = `
  SELECT a.id, a.asset_code, a.name, a.status, a.cost_satang, a.cost_source, a.piece_no, a.piece_count, a.location_raw,
    c.short AS category, c.code AS category_code, c.life_years, o.abbr AS org_abbr, o.code AS org_code, o.name AS org_name,
    l.path AS location, q.fiscal_year, fs.code AS fund_code, ${REAL_COLS}, ${REPAIRING} AS repairing
  FROM assets a
  JOIN categories c ON c.id = a.category_id
  JOIN org_units o ON o.id = a.org_unit_id
  LEFT JOIN locations l ON l.id = a.location_id
  LEFT JOIN acquisitions q ON q.id = a.acquisition_id
  LEFT JOIN fund_sources fs ON fs.id = q.fund_source_id
  ${REAL_JOIN}`;

export const placeLabel = (path: string | null) => (path ? path.replace(/^C\//, '').split('/').join(' › ') : null);

// loc = อาคาร/ห้อง (รวมห้องข้างใน) · here=1 = เฉพาะที่ผูกกับที่นั้นตรงๆ (เช่น ของที่ไม่ระบุห้องของอาคาร)
export type Filters = { q?: string; org?: string; cat?: string; status?: string; loc?: string; here?: string; year?: string; fund?: string; group?: string; project?: string; page?: string };

// สถานะแบบกลุ่ม (ช่องสถานะ + การ์ดสรุปหน้าทะเบียน, 18 พ.ย. 2569): ใช้อยู่ = ยังไม่จำหน่าย/แปรสภาพ · ชำรุด = ของที่มีปัญหา
export const STATUS_GROUPS: Record<string, string[]> = {
  live: ['active', 'damaged', 'missing', 'pending_disposal'],
  problem: ['damaged', 'missing', 'pending_disposal'],
};
// ค่าหลายอันในช่องเดียวของ URL (org=CPE,EE) → ['CPE', 'EE'] · ว่าง = []
export const listParam = (v?: string) => (v ?? '').split(',').map(x => x.trim()).filter(Boolean);
// คีย์ค้นหมายเลขฝั่งฐานข้อมูล ตัดตัวอักษรชุดเดียวกับ codeKey (lib/format.ts)
const keySql = (col: string) => `REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(LOWER(${col}), ' ', ''), '-', ''), '(', ''), ')', ''), '.', ''), '/', '')`;

// เงื่อนไขของหน้าทะเบียน (ใช้ร่วมกันระหว่างตารางกับการ์ดสรุป) · การ์ดไม่ใช้ช่องสถานะ ไม่งั้นกด "ปกติ" แล้วการ์ดชำรุดกลายเป็น 0
async function assetWhere(s: Session, f: Filters, withStatus: boolean) {
  const scope = scopeSql(s, { includeCancelled: withStatus && f.status === 'cancelled' });
  const where = [scope.sql];
  const params: any[] = [...scope.params];
  if (f.q?.trim()) {
    const q = `%${f.q.trim()}%`;
    const key = codeKey(f.q.trim());
    const byKey = key.length >= 3 && /\d/.test(key);
    where.push(
      `(a.name ILIKE ? OR a.asset_code ILIKE ? OR a.location_raw ILIKE ?
        OR EXISTS (SELECT 1 FROM asset_legacy_codes x WHERE x.asset_id = a.id AND (x.code ILIKE ?${byKey ? ` OR ${keySql('x.code')} ILIKE ?` : ''}))${byKey ? ` OR ${keySql('a.asset_code')} ILIKE ?` : ''})`,
    );
    params.push(q, q, q, q, ...(byKey ? [`%${key}%`, `%${key}%`] : []));
  }
  // สาขา/หมวดเลือกได้หลายอัน (chips · คั่นด้วยจุลภาค เช่น org=CPE,EE) = ตรงอันไหนก็ได้ในที่เลือก
  const orgList = listParam(f.org);
  if (orgList.length) {
    where.push(`o.code IN (${orgList.map(() => '?').join(', ')})`);
    params.push(...orgList);
  }
  const catList = listParam(f.cat);
  if (catList.length) {
    where.push(`c.code IN (${catList.map(() => '?').join(', ')})`);
    params.push(...catList);
  }
  if (withStatus && f.status) {
    // กำลังซ่อม = active ที่มีงานซ่อมค้าง · "ใช้งาน" (ปกติ) จึงไม่รวมของที่กำลังซ่อม · "มีปัญหา" รวมของที่กำลังซ่อม
    const group = STATUS_GROUPS[f.status];
    if (f.status === 'repair') where.push(REPAIRING);
    else if (f.status === 'active') where.push(`a.status = 'active' AND NOT ${REPAIRING}`);
    else if (f.status === 'problem') where.push(`(a.status IN (${group.map(() => '?').join(', ')}) OR ${REPAIRING})`);
    else where.push(group ? `a.status IN (${group.map(() => '?').join(', ')})` : 'a.status = ?');
    if (f.status !== 'repair' && f.status !== 'active') params.push(...(group ?? [f.status]));
  }
  if (f.loc) {
    const loc = await one<{ path: string }>('SELECT path FROM locations WHERE id = ?', Number(f.loc));
    if (loc && f.here) {
      where.push('a.location_id = ?');
      params.push(Number(f.loc));
    } else if (loc) {
      where.push('(l.path = ? OR l.path ILIKE ?)');
      params.push(loc.path, loc.path + '/%');
    }
  }
  if (f.year === 'unknown') where.push('q.fiscal_year IS NULL');
  else if (f.year) {
    where.push('q.fiscal_year = ?');
    params.push(Number(f.year));
  }
  if (f.fund) {
    where.push('fs.code = ?');
    params.push(f.fund);
  }
  if (f.group) {
    where.push('a.group_id = ?');
    params.push(Number(f.group));
  }
  if (f.project) {
    where.push('q.project_id = ?');
    params.push(Number(f.project));
  }
  const base = `FROM assets a JOIN categories c ON c.id = a.category_id JOIN org_units o ON o.id = a.org_unit_id
    LEFT JOIN locations l ON l.id = a.location_id LEFT JOIN acquisitions q ON q.id = a.acquisition_id
    LEFT JOIN fund_sources fs ON fs.id = q.fund_source_id WHERE ${where.join(' AND ')}`;
  return { base, params };
}

export async function listAssets(s: Session, f: Filters) {
  const { base, params } = await assetWhere(s, f, true);
  const total = (await one<{ n: number; v: number }>(`SELECT COUNT(*) n, COALESCE(SUM(a.cost_satang), 0) v ${base}`, ...params))!;
  const size = 50;
  const page = Math.max(1, Number(f.page) || 1);
  // เลือก 50 แถวของหน้านี้ก่อน (MATERIALIZED) แล้วค่อยต่อข้อมูลเต็ม · ถ้าเขียนรวมกัน PostgreSQL จะไล่ตามเลขครุภัณฑ์
  // แล้วเทียบกับ asset_real ทีละแถว (เกือบ 5 ล้านครั้ง) ตอนค้นหา หน้าช้า ~0.5 วินาที
  const rows = await all<AssetRow>(
    `WITH page AS MATERIALIZED (SELECT a.id ${base} ORDER BY a.asset_code LIMIT ? OFFSET ?)
     ${ASSET_SELECT} WHERE a.id IN (SELECT id FROM page) ORDER BY a.asset_code`,
    ...params, size, (page - 1) * size,
  );
  return { rows, total: total.n, value: total.v, page, pages: Math.max(1, Math.ceil(total.n / size)) };
}

// การ์ดสรุป 4 ใบบนหน้าทะเบียน (อาจารย์ขอ 17 พ.ย. 2569 · คำแบบหน้าภาพรวมของเว็บจริง)
// นับตามสิทธิ์ของบทบาท + ช่องค้นหา/หน่วยงาน/หมวด/งบ/สถานที่ เหมือนตาราง แต่ไม่ตามช่องสถานะ
// คำขอรออนุมัติ = คำขอโอน/ย้ายที่รออนุมัติ + เรื่องจำหน่ายที่อยู่ขั้นคณะกรรมการตรวจสอบ (รอพัสดุมหาวิทยาลัยอนุมัติ)
export type RegisterCards = { live: number; value: number; active: number; repair: number; damaged: number; missing: number; pending: number; moves: number; disposals: number };
export async function registerCards(s: Session, f: Filters): Promise<RegisterCards> {
  const { base, params } = await assetWhere(s, f, false);
  // กำลังซ่อมแยกออกจาก active (การ์ด "ปกติ" ไม่นับของที่กำลังซ่อม)
  const by = await all<{ status: string; n: number; v: number }>(
    `SELECT CASE WHEN ${REPAIRING} THEN 'repair' ELSE a.status END AS status, COUNT(*) n, COALESCE(SUM(a.cost_satang), 0) v ${base} GROUP BY 1`,
    ...params,
  );
  const live = by.filter(r => STATUS_GROUPS.live.includes(r.status) || r.status === 'repair');
  const count = (st: string) => by.find(r => r.status === st)?.n ?? 0;
  return {
    live: live.reduce((t, r) => t + r.n, 0),
    value: live.reduce((t, r) => t + r.v, 0),
    active: count('active'),
    repair: count('repair'),
    damaged: count('damaged'),
    missing: count('missing'),
    pending: count('pending_disposal'),
    moves: (await one<{ n: number }>(`SELECT COUNT(*) n FROM movements m WHERE m.status = 'requested' AND m.asset_id IN (SELECT a.id ${base})`, ...params))!.n,
    disposals: (await one<{ n: number }>(`SELECT COUNT(*) n FROM disposal_cases d WHERE d.stage = 'committee' AND d.asset_id IN (SELECT a.id ${base})`, ...params))!.n,
  };
}

// ตัวเลขในวงเล็บของ chips (18 พ.ย. 2569 อาจารย์ขอ): จำนวนชิ้นของแต่ละสาขา/หมวด ตามตัวกรองอื่นทั้งหมดที่ใช้อยู่ ยกเว้นแถวของตัวเอง
// (นับสาขาโดยไม่สนสาขาที่เลือก จะได้รู้ว่ากดเพิ่มสาขานั้นแล้วได้กี่ชิ้น) · นับตามสิทธิ์ของบทบาทเหมือนตาราง
export async function facetCounts(s: Session, f: Filters) {
  const by = async (facet: 'org' | 'cat', col: string) => {
    const { base, params } = await assetWhere(s, { ...f, [facet]: undefined }, true);
    const rows = await all<{ k: string; n: number }>(`SELECT ${col} AS k, COUNT(*) AS n ${base} GROUP BY ${col}`, ...params);
    return { n: Object.fromEntries(rows.map(r => [r.k, r.n])) as Record<string, number>, all: rows.reduce((t, r) => t + r.n, 0) };
  };
  return { org: await by('org', 'o.code'), cat: await by('cat', 'c.code') };
}

export function bookOf(a: { cost_satang: number; fiscal_year: number | null; life_years: number; status: string }) {
  if (a.status === 'disposed' || a.status === 'converted') return null;
  return depreciate(a.cost_satang, a.fiscal_year, a.life_years, REPORT_YEAR);
}

export async function dashboard(s: Session) {
  const scope = scopeSql(s);
  const assets = await all<AssetRow>(`${ASSET_SELECT} WHERE ${scope.sql}`, ...scope.params);
  const live = assets.filter(a => a.status !== 'disposed' && a.status !== 'converted');
  let book = 0,
    bookKnown = 0,
    expired = 0;
  const byYear = new Map<string, { n: number; v: number }>();
  for (const a of live) {
    const d = bookOf(a);
    if (d) {
      book += d.book;
      bookKnown += a.cost_satang;
      if (d.fullyDepreciated) expired++;
    }
    const y = a.fiscal_year ? String(a.fiscal_year) : 'ไม่ทราบ';
    const e = byYear.get(y) ?? { n: 0, v: 0 };
    e.n++;
    e.v += a.cost_satang;
    byYear.set(y, e);
  }
  const group = (key: (a: AssetRow) => string) => {
    const m = new Map<string, { n: number; v: number }>();
    for (const a of live) {
      const k = key(a);
      const e = m.get(k) ?? { n: 0, v: 0 };
      e.n++;
      e.v += a.cost_satang;
      m.set(k, e);
    }
    return [...m].map(([k, e]) => ({ key: k, ...e })).sort((x, y) => y.v - x.v);
  };
  const statusCount = Object.fromEntries(
    ['active', 'damaged', 'missing', 'pending_disposal', 'disposed', 'converted'].map(st => [st, assets.filter(a => a.status === st && !a.repairing).length]),
  );
  statusCount.repair = assets.filter(a => a.repairing).length;
  const disposal = await all<{ stage: string; n: number; v: number }>(
    `SELECT d.stage, COUNT(*) n, SUM(a.cost_satang) v FROM disposal_cases d JOIN assets a ON a.id = d.asset_id WHERE ${scope.sql} GROUP BY d.stage`,
    ...scope.params,
  );
  const round = await one<{ id: number; name: string }>("SELECT id, name FROM inventory_rounds WHERE status = 'open' ORDER BY id DESC");
  const roundChecked = round
    ? (await one<{ n: number }>(`SELECT COUNT(*) n FROM inventory_checks k JOIN assets a ON a.id = k.asset_id WHERE k.round_id = ? AND ${scope.sql}`, round.id, ...scope.params))!.n
    : 0;
  const openLogs = (await one<{ n: number }>(`SELECT COUNT(*) n FROM asset_logs l JOIN assets a ON a.id = l.asset_id WHERE l.status = 'open' AND ${scope.sql}`, ...scope.params))!.n;
  const pendingMoves = (await one<{ n: number }>(`SELECT COUNT(*) n FROM movements m JOIN assets a ON a.id = m.asset_id WHERE m.status = 'requested' AND ${scope.sql}`, ...scope.params))!.n;
  return {
    pieces: live.length,
    value: live.reduce((t, a) => t + a.cost_satang, 0),
    book,
    bookKnown,
    expired,
    statusCount,
    byOrg: group(a => a.org_abbr),
    byCat: group(a => a.category),
    byYear: [...byYear].map(([k, e]) => ({ key: k, ...e })).sort((x, y) => (x.key === 'ไม่ทราบ' ? 1 : y.key === 'ไม่ทราบ' ? -1 : Number(x.key) - Number(y.key))),
    disposal,
    round,
    roundChecked,
    pendingMoves,
    openLogs,
    issues: (await one<{ n: number }>("SELECT COUNT(*) n FROM data_issues WHERE kind <> 'category-guess'"))!.n,
  };
}

export async function assetDetail(id: number) {
  const a = await one<AssetRow & Record<string, any>>(
    `${ASSET_SELECT.replace('SELECT a.id,', 'SELECT a.*, a.id,')} WHERE a.id = ?`,
    id,
  );
  if (!a) return null;
  return {
    a,
    org: await one('SELECT * FROM org_units WHERE id = ?', a.org_unit_id),
    acquisition: await one(
      'SELECT q.*, f.name AS fund FROM acquisitions q LEFT JOIN fund_sources f ON f.id = q.fund_source_id WHERE q.id = ?',
      a.acquisition_id,
    ),
    group: a.group_id ? await one('SELECT g.*, (SELECT COUNT(*) FROM assets x WHERE x.group_id = g.id) AS members FROM asset_groups g WHERE g.id = ?', a.group_id) : null,
    project: await one<{ id: number; name: string; lines: number; pieces: number }>(
      `SELECT p.id, p.name, (SELECT COUNT(*) FROM acquisitions x WHERE x.project_id = p.id) AS lines,
         (SELECT COUNT(*) FROM assets y JOIN acquisitions x ON x.id = y.acquisition_id WHERE x.project_id = p.id AND y.status <> 'cancelled') AS pieces
       FROM acquisitions q JOIN projects p ON p.id = q.project_id WHERE q.id = ?`,
      a.acquisition_id,
    ) ?? null,
    legacy: await all<{ code: string; format: string; exact: number }>('SELECT code, format, exact FROM asset_legacy_codes WHERE asset_id = ?', id),
    notes: await all<{ text: string; kind: string }>('SELECT text, kind FROM asset_notes WHERE asset_id = ?', id),
    movements: await all('SELECT * FROM movements WHERE asset_id = ? ORDER BY id DESC', id),
    disposals: await all('SELECT * FROM disposal_cases WHERE asset_id = ? ORDER BY id DESC', id),
    checks: await all('SELECT k.*, r.name AS round FROM inventory_checks k JOIN inventory_rounds r ON r.id = k.round_id WHERE k.asset_id = ? ORDER BY k.checked_at DESC', id),
    audit: await all("SELECT * FROM audit_log WHERE entity = 'asset' AND entity_id = ? ORDER BY id DESC", id),
    issues: await all('SELECT * FROM data_issues WHERE asset_id = ?', id),
    siblings: a.piece_count > 1 ? await all<{ id: number; asset_code: string; piece_no: number }>('SELECT id, asset_code, piece_no FROM assets WHERE source_sheet = ? AND source_row = ? ORDER BY piece_no', a.source_sheet, a.source_row) : [],
  };
}

export async function stats<T = any>(key: string): Promise<T> {
  const r = await one<{ value: string }>('SELECT value FROM etl_stats WHERE key = ?', key);
  return r ? JSON.parse(r.value) : (null as T);
}

export const orgUnits = () => all<{ id: number; code: string; abbr: string; name: string; level: string }>("SELECT * FROM org_units WHERE level = 'branch' ORDER BY (code = 'UNK'), id");
// ประเภทงบที่มีครุภัณฑ์อยู่จริง (ที่ยืนยันแล้วขึ้นก่อน)
export const fundOptions = () =>
  all<{ code: string; name: string }>(
    `SELECT fs.code, fs.name FROM fund_sources fs WHERE EXISTS (SELECT 1 FROM acquisitions q WHERE q.fund_source_id = fs.id)
     ORDER BY fs.confirmed DESC, fs.code = '?', CASE WHEN fs.confirmed = 1 THEN fs.id END, fs.code`,
  );
export const categories = () => all<{ id: number; code: string; short: string; name: string; life_years: number }>('SELECT * FROM categories ORDER BY code');
