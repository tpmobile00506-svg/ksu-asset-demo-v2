'use server';
// คำสั่งบันทึกของเดโม: ทุกคำสั่งเขียนประวัติ (audit_log) และตรวจสิทธิ์ตามบทบาทก่อนเสมอ
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { all, insert, one, run, tx } from '@/lib/db';
import { putFile } from '@/lib/files';
import { ROLES, branchScoped, canCheck, canRequest, canSetup, session, type RoleKey, type Session } from '@/lib/session';
import { damageYearChoices } from '@/lib/format';
import { REAL_COLS, REAL_JOIN } from '@/lib/queries';
import { bkkDate, checkFinish, openRepair } from '@/lib/repairs';

const now = () => new Date().toISOString();
const text = (v: FormDataEntryValue | null, max = 300) => String(v ?? '').trim().slice(0, max);
async function audit(actor: string, action: string, entity: string, id: number | null, detail: unknown) {
  await run('INSERT INTO audit_log (at, actor, action, entity, entity_id, detail) VALUES (?, ?, ?, ?, ?, ?)', now(), actor, action, entity, id, JSON.stringify(detail));
}
function need(ok: boolean, message: string) {
  if (!ok) throw new Error(message);
}
const isRedirect = (e: any) => String(e?.digest ?? '').startsWith('NEXT_REDIRECT');
// คำสั่งจากฟอร์ม: ถ้าผิดกฎ กลับไปหน้าเดิมพร้อมข้อความ (ไม่ใช่หน้าจอ error) · redirect ของ Next ต้องปล่อยผ่าน
// ทั้งคำสั่งอยู่ใน transaction เดียว (Serializable): ตรวจแล้วเขียนไม่ชนกับคนอื่น และพังกลางทางไม่เหลือข้อมูลครึ่งๆ
// (ตอนใช้ SQLite แบบ sync ไม่มีคำขออื่นแทรกกลางคำสั่ง แต่ PostgreSQL แบบ async แทรกได้)
// redirect ที่เรียกในคำสั่ง = ทำสำเร็จ → เก็บไว้ commit ก่อนแล้วค่อยส่งต่อ (ถ้าโยนออกใน transaction จะถูกยกเลิก)
async function guard(form: FormData, fn: () => Promise<void>) {
  const back = text(form.get('back'), 300) || '/';
  let error: string | null = null;
  let done: unknown = null;
  try {
    await tx(async () => {
      done = null;
      try {
        await fn();
      } catch (e) {
        if (!isRedirect(e)) throw e;
        done = e;
      }
    });
  } catch (e: any) {
    error = e?.message ?? 'ทำรายการไม่สำเร็จ';
  }
  if (done) throw done;
  if (error) {
    // กลับหน้าเดิม (คงตัวกรองเดิมไว้) พร้อมข้อความ
    const url = new URL(back, 'http://local');
    url.searchParams.set('error', error);
    redirect(url.pathname + url.search);
  }
}
// ผู้ใช้คนนี้ทำรายการกับครุภัณฑ์ชิ้นนี้ได้ไหม: บทบาทต้องทำรายการนี้ได้ (allow) + ของต้องอยู่ในขอบเขตของตัวเอง
// บทบาทที่ดูอย่างเดียว (คนทั่วไป ผู้บริหาร หัวหน้าสาขา Admin) ไม่ผ่านตั้งแต่ข้อแรก
async function canTouch(assetId: number, allow: (s: Session) => boolean = canRequest) {
  const s = await session();
  need(allow(s), `${s.label}ทำรายการนี้ไม่ได้ (ดูอย่างเดียว)`);
  const a = await one<{ code: string; custodian: string | null; status: string }>(
    'SELECT o.code, a.custodian, a.status FROM assets a JOIN org_units o ON o.id = a.org_unit_id WHERE a.id = ?',
    assetId,
  );
  need(!!a, 'ไม่พบครุภัณฑ์');
  need(a!.status !== 'cancelled', 'รายการนี้ถูกยกเลิก (บันทึกผิด) ทำรายการไม่ได้');
  if (branchScoped(s.role)) need(a!.code === s.branch, `${s.label}จัดการได้เฉพาะครุภัณฑ์ของสาขาตัวเอง`);
  if (s.role === 'holder') need(!!s.holder && a!.custodian === s.holder, 'ผู้ถือครองจัดการได้เฉพาะของที่ตัวเองถือครอง');
  return s;
}
// ชื่อผู้ทำรายการที่ลงประวัติ · ผู้ถือครองใช้ชื่อตัวเอง
const whoOf = (s: Session) => (s.role === 'holder' && s.holder ? `${s.holder} (ผู้ถือครอง)` : s.label);

