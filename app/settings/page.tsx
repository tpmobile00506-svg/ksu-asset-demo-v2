import { Card, ErrorBanner, PageHeader, btnPrimary, input } from '@/components/ui';
import { categories } from '@/lib/queries';
import { canSetup, session } from '@/lib/session';
import { updateLifeYears } from '@/app/actions';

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

export default async function Settings({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const s = await session();
  const cats = await categories();
  return (
    <>
      <PageHeader title="ตั้งค่า + ค่าที่รอยืนยัน" />
      <ErrorBanner error={error} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="อายุการใช้งานต่อหมวด (ปี) ใช้คิดค่าเสื่อม">
          <form action={updateLifeYears} className="space-y-2">
            <input type="hidden" name="back" value="/settings" />
            {cats.map(c => (
              <label key={c.id} className="flex items-center justify-between gap-3 text-sm">
                <span>{c.name}</span>
                <input type="number" min={1} max={50} name={`life_${c.id}`} defaultValue={c.life_years} className={`${input} w-24 text-right`} disabled={!canSetup(s)} />
              </label>
            ))}
            {canSetup(s) ? (
              <button className={btnPrimary}>บันทึก</button>
            ) : (
              <p className="text-xs text-slate-500">แก้ได้เฉพาะเจ้าหน้าที่พัสดุมหาวิทยาลัยหรือผู้ดูแลระบบ (สลับบทบาทที่แถบด้านบน)</p>
            )}
          </form>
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
