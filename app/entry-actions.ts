'use server';
// คำสั่งเพิ่ม / นำเข้า / แก้ไข / ยกเลิกครุภัณฑ์ · เฉพาะพัสดุคณะและพัสดุมหาวิทยาลัย · ไม่ต้องอนุมัติ แต่เขียนประวัติทุกครั้ง
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import ExcelJS from 'exceljs';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { canManageAssets, session } from '@/lib/session';
import { checkBatch, checkLine, parseMoney, rowsToInputs, TEMPLATE_COLUMNS, TEMPLATE_SHEET, type LineInput, type Problem } from '@/lib/entry-rules';
import { applyEdit, cancelAssets, entryContext, insertPlans, repriceAcquisition, restoreAsset, type Created } from '@/lib/asset-entry';
import { moveDirect, PHOTO_MAX, PHOTO_TYPES, removePhoto, savePhoto, setLineProject } from '@/lib/asset-edit';
import { one } from '@/lib/db';
import { readWorkbookBuffer } from '@/etl/read';
import { isStaffWorkbook } from '@/lib/staff-match';
import { checkStaff, commitStaff, type StaffCheck } from '@/lib/staff-import';
import type { RowOverride } from '@/etl/parse';

async function manager() {
  const s = await session();
  if (!canManageAssets(s)) throw new Error('เพิ่ม/แก้ไขครุภัณฑ์ได้เฉพาะเจ้าหน้าที่พัสดุคณะหรือมหาวิทยาลัย');
  return s;
}
const text = (v: FormDataEntryValue | null, max = 300) => String(v ?? '').trim().slice(0, max);
// คำสั่งจากฟอร์มแบบเดิม: ผิดกฎ → กลับหน้าเดิมพร้อมข้อความ · สำเร็จ → กลับพร้อม ?saved=
async function back(form: FormData, fn: () => Promise<string>) {
  const to = text(form.get('back')) || '/assets';
  let msg: string;
  let key = 'saved';
  try {
    msg = await fn();
  } catch (e: any) {
    msg = e?.message ?? 'ทำรายการไม่สำเร็จ';
    key = 'error';
  }
  revalidatePath('/', 'layout');
  const url = new URL(to, 'http://local');
  url.searchParams.delete('saved');
  url.searchParams.delete('error');
  url.searchParams.set(key, msg);
  redirect(url.pathname + url.search);
}

// ---------- ฟอร์มเพิ่มทีละรายการ ----------
export type FormResult = { ok: boolean; problems: Problem[]; created: Created | null };
export async function createFromForm(input: LineInput): Promise<FormResult> {
  try {
    const s = await manager();
    // อยู่ในโครงการ: ปีงบ/ประเภทงบใช้ของโครงการ (ค่าของทั้งโครงการ)
    const proj = input.projectId
      ? await one<{ id: number; fiscal_year: number | null; fund: string | null }>(
          'SELECT p.id, p.fiscal_year, f.name AS fund FROM projects p LEFT JOIN fund_sources f ON f.id = p.fund_source_id WHERE p.id = ?',
          input.projectId,
        )
      : null;
    if (input.projectId && !proj) throw new Error('ไม่พบโครงการที่เลือก');
    const line = { ...input, row: undefined, fiscalYear: proj?.fiscal_year ? String(proj.fiscal_year) : input.fiscalYear, fund: proj?.fund ?? input.fund };
    const { plan, problems } = checkLine(line, await entryContext([line]));
    if (!plan) return { ok: false, problems, created: null };
    const [created] = await insertPlans([plan], { sheet: 'เพิ่มในระบบ', byRow: false, projectId: proj?.id ?? null }, s.label);
    revalidatePath('/', 'layout');
    return { ok: true, problems, created };
  } catch (e: any) {
    return { ok: false, problems: [{ level: 'error', field: '', message: e?.message ?? 'บันทึกไม่สำเร็จ' }], created: null };
  }
}