export async function setRole(form: FormData) {
  const c = await cookies();
  const role = text(form.get('role')) as RoleKey;
  if (ROLES[role]) c.set('demo_role', role, { path: '/', sameSite: 'lax', httpOnly: true });
  const branch = text(form.get('branch'));
  if (branch) c.set('demo_branch', branch, { path: '/', sameSite: 'lax', httpOnly: true });
  const holder = text(form.get('holder'));
  if (holder) c.set('demo_holder', holder, { path: '/', sameSite: 'lax', httpOnly: true });
  revalidatePath('/', 'layout');
}

// ---------- การเคลื่อนย้าย (โอน / ย้ายห้อง / เปลี่ยนผู้ถือครอง) ----------
async function doRequestMovement(form: FormData) {
  const assetId = Number(form.get('asset_id'));
  const s = await canTouch(assetId);
  const kind = text(form.get('kind'));
  need(['transfer', 'room', 'holder'].includes(kind), 'ประเภทการเคลื่อนย้ายไม่ถูกต้อง');
  const a = (await one<{ org_unit_id: number; location_id: number | null; custodian: string | null }>('SELECT org_unit_id, location_id, custodian FROM assets WHERE id = ?', assetId))!;
  const toOrg = kind === 'transfer' ? Number(form.get('to_org')) || null : null;
  const toLoc = kind === 'room' ? Number(form.get('to_location')) || null : null;
  const toHolder = kind === 'holder' ? text(form.get('to_custodian'), 120) : null;
  need(kind !== 'transfer' || (!!toOrg && toOrg !== a.org_unit_id), 'เลือกหน่วยงานปลายทางที่ไม่ใช่หน่วยงานเดิม');
  need(kind !== 'room' || (!!toLoc && toLoc !== a.location_id), 'เลือกห้องปลายทางที่ไม่ใช่ห้องเดิม');
  need(kind !== 'holder' || !!toHolder, 'ระบุชื่อผู้ถือครองใหม่');
  need(
    !await one("SELECT 1 FROM movements WHERE asset_id = ? AND status = 'requested'", assetId),
    'ชิ้นนี้มีคำขอเคลื่อนย้ายรออนุมัติอยู่แล้ว',
  );
  const id = Number(
    await insert(
      `INSERT INTO movements (asset_id, kind, from_org_unit_id, to_org_unit_id, from_location_id, to_location_id, from_custodian, to_custodian, doc_ref, note, status, requested_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'requested', ?, ?)`,
      assetId, kind, a.org_unit_id, toOrg, a.location_id, toLoc, a.custodian, toHolder,
      text(form.get('doc_ref'), 80) || null, text(form.get('note')) || null, s.label, now(),
    ),
  );
  await audit(s.label, 'ขอเคลื่อนย้าย', 'asset', assetId, { movement: id, kind, toOrg, toLoc, toHolder });
  revalidatePath(`/assets/${assetId}`);
  revalidatePath('/movements');
}

async function doDecideMovement(form: FormData) {
  const s = await session();
  need(s.role === 'faculty' || s.role === 'univ', 'เจ้าหน้าที่พัสดุคณะหรือมหาวิทยาลัยเป็นผู้อนุมัติการเคลื่อนย้าย');
  const id = Number(form.get('id'));
  const approve = form.get('decision') === 'approve';
  const m = await one<any>("SELECT * FROM movements WHERE id = ? AND status = 'requested'", id);
  need(!!m, 'คำขอนี้ถูกพิจารณาไปแล้ว');
  await tx(async () => {
    await run("UPDATE movements SET status = ?, decided_by = ?, decided_at = ? WHERE id = ?", approve ? 'approved' : 'rejected', s.label, now(), id);
    if (approve) {
      if (m.kind === 'transfer') await run('UPDATE assets SET org_unit_id = ? WHERE id = ?', m.to_org_unit_id, m.asset_id);
      if (m.kind === 'room') await run('UPDATE assets SET location_id = ? WHERE id = ?', m.to_location_id, m.asset_id);
      if (m.kind === 'holder') await run('UPDATE assets SET custodian = ? WHERE id = ?', m.to_custodian, m.asset_id);
    }
    await audit(s.label, approve ? 'อนุมัติการเคลื่อนย้าย' : 'ไม่อนุมัติการเคลื่อนย้าย', 'asset', m.asset_id, { movement: id });
  });
  revalidatePath('/movements');
  revalidatePath(`/assets/${m.asset_id}`);
}

