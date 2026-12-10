'use server';
// คำสั่งหน้าตั้งค่า: เพิ่ม/แก้/ลบ สาขาและหมวดครุภัณฑ์ (เช็กสิทธิ์ที่เซิร์ฟเวอร์ทุกคำสั่ง ไม่ใช่แค่ซ่อนปุ่ม)
// ทำได้: ผู้ดูแลระบบ และเจ้าหน้าที่พัสดุมหาวิทยาลัย (สิทธิ์เดียวกับตั้งอายุการใช้งาน · canSetup)
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { canSetup, session } from '@/lib/session';
import { addBranch, addCategory, deleteBranch, deleteCategory, editBranch, editCategory } from '@/lib/setup-admin';

const text = (v: FormDataEntryValue | null, max = 300) => String(v ?? '').trim().slice(0, max);

// ผิดกฎ → กลับหน้าตั้งค่าพร้อม ?error= · สำเร็จ → ?saved= · เลื่อนกลับไปที่การ์ดเดิม (#branches / #categories)
// keep: ช่องของฟอร์ม "เพิ่ม" ที่ส่งกลับไปเติมให้เหมือนเดิมเมื่อผิดกฎ (ไม่ต้องพิมพ์ใหม่)
async function act(form: FormData, anchor: string, fn: (actor: string) => Promise<string>, keep: string[] = []) {
  const s = await session();
  let key = 'saved';
  let msg: string;
  try {
    if (!canSetup(s)) throw new Error('จัดการสาขาและหมวดได้เฉพาะผู้ดูแลระบบหรือเจ้าหน้าที่พัสดุมหาวิทยาลัย');
    msg = await fn(s.label);
  } catch (e: any) {
    key = 'error';
    msg = e?.message ?? 'ทำรายการไม่สำเร็จ';
  }
  revalidatePath('/', 'layout');
  const q = new URLSearchParams({ [key]: msg, in: anchor });
  if (key === 'error') for (const k of keep) q.set(`new_${k}`, text(form.get(k), 120));
  redirect(`/settings?${q.toString()}#${anchor}`);
}

// แถวสาขา: ปุ่ม "บันทึก" (op=save) หรือ "ลบ" (op=delete) อยู่ในฟอร์มเดียวกัน
export async function branchRowAction(form: FormData) {
  return act(form, 'branches', async actor => {
    const id = Number(form.get('id'));
    if (text(form.get('op')) === 'delete') return `ลบสาขา ${(await deleteBranch(actor, id)).abbr} แล้ว`;
    const r = await editBranch(actor, id, { abbr: text(form.get('abbr'), 12), name: text(form.get('name'), 120) });
    return r.changed ? `บันทึกสาขา ${r.abbr} แล้ว` : `สาขา ${r.abbr} ไม่มีอะไรเปลี่ยน`;
  });
}
export async function addBranchAction(form: FormData) {
  return act(form, 'branches', async actor => {
    const r = await addBranch(actor, { code: text(form.get('code'), 8), abbr: text(form.get('abbr'), 12), name: text(form.get('name'), 120) });
    return `เพิ่มสาขา ${r.abbr} แล้ว · เลือกสาขานี้ได้ในฟอร์มเพิ่มครุภัณฑ์ ตัวกรองทะเบียน และไฟล์นำเข้า`;
  }, ['code', 'abbr', 'name']);
}

export async function categoryRowAction(form: FormData) {
  return act(form, 'categories', async actor => {
    const id = Number(form.get('id'));
    if (text(form.get('op')) === 'delete') return `ลบหมวด "${(await deleteCategory(actor, id)).name}" แล้ว`;
    const r = await editCategory(actor, id, { short: text(form.get('short'), 30), name: text(form.get('name'), 120), life: Number(form.get('life')) });
    return r.changed ? `บันทึกหมวด "${r.name}" แล้ว` : `หมวด "${r.name}" ไม่มีอะไรเปลี่ยน`;
  });
}
export async function addCategoryAction(form: FormData) {
  return act(form, 'categories', async actor => {
    const r = await addCategory(actor, { code: text(form.get('code'), 2), short: text(form.get('short'), 30), name: text(form.get('name'), 120), life: Number(form.get('life')) });
    return `เพิ่มหมวด "${r.name}" แล้ว`;
  }, ['code', 'short', 'name', 'life']);
}
