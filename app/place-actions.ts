'use server';
// คำสั่งหน้าจัดการอาคาร / ห้อง (เช็กที่เซิร์ฟเวอร์ทุกคำสั่ง ไม่ใช่แค่ซ่อนเมนู)
// พัสดุคณะ/พัสดุ ม. ทำได้ทุกคำสั่ง · ผู้รับผิดชอบสาขา (18 พ.ย. 2569) แก้ชื่ออาคาร เพิ่มห้อง แก้ชื่อห้อง ได้เฉพาะอาคารที่สาขาตัวเองดูแล
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { one } from '@/lib/db';
import { placeEdit, session } from '@/lib/session';
import { addRoom, assignAlias, deleteRoom, mergeBuildings, moveRoom, renameRoom, restoreRoom, saveBuilding } from '@/lib/places-admin';

const text = (v: FormDataEntryValue | null, max = 300) => String(v ?? '').trim().slice(0, max);
const num = (v: FormDataEntryValue | null) => (Number(v) > 0 ? Number(v) : null);
const th = (n: number) => n.toLocaleString('th-TH');

// ผิดกฎ → กลับหน้าเดิมพร้อม ?error= · สำเร็จ → กลับพร้อม ?saved=
// branchOk: คำสั่งนี้ผู้รับผิดชอบสาขาทำได้ไหม · own = id หน่วยงานของสาขา (ส่งต่อให้ lib/places-admin เช็กว่าเป็นอาคารที่ดูแล)
async function act(form: FormData, fn: (actor: string, own?: number) => Promise<string>, branchOk = false) {
  const s = await session();
  const to = text(form.get('back')) || '/locations/manage';
  let key = 'saved';
  let msg: string;
  try {
    const mode = placeEdit(s);
    if (!mode) throw new Error('จัดการอาคารและห้องได้เฉพาะเจ้าหน้าที่พัสดุ และผู้รับผิดชอบสาขา (อาคารที่สาขาดูแล)');
    if (mode === 'own' && !branchOk) throw new Error('คำสั่งนี้ทำได้เฉพาะเจ้าหน้าที่พัสดุ ผู้รับผิดชอบสาขาแก้ชื่ออาคาร เพิ่มห้อง และแก้ชื่อห้องได้');
    const own = mode === 'own' ? (await one<{ id: number }>('SELECT id FROM org_units WHERE code = ?', s.branch))?.id ?? -1 : undefined;
    msg = await fn(s.label, own);
  } catch (e: any) {
    key = 'error';
    msg = e?.message ?? 'ทำรายการไม่สำเร็จ';
  }
  revalidatePath('/', 'layout');
  const url = new URL(to, 'http://local');
  url.searchParams.delete('saved');
  url.searchParams.delete('error');
  url.searchParams.set(key, msg);
  redirect(url.pathname + url.search + (key === 'saved' && text(form.get('anchor')) ? `#${text(form.get('anchor'))}` : ''));
}

export async function saveBuildingAction(form: FormData) {
  return act(
    form,
    async (actor, own) => {
      const id = num(form.get('id'));
      const name = text(form.get('name'), 120);
      await saveBuilding(actor, id, { name, number: text(form.get('number'), 10), orgId: num(form.get('org')) }, own);
      return id ? `บันทึกอาคาร "${name}" แล้ว` : `เพิ่มอาคาร "${name}" แล้ว`;
    },
    true,
  );
}
export async function mergeBuildingsAction(form: FormData) {
  return act(form, async actor => {
    const r = await mergeBuildings(actor, Number(form.get('from')), Number(form.get('to')));
    return `รวมอาคารแล้ว: ย้ายห้อง ${th(r.rooms)} ห้อง รวมกับห้องเดิม ${th(r.merged)} ห้อง ของที่ไม่ระบุห้อง ${th(r.pieces)} ชิ้น`;
  });
}
export async function addRoomAction(form: FormData) {
  return act(
    form,
    async (actor, own) => {
      await addRoom(actor, Number(form.get('building')), text(form.get('number'), 10), text(form.get('name'), 120), own);
      return 'เพิ่มห้องแล้ว';
    },
    true,
  );
}
export async function renameRoomAction(form: FormData) {
  return act(
    form,
    async (actor, own) => {
      await renameRoom(actor, Number(form.get('id')), text(form.get('number'), 10), text(form.get('name'), 120), own);
      return 'แก้ชื่อห้องแล้ว';
    },
    true,
  );
}
export async function moveRoomAction(form: FormData) {
  return act(form, async actor => {
    const r = await moveRoom(actor, Number(form.get('id')), Number(form.get('to')));
    return r === 'merged' ? 'ย้ายห้องแล้ว อาคารปลายทางมีห้องชื่อนี้อยู่ จึงรวมเป็นห้องเดียว' : 'ย้ายห้องไปอาคารที่เลือกแล้ว';
  });
}
export async function deleteRoomAction(form: FormData) {
  return act(form, async actor => {
    const n = await deleteRoom(actor, Number(form.get('id')), num(form.get('target')));
    return n ? `ลบห้องแล้ว ย้ายของ ${th(n)} ชิ้น และลงประวัติการย้ายทุกชิ้น` : 'ลบห้องแล้ว (ไม่มีของในห้อง)';
  });
}
export async function restoreRoomAction(form: FormData) {
  return act(form, async actor => {
    await restoreRoom(actor, Number(form.get('id')));
    return 'คืนห้องแล้ว (ของที่ย้ายออกไปตอนลบ ไม่ได้ย้ายกลับ)';
  });
}
export async function assignAliasAction(form: FormData) {
  return act(form, async actor => {
    const n = await assignAlias(actor, text(form.get('raw'), 300), Number(form.get('place')));
    return `ระบุสถานที่แล้ว ย้ายของที่เขียนข้อความนี้ ${th(n)} ชิ้น`;
  });
}
