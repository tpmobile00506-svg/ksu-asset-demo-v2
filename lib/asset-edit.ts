// หน้าแก้ไขแบบใหม่ (ขั้น 4 · 17 พ.ย. 2569): โครงการ · สาขา/ห้อง/ผู้ถือครอง (แบบ ข) · รูป 1 รูป
// ชื่อ หมวด หน่วยนับ เลขจริง การได้มา ราคา ยกเลิก ใช้ของเดิมใน lib/asset-entry.ts
// แบบ ข (ผู้ใช้เลือก): เจ้าหน้าที่พัสดุเปลี่ยนสาขา ห้อง ผู้ถือครองได้เลย ไม่ต้องรออนุมัติ แต่ลงประวัติการย้ายทุกครั้ง
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { all, insert, one, run, tx } from './db';

const now = () => new Date().toISOString();
async function audit(actor: string, action: string, assetId: number, detail: unknown) {
  await run("INSERT INTO audit_log (at, actor, action, entity, entity_id, detail) VALUES (?, ?, ?, 'asset', ?, ?)", now(), actor, action, assetId, JSON.stringify(detail));
}
const need = (ok: unknown, message: string) => {
  if (!ok) throw new Error(message);
};
export const PHOTO_MAX = 4 * 1024 * 1024; // อาจารย์: รูปละไม่เกิน 4 MB
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const UPLOADS = () => path.join(process.cwd(), 'data', 'uploads');

// ข้อมูลประกอบหน้าแก้ไข
export async function editExtras(id: number) {
  const a = await one<{ id: number; org_unit_id: number; location_id: number | null; custodian: string | null; photo: string | null; acquisition_id: number; project_id: number | null; line_photo: string | null }>(
    `SELECT a.id, a.org_unit_id, a.location_id, a.custodian, a.photo, a.acquisition_id, q.project_id, q.photo AS line_photo
     FROM assets a JOIN acquisitions q ON q.id = a.acquisition_id WHERE a.id = ?`,
    id,
  );
  if (!a) return null;
  const loc = a.location_id ? await one<{ id: number; level: string; parent_id: number | null }>('SELECT id, level, parent_id FROM locations WHERE id = ?', a.location_id) : null;
  const added = await one<{ at: string }>("SELECT at FROM audit_log WHERE entity = 'asset' AND entity_id = ? AND action = 'เพิ่มครุภัณฑ์' ORDER BY id LIMIT 1", id);
  return {
    ...a,
    building_id: loc ? (loc.level === 'room' ? loc.parent_id : loc.id) : null,
    room_id: loc?.level === 'room' ? loc.id : null,
    added_at: added?.at ?? null, // ไม่มี = นำเข้าจากไฟล์ของเจ้าหน้าที่
    history: await all<{ at: string; actor: string; action: string; detail: string }>("SELECT at, actor, action, detail FROM audit_log WHERE entity = 'asset' AND entity_id = ? ORDER BY id DESC LIMIT 8", id),
  };
}

