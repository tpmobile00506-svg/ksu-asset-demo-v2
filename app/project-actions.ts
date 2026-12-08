'use server';
// คำสั่งหน้าโครงการ · เฉพาะเจ้าหน้าที่พัสดุคณะและพัสดุมหาวิทยาลัย (เช็กที่เซิร์ฟเวอร์ทุกคำสั่ง)
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { canManageAssets, session } from '@/lib/session';
import { saveEntries, updateProject, type EntryInput, type EntryResult } from '@/lib/projects';
import { moveLinesToProject, photoWebp, setNewLinePhoto } from '@/lib/asset-edit';
import type { Problem } from '@/lib/entry-rules';

const text = (v: FormDataEntryValue | null, max = 300) => String(v ?? '').trim().slice(0, max);

export async function updateProjectAction(form: FormData) {
  const s = await session();
  const id = Number(form.get('id'));
  let key = 'saved';
  let msg: string;
  try {
    if (!canManageAssets(s)) throw new Error('แก้โครงการได้เฉพาะเจ้าหน้าที่พัสดุคณะหรือมหาวิทยาลัย');
    const lines = await updateProject(s.label, id, {
      name: text(form.get('name')),
      fiscalYear: text(form.get('fiscal_year'), 4),
      fund: text(form.get('fund'), 120),
      method: text(form.get('method'), 60),
      contractNo: text(form.get('contract_no'), 80),
      budget: text(form.get('budget'), 30),
      reason: text(form.get('reason')),
    });
    msg = `บันทึกแล้ว มีผลกับทั้ง ${lines.toLocaleString('th-TH')} รายการในโครงการ`;
  } catch (e: any) {
    key = 'error';
    msg = e?.message ?? 'บันทึกไม่สำเร็จ';
  }
  revalidatePath('/', 'layout');
  redirect(`/projects/${id}?${key}=${encodeURIComponent(msg)}${key === 'error' ? '&edit=1' : ''}`);
}

// หน้าเพิ่มครุภัณฑ์หน้าเดียว: ไม่อยู่ในโครงการ / โครงการที่มีอยู่ / สร้างโครงการใหม่ + หลายรายการ
// form: input = EntryInput (JSON) · photo-<ลำดับการ์ด เริ่ม 0> = รูปของการ์ดนั้น (ไม่บังคับ · รูปร่วมทั้งรายการจัดซื้อ)
export async function saveEntriesAction(form: FormData): Promise<EntryResult> {
  const failed = (problems: Problem[]): EntryResult => ({ ok: false, problems, projectId: null, firstId: null, lines: 0, pieces: 0, total: 0, over: null, acquisitionIds: [] });
  try {
    const s = await session();
    if (!canManageAssets(s)) throw new Error('เพิ่มครุภัณฑ์ได้เฉพาะเจ้าหน้าที่พัสดุคณะหรือมหาวิทยาลัย');
    const input = JSON.parse(String(form.get('input') ?? '{}')) as EntryInput;
    if (!Array.isArray(input.lines)) throw new Error('ข้อมูลไม่ครบ ลองโหลดหน้าใหม่');
    // รูปตรวจและย่อก่อน: รูปไหนใช้ไม่ได้ ยังไม่บันทึกอะไรเลย
    const photos: (Buffer | null)[] = [];
    const bad: Problem[] = [];
    for (let i = 0; i < Math.min(input.lines.length, 50); i++) {
      const f = form.get(`photo-${i}`);
      if (!f || typeof f !== 'object' || !f.size) {
        photos.push(null);
        continue;
      }
      try {
        photos.push(await photoWebp(f));
      } catch (e: any) {
        photos.push(null);
        bad.push({ row: i + 1, level: 'error', field: 'photo', message: `รายการที่ ${i + 1}: ${e?.message ?? 'ใช้รูปนี้ไม่ได้'}` });
      }
    }
    if (bad.length) return failed(bad);
    const r = await saveEntries(s.label, input);
    if (r.ok) {
      for (const [i, acq] of r.acquisitionIds.entries()) {
        const buf = photos[i];
        if (!buf) continue;
        try {
          await setNewLinePhoto(acq, buf, s.label);
        } catch {
          r.problems.push({ row: i + 1, level: 'warning', field: 'photo', message: `รายการที่ ${i + 1}: บันทึกของแล้ว แต่เก็บรูปไม่สำเร็จ ใส่รูปใหม่ในหน้าแก้ไข` });
        }
      }
      revalidatePath('/', 'layout');
    }
    return r;
  } catch (e: any) {
    return failed([{ level: 'error', field: '', message: e?.message ?? 'บันทึกไม่สำเร็จ' }]);
  }
}

// ใส่ของที่มีอยู่เข้าโครงการ (เลือกหลายชิ้น ใส่เหตุผลครั้งเดียว) · ซื้อพร้อมกันย้ายด้วยกันทั้งรายการ
export async function moveIntoProjectAction(projectId: number, assetIds: number[], reason: string): Promise<{ ok: boolean; message: string }> {
  try {
    const s = await session();
    if (!canManageAssets(s)) throw new Error('ย้ายเข้าโครงการได้เฉพาะเจ้าหน้าที่พัสดุคณะหรือมหาวิทยาลัย');
    const r = await moveLinesToProject(projectId, assetIds, reason, s.label);
    revalidatePath('/', 'layout');
    return { ok: true, message: `ใส่เข้าโครงการแล้ว ${r.pieces.toLocaleString('th-TH')} ชิ้น (${r.lines.toLocaleString('th-TH')} รายการจัดซื้อ)` };
  } catch (e: any) {
    return { ok: false, message: e?.message ?? 'บันทึกไม่สำเร็จ' };
  }
}
