import type { Metadata } from 'next';
import './globals.css';
import Nav from '@/components/nav';
import RoleSwitcher from '@/components/role-switcher';
import { ROLES, ROLE_ORDER, session } from '@/lib/session';
import { all } from '@/lib/db';

export const metadata: Metadata = {
  title: 'ระบบครุภัณฑ์ · คณะวิศวกรรมศาสตร์และเทคโนโลยีอุตสาหกรรม',
  description: 'ระบบทะเบียนครุภัณฑ์ คณะวิศวกรรมศาสตร์และเทคโนโลยีอุตสาหกรรม มหาวิทยาลัยกาฬสินธุ์',
};
export const dynamic = 'force-dynamic';

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const s = await session();
  const branches = await all<{ code: string; abbr: string; name: string }>("SELECT code, abbr, name FROM org_units WHERE level = 'branch' AND code <> 'UNK' ORDER BY id");
  const holders = (await all<{ custodian: string }>('SELECT DISTINCT custodian FROM assets WHERE custodian IS NOT NULL ORDER BY custodian')).map(r => r.custodian);
  return (
    <html lang="th">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;500;600;700&display=swap" rel="stylesheet" />
      </head>
      <body className="min-h-screen antialiased">
        <div className="lg:flex">
          <aside className="bg-brand-900 text-white lg:sticky lg:top-0 lg:h-screen lg:w-64 lg:shrink-0">
            <div className="px-5 pb-3 pt-5">
              <div className="text-lg font-bold leading-tight">ระบบครุภัณฑ์</div>
              <div className="text-xs text-blue-200">คณะวิศวกรรมศาสตร์ฯ ม.กาฬสินธุ์</div>
            </div>
            <Nav />
            <div className="hidden px-5 pt-4 text-[11px] leading-relaxed text-blue-200/80 lg:block">
              ข้อมูลจากไฟล์ "ครุภัณฑ์คงเหลือ ณ 30 ก.ย. 2569" (ส่ง 29 ต.ค. 69)
            </div>
          </aside>
          <div className="min-w-0 flex-1">
            <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 bg-brand-700 px-5 py-2.5 text-white shadow">
              <div className="text-sm">
                <span className="font-semibold">{s.label}</span>
                <span className="ml-2 text-blue-100">· {ROLES[s.role].can.join(' · ')}</span>
              </div>
              <RoleSwitcher
                role={s.role}
                branch={s.branch}
                holder={s.holder}
                roles={ROLE_ORDER.map(key => ({ key, label: ROLES[key].label }))}
                branches={branches}
                holders={holders}
              />
            </header>
            <main className="mx-auto max-w-7xl p-4 sm:p-6">{children}</main>
          </div>
        </div>
      </body>
    </html>
  );
}