// ---------- โครงการของรายการจัดซื้อ (ย้ายทั้งรายการ) ----------
// เข้าโครงการที่มีปีงบ/ประเภทงบ → รายการนี้ใช้ค่าของโครงการ (ค่าของทั้งโครงการ)
export async function setLineProject(assetId: number, target: { projectId: number | null; newName: string | null }, reason: string, actor: string): Promise<string | null> {
  const a = await one<{ acquisition_id: number; project_id: number | null; fiscal_year: number | null; fund_source_id: number | null }>(
    'SELECT a.acquisition_id, q.project_id, q.fiscal_year, q.fund_source_id FROM assets a JOIN acquisitions q ON q.id = a.acquisition_id WHERE a.id = ?',
    assetId,
  );
  need(a, 'ไม่พบครุภัณฑ์');
  const name = target.newName?.replace(/\s+/g, ' ').trim().slice(0, 300) || null;
  if (!name && target.projectId === a!.project_id) return null;
  if (target.projectId) need(await one('SELECT 1 FROM projects WHERE id = ?', target.projectId), 'ไม่พบโครงการที่เลือก');
  return tx(async () => {
    const to = name
      ? Number(await insert("INSERT INTO projects (name, fiscal_year, fund_source_id, source, created_at) VALUES (?, ?, ?, 'web', ?)", name, a!.fiscal_year, a!.fund_source_id, now()))
      : target.projectId;
    await moveLine(a!.acquisition_id, a!.project_id, to, reason, actor, name ? 'สร้างโครงการใหม่และย้ายเข้า' : 'ย้ายโครงการ');
    return await projectName(to) ?? 'ไม่อยู่ในโครงการ';
  });
}
const projectName = async (pid: number | null) => (pid ? ((await one<{ name: string }>('SELECT name FROM projects WHERE id = ?', pid))?.name ?? null) : null);
// ย้ายรายการจัดซื้อ 1 รายการ (ทุกชิ้นในรายการ) ไปโครงการ to · ใช้ปีงบ/ประเภทงบของโครงการ · ลงประวัติทุกชิ้น
// ไม่เปิด transaction เอง (คนเรียกเปิด) จะได้ย้ายหลายรายการในครั้งเดียวได้
async function moveLine(acqId: number, from: number | null, to: number | null, reason: string, actor: string, action: string) {
  const pieces = (await all<{ id: number }>("SELECT id FROM assets WHERE acquisition_id = ? AND status <> 'cancelled'", acqId)).map(r => r.id);
  await run('UPDATE acquisitions SET project_id = ? WHERE id = ?', to, acqId);
  const p = to ? await one<{ fiscal_year: number | null; fund_source_id: number | null }>('SELECT fiscal_year, fund_source_id FROM projects WHERE id = ?', to) : null;
  if (p?.fiscal_year) await run("UPDATE acquisitions SET fiscal_year = ?, year_source = 'entered' WHERE id = ? AND COALESCE(fiscal_year, 0) <> ?", p.fiscal_year, acqId, p.fiscal_year);
  if (p?.fund_source_id) await run('UPDATE acquisitions SET fund_source_id = ? WHERE id = ?', p.fund_source_id, acqId);
  const detail = { changes: { โครงการ: { from: await projectName(from), to: await projectName(to) } }, reason, pieces: pieces.length };
  for (const id of pieces) await audit(actor, action, id, detail);
  return pieces.length;
}

// ใส่ของที่มีอยู่หลายชิ้นเข้าโครงการทีเดียว (18 พ.ย. 2569 ตามตัวอย่าง 15 ขั้น 4) · ต้องมีเหตุผล
// ชิ้นที่ซื้อพร้อมกัน (รายการจัดซื้อเดียวกัน) ย้ายไปด้วยกันทั้งรายการ · สำเร็จทั้งหมดหรือไม่เปลี่ยนเลย
export async function moveLinesToProject(projectId: number, assetIds: number[], reason: string, actor: string) {
  need(await one('SELECT 1 FROM projects WHERE id = ?', projectId), 'ไม่พบโครงการ');
  const why = reason.replace(/\s+/g, ' ').trim().slice(0, 300);
  need(why, 'ใส่เหตุผลก่อน');
  const ids = [...new Set(assetIds.filter(n => Number.isInteger(n) && n > 0))].slice(0, 2000);
  need(ids.length, 'เลือกของอย่างน้อย 1 ชิ้น');
  const lines = await all<{ acq: number; from: number | null }>(
    `SELECT DISTINCT q.id AS acq, q.project_id AS "from" FROM assets a JOIN acquisitions q ON q.id = a.acquisition_id
     WHERE a.id IN (${ids.map(() => '?').join(', ')}) AND a.status <> 'cancelled' AND COALESCE(q.project_id, 0) <> ?`,
    ...ids,
    projectId,
  );
  need(lines.length, 'ของที่เลือกอยู่ในโครงการนี้แล้ว');
  return tx(async () => {
    let pieces = 0;
    for (const l of lines) pieces += await moveLine(l.acq, l.from, projectId, why, actor, 'ย้ายเข้าโครงการ');
    return { lines: lines.length, pieces };
  });
}