// ---------- นำเข้าจาก Excel: ตรวจก่อน แล้วค่อยกดนำเข้า (ทั้งไฟล์ครั้งเดียว) ----------
// รับ 2 แบบ: แม่แบบของระบบ (template) · ไฟล์ "ครุภัณฑ์คงเหลือ" แบบของเจ้าหน้าที่ทั้งไฟล์ (staff: เพิ่มเฉพาะแถวใหม่)
const IMPORT_DIR = path.join(process.cwd(), 'data', 'uploads', 'imports');
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 2000;
export type CheckResult = {
  kind: 'template' | 'staff';
  staff: StaffCheck | null;
  ok: boolean;
  token: string | null;
  fileName: string;
  headerError: string | null;
  rows: number;
  pieces: number;
  total: number;
  errors: number;
  warnings: number;
  problems: Problem[];
  lines: { row: number; name: string; quantity: string; total: number | null }[];
};
async function readTemplate(buf: Buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as any);
  const ws = wb.getWorksheet(TEMPLATE_SHEET) ?? wb.worksheets[0];
  if (!ws) return { inputs: [] as LineInput[], headerError: 'ไฟล์ไม่มีชีตข้อมูล' };
  const rows: { row: number; values: unknown[] }[] = [];
  ws.eachRow({ includeEmpty: false }, (row, i) => {
    if (rows.length <= MAX_ROWS) rows.push({ row: i, values: TEMPLATE_COLUMNS.map((_, c) => row.getCell(c + 1).value) });
  });
  if (rows.length > MAX_ROWS) return { inputs: [], headerError: `ไฟล์มีเกิน ${MAX_ROWS} แถว แบ่งเป็นหลายไฟล์` };
  return rowsToInputs(rows);
}
async function summarize(token: string | null, fileName: string, inputs: LineInput[], headerError: string | null): Promise<CheckResult> {
  if (headerError) return { kind: 'template', staff: null, ok: false, token: null, fileName, headerError, rows: 0, pieces: 0, total: 0, errors: 1, warnings: 0, problems: [], lines: [] };
  const r = checkBatch(inputs, await entryContext(inputs));
  const lines = inputs.map(i => {
    const unit = parseMoney(i.unitPrice).satang;
    const q = Number(i.quantity);
    return { row: i.row!, name: i.name, quantity: i.quantity, total: unit !== null && Number.isInteger(q) ? unit * q : null };
  });
  if (inputs.length === 0)
    return { kind: 'template', staff: null, ok: false, token: null, fileName, headerError: 'ไฟล์ไม่มีรายการ (กรอกตั้งแต่แถวที่ 2)', rows: 0, pieces: 0, total: 0, errors: 1, warnings: 0, problems: [], lines: [] };
  return { kind: 'template', staff: null, ok: r.errors === 0, token, fileName, headerError: null, rows: inputs.length, pieces: r.pieces, total: r.total, errors: r.errors, warnings: r.warnings, problems: r.problems, lines };
}
// ไฟล์แบบเจ้าหน้าที่: นำเข้าได้เมื่อมีของใหม่อย่างน้อย 1 ชิ้น (ปัญหาในไฟล์เป็นคำเตือน ไม่บล็อก เหมือนตอนสร้างเดโม)
function summarizeStaff(token: string | null, fileName: string, staff: StaffCheck): CheckResult {
  return {
    kind: 'staff', staff, ok: staff.newPieces > 0, token, fileName, headerError: null,
    rows: staff.newRowsTotal, pieces: staff.newPieces, total: staff.newTotal, errors: 0, warnings: staff.issues, problems: [], lines: [],
  };
}
export async function checkUpload(form: FormData): Promise<CheckResult> {
  const empty = (msg: string, fileName = ''): CheckResult => ({ kind: 'template', staff: null, ok: false, token: null, fileName, headerError: msg, rows: 0, pieces: 0, total: 0, errors: 1, warnings: 0, problems: [], lines: [] });
  try {
    await manager();
    const file = form.get('file');
    if (!file || typeof file !== 'object' || !('arrayBuffer' in file) || file.size === 0) return empty('เลือกไฟล์ Excel (.xlsx)');
    const fileName = path.basename(file.name).slice(0, 120);
    if (!/\.xlsx$/i.test(fileName)) return empty('รับเฉพาะไฟล์ .xlsx (ถ้าเป็น .xls ให้บันทึกเป็น .xlsx ก่อน)', fileName);
    if (file.size > MAX_BYTES) return empty('ไฟล์ใหญ่เกิน 5 MB', fileName);
    const buf = Buffer.from(await file.arrayBuffer());
    let parsed: Awaited<ReturnType<typeof readTemplate>> | null = null;
    let sheets;
    try {
      sheets = await readWorkbookBuffer(buf);
      if (!isStaffWorkbook(sheets)) parsed = await readTemplate(buf);
    } catch {
      return empty('เปิดไฟล์ไม่ได้ ไฟล์อาจเสียหรือไม่ใช่ Excel', fileName);
    }
    // เก็บไฟล์ไว้ให้ขั้น "นำเข้า" อ่านซ้ำ (ตรวจใหม่อีกรอบก่อนบันทึกจริง)
    const token = randomBytes(16).toString('hex');
    fs.mkdirSync(IMPORT_DIR, { recursive: true });
    // ไฟล์ที่ตรวจแล้วแต่ไม่ได้นำเข้าเกิน 1 วัน ลบทิ้ง (ไฟล์ที่นำเข้าแล้ว .done เก็บไว้เป็นหลักฐาน)
    for (const f of fs.readdirSync(IMPORT_DIR))
      if (/^[a-f0-9]{32}\.xlsx$/.test(f) && Date.now() - fs.statSync(path.join(IMPORT_DIR, f)).mtimeMs > 86_400_000) fs.rmSync(path.join(IMPORT_DIR, f));
    fs.writeFileSync(path.join(IMPORT_DIR, `${token}.xlsx`), buf);
    return parsed ? await summarize(token, fileName, parsed.inputs, parsed.headerError) : summarizeStaff(token, fileName, await checkStaff(sheets));
  } catch (e: any) {
    return empty(e?.message ?? 'ตรวจไฟล์ไม่สำเร็จ');
  }
}
export type CommitResult = { ok: boolean; message: string; created: Created[]; check: CheckResult | null };
// ค่าจากหน้าเว็บ: กรองก่อนใช้ (คีย์ "ชีต:แถว" · ค่าเฉพาะที่รู้จัก)
const OVERRIDES = new Set(['item', 'heading', 'cont', 'skip']);
function cleanOverrides(x: unknown): Record<string, RowOverride> {
  const out: Record<string, RowOverride> = {};
  if (!x || typeof x !== 'object') return out;
  for (const [k, v] of Object.entries(x).slice(0, 500)) if (k.length <= 200 && typeof v === 'string' && OVERRIDES.has(v)) out[k] = v as RowOverride;
  return out;
}
function cleanDecisions(x: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!x || typeof x !== 'object') return out;
  for (const [k, v] of Object.entries(x).slice(0, 3000)) if (k.length <= 220 && typeof v === 'string' && v.length <= 40) out[k] = v;
  return out;
}
const tokenFile = (token: string) => path.join(IMPORT_DIR, `${token}.xlsx`);
// ตรวจใหม่ด้วยประเภทแถวที่เจ้าหน้าที่เปลี่ยน (ไฟล์เดิมที่อัปโหลดไว้ ยังไม่บันทึกอะไร)
export async function recheckUpload(token: string, fileName: string, overrides: unknown): Promise<CheckResult> {
  const empty = (msg: string): CheckResult => ({ kind: 'staff', staff: null, ok: false, token: null, fileName, headerError: msg, rows: 0, pieces: 0, total: 0, errors: 1, warnings: 0, problems: [], lines: [] });
  try {
    await manager();
    if (!/^[a-f0-9]{32}$/.test(token) || !fs.existsSync(tokenFile(token))) return empty('ไม่พบไฟล์ที่ตรวจไว้ อัปโหลดใหม่');
    const sheets = await readWorkbookBuffer(fs.readFileSync(tokenFile(token)));
    if (!isStaffWorkbook(sheets)) return empty('ไฟล์นี้ไม่ใช่ไฟล์แบบงานพัสดุ');
    return summarizeStaff(token, fileName, await checkStaff(sheets, cleanOverrides(overrides)));
  } catch (e: any) {
    return empty(e?.message ?? 'ตรวจไฟล์ไม่สำเร็จ');
  }
}
export async function commitUpload(token: string, fileName: string, opts?: { overrides?: unknown; decisions?: unknown }): Promise<CommitResult> {
  try {
    const s = await manager();
    if (!/^[a-f0-9]{32}$/.test(token)) return { ok: false, message: 'ไม่พบไฟล์ที่ตรวจไว้ อัปโหลดใหม่', created: [], check: null };
    const file = path.join(IMPORT_DIR, `${token}.xlsx`);
    const work = path.join(IMPORT_DIR, `${token}.working.xlsx`);
    // จองไฟล์ก่อน (เปลี่ยนชื่อได้ครั้งเดียว) กันกดนำเข้าซ้ำ 2 ครั้งแล้วได้ของซ้ำ
    try {
      fs.renameSync(file, work);
    } catch {
      return { ok: false, message: 'ไฟล์นี้นำเข้าไปแล้วหรือกำลังนำเข้า · ถ้าจะนำเข้าใหม่ให้อัปโหลดอีกครั้ง', created: [], check: null };
    }
    try {
      const buf = fs.readFileSync(work);
      const sheets = await readWorkbookBuffer(buf);
      if (isStaffWorkbook(sheets)) {
        const overrides = cleanOverrides(opts?.overrides);
        const check = summarizeStaff(token, fileName, await checkStaff(sheets, overrides));
        let created;
        try {
          created = await commitStaff(sheets, fileName, s.label, overrides, cleanDecisions(opts?.decisions));
        } catch (e: any) {
          fs.renameSync(work, file);
          return { ok: false, message: e?.message ?? 'นำเข้าไม่สำเร็จ', created: [], check };
        }
        if (!created.length) {
          fs.renameSync(work, file);
          return { ok: false, message: 'ไม่มีของใหม่ในไฟล์ (ทุกแถวมีในระบบแล้ว)', created: [], check };
        }
        fs.renameSync(work, path.join(IMPORT_DIR, `${token}.done.xlsx`));
        revalidatePath('/', 'layout');
        return { ok: true, message: 'นำเข้าแล้ว', created, check };
      }
      const parsed = await readTemplate(buf);
      const check = await summarize(token, fileName, parsed.inputs, parsed.headerError);
      if (!check.ok) {
        fs.renameSync(work, file);
        return { ok: false, message: 'ไฟล์มีแถวที่ต้องแก้ (ข้อมูลในระบบอาจเปลี่ยนตั้งแต่ตอนตรวจ)', created: [], check };
      }
      const r = checkBatch(parsed.inputs, await entryContext(parsed.inputs));
      const stamp = new Date().toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', dateStyle: 'short', timeStyle: 'short' });
      const created = await insertPlans(r.plans, { sheet: `นำเข้า ${path.basename(fileName, '.xlsx')} (${stamp})`, byRow: true }, s.label);
      fs.renameSync(work, path.join(IMPORT_DIR, `${token}.done.xlsx`));
      revalidatePath('/', 'layout');
      return { ok: true, message: 'นำเข้าแล้ว', created, check };
    } catch (e) {
      if (fs.existsSync(work)) fs.renameSync(work, file);
      throw e;
    }
  } catch (e: any) {
    return { ok: false, message: e?.message ?? 'นำเข้าไม่สำเร็จ', created: [], check: null };
  }
}

