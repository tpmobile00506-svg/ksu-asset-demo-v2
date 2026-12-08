// รูปถ่ายจากการตรวจนับ และรูปครุภัณฑ์ (เก็บใน data/uploads) · รับเฉพาะชื่อไฟล์ที่ระบบตั้งเอง กันอ่านไฟล์นอกโฟลเดอร์
import fs from 'node:fs';
import path from 'node:path';

export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const file = (await params).file;
  if (!/^check-\d+-\d+-\d+\.[a-z]{2,5}$/.test(file) && !/^(asset|line)-\d+-\d+\.webp$/.test(file)) return new Response('not found', { status: 404 });
  const full = path.join(process.cwd(), 'data', 'uploads', file);
  if (!fs.existsSync(full)) return new Response('not found', { status: 404 });
  const ext = path.extname(file).slice(1);
  return new Response(fs.readFileSync(full), { headers: { 'Content-Type': `image/${ext === 'jpg' ? 'jpeg' : ext}`, 'Cache-Control': 'private, max-age=3600' } });
}
