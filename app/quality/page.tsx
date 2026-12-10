import Link from 'next/link';
import { Card, PageHeader, Stat, Tag } from '@/components/ui';
import { all } from '@/lib/db';
import { stats } from '@/lib/queries';
import { baht, millions, n, pct } from '@/lib/format';
import { BRANCHES, CODE_FORMATS } from '@/etl/rules';

const ISSUE: Record<string, { label: string; tone: string }> = {
  branch: { label: 'ไม่รู้จักสาขา', tone: 'bg-rose-50 text-rose-700' },
  duplicate: { label: 'หมายเลขเดิมซ้ำ', tone: 'bg-rose-50 text-rose-700' },
  'lot-count': { label: 'จำนวนในล็อตไม่ตรงหัวกลุ่ม', tone: 'bg-amber-50 text-amber-800' },
  'header-total': { label: 'ยอดหัวชุดไม่ตรงผลรวม', tone: 'bg-amber-50 text-amber-800' },
  'no-code': { label: 'ไม่มีหมายเลขในไฟล์', tone: 'bg-amber-50 text-amber-800' },
  'lot-filled': { label: 'ชิ้นที่ขาดของล็อต (ระบบจับคู่ให้)', tone: 'bg-sky-50 text-sky-700' },
  'qty-zero': { label: 'จำนวนเป็น 0', tone: 'bg-amber-50 text-amber-800' },
  category: { label: 'ไม่ทราบหมวด', tone: 'bg-amber-50 text-amber-800' },
  'category-guess': { label: 'หมวดที่ระบบเดาจากชื่อ (ตรวจทาน)', tone: 'bg-slate-100 text-slate-700' },
};