// ---------- แก้ไข / ราคา / ยกเลิก / คืนสถานะ (ต้องมีเหตุผลทุกครั้ง) ----------
function reasonOf(form: FormData) {
  const r = text(form.get('reason'), 300);
  if (r.length < 5) throw new Error('ใส่เหตุผลที่แก้ (อย่างน้อย 5 ตัวอักษร)');
  return r;
}
export async function editAsset(form: FormData) {
  const s = await manager().catch(e => e as Error);
  return back(form, async () => {
    if (s instanceof Error) throw s;
    const id = Number(form.get('id'));
    const reason = reasonOf(form);
    const name = text(form.get('name'), 200);
    if (!name) throw new Error('กรอกชื่อรายการ');
    const categoryId = Number(form.get('category_id'));
    if (!await one("SELECT 1 FROM categories WHERE id = ? AND code <> '00'", categoryId)) throw new Error('เลือกหมวด');
    const yearText = text(form.get('fiscal_year'), 4);
    const fiscalYear = yearText ? Number(yearText) : null;
    if (fiscalYear !== null && (!Number.isInteger(fiscalYear) || fiscalYear < 2500 || fiscalYear > 2570)) throw new Error('ปีงบประมาณต้องเป็นปี พ.ศ. 2500–2570');
    const receivedDate = text(form.get('received_date'), 10) || null;
    if (receivedDate && !/^\d{4}-\d{2}-\d{2}$/.test(receivedDate)) throw new Error('วันที่ตรวจรับไม่ถูกต้อง');
    const n = await applyEdit(
      id,
      {
        name,
        categoryId,
        unitWord: text(form.get('unit_word'), 30) || null,
        legacyCode: text(form.get('legacy_code'), 120) || null,
        applyAll: form.get('apply_all') === '1',
        fiscalYear,
        fund: text(form.get('fund'), 120) || null,
        method: text(form.get('method'), 60) || null,
        contractNo: text(form.get('contract_no'), 80) || null,
        receivedDate,
      },
      reason,
      s.label,
    );
    if (n === 0) throw new Error('ไม่มีช่องไหนเปลี่ยน');
    return `บันทึกการแก้ไข ${n} ช่องแล้ว`;
  });
}
export async function repriceAsset(form: FormData) {
  const s = await manager().catch(e => e as Error);
  return back(form, async () => {
    if (s instanceof Error) throw s;
    const reason = reasonOf(form);
    const m = parseMoney(text(form.get('total'), 40));
    if (m.error || m.satang === null) throw new Error(m.error ?? 'กรอกราคารวม');
    const r = await repriceAcquisition(Number(form.get('id')), m.satang, reason, s.label);
    return `แก้ราคาแล้ว แบ่งใหม่ ${r.pieces} ชิ้น`;
  });
}
export async function cancelAsset(form: FormData) {
  const s = await manager().catch(e => e as Error);
  return back(form, async () => {
    if (s instanceof Error) throw s;
    const reason = reasonOf(form);
    const n = await cancelAssets(Number(form.get('id')), form.get('whole') === '1', reason, s.label);
    return `ยกเลิกแล้ว ${n} ชิ้น (ไม่นับในทะเบียนและรายงาน ประวัติยังอยู่)`;
  });
}
export async function restoreCancelled(form: FormData) {
  const s = await manager().catch(e => e as Error);
  return back(form, async () => {
    if (s instanceof Error) throw s;
    await restoreAsset(Number(form.get('id')), reasonOf(form), s.label);
    return 'คืนสถานะแล้ว';
  });
}

