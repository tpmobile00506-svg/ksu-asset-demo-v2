// ส่งออก Excel: (1) ทะเบียนครุภัณฑ์คงเหลือ แยกชีตตามหมวด (2) รายงานแจ้งชำรุดแยกปีงบ — สองไฟล์นี้ใช้ตาราง 10 คอลัมน์แบบที่อาจารย์ขอ + คอลัมน์สถานะ (3) รายงานค่าเสื่อมราคารายปี
import ExcelJS from 'exceljs';
import { all } from '@/lib/db';
import { depreciate } from '@/lib/depreciation';
import { DISPOSAL_STAGE, REPORT_YEAR, realCodeText, statusText } from '@/lib/format';
import { REAL_COLS, REAL_JOIN } from '@/lib/queries';
import { placeText } from '@/lib/format';
import { scopeSql, session } from '@/lib/session';

const FONT = 'TH Sarabun New';
// รูปแบบตัวเลขแบบไฟล์ของเจ้าหน้าที่: 1,720.00 · ศูนย์แสดงเป็น "-"
const ACCT = '_-* #,##0.00_-;-* #,##0.00_-;_-* "-"??_-;_-@_-';
const THIN = { style: 'thin' } as const;
const BOX: Partial<ExcelJS.Borders> = { top: THIN, bottom: THIN, left: THIN, right: THIN };
// ไฟล์ว่างก็ต้องมีอย่างน้อย 1 ชีต (Excel เปิดไฟล์ที่ไม่มีชีตไม่ได้)
const ws0 = (wb: ExcelJS.Workbook, text: string) => wb.addWorksheet('ว่าง').addRow([text]);
// ชื่อชีตแบบไฟล์ของเจ้าหน้าที่ เรียงตามรหัสหมวด 01–12 (ของที่เพิ่มในเว็บไปอยู่ชีตตามหมวด)
// ชื่อชีตนี้ใช้เป็นค่าในคอลัมน์ "หมวด(กลุ่มต่างๆ)" ด้วย (ผู้ใช้ตัดสินใจ 16 ต.ค. 2569 ในเว็บหลัก)
const SHEETS = ['สำนักงาน', 'คอม', 'โฆษณา', 'วิทยาศาสตร์', 'ไฟฟ้า', 'การศึกษา', 'เกษตร', 'โรงงาน', 'งานครัว', 'สำรวจ', 'ยานพาหนะ', 'ไม่มีตัวตน'];
const SHEET_OF_CAT: Record<string, string> = Object.fromEntries(SHEETS.map((name, i) => [String(i + 1).padStart(2, '0'), name]));
const UNGROUPED = 'รอจัดหมวด';

type Item = { code: string; name: string; qty: number; total: number; place: string; branch: string; status: string; group: string; createdAt: string };

// เวลาไทย เช่น 07/12/2569 08:00 (เก็บในฐานข้อมูลเป็นเวลา UTC)
const thaiTime = (iso: string) =>
  new Date(iso).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });

