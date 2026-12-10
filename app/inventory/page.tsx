import Link from 'next/link';
import { Card, ErrorBanner, PageHeader, btnPrimary, input } from '@/components/ui';
import { all } from '@/lib/db';
import { n } from '@/lib/format';
import { session } from '@/lib/session';
import { openRound } from '@/app/actions';

export default async function Inventory({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const s = await session();
  const rounds = await all<{ id: number; name: string; status: string; created_at: string; checked: number }>(
    'SELECT r.*, (SELECT COUNT(*) FROM inventory_checks k WHERE k.round_id = r.id) AS checked FROM inventory_rounds r ORDER BY r.id DESC',
  );
  const live = (await all<{ n: number }>("SELECT COUNT(*) n FROM assets WHERE status NOT IN ('disposed', 'converted', 'cancelled')"))[0].n;
  return (
    <>
      <PageHeader title="ตรวจนับประจำปี" sub="สแกน QR ด้วยมือถือ บันทึกผล พบ / ไม่พบ / ชำรุด พร้อมรูปถ่ายและพิกัด GPS · ดูความคืบหน้าแยกตามอาคารและห้อง" />
      <ErrorBanner error={error} />
      {(s.role === 'faculty' || s.role === 'univ') && (
        <Card title="เปิดรอบตรวจนับใหม่" className="mb-4">
          <form action={openRound} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="back" value="/inventory" />
            <label className="block w-full max-w-md text-xs text-slate-600">
              ชื่อรอบ
              <input name="name" defaultValue="ตรวจนับประจำปีงบประมาณ 2569" className={`${input} mt-1`} />
            </label>
            <button className={btnPrimary}>เปิดรอบ</button>
          </form>
          <p className="mt-2 text-xs text-slate-500">ทุกชิ้นที่ยังใช้งาน ({n(live)} ชิ้น) อยู่ในรอบ · ชิ้นที่เพิ่ม/แยกหลังเปิดรอบก็ตรวจได้ เพราะรอบตรวจตามทะเบียนปัจจุบัน</p>
        </Card>
      )}
      <Card title="รอบตรวจนับ">
        {rounds.length ? (
          <ul className="divide-y divide-slate-100">
            {rounds.map(r => (
              <li key={r.id} className="flex items-center justify-between py-3">
                <div>
                  <Link href={`/inventory/${r.id}`} className="py-1 font-medium text-brand-700 hover:underline">
                    {r.name}
                  </Link>
                  <div className="text-xs text-slate-500">
                    {r.status === 'open' ? 'กำลังตรวจ' : 'ปิดแล้ว'} · เปิดเมื่อ {new Date(r.created_at).toLocaleDateString('th-TH')}
                  </div>
                </div>
                <div className="tabular text-sm">
                  {n(r.checked)} / {n(live)} ชิ้น
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">ยังไม่มีรอบตรวจนับ</p>
        )}
      </Card>
    </>
  );
}
