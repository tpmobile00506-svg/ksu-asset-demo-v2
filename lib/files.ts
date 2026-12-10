// ไฟล์ที่ผู้ใช้อัปโหลด (รูปถ่าย · ไฟล์ Excel ที่รอนำเข้า) เก็บในตาราง stored_files (bytea) แบบเว็บหลัก
// เพราะบน Vercel เขียนดิสก์ไม่ได้ · รูปเก่าที่เคยเก็บใน data/uploads ของเครื่องนี้ยังเปิดได้ (app/uploads/[file]/route.ts)
import { one, run } from './db';

export async function putFile(name: string, mime: string, bytes: Buffer) {
  await run(
    'INSERT INTO stored_files (name, mime, bytes, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (name) DO UPDATE SET mime = EXCLUDED.mime, bytes = EXCLUDED.bytes, created_at = EXCLUDED.created_at',
    name, mime, bytes, new Date().toISOString(),
  );
}
export async function getFile(name: string): Promise<{ mime: string; bytes: Buffer } | null> {
  const r = await one<{ mime: string; bytes: Uint8Array }>('SELECT mime, bytes FROM stored_files WHERE name = ?', name);
  return r ? { mime: r.mime, bytes: Buffer.from(r.bytes) } : null;
}
export const hasFile = async (name: string) => !!(await one('SELECT 1 FROM stored_files WHERE name = ?', name));
export async function deleteFile(name: string) {
  await run('DELETE FROM stored_files WHERE name = ?', name);
}
// เปลี่ยนชื่อ = จองไฟล์: คนที่เปลี่ยนได้ก่อนเป็นคนทำต่อ อีกคนได้ false (กันกดนำเข้าซ้ำพร้อมกัน)
export async function renameFile(from: string, to: string): Promise<boolean> {
  return (await run('UPDATE stored_files SET name = ? WHERE name = ?', to, from)).changes > 0;
}
// ไฟล์ Excel ที่รอนำเข้า: imports/<token>.xlsx · กำลังนำเข้า .working · นำเข้าแล้ว .done (เก็บไว้เป็นหลักฐาน)
export const importName = (token: string, state: '' | '.working' | '.done' = '') => `imports/${token}${state}.xlsx`;
// ไฟล์ที่ตรวจแล้วแต่ไม่ได้กดนำเข้าเกิน 1 วัน ลบทิ้ง
export async function purgePendingImports() {
  await run("DELETE FROM stored_files WHERE name ~ '^imports/[a-f0-9]{32}[.]xlsx$' AND created_at < ?", new Date(Date.now() - 86_400_000).toISOString());
}