// ---------- สาขา / ห้อง / ผู้ถือครอง (แบบ ข: เปลี่ยนได้เลย ลงประวัติการย้าย) ----------
export async function moveDirect(assetId: number, to: { orgId: number; locationId: number | null; custodian: string | null }, reason: string, actor: string): Promise<string[]> {
  const a = await one<{ org_unit_id: number; location_id: number | null; custodian: string | null; status: string }>('SELECT org_unit_id, location_id, custodian, status FROM assets WHERE id = ?', assetId);
  need(a, 'ไม่พบครุภัณฑ์');
  need(a!.status !== 'cancelled', 'รายการนี้ถูกยกเลิก (บันทึกผิด) แก้ไม่ได้');
  need(await one("SELECT 1 FROM org_units WHERE id = ? AND level = 'branch'", to.orgId), 'เลือกสาขา');
  if (to.locationId) need(await one("SELECT 1 FROM locations WHERE id = ? AND level IN ('building', 'room') AND deleted_at IS NULL", to.locationId), 'ไม่พบอาคาร/ห้องที่เลือก');
  const custodian = to.custodian?.replace(/\s+/g, ' ').trim().slice(0, 120) || null;
  const kinds: { kind: 'transfer' | 'room' | 'holder'; label: string }[] = [];
  if (a!.org_unit_id !== to.orgId) kinds.push({ kind: 'transfer', label: 'สาขา' });
  if ((a!.location_id ?? null) !== (to.locationId ?? null)) kinds.push({ kind: 'room', label: 'สถานที่' });
  if ((a!.custodian ?? null) !== custodian) kinds.push({ kind: 'holder', label: 'ผู้ถือครอง' });
  if (!kinds.length) return [];
  need(!await one("SELECT 1 FROM movements WHERE asset_id = ? AND status = 'requested'", assetId), 'ชิ้นนี้มีคำขอโอน/ย้ายรออนุมัติอยู่ จัดการคำขอนั้นก่อน');
  await tx(async () => {
    const at = now();
    for (const k of kinds)
      await run(
        `INSERT INTO movements (asset_id, kind, from_org_unit_id, to_org_unit_id, from_location_id, to_location_id, from_custodian, to_custodian, note, status, requested_by, decided_by, created_at, decided_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'done', ?, ?, ?, ?)`,
        assetId, k.kind,
        k.kind === 'transfer' ? a!.org_unit_id : null, k.kind === 'transfer' ? to.orgId : null,
        k.kind === 'room' ? a!.location_id : null, k.kind === 'room' ? to.locationId : null,
        k.kind === 'holder' ? a!.custodian : null, k.kind === 'holder' ? custodian : null,
        `แก้ในหน้าแก้ไข: ${reason}`, actor, actor, at, at,
      );
    await run('UPDATE assets SET org_unit_id = ?, location_id = ?, custodian = ? WHERE id = ?', to.orgId, to.locationId, custodian, assetId);
    await audit(actor, 'เปลี่ยนสาขา/สถานที่/ผู้ถือครอง', assetId, { reason, kinds: kinds.map(k => k.label) });
  });
  return kinds.map(k => k.label);
}