// ---------- หน้าแก้ไขแบบใหม่ (ขั้น 4): บันทึกทุกส่วนในปุ่มเดียว · ต้องมีเหตุผล ----------
// ข้อมูลรายการ/เลขจริง/การได้มา (applyEdit) → โครงการ → สาขา/ห้อง/ผู้ถือครอง (แบบ ข) → รูป
// ตรวจทุกช่องก่อนเขียน แต่ละส่วนเขียนใน transaction ของตัวเอง
export async function saveAssetEdit(form: FormData) {
  const s = await session();
  const id = Number(form.get('id'));
  const to = `/assets/${id}/edit`;
  let key = 'saved';
  let msg: string;
  try {
    if (!canManageAssets(s)) throw new Error('แก้ไขครุภัณฑ์ได้เฉพาะเจ้าหน้าที่พัสดุคณะหรือมหาวิทยาลัย');
    const reason = reasonOf(form);
    const name = text(form.get('name'), 200);
    if (!name) throw new Error('กรอกชื่อรายการ');
    const categoryId = Number(form.get('category_id'));
    if (!await one("SELECT 1 FROM categories WHERE id = ? AND code <> '00'", categoryId)) throw new Error('เลือกหมวด');
    const yearText = text(form.get('fiscal_year'), 4);
    const fiscalYear = yearText ? Number(yearText) : null;
    if (fiscalYear !== null && (!Number.isInteger(fiscalYear) || fiscalYear < 2500 || fiscalYear > 2600)) throw new Error('ปีงบประมาณต้องเป็นปี พ.ศ. 4 หลัก เช่น 2568');
    const receivedDate = text(form.get('received_date'), 10) || null;
    if (receivedDate && !/^\d{4}-\d{2}-\d{2}$/.test(receivedDate)) throw new Error('วันที่ตรวจรับไม่ถูกต้อง');
    const orgId = Number(form.get('org_id'));
    const locationId = Number(form.get('room_id')) || Number(form.get('building_id')) || null;
    const projectSel = text(form.get('project'), 20);
    const newProject = projectSel === 'new' ? text(form.get('project_name'), 300) : null;
    if (projectSel === 'new' && !newProject) throw new Error('ตั้งชื่อโครงการใหม่ก่อน');
    const photo = form.get('photo');
    const hasPhoto = photo && typeof photo === 'object' && 'size' in photo && photo.size > 0;
    if (hasPhoto) {
      if ((photo as File).size > PHOTO_MAX) throw new Error(`รูปใหญ่ ${((photo as File).size / 1048576).toFixed(1)} MB เกิน 4 MB ลองย่อรูปก่อน`);
      if (!PHOTO_TYPES.includes((photo as File).type)) throw new Error('ใช้ได้เฉพาะรูป JPEG PNG หรือ WebP');
    }
    const done: string[] = [];
    const n = await applyEdit(
      id,
      {
        name,
        categoryId,
        unitWord: text(form.get('unit_word'), 30) || null,
        legacyCode: text(form.get('legacy_code'), 120) || null,
        applyAll: form.get('apply_all') === '1',
        fiscalYear,
        fund: text(form.get('fund'), 120) || null,
        method: text(form.get('method'), 60) || null,
        contractNo: text(form.get('contract_no'), 80) || null,
        receivedDate,
      },
      reason,
      s.label,
    );
    if (n) done.push(`ข้อมูลรายการ ${n} ช่อง`);
    const proj = await setLineProject(id, { projectId: projectSel && projectSel !== 'new' && projectSel !== 'none' ? Number(projectSel) : null, newName: newProject }, reason, s.label);
    if (proj) done.push(`โครงการ → ${proj}`);
    const moved = await moveDirect(id, { orgId, locationId, custodian: text(form.get('custodian'), 120) || null }, reason, s.label);
    if (moved.length) done.push(`${moved.join(' ')} (ลงประวัติการย้ายแล้ว)`);
    if (form.get('remove_photo') === '1') {
      await removePhoto(id, s.label);
      done.push('เอารูปออก');
    }
    if (hasPhoto) {
      await savePhoto(id, photo as File, form.get('photo_scope') === 'line' ? 'line' : 'piece', s.label);
      done.push(form.get('photo_scope') === 'line' ? 'รูป (ทั้งรายการจัดซื้อ)' : 'รูป');
    }
    if (!done.length) throw new Error('ยังไม่ได้แก้อะไร');
    msg = `บันทึกแล้ว: ${done.join(' · ')}`;
  } catch (e: any) {
    key = 'error';
    msg = e?.message ?? 'บันทึกไม่สำเร็จ';
  }
  revalidatePath('/', 'layout');
  redirect(`${to}?${key}=${encodeURIComponent(msg)}`);
}
