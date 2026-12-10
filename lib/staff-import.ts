// นำเข้าไฟล์ "ครุภัณฑ์คงเหลือ" แบบของเจ้าหน้าที่ (ทั้งไฟล์) จากหน้าเว็บ
// อ่านด้วยกติกาเดียวกับตอนสร้างเดโม (etl/parse.ts) → เทียบกับที่มีในระบบ (lib/staff-match.ts)
// → ตรวจรายแถว/ทั้งไฟล์/โครงการ (lib/staff-check.ts) → นำเข้าเฉพาะของใหม่ (etl/write.ts)
// ของที่มีแล้วแต่ต่างจากไฟล์ แสดงให้ดูเท่านั้น ไม่แก้ (ผู้ใช้ตัดสินใจ 15 พ.ย. 2569)
// แถวที่ต้องแก้ → ห้ามนำเข้าทั้งไฟล์จนกว่าจะแก้ · ประเภทแถวที่เจ้าหน้าที่เปลี่ยนจำไว้กับไฟล์นั้น (แผนรวม ตัวเลือก ก.)
import { all, tx } from './db';
import { fiscalYearOf, placeText, STATUS, baht } from './format';
import type { RawSheet } from '../etl/read';
import { parseSheets, rowKey, type NotRead, type Piece, type RowOverride } from '../etl/parse';
import { writePieces, type Written } from '../etl/write';
import { diffOf, matchPieces, type DiffField, type Existing, type Match } from './staff-match';
import { applyDecisions, atSheetTail, byRow, groupLinks, manyConfirm, rowChecks, sameCandidates, sameConfirm, type Block, type Confirm, type ExistingGroup } from './staff-check';

const LIST_LIMIT = 500;
const GROUP_KIND: Record<string, string> = { project: 'โครงการ', lot: 'ล็อต', kit: 'ชุด' };
export type StaffGroup = { key: string; kind: string; name: string; sheet: string; row: number; linked: boolean; tail: boolean } | null;
export type StaffRow = { key: string; sheet: string; row: number; code: string; name: string; pieces: number; total: number; branch: string; status: string; notes: string[]; group: StaffGroup };
export type StaffDiff = { sheet: string; row: number; assetId: number; assetCode: string; name: string; field: string; system: string; file: string; pieces: number };
export type StaffCheck = {
  sheets: number;
  filePieces: number;
  existing: number;
  newPieces: number;
  newTotal: number;
  newRows: StaffRow[];
  newRowsTotal: number;
  diffs: StaffDiff[];
  diffRowsTotal: number;
  issues: number;
  blocks: Block[];
  confirms: Confirm[];
  notRead: NotRead[];
  overrides: Record<string, RowOverride>;
};

async function loadExisting(): Promise<Existing[]> {
  const SEP = String.fromCharCode(31);
  return (await all<any>(
    `SELECT a.id, a.asset_code, a.name, a.cost_satang, a.status, o.code AS org, a.location_raw, l.path AS loc_path, c.code AS cat, a.source_sheet,
       COALESCE(g.kind || '|' || g.name, '') AS grp,
       (SELECT string_agg(x.code, chr(31) ORDER BY x.id) FROM asset_legacy_codes x WHERE x.asset_id = a.id AND x.exact = 1) AS exact,
       (SELECT string_agg(x.code, chr(31) ORDER BY x.id) FROM asset_legacy_codes x WHERE x.asset_id = a.id AND x.exact = 0) AS loose
     FROM assets a JOIN org_units o ON o.id = a.org_unit_id JOIN categories c ON c.id = a.category_id
     LEFT JOIN asset_groups g ON g.id = a.group_id LEFT JOIN locations l ON l.id = a.location_id ORDER BY a.id`,
  )).map(r => ({
    id: r.id,
    assetCode: r.asset_code,
    name: r.name,
    cost: r.cost_satang,
    status: r.status,
    org: r.org,
    locationRaw: r.location_raw,
    place: placeText(r.loc_path, r.location_raw),
    category: r.cat,
    sheet: r.source_sheet,
    group: r.grp,
    exact: r.exact ? String(r.exact).split(SEP) : [],
    loose: r.loose ? String(r.loose).split(SEP) : [],
  }));
}
const loadGroups = () =>
  all<ExistingGroup>(
    `SELECT g.id, g.kind, g.name, g.source_sheet AS sheet, COALESCE(MAX(a.source_row), g.source_row) AS maxRow
     FROM asset_groups g LEFT JOIN assets a ON a.group_id = g.id GROUP BY g.id ORDER BY g.id`,
  );