// ---------- รูป: 1 รูป ไม่เกิน 4 MB · ย่อ + หมุนตามกล้อง + ลบพิกัด GPS (sharp ไม่เก็บ metadata เดิม) ----------
// scope: piece = ชิ้นนี้ · line = ใช้ร่วมทั้งรายการจัดซื้อ (ชิ้นไหนมีรูปของตัวเองใช้รูปของตัวเอง)
// ตรวจชนิด/ขนาด แล้วย่อเป็น WebP (ใช้ทั้งหน้าแก้ไขและหน้าเพิ่มครุภัณฑ์)
export async function photoWebp(file: File): Promise<Buffer> {
  need(file.size <= PHOTO_MAX, `รูปใหญ่ ${(file.size / 1048576).toFixed(1)} MB เกิน 4 MB ลองย่อรูปก่อน`);
  need(PHOTO_TYPES.includes(file.type), 'ใช้ได้เฉพาะรูป JPEG PNG หรือ WebP');
  try {
    return await sharp(Buffer.from(await file.arrayBuffer()))
      .rotate()
      .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();
  } catch {
    throw new Error('เปิดไฟล์รูปไม่ได้ ไฟล์อาจเสีย');
  }
}
// หน้าเพิ่มครุภัณฑ์: รูปร่วมของรายการจัดซื้อที่เพิ่งเพิ่ม (ยังไม่มีรูปเดิม) · ลงประวัติที่ชิ้นแรกของรายการ
export async function setNewLinePhoto(acquisitionId: number, buf: Buffer, actor: string) {
  const first = await one<{ id: number | null }>('SELECT MIN(id) AS id FROM assets WHERE acquisition_id = ?', acquisitionId);
  fs.mkdirSync(UPLOADS(), { recursive: true });
  const name = `line-${acquisitionId}-${Date.now()}.webp`;
  fs.writeFileSync(path.join(UPLOADS(), name), buf);
  await tx(async () => {
    await run('UPDATE acquisitions SET photo = ? WHERE id = ?', name, acquisitionId);
    if (first?.id) await audit(actor, 'เพิ่มรูป', first.id, { scope: 'line', bytes: buf.length });
  });
}
export async function savePhoto(assetId: number, file: File, scope: 'piece' | 'line', actor: string) {
  const buf = await photoWebp(file);
  const a = await one<{ photo: string | null; acquisition_id: number; line_photo: string | null }>(
    'SELECT a.photo, a.acquisition_id, q.photo AS line_photo FROM assets a JOIN acquisitions q ON q.id = a.acquisition_id WHERE a.id = ?',
    assetId,
  );
  need(a, 'ไม่พบครุภัณฑ์');
  fs.mkdirSync(UPLOADS(), { recursive: true });
  const name = scope === 'piece' ? `asset-${assetId}-${Date.now()}.webp` : `line-${a!.acquisition_id}-${Date.now()}.webp`;
  fs.writeFileSync(path.join(UPLOADS(), name), buf);
  const old = scope === 'piece' ? a!.photo : a!.line_photo;
  await tx(async () => {
    if (scope === 'piece') await run('UPDATE assets SET photo = ? WHERE id = ?', name, assetId);
    else await run('UPDATE acquisitions SET photo = ? WHERE id = ?', name, a!.acquisition_id);
    await audit(actor, old ? 'เปลี่ยนรูป' : 'เพิ่มรูป', assetId, { scope, bytes: buf.length });
  });
  if (old) fs.rmSync(path.join(UPLOADS(), old), { force: true }); // รูปเดิมลบทิ้ง ประวัติยังบอกว่าใครเปลี่ยนเมื่อไร
  return buf.length;
}
export async function removePhoto(assetId: number, actor: string) {
  const a = await one<{ photo: string | null }>('SELECT photo FROM assets WHERE id = ?', assetId);
  need(a?.photo, 'ชิ้นนี้ไม่มีรูปของตัวเอง');
  await tx(async () => {
    await run('UPDATE assets SET photo = NULL WHERE id = ?', assetId);
    await audit(actor, 'เอารูปออก', assetId, { scope: 'piece' });
  });
  fs.rmSync(path.join(UPLOADS(), a!.photo!), { force: true });
}
