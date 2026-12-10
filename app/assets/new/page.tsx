// หน้าเพิ่มครุภัณฑ์หน้าเดียว (18 พ.ย. 2569 ตามตัวอย่าง 15): ของทั่วไปและของในโครงการใช้หน้านี้หน้าเดียว
// ?project=<id> = มาจากหน้าโครงการ (เลือกโครงการไว้ให้) · ?project=new = สร้างโครงการใหม่ (ปุ่มในหน้ารายการโครงการ)
import Link from 'next/link';
import { FileSpreadsheet } from 'lucide-react';
import { Card, PageHeader, btnGhost, NoAccess } from '@/components/ui';
import AddAssetsForm, { type ProjectOption } from '@/components/add-assets-form';
import { all } from '@/lib/db';
import { canManageAssets, session } from '@/lib/session';
import { fundNames } from '@/lib/asset-entry';
import { REPORT_YEAR } from '@/lib/format';

export default async function NewAsset({ searchParams }: { searchParams: Promise<{ project?: string }> }) {
  const sp = await searchParams;
  const s = await session();
  if (!canManageAssets(s))
    return <NoAccess title="เพิ่มครุภัณฑ์">เพิ่มครุภัณฑ์ได้เฉพาะเจ้าหน้าที่พัสดุคณะหรือมหาวิทยาลัย</NoAccess>;
  // โครงการ + ยอดที่มีอยู่แล้ว (ใช้กับแถบงบ)
  const projects = await all<ProjectOption>(
    `SELECT p.id, p.name, p.fiscal_year, f.name AS fund, p.budget_satang AS budget,
       COALESCE((SELECT SUM(a.cost_satang) FROM assets a JOIN acquisitions q ON q.id = a.acquisition_id WHERE q.project_id = p.id AND a.status <> 'cancelled'), 0) AS used,
       (SELECT COUNT(*) FROM acquisitions q WHERE q.project_id = p.id) AS lines,
       (SELECT COUNT(*) FROM assets a JOIN acquisitions q ON q.id = a.acquisition_id WHERE q.project_id = p.id AND a.status <> 'cancelled') AS pieces
     FROM projects p LEFT JOIN fund_sources f ON f.id = p.fund_source_id ORDER BY p.fiscal_year IS NULL, p.fiscal_year DESC, p.name`,
  );
  const pick = sp.project && projects.some(p => String(p.id) === sp.project) ? sp.project : '';
  const mode = sp.project === 'new' ? 'new' : pick ? 'old' : 'none';
  return (
    <>
      <div className="mb-2 text-sm">
        <Link href={pick ? `/projects/${pick}` : '/assets'} className="inline-flex min-h-9 items-center rounded-md text-brand-700 hover:underline">
          {pick ? '← หน้าโครงการ' : '← ทะเบียนครุภัณฑ์'}
        </Link>
      </div>
      <PageHeader
        title="เพิ่มครุภัณฑ์"
        sub="หน้าเดียวใช้ได้ทั้งของทั่วไปและของในโครงการ · ของหลายชนิดเพิ่มทีเดียวได้ · ระบบแยกเก็บทีละชิ้น ชิ้นละ 1 เลข เข้าทะเบียนทันที"
        actions={
          <Link href="/assets/import" className={btnGhost}>
            <FileSpreadsheet size={16} /> นำเข้าจาก Excel แทน
          </Link>
        }
      />
      <Card>
        <AddAssetsForm
          categories={await all("SELECT code, short, life_years FROM categories WHERE code <> '00' ORDER BY code")}
          orgs={await all("SELECT code, abbr, name FROM org_units WHERE level = 'branch' AND code <> 'UNK' ORDER BY id")}
          buildings={await all("SELECT id, name FROM locations WHERE level = 'building' AND deleted_at IS NULL ORDER BY name")}
          rooms={await all("SELECT id, parent_id, name FROM locations WHERE level = 'room' AND deleted_at IS NULL ORDER BY number IS NULL, number, name")}
          projects={projects}
          funds={await fundNames()}
          custodians={(await all<{ c: string }>('SELECT DISTINCT custodian AS c FROM assets WHERE custodian IS NOT NULL ORDER BY custodian')).map(r => r.c)}
          taken={(await all<{ code: string }>('SELECT code FROM asset_legacy_codes WHERE exact = 1')).map(r => r.code)}
          reportYear={REPORT_YEAR}
          initialMode={mode}
          initialProject={pick}
        />
      </Card>
    </>
  );
}
