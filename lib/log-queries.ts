// อ่านบันทึกการดำเนินการ (ตามขอบเขตของบทบาท) · ข้อความเดียวกันที่ติดหลายชิ้นรวมเป็นแถวเดียวในหน้ารวม
import { all, one } from './db';
import { scopeSql, type Session } from './session';
import { REAL_COLS, REAL_JOIN } from './queries';
import type { LogType } from '../etl/note-types';

export type AssetLog = {
  id: number;
  asset_id: number;
  text: string;
  types: string;
  years: string | null;
  people: string | null;
  source: 'excel' | 'web';
  source_ref: string | null;
  status: 'none' | 'open' | 'done';
  done_note: string | null;
  done_by: string | null;
  done_at: string | null;
  created_by: string;
  created_at: string;
};
export const typesOf = (l: { types: string }) => l.types.split(',').filter(Boolean) as LogType[];

// บันทึกของครุภัณฑ์ 1 ชิ้น: ที่เพิ่มในเว็บ (ใหม่สุดก่อน) แล้วตามด้วยที่มาจากไฟล์เดิม
export const logsOfAsset = (assetId: number) =>
  all<AssetLog>("SELECT * FROM asset_logs WHERE asset_id = ? ORDER BY source = 'web' DESC, created_at DESC, id", assetId);

export type LogFilters = { q?: string; type?: string; status?: string; year?: string; org?: string; source?: string; page?: string };
function where(s: Session, f: LogFilters) {
  const scope = scopeSql(s);
  const w = [scope.sql];
  const p: any[] = [...scope.params];
  if (f.q?.trim()) {
    w.push('(l.text ILIKE ? OR COALESCE(l.people, \'\') ILIKE ? OR a.asset_code ILIKE ? OR a.name ILIKE ?)');
    const q = `%${f.q.trim()}%`;
    p.push(q, q, q, q);
  }
  if (f.type) {
    w.push("(',' || l.types || ',') ILIKE ?");
    p.push(`%,${f.type},%`);
  }
  if (f.status === 'open' || f.status === 'done') {
    w.push('l.status = ?');
    p.push(f.status);
  }
  if (f.year) {
    w.push("(',' || COALESCE(l.years, '') || ',') ILIKE ?");
    p.push(`%,${f.year},%`);
  }
  if (f.org) {
    w.push('o.code = ?');
    p.push(f.org);
  }
  if (f.source === 'excel' || f.source === 'web') {
    w.push('l.source = ?');
    p.push(f.source);
  }
  return { sql: w.join(' AND '), params: p };
}
const FROM = 'FROM asset_logs l JOIN assets a ON a.id = l.asset_id JOIN org_units o ON o.id = a.org_unit_id';

export type LogGroup = {
  text: string;
  types: string;
  years: string | null;
  people: string | null;
  source: 'excel' | 'web';
  ref: string | null;
  created_by: string;
  created_at: string;
  n: number;
  open: number;
  done: number;
  branches: string;
  ids: string;
  pieces: { log_id: number; status: string; asset_id: number; asset_code: string; name: string; done_note: string | null; done_by: string | null; legacy: string | null; real_k: number | null; real_n: number | null }[];
};
export async function logGroups(s: Session, f: LogFilters) {
  const w = where(s, f);
  const size = 30;
  const page = Math.max(1, Number(f.page) || 1);
  const total = (await one<{ n: number }>(`SELECT COUNT(*) n FROM (SELECT 1 ${FROM} WHERE ${w.sql} GROUP BY l.text, l.types, l.source)`, ...w.params))!.n;
  const groups = await all<Omit<LogGroup, 'pieces'>>(
    `SELECT l.text, l.types, MAX(l.years) years, MAX(l.people) people, l.source, MIN(l.source_ref) ref, MIN(l.created_by) created_by, MAX(l.created_at) created_at,
            COUNT(*) n, SUM(CASE WHEN l.status = 'open' THEN 1 ELSE 0 END) open, SUM(CASE WHEN l.status = 'done' THEN 1 ELSE 0 END) done, string_agg(DISTINCT o.abbr::text, ',') branches, string_agg(l.id::text, ',') ids
       ${FROM} WHERE ${w.sql}
      GROUP BY l.text, l.types, l.source
      ORDER BY SUM(CASE WHEN l.status = 'open' THEN 1 ELSE 0 END) > 0 DESC, l.source = 'web' DESC, MAX(l.created_at) DESC, COUNT(*) DESC, MIN(l.id)
      LIMIT ? OFFSET ?`,
    ...w.params,
    size,
    (page - 1) * size,
  );
  const withPieces: LogGroup[] = await Promise.all(groups.map(async g => {
    const ids = g.ids.split(',').map(Number).slice(0, 60);
    const pieces = await all<LogGroup['pieces'][number]>(
      `SELECT l.id AS log_id, l.status, a.id AS asset_id, a.asset_code, a.name, l.done_note, l.done_by, ${REAL_COLS} FROM asset_logs l JOIN assets a ON a.id = l.asset_id ${REAL_JOIN}
        WHERE l.id IN (${ids.map(() => '?').join(',')}) ORDER BY a.asset_code`,
      ...ids,
    );
    return { ...g, pieces };
  }));
  return { groups: withPieces, total, page, pages: Math.max(1, Math.ceil(total / size)) };
}

// ตัวเลขสรุป: จำนวนบันทึกต่อประเภท (ตามขอบเขต) + งานค้างที่ยังเปิด
export async function logSummary(s: Session) {
  const scope = scopeSql(s);
  const rows = await all<{ types: string; status: string }>(`SELECT l.types, l.status ${FROM} WHERE ${scope.sql}`, ...scope.params);
  const byType: Record<string, number> = {};
  for (const r of rows) for (const t of r.types.split(',')) byType[t] = (byType[t] ?? 0) + 1;
  return {
    total: rows.length,
    open: rows.filter(r => r.status === 'open').length,
    done: rows.filter(r => r.status === 'done').length,
    byType,
    years: (await all<{ y: string }>(`SELECT DISTINCT l.years AS y ${FROM} WHERE ${scope.sql} AND l.years IS NOT NULL`, ...scope.params))
      .flatMap(r => r.y.split(','))
      .filter((v, i, a) => v && a.indexOf(v) === i)
      .sort(),
  };
}