export default async function Quality({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const { kind } = await searchParams;
  // เว็บเปล่า (npm run db:empty): ยังไม่มีตัวเลขจากการอ่านไฟล์ทั้งไฟล์
  if (!await stats<string>('source'))
    return (
      <>
        <PageHeader title="แก้ปัญหาข้อมูล: จากไฟล์ Excel สู่ข้อมูลมีโครงสร้าง" />
        <Card title="ยังไม่มีข้อมูลจากไฟล์">
          <p className="text-sm text-slate-600">
            ตอนนี้เป็นเว็บเปล่า ยังไม่มีครุภัณฑ์ · นำเข้าไฟล์ "ครุภัณฑ์คงเหลือ" ของงานพัสดุได้ที่หน้า{' '}
            <Link href="/assets/import" className="py-1 font-medium text-brand-700 hover:underline">
              นำเข้าจาก Excel
            </Link>{' '}
            · ตัวเลขสรุปในหน้านี้มาจากการสร้างข้อมูลทั้งไฟล์ด้วยคำสั่ง npm run etl
          </p>
        </Card>
      </>
    );
  const c = await stats<Record<string, number>>('counts');
  const adv = await stats<{ rows: number; satang: number }>('advisor');
  const reg = await stats<{ rows: number; pieces: number; satang: number }>('register');
  const allP = await stats<{ pieces: number; satang: number }>('allPieces');
  const formats = await stats<Record<string, number>>('formats');
  const years = await stats<{ known: number; confirmed: number; total: number; byRule: Record<string, number> }>('years');
  const groups = await stats<Record<string, { groups: number; members: number }>>('groups');
  const costs = await stats<Record<string, number>>('costSources');
  const branches = await stats<{ raw: string; code: string | null; shared: string[]; rows: number }[]>('branches');
  const loc = await stats<{ variants: number; room: number; building: number; none: number; places: number }>('locations');
  const notes = await stats<{ custodians: number; docRefs: number; histories: number }>('notes');
  const issueCount = await stats<Record<string, number>>('issues');
  const source = await stats<string>('source');
  const recon = await stats<Recon[]>('reconcile') ?? [];
  const realIssues = Object.entries(issueCount).filter(([k]) => k !== 'category-guess').reduce((s, [, v]) => s + v, 0);
  const abbr = (code: string | null) => BRANCHES.find(b => b.code === code)?.abbr ?? null;
  const issues = await all<{ id: number; sheet: string; row: number; kind: string; message: string; asset_id: number | null }>(
    `SELECT * FROM data_issues ${kind ? 'WHERE kind = ?' : "WHERE kind <> 'category-guess'"} ORDER BY kind, sheet, row LIMIT 300`,
    ...(kind ? [kind] : []),
  );
  return (
    <>
      <PageHeader
        title="แก้ปัญหาข้อมูล: จากไฟล์ Excel สู่ข้อมูลมีโครงสร้าง"
        sub={<>ตอบปัญหา 7 ข้อที่อาจารย์ชี้ไว้ ด้วยตัวเลขจากการนำเข้าไฟล์ "{source}"</>}
      />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="แถวที่อ่านทั้งไฟล์" value={n(c.rowsRead)} sub={`${n(c.sheets)} ชีต · ข้ามแถวยอดยก ${n(c.rowsCarry)} แถว`} />
        <Stat label="ทะเบียนหลัก: แถว → ชิ้น" value={`${n(reg.rows)} → ${n(reg.pieces)}`} sub="1 ชิ้น = 1 รายการในฐานข้อมูล" />
        <Stat label="ต้องให้คนตรวจ" value={n(realIssues)} tone="text-amber-700" sub={`ระบบเดิมกันไว้ตรวจ 2,038 แถว (63%) · ตอนนี้ ${pct(realIssues, reg.pieces)}% ของชิ้น`} />
        <Stat label="นำเข้าใช้เวลา" value={`${await stats<number>('seconds')} วินาที`} sub="รันซ้ำได้ ไฟล์ต้นฉบับไม่ถูกแก้" />
      </div>

      <Card title="กระทบยอดกับตัวเลขของอาจารย์" className="mb-4">
        <table className="w-full text-sm">
          <tbody className="divide-y divide-slate-100">
            <Row k="อาจารย์: แถวที่มีลำดับ (≈ 131.4 ล้าน)" v={`${n(adv.rows)} แถว · ${baht(adv.satang)} บาท`} />
            <Row k="ระบบ: ทะเบียนหลักรวมราคาที่อยู่ที่แถวหัวกลุ่ม/หัวชุด (ไม่มีลำดับ)" v={`${n(reg.pieces)} ชิ้น · ${baht(reg.satang)} บาท`} />
            <Row k="ระบบ: รวมรายการจากชีตชำรุด + แปรสภาพ" v={`${n(allP.pieces)} ชิ้น · ${baht(allP.satang)} บาท`} />
          </tbody>
        </table>
        <p className="mt-2 text-xs text-slate-600">
          ส่วนต่าง {millions(reg.satang - adv.satang)} ล้าน = ราคาที่ไฟล์เขียนไว้ที่แถวหัวกลุ่ม (เช่น "เก้าอี้สำนักงาน 32 ตัว × 1,435") แล้วชิ้นข้างใต้ว่าง
          ระบบกระจายราคาลงทุกชิ้นให้ · หัวชุดที่ราคาเท่าผลรวมชิ้นข้างใต้ ระบบไม่นับซ้ำ ({n(c.headerTotalMatched ?? 0)} ชุด) · หัวชุดที่ราคาไม่เท่า นับเป็นครุภัณฑ์ที่ไม่มีหมายเลข ({n(c.headerAsOwnAsset ?? 0)} ชุด)
        </p>
      </Card>

      <ReconCard recon={recon} />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="1. หมายเลขครุภัณฑ์หลายรูปแบบ">
          <ul className="space-y-1 text-sm">
            {Object.entries(formats)
              .sort((a, b) => b[1] - a[1])
              .map(([k, v]) => (
                <li key={k} className="flex justify-between gap-2">
                  <span>{CODE_FORMATS[k as keyof typeof CODE_FORMATS] ?? k}</span>
                  <span className="tabular text-slate-600">{n(v)} แถว</span>
                </li>
              ))}
          </ul>
          <Solved>
            ทุกชิ้นได้<b>หมายเลขใหม่มาตรฐาน</b> <code>ENG-หมวด-ปีงบ-ลำดับ</code> (ใช้ติด QR) · หมายเลขเดิมทุกแบบเก็บในตาราง "รหัสเดิม" ค้นย้อนหลังได้ ·
            อ่านปีงบที่ได้มาจากหมายเลขได้ <b>{n(years.known)}</b> จาก {n(years.total)} ชิ้น ({pct(years.known, years.total)}%) ·
            ยืนยันแล้ว (แบบ KSU) <b>{n(years.confirmed)}</b> ชิ้น ที่เหลือเป็นการอนุมาน
          </Solved>
          <details className="mt-2 text-xs text-slate-600">
            <summary className="cursor-pointer py-2">กฎอ่านปีจากหมายเลข</summary>
            <ul className="mt-1 space-y-0.5">
              {Object.entries(years.byRule)
                .sort((a, b) => b[1] - a[1])
                .map(([k, v]) => (
                  <li key={k}>
                    <code>{k}</code> → {k === 'ไม่ทราบ' ? 'อ่านปีไม่ได้' : k === 'เลข/ปปปป' ? 'ปี ปปปป' : 'ปี 25ปป'} · {n(v)} ชิ้น{' '}
                    {k.startsWith('KSU') ? (
                      <Tag tone="bg-emerald-50 text-emerald-700">ยืนยันแล้ว</Tag>
                    ) : k !== 'ไม่ทราบ' ? (
                      <Tag tone="bg-amber-50 text-amber-800">รอยืนยัน</Tag>
                    ) : null}
                  </li>
                ))}
            </ul>
          </details>
        </Card>

        <Card title="2. แถวเดียวแทนหลายชิ้น / หมายเลขเป็นช่วง">
          <ul className="space-y-1 text-sm">
            <Li k="แถวที่จำนวน > 1" v={`${n(c.rowsMulti)} แถว → ${n(c.piecesFromMulti)} ชิ้น`} />
            <Li k="แตกช่วงหมายเลขเป็นรายชิ้นได้" v={`${n(c.rangeExpanded)} แถว`} />
            <Li k="แตกช่วงไม่ได้ (ใช้หมายเลขแถวร่วมกัน)" v={`${n(c.rangeShared)} แถว`} />
          </ul>
          <Solved>
            แตกทุกแถวเป็นรายชิ้นอัตโนมัติ ราคาแบ่งเท่ากันรวมกลับครบทุกสตางค์ · ชิ้นที่ช่วงหมายเลขแตกไม่ได้ยังได้หมายเลขใหม่ของตัวเอง ติด QR ได้ทันที
            ไม่ต้องรอแก้หมายเลขเดิม
          </Solved>
        </Card>

        <Card title="3. ครุภัณฑ์ชุด / ราคาอยู่ที่หัวชุด / ราคา 0">
          <ul className="space-y-1 text-sm">
            <Li k="ล็อตจัดซื้อ (หัวกลุ่มมีจำนวน × ราคา)" v={`${n(groups.lot.groups)} ล็อต · ${n(groups.lot.members)} ชิ้นรับราคาต่อหน่วย`} />
            <Li k="ชุด (ราคารวมที่หัวชุด ชิ้นย่อยไม่มีราคา)" v={`${n(groups.kit.groups)} ชุด · ${n(groups.kit.members)} ชิ้นแบ่งราคาชุด`} />
            <Li k="โครงการ / หัวข้อ" v={`${n(groups.project.groups)} หัวข้อ`} />
            <Li k="ชิ้นราคา 0 ในไฟล์ (ของเก่า/ไม่ทราบราคา)" v={`${n(costs.zero)} ชิ้น`} />
          </ul>
          <Solved>
            เก็บชุด/ล็อต/โครงการเป็นกลุ่ม (parent) พร้อมราคารวม · ราคา 0 เป็นครุภัณฑ์จริงที่ราคาไม่ทราบ ไม่กันไว้ตรวจเหมือนระบบเดิม
          </Solved>
        </Card>

        <Card title="4. สาขาเขียนไม่ตรงกัน">
          <div className="max-h-48 overflow-y-auto">
            <table className="w-full text-sm">
              <tbody className="divide-y divide-slate-100">
                {branches.slice(0, 40).map(b => (
                  <tr key={b.raw || '(ว่าง)'}>
                    <td className="py-1 pr-2 text-slate-700">{b.raw || <span className="text-slate-500">(ว่าง)</span>}</td>
                    <td className="py-1 pr-2">
                      {b.code ? (
                        <>
                          → <b>{abbr(b.code)}</b>
                          {b.shared.length > 0 && <span className="text-xs text-slate-500"> + ใช้ร่วม {b.shared.map(abbr).join(', ')}</span>}
                        </>
                      ) : (
                        <Tag tone="bg-rose-50 text-rose-700">ไม่รู้จัก</Tag>
                      )}
                    </td>
                    <td className="tabular py-1 text-right text-slate-500">{n(b.rows)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Solved>แปลง {n(branches.length)} แบบการเขียน → 8 หน่วยมาตรฐาน · ของใช้ร่วม (วค/วฟ) เก็บสาขาเจ้าของ + สาขาที่ใช้ร่วม</Solved>
        </Card>

        <Card title="5. สถานที่เป็นข้อความอิสระ">
          <ul className="space-y-1 text-sm">
            <Li k="ข้อความไม่ซ้ำในไฟล์" v={`${n(loc.variants)} แบบ`} />
            <Li k="จับคู่ถึงห้อง / ถึงอาคาร" v={`${n(loc.room)} / ${n(loc.building)} แบบ`} />
            <Li k="ได้ตำแหน่งมาตรฐาน" v={`${n(loc.places)} ตำแหน่ง`} />
          </ul>
          <Solved>
            โครงสร้าง วิทยาเขต › อาคาร › ห้อง (ไม่มีชั้น เลขห้องบอกอยู่แล้ว) ค้นและตรวจนับตามห้องได้ · ข้อความที่ยังไม่รู้ว่าอยู่ไหน เจ้าหน้าที่ระบุได้ในหน้า{' '}
            <Link href="/locations/manage#unmatched" className="py-1 text-brand-700 hover:underline">
              จัดการอาคารและห้อง
            </Link>
          </Solved>
        </Card>

        <Card title="6. หมายเหตุถูกใช้แทนระบบงาน">
          <ul className="space-y-1 text-sm">
            <Li k="เลขหนังสืออ้างอิงที่แยกได้" v={`${n(notes.docRefs)} รายการ`} />
            <Li k="ประวัติโอน/ย้ายจากหมายเหตุ" v={`${n(notes.histories)} รายการ`} />
            <Li k="ชื่อผู้ถือครอง" v={`${n(notes.custodians)} รายการ`} />
          </ul>
          <Solved>
            แยกเป็นข้อมูลมีโครงสร้าง (เลขหนังสือ / ประวัติเคลื่อนย้าย / ผู้ถือครอง) และเก็บหมายเหตุเดิมไว้ครบ · ต่อจากนี้บันทึกผ่านระบบงานโอน/ย้าย และชำรุด/จำหน่าย
          </Solved>
        </Card>

        <Card title="7. อื่นๆ" className="lg:col-span-2">
          <ul className="grid gap-x-8 gap-y-1 text-sm sm:grid-cols-2">
            <Li k="หมายเลขเดิมซ้ำ" v={`${n(c.duplicates)} รายการ (ทำเครื่องหมายให้ตรวจ)`} />
            <Li k="แถวยอดยกไป/ยอดยกมา (เศษจากการพิมพ์) ที่ข้าม" v={`${n(c.rowsCarry)} แถว`} />
            <Li k="ชีตชำรุด: สร้างรายการใหม่ / ตรงกับทะเบียนหลัก" v={`${n(c.damagedCreated)} / ${n(c.damagedMatchedRegister)} ชิ้น`} />
            <Li k="แปรสภาพเป็นวัสดุฝึก (ค่าเสื่อมเหลือ 1 บาท)" v={`${n(c.convertedCreated ?? 0)} ชิ้น → เรื่องจำหน่ายวิธี "แปรสภาพ"`} />
            <Li k="หมวดของรายการชำรุด: จากรหัสกลุ่มย่อย / เดาจากชื่อ" v={`${n(c.categoryFromSegment)} / ${n(c.categoryFromName)} ชิ้น`} />
            <Li k="บรรทัดรายละเอียดต่อท้ายรายการ" v={`${n(c.rowsContinuation)} แถว → รวมเข้ารายการบน`} />
          </ul>
        </Card>
      </div>

      <Card
        title={`รายการที่ต้องให้คนตรวจ (${kind ? ISSUE[kind]?.label : 'ทั้งหมด ไม่รวมหมวดที่เดา'})`}
        className="mt-4"
        right={
          <div className="flex flex-wrap gap-1.5 text-xs">
            <Link href="/quality" className="py-1 text-brand-700 hover:underline">
              ทั้งหมด
            </Link>
            {Object.entries(issueCount).map(([k, v]) => (
              <Link key={k} href={`/quality?kind=${k}`} className="py-1 text-brand-700 hover:underline">
                · {ISSUE[k]?.label ?? k} {v}
              </Link>
            ))}
          </div>
        }
      >
        <div className="max-h-[60vh] overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white text-left text-xs text-slate-500">
              <tr>
                <th className="py-1.5 pr-2">ประเภท</th>
                <th className="py-1.5 pr-2">ชีต : แถว</th>
                <th className="py-1.5">รายละเอียด</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {issues.map(i => (
                <tr key={i.id}>
                  <td className="py-1.5 pr-2">
                    <Tag tone={ISSUE[i.kind]?.tone}>{ISSUE[i.kind]?.label ?? i.kind}</Tag>
                  </td>
                  <td className="whitespace-nowrap py-1.5 pr-2 text-slate-600">
                    {i.sheet} : {i.row}
                  </td>
                  <td className="py-1.5">
                    {i.asset_id ? (
                      <Link href={`/assets/${i.asset_id}`} className="py-1 hover:text-brand-700 hover:underline">
                        {i.message}
                      </Link>
                    ) : (
                      i.message
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

function Solved({ children }: { children: React.ReactNode }) {
  return <div className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">✓ {children}</div>;
}
function Li({ k, v }: { k: string; v: string }) {
  return (
    <li className="flex justify-between gap-3">
      <span className="text-slate-700">{k}</span>
      <span className="tabular shrink-0 text-right font-medium">{v}</span>
    </li>
  );
}
type Recon = {
  sheet: string;
  register: boolean;
  fileTotal: number | null;
  fileRows: number;
  system: number;
  movedToRegister: number;
  shortLots: { name: string; row: number; qty: number; have: number; missing: number }[];
};
// ยอด "รวม" ท้ายชีตในไฟล์ เทียบยอดในระบบ ทีละชีต พร้อมสาเหตุที่ต่าง (คำนวณตอนนำเข้า)
function ReconCard({ recon }: { recon: Recon[] }) {
  if (!recon.length) return null;
  const ok = recon.filter(r => r.fileTotal === r.system).length;
  return (
    <Card title="เทียบยอด &quot;รวม&quot; ท้ายชีตในไฟล์ กับยอดในระบบ" className="mb-4">
      <p className="mb-3 text-sm text-slate-600">
        ตรงทุกสตางค์ {n(ok)} จาก {n(recon.length)} ชีต · ชีตที่ไม่ตรงมีสาเหตุบอกไว้ทุกบรรทัด (ยอด "ในระบบ" ของชีตชำรุดนับรวมชิ้นที่ไปติดกับรายการในทะเบียนด้วย)
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-slate-200 text-left text-xs text-slate-500">
            <tr>
              <th className="py-2 pr-3 font-medium">ชีต</th>
              <th className="py-2 pr-3 text-right font-medium">ยอดรวมในไฟล์</th>
              <th className="py-2 pr-3 text-right font-medium">ในระบบ</th>
              <th className="py-2 pr-3 text-right font-medium">ต่าง</th>
              <th className="py-2 font-medium">ผล</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {recon.map(r => {
              const file = r.fileTotal ?? r.fileRows;
              const diff = file - r.system;
              const formula = r.fileTotal === null ? 0 : r.fileTotal - r.fileRows;
              const lots = r.shortLots.reduce((t, l) => t + l.missing, 0);
              const unexplained = r.fileRows - r.system - lots;
              const why: { tone: string; text: string }[] = [];
              if (Math.abs(formula) > 0 && Math.abs(formula) <= 5)
                why.push({ tone: 'text-slate-600', text: `เศษทศนิยมในสูตรของไฟล์ ${baht(formula)} บาท (ผลบวกรายการจริง ${baht(r.fileRows)} = ระบบ)` });
              else if (formula)
                why.push({
                  tone: 'text-rose-700',
                  text: `สูตรรวมในไฟล์ผิด: ยอดรวมไม่เท่าผลบวกรายการในชีต ต่าง ${baht(formula)} บาท (สูตรครอบแถวยอดยกไป/ยกมาด้วย) · ผลบวกรายการจริง ${baht(r.fileRows)} บาท`,
                });
              for (const l of r.shortLots)
                why.push({ tone: 'text-amber-800', text: `ล็อต "${l.name}" (แถว ${l.row}) ไฟล์คิดเงิน ${n(l.qty)} ชิ้น แต่มีรายการจริง ${n(l.have)} ชิ้น ต่าง ${baht(l.missing)} บาท` });
              if (unexplained) why.push({ tone: 'text-rose-700', text: `ยังอธิบายไม่ได้ ${baht(unexplained)} บาท` });
              if (r.movedToRegister) why.push({ tone: 'text-slate-500', text: `ในชีตนี้มี ${baht(r.movedToRegister)} บาทที่เป็นชิ้นเดียวกับในทะเบียน (นับครั้งเดียว ที่ทะเบียน)` });
              return (
                <tr key={r.sheet} className="align-top">
                  <td className="py-2 pr-3">
                    {r.sheet}
                    {!r.register && <span className="ml-1 text-xs text-slate-500">(ชำรุด/แปรสภาพ)</span>}
                  </td>
                  <td className="tabular py-2 pr-3 text-right">{baht(file)}</td>
                  <td className="tabular py-2 pr-3 text-right">{baht(r.system)}</td>
                  <td className={`tabular py-2 pr-3 text-right ${diff ? 'text-amber-800' : 'text-slate-500'}`}>{diff ? baht(diff) : '—'}</td>
                  <td className="py-2 text-xs">
                    {diff === 0 && <div className="text-emerald-700">ตรงทุกสตางค์</div>}
                    {why.map((w, i) => (
                      <div key={i} className={w.tone}>
                        {w.text}
                      </div>
                    ))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <tr>
      <td className="py-1.5 pr-3 text-slate-700">{k}</td>
      <td className="tabular py-1.5 text-right font-semibold">{v}</td>
    </tr>
  );
}
