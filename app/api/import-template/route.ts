// แม่แบบ Excel สำหรับนำเข้าครุภัณฑ์: ชีต "รายการ" (กรอก) + "วิธีกรอก" (ตัวอย่าง) + "หมวดและสาขา" (ค่าที่ใช้ได้)
import ExcelJS from 'exceljs';
import { all } from '@/lib/db';
import { TEMPLATE_COLUMNS, TEMPLATE_SHEET } from '@/lib/entry-rules';

const FONT = 'TH Sarabun New';
const ROWS = 500; // แถวที่ใส่ตัวเลือกหมวด/สาขาไว้ให้

export async function GET() {
  const cats = await all<{ code: string; short: string }>("SELECT code, short FROM categories WHERE code <> '00' ORDER BY code");
  const orgs = await all<{ abbr: string; name: string }>("SELECT abbr, name FROM org_units WHERE level = 'branch' AND code <> 'UNK' ORDER BY id");
  const wb = new ExcelJS.Workbook();
  wb.creator = 'ระบบครุภัณฑ์ คณะวิศวกรรมศาสตร์ฯ';

  // ชีตกรอกข้อมูล: แถวที่ 1 = หัวตาราง (ห้ามแก้) · กรอกตั้งแต่แถวที่ 2 · 1 แถว = 1 รายการจัดซื้อ
  const ws = wb.addWorksheet(TEMPLATE_SHEET, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = TEMPLATE_COLUMNS.map(c => ({ width: c.width }));
  const head = ws.addRow(TEMPLATE_COLUMNS.map(c => c.header));
  head.height = 24;
  head.eachCell((cell, i) => {
    cell.font = { name: FONT, size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: TEMPLATE_COLUMNS[i - 1].header.endsWith('*') ? 'FF184DB0' : 'FF64748B' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.note = TEMPLATE_COLUMNS[i - 1].note || TEMPLATE_COLUMNS[i - 1].header;
  });
  const col = (key: string) => TEMPLATE_COLUMNS.findIndex(c => c.key === key) + 1;
  for (let r = 2; r <= ROWS + 1; r++) {
    const row = ws.getRow(r);
    row.font = { name: FONT, size: 14 };
    row.getCell(col('category')).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: [`'หมวดและสาขา'!$A$2:$A$${cats.length + 1}`],
      showErrorMessage: true,
      errorTitle: 'หมวดไม่ถูกต้อง',
      error: 'เลือกหมวดจากรายการ (01–12)',
    };
    row.getCell(col('branch')).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: [`'หมวดและสาขา'!$D$2:$D$${orgs.length + 1}`],
      showErrorMessage: true,
      errorTitle: 'สาขาไม่ถูกต้อง',
      error: 'เลือกสาขาจากรายการ',
    };
    row.getCell(col('unitPrice')).numFmt = '#,##0.00';
    row.getCell(col('receivedDate')).numFmt = 'yyyy-mm-dd';
  }

  // ชีตวิธีกรอก + ตัวอย่าง 3 แบบ (ชิ้นเดียว / หลายชิ้น / ชุด)
  const how = wb.addWorksheet('วิธีกรอก');
  how.columns = [{ width: 110 }];
  [
    'วิธีกรอก',
    '1. กรอกในชีต "รายการ" ตั้งแต่แถวที่ 2 · 1 แถว = 1 รายการจัดซื้อ (ระบบแยกเป็นรายชิ้นและออกรหัสใหม่ + QR ให้ทุกชิ้น)',
    '2. ช่องที่มี * ต้องกรอก · หมวดและสาขาเลือกจากรายการในเซลล์ได้',
    '3. หลายชิ้นเหมือนกัน: ใส่จำนวน และราคาต่อชิ้น · หมายเลข KSU ใส่เป็นช่วง เช่น KSU169-1630-071-100-015(001-003)',
    '4. ชุด: ใส่ชื่อชุด ราคาต่อชุด และชิ้นย่อยคั่นด้วย ; ระบบแบ่งราคาชุดให้ชิ้นย่อยเท่ากัน (เศษสตางค์ไปชิ้นแรก)',
    '5. ระบบตรวจทุกแถวก่อน ถ้ามีแถวที่ต้องแก้ จะยังไม่นำเข้าอะไรเลย (นำเข้าทั้งไฟล์ครั้งเดียว)',
    '',
    'ตัวอย่าง (อย่าคัดลอกแถวตัวอย่างไปไว้ในชีต "รายการ" ถ้าไม่ได้ซื้อจริง)',
  ].forEach((t, i) => {
    const r = how.addRow([t]);
    r.font = { name: FONT, size: 15, bold: i === 0 || i === 7 };
  });
  const ex = wb.addWorksheet('ตัวอย่าง');
  ex.columns = TEMPLATE_COLUMNS.map(c => ({ width: c.width }));
  ex.addRow(TEMPLATE_COLUMNS.map(c => c.header)).font = { name: FONT, size: 14, bold: true };
  [
    [2569, 'งบรายได้', 'ซื้อ', '028/2569', '2026-11-10', 'เครื่องพิมพ์เลเซอร์ HP', '02', 1, 'เครื่อง', 8900, 'วค', 'อ.14 ห้อง 1431', '', 'KSU169-1630-071-100-020(001)', ''],
    [2569, 'งบรายได้', 'ซื้อ', '028/2569', '2026-11-10', 'โน้ตบุ๊ก Dell Latitude 5450', '02', 3, 'เครื่อง', 25000, 'วค', 'อ.14 ห้อง 1431', 'อ.สมชาย', 'KSU169-1630-071-100-015(001-003)', ''],
    [2569, 'งบแผ่นดิน', 'ซื้อ', '031/2569', '2026-11-12', 'ชุดคอมพิวเตอร์ห้องปฏิบัติการ', '02', 2, 'ชุด', 30000, 'วอ', 'อาคาร 3 ห้อง 312', '', 'KSU169-1630-071-100-030(001-002)', 'จอ; CPU; คีย์บอร์ด; เมาส์'],
  ].forEach(v => (ex.addRow(v).font = { name: FONT, size: 14 }));

  // ค่าที่ใช้ได้
  const ref = wb.addWorksheet('หมวดและสาขา');
  ref.columns = [{ width: 8 }, { width: 22 }, { width: 3 }, { width: 10 }, { width: 50 }];
  ref.addRow(['หมวด', 'ชื่อหมวด', '', 'สาขา', 'ชื่อเต็ม']).font = { name: FONT, size: 14, bold: true };
  for (let i = 0; i < Math.max(cats.length, orgs.length); i++)
    ref.addRow([cats[i]?.code ?? null, cats[i]?.short ?? null, null, orgs[i]?.abbr ?? null, orgs[i]?.name ?? null]).font = { name: FONT, size: 14 };
  ref.getColumn(1).numFmt = '@';

  const buf = await wb.xlsx.writeBuffer();
  return new Response(buf as ArrayBuffer, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent('แม่แบบนำเข้าครุภัณฑ์.xlsx')}`,
    },
  });
}
