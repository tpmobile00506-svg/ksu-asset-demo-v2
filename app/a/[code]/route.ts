// ลิงก์ใน QR: /a/<หมายเลขใหม่> → หน้าข้อมูลครุภัณฑ์ (รับหมายเลขเดิมได้ด้วย)
import { NextResponse } from 'next/server';
import { one } from '@/lib/db';

export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const code = decodeURIComponent((await params).code);
  const hit =
    await one<{ id: number }>('SELECT id FROM assets WHERE asset_code = ?', code) ??
    await one<{ id: number }>('SELECT asset_id AS id FROM asset_legacy_codes WHERE code = ?', code);
  return NextResponse.redirect(new URL(hit ? `/assets/${hit.id}` : `/assets?q=${encodeURIComponent(code)}`, req.url));
}