// ---------- ชำรุด → คณะกรรมการ → อนุมัติ → จำหน่าย ----------
async function doReportDamage(form: FormData) {
  const assetId = Number(form.get('asset_id'));
  const s = await canTouch(assetId);
  need(!await one("SELECT 1 FROM disposal_cases WHERE asset_id = ? AND stage NOT IN ('disposed', 'cancelled')", assetId), 'ชิ้นนี้มีเรื่องชำรุด/จำหน่ายค้างอยู่แล้ว');
  need(!await openRepair(assetId), 'ชิ้นนี้กำลังซ่อมอยู่ · ถ้าซ่อมไม่ได้ ให้กด "ซ่อมไม่ได้" ในกล่องกำลังซ่อมก่อน');
  // อาการไม่บังคับ: เจ้าหน้าที่ขอให้เปิดช่องไว้ ไม่ล็อก (ประชุม 15 พ.ย. 69)
  const reason = text(form.get('reason')) || null;
  // แยกบัญชีชำรุดตามปีงบ: เลือกได้ปีปัจจุบันหรือปีที่แล้ว
  const year = Number(form.get('year'));
  need(damageYearChoices(new Date()).includes(year), 'เลือกปีงบประมาณที่แจ้งชำรุด');
  const who = whoOf(s);
  await tx(async () => {
    const id = Number(
      await insert("INSERT INTO disposal_cases (asset_id, stage, reported_year, reason, created_at) VALUES (?, 'reported', ?, ?, ?)", assetId, year, reason, now()),
    );
    await run("INSERT INTO disposal_events (case_id, stage, actor, note, at) VALUES (?, 'reported', ?, ?, ?)", id, who, reason, now());
    await run("UPDATE assets SET status = 'damaged' WHERE id = ?", assetId);
    await audit(who, 'แจ้งชำรุด', 'asset', assetId, { case: id, year, reason });
  });
  revalidatePath(`/assets/${assetId}`);
  revalidatePath('/disposals');
  revalidatePath('/inventory/[id]', 'page'); // รายการ "พบชำรุด · รอแจ้งชำรุด" ในหน้ารอบตรวจนับ
}

