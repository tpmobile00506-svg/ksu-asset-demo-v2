'use server';
// บันทึกการดำเนินการ (ผู้ใช้เลือกแบบ ข. 15 พ.ย. 2569)
// เพิ่มบันทึก: พัสดุคณะ / พัสดุ ม. ได้ทุกชิ้น · ผู้รับผิดชอบสาขาเฉพาะของสาขาตัวเอง · ผู้ถือครองดูอย่างเดียว
// ปิดงานค้าง: พัสดุคณะ / พัสดุ ม. เท่านั้น ต้องเขียนว่าทำอะไรไป · บันทึกแก้/ลบไม่ได้
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { all, insert, one, run, tx } from '@/lib/db';
import { canManageAssets, scopeSql, session } from '@/lib/session';
import { classifyNote, isLogType, normalizeNote, peopleIn, yearsIn, type LogType } from '@/etl/note-types';

const now = () => new Date().toISOString();
const text = (v: FormDataEntryValue | null, max = 300) => String(v ?? '').trim().slice(0, max);
async function audit(actor: string, action: string, assetId: number, detail: unknown) {
  await run("INSERT INTO audit_log (at, actor, action, entity, entity_id, detail) VALUES (?, ?, ?, 'asset', ?, ?)", now(), actor, action, assetId, JSON.stringify(detail));
}
// ผิดกฎ → กลับหน้าเดิมพร้อมข้อความ · สำเร็จ → กลับพร้อม ?saved=
async function back(form: FormData, fn: () => Promise<string>) {
  const to = text(form.get('back')) || '/logs';
  let key = 'saved',
    msg: string;
  try {
    msg = await fn();
  } catch (e: any) {
    key = 'error';
    msg = e?.message ?? 'บันทึกไม่สำเร็จ';
  }
  revalidatePath('/', 'layout');
  const url = new URL(to, 'http://local');
  url.searchParams.delete('saved');
  url.searchParams.delete('error');
  url.searchParams.set(key, msg);
  redirect(url.pathname + url.search + (key === 'saved' ? '#logs' : ''));
}

export async function addAssetLog(form: FormData) {
  return back(form, async () => {
    const s = await session();
    const assetId = Number(form.get('asset_id'));
    const scope = scopeSql(s);
    const a = await one<{ id: number; status: string }>(`SELECT a.id, a.status FROM assets a WHERE a.id = ? AND ${scope.sql}`, assetId, ...scope.params);
    if (!a) throw new Error('ไม่พบครุภัณฑ์ หรืออยู่นอกขอบเขตของคุณ');
    if (!(canManageAssets(s) || s.role === 'branch')) throw new Error('ผู้ถือครองดูบันทึกได้อย่างเดียว ให้แจ้งผู้รับผิดชอบสาขาหรือพัสดุ');
    const body = normalizeNote(text(form.get('text'), 1000));
    if (body.length < 3) throw new Error('เขียนบันทึก (อย่างน้อย 3 ตัวอักษร)');
    // ไม่ติ๊กประเภท = ระบบจัดให้จากคำในข้อความ
    const picked = form.getAll('types').map(String).filter(isLogType) as LogType[];
    const auto = classifyNote(body);
    const types = picked.length ? picked : auto.types;
    const yearText = text(form.get('year'), 4);
    const year = yearText ? Number(yearText) : null;
    if (year !== null && (!Number.isInteger(year) || year < 2500 || year > 2575)) throw new Error('ปีงบต้องเป็นปี พ.ศ. เช่น 2569');
    const years = year ? [year] : yearsIn(body);
    const peopleText = text(form.get('people'), 200);
    const people = peopleText || peopleIn(body).join(', ');
    await tx(async () => {
      const id = Number(
        await insert(
          `INSERT INTO asset_logs (asset_id, text, types, years, people, source, source_ref, status, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, 'web', NULL, ?, ?, ?)`,
          assetId, body, types.join(','), years.join(',') || null, people || null, types.includes('todo') ? 'open' : 'none', s.label, now(),
        ),
      );
      await audit(s.label, 'เพิ่มบันทึกการดำเนินการ', assetId, { log: id, types, text: body.slice(0, 120) });
    });
    return picked.length ? 'เพิ่มบันทึกแล้ว' : 'เพิ่มบันทึกแล้ว (ระบบจัดประเภทให้ แก้ไม่ได้ ถ้าผิดให้เขียนบันทึกใหม่พร้อมติ๊กประเภท)';
  });
}

// ปิดงานค้าง 1 รายการ หรือทั้งกลุ่ม (ข้อความเดียวกันที่ติดหลายชิ้น) · ปิดได้เฉพาะที่ยังเปิดและอยู่ในขอบเขต
export async function closeAssetLogs(form: FormData) {
  return back(form, async () => {
    const s = await session();
    if (!canManageAssets(s)) throw new Error('ปิดงานค้างได้เฉพาะเจ้าหน้าที่พัสดุคณะหรือมหาวิทยาลัย');
    const ids = text(form.get('ids'), 4000)
      .split(',')
      .map(Number)
      .filter(n => Number.isInteger(n) && n > 0);
    if (!ids.length) throw new Error('ไม่พบบันทึกที่จะปิด');
    const note = normalizeNote(text(form.get('done_note'), 500));
    if (note.length < 3) throw new Error('เขียนว่าทำอะไรไปแล้ว (อย่างน้อย 3 ตัวอักษร)');
    const scope = scopeSql(s);
    const open = await all<{ id: number; asset_id: number }>(
      `SELECT l.id, l.asset_id FROM asset_logs l JOIN assets a ON a.id = l.asset_id
        WHERE l.id IN (${ids.map(() => '?').join(',')}) AND l.status = 'open' AND ${scope.sql}`,
      ...ids,
      ...scope.params,
    );
    if (!open.length) throw new Error('งานนี้ปิดไปแล้ว หรือไม่ใช่งานค้าง');
    await tx(async () => {
      for (const l of open) {
        await run("UPDATE asset_logs SET status = 'done', done_note = ?, done_by = ?, done_at = ? WHERE id = ? AND status = 'open'", note, s.label, now(), l.id);
        await audit(s.label, 'ปิดงานค้างในบันทึก', l.asset_id, { log: l.id, note });
      }
    });
    return `ปิดงานค้างแล้ว ${open.length} รายการ`;
  });
}
