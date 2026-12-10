import type { ReactNode } from 'react';
import { Card, CountChip, PageHeader, btnGhost, btnPrimary, input } from '@/components/ui';
import { ConfirmButton } from '@/components/confirm-button';
import { canSetup, session } from '@/lib/session';
import { SYSTEM_BRANCH, SYSTEM_CATEGORY, listBranches, listCategories, nextCategoryCode } from '@/lib/setup-admin';
import { addBranchAction, addCategoryAction, branchRowAction, categoryRowAction } from '@/app/setup-actions';

// ค่าที่เดโมสมมติไว้ (ต้องยืนยันกับงานพัสดุ/บัญชีก่อนใช้จริง)
const ASSUMPTIONS = [
  'ปีงบที่ได้มา: KSU1ปป / KSU2ปป / KSU3ปป ยืนยันแล้วว่า ปป = ปีงบ (14 พ.ย. 2569) · แบบอื่น 41ปป- / 42ปป- / 2ปป- / วข.กส.ปป/ / มกส…/ปป ยังเป็นการอนุมาน',
  'เลข 1/2/3 หลัง KSU หรือหลักที่ 2 ของ 41../42.. อาจเป็นประเภทงบ — ยังแสดงเป็น "ประเภท N (รอยืนยัน)"',
  'ค่าเสื่อม: เส้นตรงรายปี ซาก 1 บาท ปีที่ได้มานับเป็นปีแรกเต็มปี',
  'อายุการใช้งานต่อหมวดด้านล่างเป็นค่าตั้งต้นของระบบ',
  'ชุดที่ราคาอยู่ที่หัวชุดและชิ้นย่อยไม่มีราคา: แบ่งราคาชุดให้ชิ้นย่อยเท่ากัน',
  'ชื่ออาคารมาตรฐาน (เช่น "อาคารปฏิบัติการกลาง") และชื่อวิทยาเขต เป็นข้อเสนอ ต้องให้งานอาคารสถานที่ยืนยัน',
  'รายการในชีตชำรุดที่หมายเลขไม่ตรงกับทะเบียนหลัก สร้างเป็นรายการสถานะ "ชำรุด" พร้อมเรื่องจำหน่ายที่ค้างอยู่',
  'ประเภทงบ: เลข 1 หลัง KSU = เงินงบประมาณแผ่นดิน, เลข 2 = เงินรายได้ (เจ้าหน้าที่ยืนยัน 15 พ.ย. 69) · KSU3 และเลขแบบ 41.. ยังไม่ทราบ',
  'ประเภทของบันทึกการดำเนินการที่มาจากไฟล์เดิม ระบบจัดให้ (ตรวจด้วยมือ 99 ข้อความ ที่เหลือจัดจากคำในข้อความ) ควรให้เจ้าหน้าที่ตรวจทาน',
];

// สาขาและหมวด: แอดมิน (และพัสดุ ม.) เพิ่ม/แก้/ลบได้ (ผู้ใช้ขอ 10 ธ.ค. 2569) · กติกาอยู่ที่ lib/setup-admin.ts
const BRANCH_COLS = 'grid grid-cols-[96px_120px_minmax(0,1fr)_80px_164px] items-center gap-2';
const CAT_COLS = 'grid grid-cols-[72px_150px_minmax(0,1fr)_96px_80px_164px] items-center gap-2';
const th = (v: number) => v.toLocaleString('th-TH');
const del = 'inline-flex min-h-9 cursor-pointer items-center justify-center rounded-lg border border-rose-200 bg-white px-3 text-sm font-semibold text-rose-700 hover:bg-rose-50';

function Msg({ show, saved, error }: { show: boolean; saved?: string; error?: string }) {
  if (!show || (!saved && !error)) return null;
  return error ? (
    <div role="alert" className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
      {error}
    </div>
  ) : (
    <div role="status" className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
      {saved}
    </div>
  );
}

function Head({ cols, children }: { cols: string; children: ReactNode }) {
  return <div className={`${cols} sticky top-0 z-[1] border-b border-slate-200 bg-white py-2 text-xs font-semibold text-slate-600`}>{children}</div>;
}