async function analyze(sheets: RawSheet[], overrides: Record<string, RowOverride>) {
  const parsed = parseSheets(sheets, fiscalYearOf(new Date()), { overrides });
  const existing = await loadExisting();
  const matches = matchPieces(parsed.finalPieces, existing);
  const fresh = matches.filter(m => !m.asset).map(m => m.piece);
  const { blocks, confirms } = rowChecks(fresh, parsed.rowInfo);
  const blocked = new Set(blocks.map(b => b.key));
  const open = fresh.filter(p => !blocked.has(rowKey(p.sheet, p.row)));
  // ของใหม่ที่หน้าตาเหมือนของเดิมที่หายจากไฟล์ (แถวที่ห้ามนำเข้า: บอกไว้ในเหตุผลด้วย)
  const freshRows = byRow(fresh);
  const same = sameCandidates(freshRows, matches, existing);
  for (const b of blocks) {
    const hits = same.get(b.key);
    if (hits) b.why += ` · หน้าตาเหมือน ${hits[0].assetCode} "${hits[0].name}" ที่ไม่เจอในไฟล์นี้`;
  }
  for (const [k, hits] of same) if (!blocked.has(k)) confirms.push(sameConfirm(k, freshRows.get(k)![0], hits));
  const many = manyConfirm(open.length, parsed.finalPieces.length);
  if (many) confirms.push(many);
  const links = groupLinks(open, await loadGroups());
  const openSet = new Set(open);
  const openRows = new Set(open.map(p => rowKey(p.sheet, p.row)));
  const issues = parsed.issues.filter(i => (i.piece ? openSet.has(i.piece) : openRows.has(rowKey(i.sheet, i.row))));
  return { parsed, matches, fresh, open, blocks, confirms, links, issues };
}

