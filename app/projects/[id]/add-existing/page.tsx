// ใส่ของที่มีอยู่เข้าโครงการ (18 พ.ย. 2569 ตามตัวอย่าง 15 ขั้น 4) · เฉพาะเจ้าหน้าที่พัสดุ
// เลือกหลายชิ้นพร้อมกัน ใส่เหตุผลครั้งเดียว · ชิ้นที่ซื้อพร้อมกัน (รายการจัดซื้อเดียวกัน) ย้ายด้วยกันทั้งรายการ
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Card, PageHeader, NoAccess } from '@/components/ui';
import PullIntoProject, { type Candidate } from '@/components/pull-into-project';
import { all, one } from '@/lib/db';
import { REAL_COLS, REAL_JOIN } from '@/lib/queries';
import { canManageAssets, session } from '@/lib/session';

export default async function AddExisting({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await session();
  if (!canManageAssets(s))
    return <NoAccess title="ใส่ของเข้าโครงการ">ใส่ของเข้าโครงการได้เฉพาะเจ้าหน้าที่พัสดุคณะหรือมหาวิทยาลัย</NoAccess>;
  const p = await one<{ id: number; name: string; fiscal_year: number | null; fund: string | null }>(
    'SELECT p.id, p.name, p.fiscal_year, f.name AS fund FROM projects p LEFT JOIN fund_sources f ON f.id = p.fund_source_id WHERE p.id = ?',
    Number(id),
  );
  if (!p) notFound();
  // ของที่ยังไม่อยู่ในโครงการนี้ (ที่อยู่โครงการอื่นก็ย้ายได้ แต่บอกไว้ให้เห็น)
  const candidates = await all<Candidate>(
    `SELECT a.id, a.name, ${REAL_COLS}, a.asset_code, o.code AS org, a.cost_satang AS cost, a.acquisition_id AS acq,
       a.piece_no AS k, a.piece_count AS n, op.name AS other
     FROM assets a JOIN org_units o ON o.id = a.org_unit_id JOIN acquisitions q ON q.id = a.acquisition_id
     LEFT JOIN projects op ON op.id = q.project_id ${REAL_JOIN}
     WHERE a.status <> 'cancelled' AND COALESCE(q.project_id, 0) <> ? ORDER BY q.project_id IS NOT NULL, a.asset_code`,
    p.id,
  );
  return (
    <>
      <div className="mb-2 text-sm">
        <Link href={`/projects/${p.id}`} className="inline-flex min-h-9 items-center rounded-md text-brand-700 hover:underline">
          ← หน้าโครงการ
        </Link>
      </div>
      <PageHeader
        title="ใส่ของที่มีอยู่เข้าโครงการ"
        sub={
          <>
            <b className="text-slate-800">{p.name}</b>
            {p.fiscal_year ? ` · ปีงบ ${p.fiscal_year}` : ''}
            {p.fund ? ` · ${p.fund}` : ''} · ของที่ลงทะเบียนไว้แล้ว เลือกได้หลายชิ้น ใส่เหตุผลครั้งเดียว
          </>
        }
      />
      <Card>
        <PullIntoProject projectId={p.id} candidates={candidates} orgs={await all("SELECT code, abbr, name FROM org_units WHERE level = 'branch' ORDER BY id")} />
      </Card>
    </>
  );
}