// งานซ่อม (18 พ.ย. 2569 ผู้ใช้เลือก: แจ้งซ่อม → กำลังซ่อม → ซ่อมเสร็จ ไม่ต้องรออนุมัติ)
// ทำได้คนเดียวกับที่ขอเคลื่อนย้าย/แจ้งชำรุดได้ (canTouch) · แจ้งซ่อมได้เฉพาะของที่ใช้งานอยู่และยังไม่ได้ซ่อมอยู่
async function doStartRepair(form: FormData) {
  const assetId = Number(form.get('asset_id'));
  const s = await canTouch(assetId);
  need((await one<{ status: string }>('SELECT status FROM assets WHERE id = ?', assetId))!.status === 'active', 'แจ้งซ่อมได้เฉพาะของที่ใช้งานอยู่');
  need(!await openRepair(assetId), 'ชิ้นนี้กำลังซ่อมอยู่แล้ว');
  const symptom = text(form.get('symptom')) || null;
  const shop = text(form.get('shop'), 120) || null;
  const who = whoOf(s);
  await tx(async () => {
    const id = Number(
      await insert('INSERT INTO repairs (asset_id, symptom, shop, reported_by, reported_at) VALUES (?, ?, ?, ?, ?)', assetId, symptom, shop, who, now()),
    );
    await audit(who, 'แจ้งซ่อม', 'asset', assetId, { repair: id, symptom, shop });
  });
  revalidatePath(`/assets/${assetId}`);
  revalidatePath('/assets');
  // กลับหน้าเดิมแบบไม่มี ?error ค้าง (ถ้าก่อนหน้ากรอกผิดมา)
  redirect(`/assets/${assetId}#repair`);
}
// ปิดงานซ่อม: decision = fixed (ซ่อมเสร็จ กลับมาใช้งาน) หรือ failed (ซ่อมไม่ได้ → ไปแจ้งชำรุดต่อที่กล่องชำรุด)
async function doFinishRepair(form: FormData) {
  const assetId = Number(form.get('asset_id'));
  const s = await canTouch(assetId);
  const r = await openRepair(assetId);
  need(!!r, 'ชิ้นนี้ไม่ได้อยู่ระหว่างซ่อม');
  const failed = text(form.get('decision')) === 'failed';
  const { costSatang, doneDate } = checkFinish(
    { cost: text(form.get('cost'), 40), date: text(form.get('done_date'), 10) },
    bkkDate(new Date(r!.reported_at)),
    bkkDate(new Date()),
  );
  const shop = text(form.get('shop'), 120) || r!.shop;
  const note = text(form.get('note')) || null;
  const who = whoOf(s);
  await tx(async () => {
    const done = await run(
      'UPDATE repairs SET result = ?, cost_satang = ?, shop = ?, note = ?, done_date = ?, done_by = ?, done_at = ? WHERE id = ? AND result IS NULL',
      failed ? 'failed' : 'fixed', costSatang, shop, note, doneDate, who, now(), r!.id,
    );
    need(Number(done.changes) === 1, 'งานซ่อมนี้ถูกปิดไปแล้ว ลองโหลดหน้าใหม่');
    // ชื่อช่องห้ามใช้ cost/changes (หน้าประวัติแปลเป็น "แก้ราคา")
    await audit(who, failed ? 'ซ่อมไม่ได้' : 'ซ่อมเสร็จ', 'asset', assetId, { repair: r!.id, costSatang, shop, note, doneDate });
  });
  revalidatePath(`/assets/${assetId}`);
  revalidatePath('/assets');
  redirect(failed ? `/assets/${assetId}?repair=failed#damage` : `/assets/${assetId}#repair`);
}

const NEXT: Record<string, { to: string; roles: RoleKey[]; who: string }> = {
  reported: { to: 'committee', roles: ['faculty', 'univ'], who: 'เจ้าหน้าที่พัสดุคณะ' },
  committee: { to: 'approved', roles: ['univ'], who: 'เจ้าหน้าที่พัสดุมหาวิทยาลัย (ตามมติคณะกรรมการ)' },
  approved: { to: 'disposed', roles: ['univ'], who: 'เจ้าหน้าที่พัสดุมหาวิทยาลัย' },
};
async function doAdvanceDisposal(form: FormData) {
  const s = await session();
  const id = Number(form.get('id'));
  const c = await one<any>('SELECT * FROM disposal_cases WHERE id = ?', id);
  need(!!c, 'ไม่พบเรื่อง');
  const cancel = form.get('decision') === 'repairable';
  const step = NEXT[c.stage];
  need(!!step, 'เรื่องนี้สิ้นสุดแล้ว');
  need(step.roles.includes(s.role), `ขั้นนี้ทำโดย${step.who}`);
  const note = text(form.get('note'));
  const method = text(form.get('method'));
  if (step.to === 'disposed') need(['sell', 'exchange', 'transfer', 'convert', 'destroy'].includes(method), 'เลือกวิธีจำหน่าย');
  await tx(async () => {
    if (cancel) {
      // คณะกรรมการเห็นว่ายังซ่อมได้ → ปิดเรื่อง ของกลับมาใช้งาน
      await run("UPDATE disposal_cases SET stage = 'cancelled', committee_result = ? WHERE id = ?", note || 'ซ่อมได้ ไม่ต้องจำหน่าย', id);
      await run("INSERT INTO disposal_events (case_id, stage, actor, note, at) VALUES (?, 'cancelled', ?, ?, ?)", id, s.label, note || 'ซ่อมได้', now());
      await run("UPDATE assets SET status = 'active' WHERE id = ?", c.asset_id);
    } else {
      await run('UPDATE disposal_cases SET stage = ?, method = COALESCE(?, method), doc_ref = COALESCE(?, doc_ref), committee_result = COALESCE(?, committee_result) WHERE id = ?',
        step.to, method || null, text(form.get('doc_ref'), 80) || null, c.stage === 'committee' ? note || 'เห็นควรจำหน่าย' : null, id);
      await run('INSERT INTO disposal_events (case_id, stage, actor, note, at) VALUES (?, ?, ?, ?, ?)', id, step.to, s.label, note || null, now());
      const status = step.to === 'disposed' ? (method === 'convert' ? 'converted' : 'disposed') : 'pending_disposal';
      await run('UPDATE assets SET status = ? WHERE id = ?', status, c.asset_id);
    }
    await audit(s.label, cancel ? 'คณะกรรมการ: ซ่อมได้' : `จำหน่าย: ${step.to}`, 'asset', c.asset_id, { case: id, method, note });
  });
  revalidatePath('/disposals');
  revalidatePath(`/assets/${c.asset_id}`);
}

