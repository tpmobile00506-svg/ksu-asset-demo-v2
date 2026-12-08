// อ่านไฟล์ Excel ของงานพัสดุ → แถวดิบ (คอลัมน์ A–P) ค่าสูตรใช้ค่าที่ Excel คำนวณเก็บไว้ ถ้าไม่มีปล่อยว่าง (คิดเองทีหลัง)
import ExcelJS from 'exceljs';

export type Cell = string | number | null;
export type RawRow = { row: number; v: Cell[] };
export type RawSheet = { name: string; rows: RawRow[] };

function cellValue(cell: ExcelJS.Cell): Cell {
  if (cell.isMerged && cell.address !== cell.master.address) return null;
  const v: any = cell.value;
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return v;
  if (typeof v === 'string') return v.trim() === '' ? null : v;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if ('formula' in v || 'sharedFormula' in v) {
      const r = (cell as any).result ?? v.result;
      return typeof r === 'number' ? r : typeof r === 'string' && r.trim() ? r : null;
    }
    if ('richText' in v) return v.richText.map((x: any) => x.text).join('') || null;
    if ('text' in v) return String(v.text) || null;
    if ('error' in v) return null;
  }
  return String(v);
}

export async function readWorkbook(file: string): Promise<RawSheet[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  return sheetsOf(wb);
}
// ไฟล์ที่อัปโหลดจากหน้าเว็บ (อยู่ในหน่วยความจำ)
export async function readWorkbookBuffer(buf: Buffer): Promise<RawSheet[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as any);
  return sheetsOf(wb);
}
function sheetsOf(wb: ExcelJS.Workbook): RawSheet[] {
  const sheets: RawSheet[] = [];
  wb.eachSheet(sheet => {
    const rows: RawRow[] = [];
    sheet.eachRow({ includeEmpty: false }, r => {
      const v: Cell[] = [];
      for (let c = 1; c <= 16; c++) v.push(cellValue(r.getCell(c)));
      if (v.some(x => x !== null)) rows.push({ row: r.number, v });
    });
    sheets.push({ name: sheet.name, rows });
  });
  return sheets;
}
