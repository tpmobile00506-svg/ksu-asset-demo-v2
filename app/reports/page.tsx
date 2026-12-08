import { Card, PageHeader, btnPrimary } from '@/components/ui';
import { all } from '@/lib/db';
import { depreciate } from '@/lib/depreciation';
import { REPORT_YEAR, SHOW_DEPRECIATION, baht, n } from '@/lib/format';
import { scopeSql, session } from '@/lib/session';

export default async function Reports() {
  const s = await session();
  const scope = scopeSql(s);
  // ซ่อนค่าเสื่อม (SHOW_DEPRECIATION) → ไม่ต้องดึงข้อมูลมาคิด
  const rows = !SHOW_DEPRECIATION ? [] : await all<{ cat: string; life: number; cost_satang: number; fiscal_year: number | null }>(
    `SELECT c.name AS cat, c.life_years AS life, a.cost_satang, q.fiscal_year FROM assets a JOIN categories c ON c.id = a.category_id
     LEFT JOIN acquisitions q ON q.id = a.acquisition_id WHERE a.status IN ('active', 'damaged', 'missing', 'pending_disposal') AND ${scope.sql}`,
    ...scope.params,
  );
  const byCat = new Map<string, { n: number; cost: number; acc: number; book: number; unknown: number; life: number }>();
  for (const r of rows) {
    const e = byCat.get(r.cat) ?? { n: 0, cost: 0, acc: 0, book: 0, unknown: 0, life: r.life };
    e.n++;
    e.cost += r.cost_satang;
    const d = depreciate(r.cost_satang, r.fiscal_year, r.life, REPORT_YEAR);
    if (d) {
      e.acc += d.accumulated;
      e.book += d.book;
    } else {
      e.unknown++;
      e.book += r.cost_satang;
    }
    byCat.set(r.cat, e);
  }
  const list = [...byCat].sort((a, b) => b[1].cost - a[1].cost);
  const sum = list.reduce((t, [, e]) => ({ n: t.n + e.n, cost: t.cost + e.cost, acc: t.acc + e.acc, book: t.book + e.book }), { n: 0, cost: 0, acc: 0, book: 0 });
  return (
    <>
      <PageHeader
        title="รายงาน + ส่งออก Excel"
        sub={`ตาราง 10 คอลัมน์: ลำดับ … หมายเหตุ · สาขา · หมวด · เวลาที่เพิ่มเข้าระบบ (ไม่มีหัวกระดาษ วันที่ หรือยอดยกไป/ยกมา)${SHOW_DEPRECIATION ? ' และรายงานค่าเสื่อมราคารายปี' : ''}`}
      />
      <div className={`mb-4 grid gap-4 sm:grid-cols-2 ${SHOW_DEPRECIATION ? 'lg:grid-cols-3' : ''}`}>
        <Card title="ทะเบียนครุภัณฑ์คงเหลือ">
          <p className="mb-3 text-sm text-slate-600">
            แผ่นละหมวด · 1 แถว = 1 รายการจัดซื้อเดิม · ตรึงแถวหัวและกรองได้ทุกคอลัมน์
          </p>
          <a href="/api/export/register.xlsx" className={btnPrimary}>
            ดาวน์โหลด Excel
          </a>
        </Card>
        {SHOW_DEPRECIATION && (
          <Card title="ค่าเสื่อมราคา (รายปี เส้นตรง ซาก 1 บาท)">
            <p className="mb-3 text-sm text-slate-600">รายชิ้น · ปีงบที่ได้มา · อายุ · ค่าเสื่อมต่อปี · สะสม · มูลค่าสุทธิ ณ ปีงบ {REPORT_YEAR}</p>
            <a href="/api/export/depreciation.xlsx" className={btnPrimary}>
              ดาวน์โหลด Excel
            </a>
          </Card>
        )}
        <Card title="รายงานแจ้งชำรุด (แยกปีงบ)">
          <p className="mb-3 text-sm text-slate-600">1 ชีตต่อปีงบ คอลัมน์เดียวกับทะเบียนคงเหลือ · เรียงตามสาขา · ไม่รวมเรื่องที่ซ่อมได้</p>
          <a href="/api/export/damaged.xlsx" className={btnPrimary}>
            ดาวน์โหลด Excel
          </a>
        </Card>
      </div>
      {SHOW_DEPRECIATION && (
      <Card title={`สรุปค่าเสื่อมราคาตามหมวด ณ ปีงบประมาณ ${REPORT_YEAR}`}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="text-left text-xs text-slate-500">
              <tr>
                <th className="py-2">หมวด</th>
                <th className="py-2 text-right">อายุ (ปี)</th>
                <th className="py-2 text-right">ชิ้น</th>
                <th className="py-2 text-right">ราคาทุน</th>
                <th className="py-2 text-right">ค่าเสื่อมสะสม</th>
                <th className="py-2 text-right">มูลค่าสุทธิ</th>
                <th className="py-2 text-right">ไม่ทราบปี</th>
              </tr>
            </thead>
            <tbody className="tabular divide-y divide-slate-100">
              {list.map(([cat, e]) => (
                <tr key={cat}>
                  <td className="py-1.5">{cat}</td>
                  <td className="py-1.5 text-right">{e.life}</td>
                  <td className="py-1.5 text-right">{n(e.n)}</td>
                  <td className="py-1.5 text-right">{baht(e.cost)}</td>
                  <td className="py-1.5 text-right">{baht(e.acc)}</td>
                  <td className="py-1.5 text-right font-semibold">{baht(e.book)}</td>
                  <td className="py-1.5 text-right text-slate-500">{n(e.unknown)}</td>
                </tr>
              ))}
              <tr className="font-bold">
                <td className="py-2">รวม</td>
                <td />
                <td className="py-2 text-right">{n(sum.n)}</td>
                <td className="py-2 text-right">{baht(sum.cost)}</td>
                <td className="py-2 text-right">{baht(sum.acc)}</td>
                <td className="py-2 text-right">{baht(sum.book)}</td>
                <td />
              </tr>
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-slate-500">ชิ้นที่ไม่ทราบปีที่ได้มาคิดค่าเสื่อมไม่ได้ จึงนับมูลค่าสุทธิเท่าราคาทุน · อายุการใช้งานแก้ได้ที่หน้า "ตั้งค่า"</p>
      </Card>
      )}
    </>
  );
}