export default async function Settings({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  // ค่าที่กรอกในฟอร์ม "เพิ่ม" ครั้งก่อน (ส่งกลับมาเมื่อผิดกฎ) · ใช้เฉพาะการ์ดที่เพิ่งกด
  const kept = (card: string, k: string) => (sp.in === card && sp.error ? sp[`new_${k}`] : undefined);
  const s = await session();
  const edit = canSetup(s);
  const [branches, cats, nextCode] = await Promise.all([listBranches(), listCategories(), nextCategoryCode()]);
  return (
    <>
      <PageHeader
        title="ตั้งค่า + ค่าที่รอยืนยัน"
        sub={edit ? 'สาขา หมวดครุภัณฑ์ และอายุการใช้งาน · เพิ่ม แก้ และลบได้ (ลบได้เฉพาะที่ยังไม่มีอะไรใช้อยู่)' : 'ดูได้อย่างเดียว · แก้ได้เฉพาะผู้ดูแลระบบหรือเจ้าหน้าที่พัสดุมหาวิทยาลัย (สลับบทบาทที่แถบด้านบน)'}
      />
      {!sp.in && sp.error && <Msg show saved={undefined} error={sp.error} />}

      <div className="space-y-4">
        <Card title={<span id="branches" className="scroll-mt-24">สาขา / หน่วยงาน</span>} right={<CountChip>{th(branches.length)} หน่วย</CountChip>}>
          <Msg show={sp.in === 'branches'} saved={sp.saved} error={sp.error} />
          <div className="overflow-x-auto">
            <div className="min-w-[760px]">
              <Head cols={BRANCH_COLS}>
                <span>รหัส</span>
                <span>ตัวย่อ</span>
                <span>ชื่อเต็ม</span>
                <span className="text-right">ครุภัณฑ์</span>
                <span />
              </Head>
              {branches.map(b => {
                const system = b.code === SYSTEM_BRANCH;
                const canDelete = !system && !b.pieces && !b.buildings && !b.moves;
                return edit && !system ? (
                  <form key={b.id} action={branchRowAction} className={`${BRANCH_COLS} border-b border-slate-100 py-2 text-sm`}>
                    <input type="hidden" name="id" value={b.id} />
                    <span className="font-mono text-xs text-slate-600">{b.code}</span>
                    <input name="abbr" defaultValue={b.abbr} required maxLength={12} aria-label={`ตัวย่อของ ${b.name}`} className={input} />
                    <input name="name" defaultValue={b.name} required maxLength={120} aria-label={`ชื่อเต็มของ ${b.abbr}`} className={input} />
                    <span className="tabular text-right text-slate-700">{th(b.pieces)}</span>
                    <span className="flex justify-end gap-1.5">
                      <button name="op" value="save" className={btnGhost}>
                        บันทึก
                      </button>
                      {canDelete && (
                        <ConfirmButton name="op" value="delete" formNoValidate message={`ลบสาขา ${b.abbr} (${b.name}) ใช่ไหม?`} className={del}>
                          ลบ
                        </ConfirmButton>
                      )}
                    </span>
                  </form>
                ) : (
                  <div key={b.id} className={`${BRANCH_COLS} border-b border-slate-100 py-2.5 text-sm`}>
                    <span className="font-mono text-xs text-slate-600">{b.code}</span>
                    <span className="font-medium">{system ? 'ไม่ทราบ' : b.abbr}</span>
                    <span className="min-w-0">
                      {b.name}
                      {system && edit && <span className="ml-2 text-xs text-slate-500">แถวของระบบ แก้ไม่ได้</span>}
                    </span>
                    <span className="tabular text-right text-slate-700">{th(b.pieces)}</span>
                    <span />
                  </div>
                );
              })}
              {edit && (
                <form action={addBranchAction} className={`${BRANCH_COLS} mt-2 rounded-lg bg-slate-50 px-1 py-2 text-sm`}>
                  <input name="code" defaultValue={kept('branches', 'code')} required maxLength={8} pattern="[A-Za-z][A-Za-z0-9]{1,7}" placeholder="เช่น CHE" title="ตัวอังกฤษ/ตัวเลข 2–8 ตัว ขึ้นต้นด้วยตัวอักษร · แก้ภายหลังไม่ได้" aria-label="รหัสสาขาใหม่ (อังกฤษ)" className={`${input} font-mono uppercase`} />
                  <input name="abbr" defaultValue={kept('branches', 'abbr')} required maxLength={12} placeholder="ตัวย่อ เช่น วคม" aria-label="ตัวย่อสาขาใหม่" className={input} />
                  <input name="name" defaultValue={kept('branches', 'name')} required maxLength={120} placeholder="ชื่อเต็ม เช่น สาขาวิชาวิศวกรรมเคมี" aria-label="ชื่อเต็มสาขาใหม่" className={input} />
                  <span />
                  <span className="flex justify-end">
                    <button className={btnPrimary}>+ เพิ่มสาขา</button>
                  </span>
                </form>
              )}
            </div>
          </div>
          <p className="mt-3 text-xs text-slate-500">
            รหัสอังกฤษตั้งตอนเพิ่มแล้วแก้ไม่ได้ (ใช้ในลิงก์ตัวกรอง) · ตัวย่อและชื่อเต็มแก้ได้ ทุกหน้าเปลี่ยนตามทันที · ลบได้เฉพาะสาขาที่ยังไม่มีครุภัณฑ์ ไม่ได้ดูแลอาคาร และไม่มีประวัติคำขอโอน
          </p>
        </Card>

        <Card title={<span id="categories" className="scroll-mt-24">หมวดครุภัณฑ์ + อายุการใช้งาน (ปี) ใช้คิดค่าเสื่อม</span>} right={<CountChip>{th(cats.length)} หมวด</CountChip>}>
          <Msg show={sp.in === 'categories'} saved={sp.saved} error={sp.error} />
          <div className="overflow-x-auto">
            <div className="min-w-[820px]">
              <Head cols={CAT_COLS}>
                <span>รหัส</span>
                <span>ชื่อย่อ</span>
                <span>ชื่อเต็ม</span>
                <span className="text-right">อายุ (ปี)</span>
                <span className="text-right">ครุภัณฑ์</span>
                <span />
              </Head>
              {cats.map(c => {
                const system = c.code === SYSTEM_CATEGORY;
                const canDelete = !system && !c.pieces;
                return edit ? (
                  <form key={c.id} action={categoryRowAction} className={`${CAT_COLS} border-b border-slate-100 py-2 text-sm`}>
                    <input type="hidden" name="id" value={c.id} />
                    <span className="font-mono text-xs text-slate-600">{c.code}</span>
                    {system ? (
                      <>
                        <span className="px-1 text-slate-700">{c.short}</span>
                        <span className="px-1 text-slate-700">
                          {c.name} <span className="text-xs text-slate-500">· แถวของระบบ แก้ได้แค่อายุ</span>
                        </span>
                      </>
                    ) : (
                      <>
                        <input name="short" defaultValue={c.short} required maxLength={30} aria-label={`ชื่อย่อของ ${c.name}`} className={input} />
                        <input name="name" defaultValue={c.name} required maxLength={120} aria-label={`ชื่อเต็มของหมวด ${c.code}`} className={input} />
                      </>
                    )}
                    <input type="number" name="life" min={1} max={50} required defaultValue={c.life_years} aria-label={`อายุการใช้งาน ${c.name} (ปี)`} className={`${input} text-right`} />
                    <span className="tabular text-right text-slate-700">{th(c.pieces)}</span>
                    <span className="flex justify-end gap-1.5">
                      <button name="op" value="save" className={btnGhost}>
                        บันทึก
                      </button>
                      {canDelete && (
                        <ConfirmButton name="op" value="delete" formNoValidate message={`ลบหมวด ${c.code} ${c.name} ใช่ไหม?`} className={del}>
                          ลบ
                        </ConfirmButton>
                      )}
                    </span>
                  </form>
                ) : (
                  <div key={c.id} className={`${CAT_COLS} border-b border-slate-100 py-2.5 text-sm`}>
                    <span className="font-mono text-xs text-slate-600">{c.code}</span>
                    <span className="font-medium">{c.short}</span>
                    <span className="min-w-0">{c.name}</span>
                    <span className="tabular text-right">{c.life_years}</span>
                    <span className="tabular text-right text-slate-700">{th(c.pieces)}</span>
                    <span />
                  </div>
                );
              })}
              {edit && (
                <form action={addCategoryAction} className={`${CAT_COLS} mt-2 rounded-lg bg-slate-50 px-1 py-2 text-sm`}>
                  <input name="code" required defaultValue={kept('categories', 'code') ?? nextCode} maxLength={2} pattern="\d{2}" title="เลข 2 หลัก · ใช้ในหมายเลขครุภัณฑ์ ENG-หมวด-ปีงบ-ลำดับ · แก้ภายหลังไม่ได้" aria-label="รหัสหมวดใหม่ (เลข 2 หลัก)" className={`${input} font-mono`} />
                  <input name="short" defaultValue={kept('categories', 'short')} required maxLength={30} placeholder="ชื่อย่อ เช่น กีฬา" aria-label="ชื่อย่อหมวดใหม่" className={input} />
                  <input name="name" defaultValue={kept('categories', 'name')} required maxLength={120} placeholder="ชื่อเต็ม เช่น ครุภัณฑ์กีฬา" aria-label="ชื่อเต็มหมวดใหม่" className={input} />
                  <input type="number" name="life" min={1} max={50} required defaultValue={kept('categories', 'life') ?? 5} aria-label="อายุการใช้งานหมวดใหม่ (ปี)" className={`${input} text-right`} />
                  <span />
                  <span className="flex justify-end">
                    <button className={btnPrimary}>+ เพิ่มหมวด</button>
                  </span>
                </form>
              )}
            </div>
          </div>
          <p className="mt-3 text-xs text-slate-500">
            รหัสหมวดอยู่ในหมายเลขครุภัณฑ์ที่ออกไปแล้ว (ENG-หมวด-ปีงบ-ลำดับ) จึงแก้ภายหลังไม่ได้ · เปลี่ยนอายุการใช้งานแล้ว ค่าเสื่อมในรายงานคิดใหม่ทันที · ลบได้เฉพาะหมวดที่ยังไม่มีครุภัณฑ์
          </p>
        </Card>

        <Card title="ค่าที่ตั้งไว้ก่อน (รอยืนยัน)">
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-700">
            {ASSUMPTIONS.map(a => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