// ตารางเรียบแบบที่อาจารย์ขอ: แถวแรกเป็นหัวคอลัมน์ ต่อด้วยข้อมูล ไม่มีหัวกระดาษ วันที่ แบ่งหน้า หรือยอดรวม
// ตรึงแถวหัวไว้ และเปิดตัวกรองทุกคอลัมน์ (กรองสาขา/หมวด/สถานะใน Excel ได้เลย)
// คอลัมน์ "สถานะ" ต่อจากสาขา (ผู้ใช้เลือก 10 ธ.ค. 2569: ของชำรุดในทะเบียนต้องรู้ว่าชำรุด) · 8 คอลัมน์แรกห้ามย้าย ตัวนำเข้าไฟล์อ่านตามตำแหน่งนี้
function writeTable(wb: ExcelJS.Workbook, name: string, items: Item[]) {
  const ws = wb.addWorksheet(name.slice(0, 31), {
    views: [{ state: 'frozen', ySplit: 1 }],
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '1:1' },
  });
  ws.columns = [7, 33, 38, 7, 13, 15, 26, 36, 16, 14, 17].map(width => ({ width }));
  const head = ws.addRow(['ลำดับ', 'หมายเลขครุภัณฑ์', 'รายการ', 'จำนวน', 'ราคาต่อหน่วย', 'จำนวนเงิน', 'หมายเหตุ', 'สาขา', 'สถานะ', 'หมวด(กลุ่มต่างๆ)', 'เวลาที่เพิ่มเข้าระบบ']);
  head.height = 24;
  head.eachCell(c => {
    c.font = { name: FONT, size: 14, bold: true };
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    c.border = BOX;
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE7EEF9' } };
  });
  items.forEach((it, i) => {
    const r = ws.addRow([i + 1, it.code, it.name, it.qty, it.qty ? Math.round(it.total / it.qty) / 100 : 0, it.total / 100, it.place, it.branch, it.status, it.group, thaiTime(it.createdAt)]);
    r.eachCell({ includeEmpty: true }, c => {
      c.font = { name: FONT, size: 14 };
      c.border = BOX;
      c.alignment = { vertical: 'top', wrapText: true }; // ข้อความยาว (เลขครุภัณฑ์แบบช่วง ชื่อ ที่ตั้ง) ขึ้นบรรทัดใหม่ ไม่โดนตัด
    });
    r.getCell(1).alignment = r.getCell(4).alignment = r.getCell(11).alignment = { horizontal: 'center', vertical: 'top' };
    r.getCell(9).alignment = { horizontal: 'center', vertical: 'top', wrapText: true };
    // ที่ไม่ใช่ "ใช้งาน" ระบายสีอ่อน ให้เห็นง่ายตอนไล่ดู
    if (it.status !== 'ใช้งาน') r.getCell(9).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF1D6' } };
    r.getCell(5).numFmt = r.getCell(6).numFmt = ACCT;
  });
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(1, ws.rowCount), column: 11 } };
}

