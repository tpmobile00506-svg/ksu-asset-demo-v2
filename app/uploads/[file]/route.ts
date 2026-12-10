// รูปถ่ายจากการตรวจนับ และรูปครุภัณฑ์ · เก็บในฐานข้อมูล (lib/files.ts) · รับเฉพาะชื่อไฟล์ที่ระบบตั้งเอง
// รูปเก่าที่เคยเก็บในโฟลเดอร์ data/uploads ของเครื่องนี้ (ก่อนย้ายเข้าฐานข้อมูล 10 ธ.ค. 2569) ยังเปิดได้
import fs from 'node:fs';
import path from 'node:path';
import { getFile } from '@/lib/files';

export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const file = (await params).file;
  if (!/^check-\d+-\d+-\d+\.[a-z]{2,5}$/.test(file) && !/^(asset|line)-\d+-\d+\.webp$/.test(file)) return new Response('not found', { status: 404 });
  const headers = (type: string) => ({ 'Content-Type': type, 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
  const saved = await getFile(file);
  // ส่งกลับเฉพาะชนิดรูปที่ปลอดภัย (ไม่ส่ง SVG ที่ฝังสคริปต์ได้)
  if (saved) return new Response(new Uint8Array(saved.bytes), { headers: headers(/^image\/(jpeg|png|webp|gif|heic|heif)$/.test(saved.mime) ? saved.mime : 'application/octet-stream') });
  const old = path.join(process.cwd(), 'data', 'uploads', file);
  if (!fs.existsSync(old)) return new Response('not found', { status: 404 });
  const ext = path.extname(file).slice(1);
  return new Response(fs.readFileSync(old), { headers: headers(`image/${ext === 'jpg' ? 'jpeg' : ext}`) });
}
