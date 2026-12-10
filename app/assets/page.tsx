import Link from 'next/link';
import { Card, CountChip, PageHeader, RealCode, ScrollCard, StatusBadge, TablePager, btnGhost, btnPrimary, input } from '@/components/ui';
import { categories, facetCounts, fundOptions, listAssets, listParam, orgUnits, placeLabel, registerCards, type Filters } from '@/lib/queries';
import { RegisterCardsRow } from '@/components/register-cards';
import { ActiveFilters, FacetChips, assetsHref, type ActiveTag } from '@/components/filter-chips';
import { LiveSearch } from '@/components/live-search';
import { branchScoped, canManageAssets, session } from '@/lib/session';
import { FileSpreadsheet, Plus } from 'lucide-react';
import { STATUS, baht, n } from '@/lib/format';
import { one } from '@/lib/db';

// สถานะแบบกลุ่ม (STATUS_GROUPS ใน lib/queries.ts) ใช้ทั้งช่องสถานะและแถว "กรองอยู่"
const STATUS_LABEL: Record<string, string> = { live: 'ใช้อยู่ทั้งหมด', problem: 'ชำรุด / กำลังซ่อม / รอจำหน่าย / ไม่พบ' };

export default async function Assets({ searchParams }: { searchParams: Promise<Filters> }) {
  const f = await searchParams;
  const s = await session();
  const r = await listAssets(s, f);
  const cards = await registerCards(s, f);
  const orgs = await orgUnits();
  // หัวหน้าสาขา / ผู้รับผิดชอบสาขา / คนตรวจนับ เห็นแค่ของสาขาตัวเอง (scopeSql) ช่องหน่วยงานจึงล็อกไว้ที่สาขานั้น
  const myOrg = branchScoped(s.role) ? orgs.find(o => o.code === s.branch) : undefined;
  const cats = await categories();
  const funds = await fundOptions();
  const loc = f.loc ? await one<{ path: string }>('SELECT path FROM locations WHERE id = ?', Number(f.loc)) : null;
  const group = f.group ? await one<{ name: string; kind: string }>('SELECT name, kind FROM asset_groups WHERE id = ?', Number(f.group)) : null;
  const project = f.project ? await one<{ name: string }>('SELECT name FROM projects WHERE id = ?', Number(f.project)) : null;
  const facets = await facetCounts(s, f);
  // ตัวกรองอื่นทั้งหมด (ไม่รวมคำค้นและเลขหน้า) ให้ช่องค้นหาแบบพิมพ์แล้วค้นเลยต่อท้ายคำค้นเอง
  const searchBase = new URLSearchParams(Object.entries({ ...f, q: undefined, page: undefined }).filter(([, v]) => v) as [string, string][]).toString();
  // แถว "กรองอยู่" (กด × เอาออกทีละอัน) · สาขาของผู้รับผิดชอบสาขาเป็นป้ายล็อก ลบไม่ได้
  const pickedOrgs = listParam(f.org);
  const pickedCats = listParam(f.cat);
  const tags: ActiveTag[] = [
    ...(myOrg ? [{ label: `สาขาของคุณ: ${myOrg.abbr}` }] : []),
    ...(f.q ? [{ label: `ค้น: ${f.q}`, href: assetsHref(f, { q: undefined }) }] : []),
    ...(myOrg ? [] : pickedOrgs).map(c => ({ label: `สาขา: ${orgs.find(o => o.code === c)?.abbr ?? c}`, href: assetsHref(f, { org: pickedOrgs.filter(x => x !== c).join(',') || undefined }) })),
    ...pickedCats.map(c => ({ label: `หมวด: ${cats.find(x => x.code === c)?.short ?? c}`, href: assetsHref(f, { cat: pickedCats.filter(x => x !== c).join(',') || undefined }) })),
    ...(f.fund ? [{ label: `งบ: ${funds.find(x => x.code === f.fund)?.name ?? f.fund}`, href: assetsHref(f, { fund: undefined }) }] : []),
    ...(f.status ? [{ label: `สถานะ: ${STATUS_LABEL[f.status] ?? STATUS[f.status]?.label ?? f.status}`, href: assetsHref(f, { status: undefined }) }] : []),
    ...(loc ? [{ label: `สถานที่: ${placeLabel(loc.path)}${f.here ? ' (ไม่ระบุห้อง)' : ''}`, href: assetsHref(f, { loc: undefined, here: undefined }) }] : []),
    ...(f.year ? [{ label: `ปีงบที่ได้มา: ${f.year === 'unknown' ? 'ไม่ทราบ' : f.year}`, href: assetsHref(f, { year: undefined }) }] : []),
    ...(group ? [{ label: `กลุ่ม: ${group.name}`, href: assetsHref(f, { group: undefined }) }] : []),
    ...(project ? [{ label: `โครงการ: ${project.name}`, href: assetsHref(f, { project: undefined }) }] : []),
  ];
  const qs = (p: number) => {
    const u = new URLSearchParams(Object.entries({ ...f, page: String(p) }).filter(([, v]) => v) as [string, string][]);
    return `/assets?${u}`;
  };
  return (
    <>
      <PageHeader
        title="ทะเบียนครุภัณฑ์"
        actions={
          canManageAssets(s) && (
            <>
              <Link href="/assets/import" className={btnGhost}>
                <FileSpreadsheet size={16} /> นำเข้า Excel
              </Link>
              <Link href="/assets/new" className={btnPrimary}>
                <Plus size={16} /> เพิ่มครุภัณฑ์
              </Link>
            </>
          )
        }
        sub={
          <>
            1 แถว = 1 ชิ้น · แสดงหมายเลขจริงที่ติดอยู่บนของ · ค้นด้วยหมายเลขจริงหรือรหัสในระบบ (ENG) ได้
          </>
        }
      />
      {/* มือถือ: ช่องค้นหาขึ้นก่อนการ์ดสรุป จะได้ไม่ต้องเลื่อนหา */}
      <div className="flex flex-col">
      <RegisterCardsRow c={cards} f={f} className="order-2 mb-4 md:order-none md:mb-3" />
      <Card className="order-1 mb-3 md:order-none md:mb-4">
        {/* key: กดการ์ดหรือลิงก์ที่เปลี่ยนตัวกรอง → สร้างฟอร์มใหม่ ช่องต่างๆ จะได้ขึ้นค่าตามที่กรองอยู่จริง */}
        {/* สาขากับหมวดเลือกด้วย chips ด้านล่าง (ได้หลายอัน) · ช่องที่ซ่อนไว้ทำให้กดค้นหาแล้ว chips ที่เลือกยังอยู่ */}
        {/* key ไม่รวมคำค้น: พิมพ์แล้วผลเปลี่ยน ฟอร์มไม่ถูกสร้างใหม่ ช่องค้นหาจึงไม่หลุดโฟกัส */}
        <form key={JSON.stringify({ ...f, q: undefined, page: undefined })} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5" action="/assets">
          <LiveSearch initial={f.q} base={searchBase} className={input} />
          {f.org && !myOrg && <input type="hidden" name="org" value={f.org} />}
          {f.cat && <input type="hidden" name="cat" value={f.cat} />}
          <select name="fund" defaultValue={f.fund ?? ''} className={input} aria-label="ประเภทงบ">
            <option value="">ทุกประเภทงบ</option>
            {funds.map(x => (
              <option key={x.code} value={x.code}>
                {x.name}
              </option>
            ))}
          </select>
          <select name="status" defaultValue={f.status ?? ''} className={input} aria-label="สถานะ">
            <option value="">ทุกสถานะ</option>
            <option value="live">{STATUS_LABEL.live}</option>
            <option value="problem">{STATUS_LABEL.problem}</option>
            {Object.entries(STATUS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
          <div className="flex gap-2">
            {f.loc && <input type="hidden" name="loc" value={f.loc} />}
            {f.here && <input type="hidden" name="here" value={f.here} />}
            {f.year && <input type="hidden" name="year" value={f.year} />}
            {f.group && <input type="hidden" name="group" value={f.group} />}
            {f.project && <input type="hidden" name="project" value={f.project} />}
            <button className={`${btnPrimary} flex-1`}>ค้นหา</button>
            <Link href="/assets" className={btnGhost}>
              ล้าง
            </Link>
          </div>
        </form>
        <div className="mt-3 grid gap-2.5">
          {/* ผู้รับผิดชอบสาขา/หัวหน้าสาขา/คนตรวจนับ เห็นแค่สาขาตัวเอง → ไม่มีแถวสาขา · หมวดใช้ได้ทุกบทบาท */}
          {!myOrg && (
            <FacetChips
              title="สาขา"
              facet="org"
              items={orgs.map(o => ({ code: o.code, label: o.abbr === '?' ? 'ไม่ทราบสาขา' : o.abbr, title: o.name }))}
              counts={facets.org.n}
              total={facets.org.all}
              f={f}
            />
          )}
          <FacetChips title="หมวด" facet="cat" items={cats.map(c => ({ code: c.code, label: c.short, title: c.name }))} counts={facets.cat.n} total={facets.cat.all} f={f} />
        </div>
        <ActiveFilters tags={tags} clearHref="/assets" />
      </Card>
      </div>
      {/* ผลการค้นอยู่ในการ์ดเดียว (แบบเว็บหลัก): หัวการ์ดมีจำนวน + ปุ่มเปลี่ยนหน้า · ตารางเลื่อนในกรอบของตัวเอง หัวตารางค้างไว้
          · ท้ายการ์ดมีปุ่มเปลี่ยนหน้าอีกชุด จึงไม่ต้องเลื่อนทั้งหน้าลงไปจนสุดเพื่อไปหน้าถัดไป (ผู้ใช้ติ 10 ธ.ค. 2569) */}
      <ScrollCard
        title="รายการครุภัณฑ์"
        meta={
          <>
            <CountChip>{n(r.total)} ชิ้น</CountChip>
            <span className="text-[13px] text-slate-600">
              ราคาทุนรวม <b className="tabular text-slate-900">{baht(r.value)}</b> บาท
            </span>
          </>
        }
        tools={<TablePager compact page={r.page} pages={r.pages} total={r.total} size={50} href={qs} />}
        footer={<TablePager page={r.page} pages={r.pages} total={r.total} size={50} unit="ชิ้น" href={qs} />}
        resetKey={qs(r.page)}
        maxH="md:max-h-[calc(100vh-15rem)] md:min-h-80"
      >
          <table className="w-full min-w-[860px] text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-600">
            <tr>
              <th className="px-3 py-2.5">รายการ / หมายเลขครุภัณฑ์</th>
              <th className="px-3 py-2.5">หน่วยงาน</th>
              <th className="px-3 py-2.5">หมวด</th>
              <th className="px-3 py-2.5">สถานที่</th>
              <th className="px-3 py-2.5 text-right">จำนวน</th>
              <th className="px-3 py-2.5 text-right">ราคาทุน</th>
              <th className="px-3 py-2.5">สถานะ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {r.rows.map(a => (
              <tr key={a.id} className="hover:bg-slate-50">
                {/* ชื่อบรรทัดบน เลขครุภัณฑ์บรรทัดล่าง ในช่องเดียว (อาจารย์ขอ 18 พ.ย. 2569 · ตัวอย่าง 9) */}
                <td className="max-w-[380px] px-3 py-2 align-top">
                  <Link href={`/assets/${a.id}`} className="group block">
                    <div className="line-clamp-2 font-semibold text-slate-900 group-hover:underline">{a.name}</div>
                    <div>
                      <RealCode code={a.legacy} k={a.real_k} n={a.real_n} eng={a.asset_code} className="font-mono text-[12px] font-medium text-brand-700" />
                    </div>
                  </Link>
                </td>
                {/* หน่วยงานเป็นชื่อจริง (ผู้ใช้เลือก 18 พ.ย. 2569 · ตัวอย่าง 13–14) ใช้ที่ว่างจากคอลัมน์ประเภทงบที่ลบออก */}
                <td className="min-w-[9.5rem] max-w-[13rem] px-3 py-2 align-top text-[13px] leading-snug text-slate-700" title={a.org_name}>
                  {a.org_name}
                </td>
                <td className="px-3 py-2 align-top text-slate-600">{a.category}</td>
                <td className="px-3 py-2 align-top">
                  {a.location ? (
                    <span className="text-slate-700">{placeLabel(a.location)}</span>
                  ) : (
                    <span className="text-slate-500">{a.location_raw ?? '—'}</span>
                  )}
                </td>
                {/* จำนวน = ซื้อมาพร้อมกันกี่ชิ้น (ชิ้นในแถวเดียวกันของไฟล์/รายการจัดซื้อ) เพราะ 1 แถว = 1 ชิ้น จำนวนตรงตัวจะเป็น 1 ทุกแถว
                    ประเภทงบกับปีงบเอาออกจากตาราง (ผู้ใช้สั่ง 18 พ.ย. 2569) ยังดูได้ในหน้ารายละเอียด */}
                <td className="tabular whitespace-nowrap px-3 py-2 text-right align-top">
                  {a.piece_count > 1 ? (
                    <>
                      {n(a.piece_count)} ชิ้น
                      <div className="text-xs text-slate-500">ชิ้นที่ {n(a.piece_no)}</div>
                    </>
                  ) : (
                    <span className="text-slate-500">1 ชิ้น</span>
                  )}
                </td>
                <td className="tabular px-3 py-2 text-right align-top">{baht(a.cost_satang)}</td>
                <td className="px-3 py-2 align-top">
                  <StatusBadge status={a.repairing ? 'repair' : a.status} />
                </td>
              </tr>
            ))}
            {!r.rows.length && (
              <tr>
                <td colSpan={7} className="px-3 py-10 text-center text-slate-500">
                  ไม่พบครุภัณฑ์ตามเงื่อนไขนี้
                </td>
              </tr>
            )}
          </tbody>
          </table>
      </ScrollCard>
    </>
  );
}