export async function GET(_req: Request, { params }: { params: Promise<{ kind: string }> }) {
  const kind = (await params).kind;
  const s = await session();
  const scope = scopeSql(s);
  const wb = new ExcelJS.Workbook();
  wb.creator = 'ระบบครุภัณฑ์ คณะวิศวกรรมศาสตร์ฯ';
  if (kind === 'register.xlsx') {
    // แบบใหม่ที่อาจารย์ขอ (7 ธ.ค. 2569): ตาราง 10 คอลัมน์ ไม่มีหัวกระดาษ วันที่ หรือยอดยกไป/ยกมา
    // 1 แถว = 1 รายการจัดซื้อเดิม (ของหลายชิ้นในแถวเดียวกันของไฟล์รวมเป็นแถวเดียว มีจำนวน) แบบที่เจ้าหน้าที่คุ้นเคย
    const lines = await all<{ sheet_cat: string; name: string; legacy: string | null; legacy_last: string | null; codes: string; qty: number; total: number; location: string | null; location_raw: string | null; branch: string; src_sheet: string; src_row: number; created_at: string; n_active: number; n_repair: number; n_damaged: number; n_missing: number; n_pending: number }>(
      `SELECT g.*, (SELECT x.code FROM asset_legacy_codes x WHERE x.asset_id = g.first_id ORDER BY x.id LIMIT 1) AS legacy,
         (SELECT x.code FROM asset_legacy_codes x WHERE x.asset_id = g.last_id ORDER BY x.id LIMIT 1) AS legacy_last FROM (
         SELECT c.code AS sheet_cat, MIN(a.id) AS first_id, MAX(a.id) AS last_id, MIN(a.name) AS name,
           MIN(a.asset_code) || CASE WHEN COUNT(*) > 1 THEN ' ถึง ' || MAX(a.asset_code) ELSE '' END AS codes,
           COUNT(*) AS qty, SUM(a.cost_satang) AS total, MIN(l.path) AS location, MIN(a.location_raw) AS location_raw, o.name AS branch,
           a.source_sheet AS src_sheet, MIN(a.source_row) AS src_row, MIN(a.created_at) AS created_at,
           COUNT(*) FILTER (WHERE a.status = 'active' AND r.id IS NULL) AS n_active, COUNT(*) FILTER (WHERE a.status = 'active' AND r.id IS NOT NULL) AS n_repair,
           COUNT(*) FILTER (WHERE a.status = 'damaged') AS n_damaged, COUNT(*) FILTER (WHERE a.status = 'missing') AS n_missing,
           COUNT(*) FILTER (WHERE a.status = 'pending_disposal') AS n_pending
         FROM assets a JOIN categories c ON c.id = a.category_id JOIN org_units o ON o.id = a.org_unit_id
         LEFT JOIN repairs r ON r.asset_id = a.id AND r.result IS NULL
         LEFT JOIN locations l ON l.id = a.location_id
         WHERE a.status IN ('active', 'damaged', 'missing', 'pending_disposal') AND a.source_sheet NOT ILIKE '%ชำรุด%' AND ${scope.sql}
         GROUP BY c.code, a.source_sheet, a.source_row, o.id) g`,
      ...scope.params,
    );
    // ในแต่ละหมวด เรียงตามลำดับในไฟล์เดิม · ของที่เพิ่มในเว็บต่อท้ายหมวดของตัวเอง
    const group = (l: (typeof lines)[number]) => SHEET_OF_CAT[l.sheet_cat] ?? UNGROUPED;
    const order = (l: (typeof lines)[number]) => SHEETS.indexOf(group(l)) + 1 || 99;
    const inFile = (l: (typeof lines)[number]) => (SHEETS.includes(l.src_sheet) ? 0 : 1);
    lines.sort((a, b) => order(a) - order(b) || inFile(a) - inFile(b) || a.src_sheet.localeCompare(b.src_sheet) || a.src_row - b.src_row);
    const items = lines.map(l => ({
      code: l.legacy ? (l.legacy_last && l.legacy_last !== l.legacy ? `${l.legacy} ถึง ${l.legacy_last}` : l.legacy) : l.codes,
      name: l.name,
      qty: l.qty,
      total: l.total,
      place: placeText(l.location, l.location_raw),
      branch: l.branch,
      status: statusText({ active: l.n_active, repair: l.n_repair, damaged: l.n_damaged, missing: l.n_missing, pending_disposal: l.n_pending }),
      group: group(l),
      createdAt: l.created_at,
    }));
    // 1 ชีตต่อหมวด เรียงตามรหัสหมวด (ผู้ใช้เลือก 7 ธ.ค. 2569) · ลำดับเริ่ม 1 ใหม่ทุกชีต · หมวดที่ไม่มีของไม่ต้องมีชีต
    for (const g of [...SHEETS, UNGROUPED]) {
      const rows = items.filter(it => it.group === g);
      if (rows.length) writeTable(wb, g, rows);
    }
    if (!items.length) ws0(wb, 'ยังไม่มีครุภัณฑ์');
  } else if (kind === 'damaged.xlsx') {
    // รายงานแจ้งชำรุด: 1 ชีตต่อปีงบ ตาราง 10 คอลัมน์แบบเดียวกับทะเบียน (ไม่รวมเรื่องที่ซ่อมได้) · เรียงตามสาขา
    // สถานะในรายงานนี้ = ขั้นของเรื่องชำรุด (แจ้งชำรุด / คณะกรรมการตรวจสอบ / อนุมัติจำหน่าย / จำหน่ายแล้ว)
    const cases = await all<{ y: number | null; stage: string; name: string; cost_satang: number; asset_code: string; location: string | null; location_raw: string | null; unit: string; cat: string; legacy: string | null; created_at: string }>(
      `SELECT d.reported_year AS y, d.stage, a.name, a.cost_satang, a.asset_code, a.location_raw, l.path AS location, o.name AS unit, c.code AS cat, a.created_at,
         (SELECT x.code FROM asset_legacy_codes x WHERE x.asset_id = a.id ORDER BY x.exact DESC, x.id LIMIT 1) AS legacy
       FROM disposal_cases d JOIN assets a ON a.id = d.asset_id JOIN org_units o ON o.id = a.org_unit_id JOIN categories c ON c.id = a.category_id
       LEFT JOIN locations l ON l.id = a.location_id
       WHERE d.stage <> 'cancelled' AND ${scope.sql}
       ORDER BY d.reported_year IS NULL, d.reported_year DESC, o.code <> 'OFF', o.id, a.asset_code`,
      ...scope.params,
    );
    const years = [...new Set(cases.map(c => c.y))];
    for (const y of years) {
      writeTable(
        wb,
        y ? `ชำรุด งปม${y}` : 'ชำรุด ไม่ทราบปี',
        cases
          .filter(c => c.y === y)
          .map(c => ({ code: c.legacy ?? c.asset_code, name: c.name, qty: 1, total: c.cost_satang, place: placeText(c.location, c.location_raw), branch: c.unit, status: DISPOSAL_STAGE[c.stage] ?? c.stage, group: SHEET_OF_CAT[c.cat] ?? UNGROUPED, createdAt: c.created_at })),
      );
    }
    if (!years.length) ws0(wb, 'ยังไม่มีเรื่องชำรุด');
  } else if (kind === 'depreciation.xlsx') {
    const assets = await all<any>(
      `SELECT a.asset_code, a.name, a.cost_satang, c.name AS cat, c.life_years, o.abbr, q.fiscal_year, ${REAL_COLS}
       FROM assets a JOIN categories c ON c.id = a.category_id JOIN org_units o ON o.id = a.org_unit_id
       LEFT JOIN acquisitions q ON q.id = a.acquisition_id ${REAL_JOIN}
       WHERE a.status IN ('active', 'damaged', 'missing', 'pending_disposal') AND ${scope.sql} ORDER BY c.code, a.asset_code`,
      ...scope.params,
    );
    const ws = wb.addWorksheet(`ค่าเสื่อม ปีงบ ${REPORT_YEAR}`);
    ws.columns = [30, 18, 44, 8, 26, 10, 8, 14, 14, 16, 14].map(width => ({ width }));
    const head = ws.addRow(['หมายเลขครุภัณฑ์', 'รหัสในระบบ', 'รายการ', 'สาขา', 'หมวด', 'ปีงบที่ได้มา', 'อายุ (ปี)', 'ราคาทุน', 'ค่าเสื่อมต่อปี', `ค่าเสื่อมสะสม ณ ${REPORT_YEAR}`, 'มูลค่าสุทธิ']);
    head.font = { name: FONT, size: 14, bold: true };
    for (const a of assets) {
      const d = depreciate(a.cost_satang, a.fiscal_year, a.life_years, REPORT_YEAR);
      const r = ws.addRow([
        realCodeText(a.legacy, a.real_k, a.real_n, a.asset_code), a.asset_code, a.name, a.abbr, a.cat, a.fiscal_year ?? 'ไม่ทราบ', a.life_years, a.cost_satang / 100,
        d ? d.annual / 100 : null, d ? d.accumulated / 100 : null, d ? d.book / 100 : null,
      ]);
      r.font = { name: FONT, size: 14 };
      for (const c of [8, 9, 10, 11]) r.getCell(c).numFmt = '#,##0.00';
    }
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    ws.autoFilter = { from: 'A1', to: 'K1' };
  } else return new Response('not found', { status: 404 });
  const buf = await wb.xlsx.writeBuffer();
  const file =
    kind === 'register.xlsx'
      ? `ทะเบียนครุภัณฑ์คงเหลือ-${REPORT_YEAR}.xlsx`
      : kind === 'damaged.xlsx'
        ? 'รายงานแจ้งชำรุด-แยกปีงบ.xlsx'
        : `ค่าเสื่อมราคา-${REPORT_YEAR}.xlsx`;
  return new Response(buf, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file)}`,
    },
  });
}