// ---------- ตรวจนับประจำปี ----------
async function doOpenRound(form: FormData) {
  const s = await session();
  need(s.role === 'faculty' || s.role === 'univ', 'เจ้าหน้าที่พัสดุเป็นผู้เปิดรอบตรวจนับ');
  need(!await one("SELECT 1 FROM inventory_rounds WHERE status = 'open'"), 'มีรอบตรวจนับเปิดอยู่แล้ว');
  const name = text(form.get('name'), 120) || 'ตรวจนับประจำปีงบประมาณ 2569';
  const id = Number(await insert("INSERT INTO inventory_rounds (name, fiscal_year, status, created_at) VALUES (?, 2569, 'open', ?)", name, now()));
  await audit(s.label, 'เปิดรอบตรวจนับ', 'round', id, { name });
  redirect(`/inventory/${id}`);
}
async function doCloseRound(form: FormData) {
  const s = await session();
  need(s.role === 'faculty' || s.role === 'univ', 'เจ้าหน้าที่พัสดุเป็นผู้ปิดรอบตรวจนับ');
  const id = Number(form.get('id'));
  await run("UPDATE inventory_rounds SET status = 'closed' WHERE id = ?", id);
  await audit(s.label, 'ปิดรอบตรวจนับ', 'round', id, {});
  revalidatePath(`/inventory/${id}`);
}
// บันทึกผลตรวจ 1 ชิ้น: ผล + รูปถ่าย + พิกัด GPS (จากมือถือ)
export async function recordCheck(form: FormData): Promise<{ ok: boolean; message: string }> {
  try {
    const roundId = Number(form.get('round_id'));
    const assetId = Number(form.get('asset_id'));
    const s = await canTouch(assetId, canCheck);
    const result = text(form.get('result'));
    need(['found', 'missing', 'damaged'].includes(result), 'เลือกผลตรวจ');
    let photo: string | null = null;
    const file = form.get('photo');
    if (file && typeof file === 'object' && 'size' in file && file.size > 0) {
      need(file.size <= 4 * 1024 * 1024, 'รูปต้องไม่เกิน 4 MB'); // บน Vercel ส่งไฟล์ได้ไม่เกิน 4.5 MB ต่อครั้ง
      need(/^image\/(jpeg|png|webp|gif|heic|heif)$/.test(file.type), 'ไฟล์ต้องเป็นรูป JPG PNG WEBP หรือ HEIC');
      photo = `check-${roundId}-${assetId}-${Date.now()}.${file.type.split('/')[1]?.replace(/[^a-z]/g, '') || 'jpg'}`;
      await putFile(photo, file.type, Buffer.from(await file.arrayBuffer())); // เก็บในฐานข้อมูล (บน Vercel เขียนดิสก์ไม่ได้)
    }
    const lat = Number(form.get('lat')) || null;
    const lng = Number(form.get('lng')) || null;
    // ผลตรวจ + สถานะของ + ประวัติ เขียนพร้อมกันทั้งหมดหรือไม่เขียนเลย
    await tx(async () => {
      need(!!await one("SELECT 1 FROM inventory_rounds WHERE id = ? AND status = 'open'", roundId), 'รอบตรวจนับปิดแล้ว');
      await run(
        `INSERT INTO inventory_checks (round_id, asset_id, result, photo, lat, lng, checked_by, checked_at, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(round_id, asset_id) DO UPDATE SET result = excluded.result, photo = COALESCE(excluded.photo, inventory_checks.photo), lat = excluded.lat, lng = excluded.lng,
         checked_by = excluded.checked_by, checked_at = excluded.checked_at, note = excluded.note`,
        roundId, assetId, result, photo, lat, lng, s.label, now(), text(form.get('note')) || null,
      );
      if (result === 'missing') await run("UPDATE assets SET status = 'missing' WHERE id = ? AND status = 'active'", assetId);
      if (result === 'found') await run("UPDATE assets SET status = 'active' WHERE id = ? AND status = 'missing'", assetId);
      await audit(s.label, 'บันทึกตรวจนับ', 'asset', assetId, { round: roundId, result, photo: !!photo, gps: lat !== null });
    });
    revalidatePath(`/inventory/${roundId}`);
    return { ok: true, message: 'บันทึกแล้ว' };
  } catch (e: any) {
    return { ok: false, message: e.message ?? 'บันทึกไม่สำเร็จ' };
  }
}
// หาครุภัณฑ์จากค่าที่สแกน: ลิงก์ QR ของระบบ / รหัสใหม่ / รหัสเดิม
export async function lookupAsset(scanned: string) {
  const raw = scanned.trim();
  const code = decodeURIComponent(raw.match(/\/a\/([^/?#]+)/)?.[1] ?? raw);
  const hit =
    await one<{ id: number }>('SELECT id FROM assets WHERE asset_code = ?', code) ??
    await one<{ id: number }>('SELECT asset_id AS id FROM asset_legacy_codes WHERE code = ?', code);
  if (!hit) return null;
  return one<{ id: number; asset_code: string; name: string; location: string | null; status: string; legacy: string | null; real_k: number | null; real_n: number | null }>(
    `SELECT a.id, a.asset_code, a.name, l.path AS location, a.status, ${REAL_COLS} FROM assets a LEFT JOIN locations l ON l.id = a.location_id ${REAL_JOIN} WHERE a.id = ?`,
    hit.id,
  );
}

// ---------- ตั้งค่า: อายุการใช้งานต่อหมวด ----------
async function doUpdateLifeYears(form: FormData) {
  const s = await session();
  need(canSetup(s), 'เจ้าหน้าที่พัสดุมหาวิทยาลัยหรือผู้ดูแลระบบเป็นผู้ตั้งค่าอายุการใช้งาน');
  const rows = await all<{ id: number; life_years: number }>('SELECT id, life_years FROM categories');
  await tx(async () => {
    for (const c of rows) {
      const v = Number(form.get(`life_${c.id}`));
      if (Number.isInteger(v) && v >= 1 && v <= 50 && v !== c.life_years) {
        await run('UPDATE categories SET life_years = ? WHERE id = ?', v, c.id);
        await audit(s.label, 'แก้อายุการใช้งาน', 'category', c.id, { from: c.life_years, to: v });
      }
    }
  });
  revalidatePath('/', 'layout');
}

// ---------- คำสั่งที่หน้าเว็บเรียก ----------
export async function requestMovement(form: FormData) {
  return guard(form, () => doRequestMovement(form));
}
export async function decideMovement(form: FormData) {
  return guard(form, () => doDecideMovement(form));
}
export async function reportDamage(form: FormData) {
  return guard(form, () => doReportDamage(form));
}
export async function startRepair(form: FormData) {
  return guard(form, () => doStartRepair(form));
}
export async function finishRepair(form: FormData) {
  return guard(form, () => doFinishRepair(form));
}
export async function advanceDisposal(form: FormData) {
  return guard(form, () => doAdvanceDisposal(form));
}
export async function openRound(form: FormData) {
  return guard(form, () => doOpenRound(form));
}
export async function closeRound(form: FormData) {
  return guard(form, () => doCloseRound(form));
}
export async function updateLifeYears(form: FormData) {
  return guard(form, () => doUpdateLifeYears(form));
}