const FIELD: Record<DiffField, string> = { name: 'ชื่อรายการ', cost: 'ราคา', branch: 'สาขา', location: 'สถานที่ (ข้อความเดิม)', status: 'สถานะ', category: 'หมวด', group: 'โครงการ/ชุด' };
export async function checkStaff(sheets: RawSheet[], overrides: Record<string, RowOverride> = {}): Promise<StaffCheck> {
  const { parsed, matches, open, blocks, confirms, links, issues } = await analyze(sheets, overrides);
  // ไฟล์ที่ส่งออกจากระบบนี้ (หัวตารางมีคอลัมน์ "เวลาที่เพิ่มเข้าระบบ")
  const fromSystem = sheets.some(s => s.rows.slice(0, 3).some(r => r.v.some(v => String(v ?? '').includes('เวลาที่เพิ่มเข้าระบบ'))));
  const org = new Map((await all<{ code: string; abbr: string }>('SELECT code, abbr FROM org_units')).map(o => [o.code, o.abbr]));
  const cat = new Map((await all<{ code: string; short: string }>('SELECT code, short FROM categories')).map(c => [c.code, c.short]));
  const groupText = (v: string) => {
    if (!v) return '(ไม่อยู่ในโครงการ/ชุด)';
    const [kind, ...name] = v.split('|');
    return `${GROUP_KIND[kind] ?? kind}: ${name.join('|')}`;
  };
  const show = (field: DiffField, v: string) =>
    field === 'group'
      ? groupText(v)
      : !v
        ? '(ว่าง)'
        : field === 'cost'
          ? baht(Number(v))
          : field === 'branch'
            ? (org.get(v) ?? v)
            : field === 'status'
              ? (STATUS[v]?.label ?? v)
              : field === 'category'
                ? (cat.get(v) ?? v)
                : v;
  // ของใหม่ (ไม่รวมแถวที่ห้ามนำเข้า): รวมชิ้นกลับเป็นแถวในไฟล์ พร้อมโครงการ/ชุดที่อยู่
  const rows = new Map<string, StaffRow>();
  for (const p of open) {
    const k = rowKey(p.sheet, p.row);
    let r = rows.get(k);
    if (!r) {
      const link = p.group ? links.get(p.group) : undefined;
      r = {
        key: k,
        sheet: p.sheet,
        row: p.row,
        code: p.rowCode,
        name: p.name,
        pieces: 0,
        total: 0,
        branch: p.branch ? (org.get(p.branch) ?? p.branch) : p.branchRaw || '?',
        status: STATUS[p.status]?.label ?? p.status,
        notes: [],
        group: p.group
          ? { key: `${p.group.kind}|${p.group.name}|${p.group.sheet}|${p.group.row}`, kind: GROUP_KIND[p.group.kind] ?? p.group.kind, name: p.group.name, sheet: p.group.sheet, row: p.group.row, linked: !!link, tail: atSheetTail(p, parsed.groups, link) }
          : null,
      };
      rows.set(k, r);
    }
    r.pieces++;
    r.total += p.cost;
  }
  for (const i of issues) rows.get(rowKey(i.sheet, i.row))?.notes.push(i.message);
  // ต่างจากระบบ: รวมชิ้นในแถวเดียวกันที่ต่างแบบเดียวกัน
  const diffs = new Map<string, StaffDiff>();
  for (const m of matches as (Match & { asset: Existing })[]) {
    if (!m.asset) continue;
    for (const d of diffOf(m.piece, m.asset, { fromSystem })) {
      const k = `${m.piece.sheet}:${m.piece.row}:${d.field}:${d.system}:${d.file}`;
      const e = diffs.get(k);
      if (e) e.pieces++;
      else
        diffs.set(k, {
          sheet: m.piece.sheet,
          row: m.piece.row,
          assetId: m.asset.id,
          assetCode: m.asset.assetCode,
          name: m.asset.name,
          field: FIELD[d.field],
          system: show(d.field, d.system),
          file: show(d.field, d.file),
          pieces: 1,
        });
    }
  }
  const newRows = [...rows.values()];
  const diffList = [...diffs.values()];
  return {
    sheets: new Set(parsed.finalPieces.map(p => p.origin ?? p.sheet)).size,
    filePieces: parsed.finalPieces.length,
    existing: matches.filter(m => m.asset).length,
    newPieces: open.length,
    newTotal: open.reduce((t, p: Piece) => t + p.cost, 0),
    newRows: newRows.slice(0, LIST_LIMIT),
    newRowsTotal: newRows.length,
    diffs: diffList.slice(0, LIST_LIMIT),
    diffRowsTotal: diffList.length,
    issues: issues.length,
    blocks,
    confirms,
    notRead: parsed.notRead,
    overrides,
  };
}

// บันทึกเฉพาะของใหม่ (ตรวจใหม่อีกรอบตอนกด เผื่อข้อมูลในระบบเปลี่ยน) · ยังมีแถวต้องแก้หรือเรื่องที่ยังไม่ได้ยืนยัน = ไม่บันทึกอะไร
export async function commitStaff(sheets: RawSheet[], fileName: string, actor: string, overrides: Record<string, RowOverride>, decisions: Record<string, string>): Promise<Written[]> {
  const { parsed, open, blocks, confirms, links, issues } = await analyze(sheets, overrides);
  if (blocks.length) throw new Error(`ยังมีแถวที่ต้องแก้ในไฟล์ ${blocks.length} แถว · แก้ใน Excel แล้วอัปโหลดใหม่ หรือเปลี่ยนประเภทแถว`);
  const { pieces, missing } = applyDecisions(open, confirms, decisions);
  if (missing.length) throw new Error(`ยังไม่ได้ยืนยัน ${missing.length} เรื่อง: ${missing.map(c => c.title).slice(0, 3).join(' · ')}`);
  if (!pieces.length) return [];
  const write = new Set<Piece>(pieces);
  const writeRows = new Set(pieces.map(p => rowKey(p.sheet, p.row)));
  const existingGroupIds = new Map([...links].map(([g, e]) => [g, e.id]));
  const groups = parsed.groups.filter(g => !existingGroupIds.has(g) && g.members.some(m => write.has(m)));
  return tx(async () =>
    (await writePieces(
      pieces,
      groups,
      issues.filter(i => (i.piece ? write.has(i.piece) : writeRows.has(rowKey(i.sheet, i.row)))),
      {
        now: new Date().toISOString(),
        logBy: `นำเข้าจากไฟล์ ${fileName}`,
        audit: { actor, action: 'นำเข้าจากไฟล์ของงานพัสดุ', source: fileName },
        existingGroupIds,
      },
    )).written,
  );
}
