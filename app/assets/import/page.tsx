import Link from 'next/link';
import { Plus } from 'lucide-react';
import { Card, PageHeader, btnGhost } from '@/components/ui';
import ImportFlow from '@/components/import-flow';
import { canManageAssets, session } from '@/lib/session';

export default async function ImportAssets() {
  const s = await session();
  if (!canManageAssets(s))
    return <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-amber-900">นำเข้าครุภัณฑ์ได้เฉพาะเจ้าหน้าที่พัสดุคณะหรือมหาวิทยาลัย</div>;
  return (
    <>
      <div className="mb-2 text-sm">
        <Link href="/assets" className="text-brand-700 hover:underline">
          ← ทะเบียนครุภัณฑ์
        </Link>
      </div>
      <PageHeader
        title="นำเข้าครุภัณฑ์จาก Excel"
        sub="แม่แบบของระบบ หรือไฟล์ครุภัณฑ์คงเหลือของงานพัสดุทั้งไฟล์ (เพิ่มเฉพาะแถวใหม่) · ตรวจก่อนทุกครั้ง · นำเข้าครั้งเดียวทั้งชุด"
        actions={
          <Link href="/assets/new" className={btnGhost}>
            <Plus size={16} /> กรอกทีละรายการแทน
          </Link>
        }
      />
      <Card>
        <ImportFlow />
      </Card>
    </>
  );
}
