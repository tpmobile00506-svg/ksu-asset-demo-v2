import Link from 'next/link';
import { Bars, Card, PageHeader, Stat } from '@/components/ui';
import { RegisterCardsRow } from '@/components/register-cards';
import { dashboard, registerCards } from '@/lib/queries';
import { branchScoped, session } from '@/lib/session';
import { DISPOSAL_STAGE, SHOW_DEPRECIATION, baht, millions, n, pct } from '@/lib/format';

export default async function Dashboard() {
  const s = await session();
  const d = await dashboard(s);
  const m = (v: number) => `${millions(v)} ล้าน`;
  const stages = ['reported', 'committee', 'approved', 'disposed'];
  return (
    <>
      <PageHeader
        title="ภาพรวมผู้บริหาร"
        sub={
          <>
            มูลค่าและสภาพครุภัณฑ์ ณ ปีงบประมาณ 2569{SHOW_DEPRECIATION && ' · ค่าเสื่อมคิดรายปีแบบเส้นตรง เหลือซาก 1 บาท'}
            {branchScoped(s.role) && ' · เฉพาะสาขาของคุณ'}
            {s.role === 'holder' && ' · เฉพาะของที่คุณถือครอง'}
          </>
        }
      />
      {/* การ์ด 4 ใบชุดเดียวกับหน้าทะเบียน (ผู้ใช้ขอ 18 พ.ย. 2569 ตามตัวอย่าง 11) แทนการ์ดเดิม "ครุภัณฑ์ที่มีอยู่" + "ราคาทุนรวม"
          นับตามสิทธิ์ของบทบาท · กดการ์ด 1–3 = ไปหน้าทะเบียนที่กรองสถานะนั้น · การ์ด 4 = หน้าคำขอ */}
      <RegisterCardsRow c={await registerCards(s, {})} f={{}} className="" />
      {SHOW_DEPRECIATION && (
        <div className="mt-3 grid grid-cols-2 gap-3">
          <Stat
            label="มูลค่าสุทธิตามบัญชี (หลังค่าเสื่อม)"
            value={m(d.book)}
            tone="text-brand-700"
            sub={`คิดได้ ${pct(d.bookKnown, d.value)}% ของราคาทุน (รู้ปีที่ได้มา)`}
          />
          <Stat label="ครบอายุการใช้งานแล้ว" value={n(d.expired)} sub="ชิ้นที่ค่าเสื่อมเต็มแล้ว (เหลือ 1 บาท)" tone="text-amber-700" />
        </div>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card title="มูลค่าตามหน่วยงาน (สาขา/งาน)" className="lg:col-span-1">
          <Bars
            rows={d.byOrg.map(r => ({ key: r.key, label: r.key === '?' ? 'ไม่ทราบสาขา' : undefined, value: r.v, sub: `${n(r.n)} ชิ้น` }))}
            format={m}
          />
        </Card>
        <Card title="มูลค่าตามหมวดครุภัณฑ์" className="lg:col-span-1">
          <Bars rows={d.byCat.map(r => ({ key: r.key, value: r.v, sub: `${n(r.n)} ชิ้น` }))} format={m} />
        </Card>
        <div className="space-y-4">
          <Card title="งานที่รอดำเนินการ">
            <ul className="space-y-2 text-sm">
              <li className="flex justify-between">
                <Link href="/movements" className="py-1 text-brand-700 hover:underline">
                  คำขอโอน/ย้ายรออนุมัติ
                </Link>
                <b className="tabular">{n(d.pendingMoves)}</b>
              </li>
              {stages.slice(0, 3).map(st => (
                <li key={st} className="flex justify-between">
                  <Link href={`/disposals?stage=${st}`} className="py-1 text-brand-700 hover:underline">
                    จำหน่าย: {DISPOSAL_STAGE[st]}
                  </Link>
                  <b className="tabular">{n(d.disposal.find(x => x.stage === st)?.n)}</b>
                </li>
              ))}
              <li className="flex justify-between">
                <Link href="/logs?status=open" className="py-1 text-brand-700 hover:underline">
                  งานค้างในบันทึกการดำเนินการ
                </Link>
                <b className="tabular">{n(d.openLogs)}</b>
              </li>
              {/* "ข้อมูลที่ต้องให้คนตรวจ" (/quality) ซ่อนไว้ก่อนให้อาจารย์ลองใช้ (18 พ.ย. 2569) เหมือนในเมนู */}
            </ul>
          </Card>
          <Card title="ตรวจนับประจำปี">
            {d.round ? (
              <>
                <div className="text-sm text-slate-600">{d.round.name}</div>
                <div className="mt-2 h-2.5 rounded-full bg-slate-100">
                  <div className="h-2.5 rounded-full bg-emerald-500" style={{ width: `${pct(d.roundChecked, d.pieces)}%` }} />
                </div>
                <div className="mt-1 text-xs text-slate-600">
                  ตรวจแล้ว {n(d.roundChecked)} / {n(d.pieces)} ชิ้น ({pct(d.roundChecked, d.pieces)}%)
                </div>
                <Link href={`/inventory/${d.round.id}`} className="mt-2 inline-block py-0.5 text-sm text-brand-700 hover:underline">
                  ไปหน้าตรวจนับ →
                </Link>
              </>
            ) : (
              <p className="text-sm text-slate-600">
                ยังไม่มีรอบที่เปิดอยู่ ·{' '}
                <Link href="/inventory" className="py-1 text-brand-700 hover:underline">
                  เปิดรอบตรวจนับ
                </Link>
              </p>
            )}
          </Card>
        </div>
      </div>

      <Card title="ครุภัณฑ์ตามปีงบประมาณที่ได้มา" className="mt-4" right={<span className="text-xs text-slate-500">ปีอ่านจากหมายเลขครุภัณฑ์ · แบบ KSU ยืนยันแล้ว · แบบอื่นรออนุมาน/ยืนยัน</span>}>
        <div className="flex h-44 items-end gap-1 overflow-x-auto pb-1">
          {d.byYear.map(y => {
            const max = Math.max(...d.byYear.map(x => x.v));
            return (
              <Link
                key={y.key}
                href={`/assets?year=${y.key === 'ไม่ทราบ' ? 'unknown' : y.key}`}
                className="group flex min-w-[26px] flex-1 flex-col items-center justify-end self-stretch"
                title={`ปีงบ ${y.key}: ${n(y.n)} ชิ้น · ${baht(y.v)} บาท`}
              >
                <div className="w-full rounded-t bg-brand-600/80 group-hover:bg-brand-700" style={{ height: `${Math.max(3, (y.v / max) * 140)}px` }} />
                <div className="mt-1 text-xs text-slate-600">{y.key === 'ไม่ทราบ' ? '?' : String(y.key).slice(2)}</div>
              </Link>
            );
          })}
        </div>
        <p className="mt-1 text-xs text-slate-500">แกนล่าง = ปีงบ 25xx · ความสูง = ราคาทุน · กดแท่งเพื่อดูรายการ</p>
      </Card>
    </>
  );
}
