import type { Metadata } from 'next';
import './globals.css';
import Nav from '@/components/nav';
import RoleSwitcher from '@/components/role-switcher';
import { UserRound } from 'lucide-react';
import SmoothScroll from '@/components/smooth-scroll';
import { ROLES, ROLE_ORDER, session } from '@/lib/session';
import { all, one } from '@/lib/db';

export const metadata: Metadata = {
  title: 'ระบบครุภัณฑ์ · คณะวิศวกรรมศาสตร์และเทคโนโลยีอุตสาหกรรม',
  description: 'ระบบทะเบียนครุภัณฑ์ คณะวิศวกรรมศาสตร์และเทคโนโลยีอุตสาหกรรม มหาวิทยาลัยกาฬสินธุ์',
};
export const dynamic = 'force-dynamic';

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const s = await session();
  const branches = await all<{ code: string; abbr: string; name: string }>("SELECT code, abbr, name FROM org_units WHERE level = 'branch' AND code <> 'UNK' ORDER BY id");
  const holders = (await all<{ custodian: string }>('SELECT DISTINCT custodian FROM assets WHERE custodian IS NOT NULL ORDER BY custodian')).map(r => r.custodian);
  // ฐานข้อมูลที่สร้างด้วย npm run db:sample (เว็บออนไลน์ให้คนอื่นดู) บอกว่าเป็นข้อมูลจำลอง ไม่ใช่ไฟล์ของคณะ
  const sample = !!(await one("SELECT 1 FROM audit_log WHERE entity = 'etl' AND action = 'สร้างข้อมูลจำลอง'"));
  // โครงหน้าแบบเว็บหลัก: เมนูข้าง #101f3c มีโลโก้คณะ + การ์ดผู้ใช้ด้านล่าง · หัวเว็บสีกรมท่า #0f172a สูง 64px
  return (
    <html lang="th">
      <body className="min-h-screen antialiased">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-blue-700 focus:shadow-lg">
          ข้ามไปเนื้อหา
        </a>
        <SmoothScroll />
        <div className="lg:flex">
          <aside className="flex flex-col bg-[#101f3c] text-white lg:sticky lg:top-0 lg:h-screen lg:w-64 lg:shrink-0">
            <div className="flex items-center gap-3 border-b border-slate-800/80 px-4 py-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-700/60 bg-white p-1.5 shadow-sm">
                <img src="/logo-faculty.png" alt="คณะวิศวกรรมศาสตร์และเทคโนโลยีอุตสาหกรรม" className="h-full w-full object-contain" />
              </div>
              <div className="min-w-0">
                <strong className="block truncate text-[15px] font-bold leading-tight text-white">ระบบครุภัณฑ์</strong>
                <small className="mt-0.5 block truncate text-xs font-medium text-slate-300">คณะวิศวกรรมศาสตร์ฯ</small>
                <small className="block truncate text-xs leading-tight text-slate-300">มหาวิทยาลัยกาฬสินธุ์</small>
              </div>
            </div>
            <div className="side-scroll min-h-0 flex-1 overflow-y-auto pt-2">
              <Nav />
            </div>
            <div className="hidden border-t border-slate-800/80 p-3 lg:block">
              <div className="flex items-start gap-2.5 rounded-lg border border-slate-700/60 bg-slate-800/90 p-2">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white shadow-sm">
                  <UserRound size={16} />
                </div>
                <div className="min-w-0 flex-1 leading-tight">
                  <div className="text-xs font-bold text-slate-100">{s.label}</div>
                  <div className="mt-0.5 text-xs leading-snug text-slate-300">{ROLES[s.role].can.join(' · ')}</div>
                </div>
              </div>
              <div className="px-1 pt-2 text-xs leading-relaxed text-slate-400">{sample ? 'ข้อมูลจำลองสำหรับทดลองใช้ ไม่ใช่ข้อมูลจริงของคณะ' : 'ข้อมูลจากไฟล์ "ครุภัณฑ์คงเหลือ ณ 30 ก.ย. 2569" (ส่ง 29 ต.ค. 69)'}</div>
            </div>
          </aside>
          <div className="flex min-w-0 flex-1 flex-col">
            <header className="sticky top-0 z-20 flex min-h-16 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-slate-800 bg-[#0f172a] px-4 py-2 text-white sm:px-7">
              <b className="truncate text-xs font-semibold tracking-wide sm:hidden">ระบบครุภัณฑ์ · คณะวิศวกรรมฯ</b>
              <b className="hidden truncate text-[14px] font-semibold tracking-wide sm:block">
                ระบบบริหารจัดการครุภัณฑ์ · คณะวิศวกรรมศาสตร์และเทคโนโลยีอุตสาหกรรม มหาวิทยาลัยกาฬสินธุ์
              </b>
              <RoleSwitcher
                role={s.role}
                branch={s.branch}
                holder={s.holder}
                roles={ROLE_ORDER.map(key => ({ key, label: ROLES[key].label }))}
                branches={branches}
                holders={holders}
              />
            </header>
            <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1680px] px-4 pb-12 pt-5 sm:px-8 sm:pt-7">{children}</main>
          </div>
        </div>
      </body>
    </html>
  );
}
