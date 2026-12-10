import { Card, PageHeader, Tag } from '@/components/ui';
import { all, one } from '@/lib/db';
import { n } from '@/lib/format';

// แบบข้อมูลตามร่างของอาจารย์ ↔ ตารางจริงในเดโม (จำนวนแถวนับสดจากฐานข้อมูล)
const MODEL: { entity: string; tables: string[]; what: string }[] = [
  { entity: 'OrgUnit', tables: ['org_units'], what: 'มหาวิทยาลัย > คณะ/สำนัก > สาขา/งาน' },
  { entity: 'Location', tables: ['locations', 'location_aliases'], what: 'วิทยาเขต > อาคาร > ห้อง (ไม่มีชั้น) + ชื่ออาคารทุกแบบ + ข้อความเดิมที่จับคู่' },
  { entity: 'Category', tables: ['categories'], what: 'หมวดครุภัณฑ์ (ชีตในไฟล์) + อายุการใช้งาน' },
  { entity: 'FundSource + FiscalYear', tables: ['fund_sources'], what: 'ประเภทงบ: KSU1 = เงินงบประมาณแผ่นดิน, KSU2 = เงินรายได้ (ยืนยันแล้ว) · KSU3 / 41.. ยังไม่ทราบ + ปีงบใน acquisitions' },
  { entity: 'Acquisition', tables: ['acquisitions'], what: 'วิธีได้มา เลขสัญญา/ใบตรวจรับ วันที่รับ ราคารวม (1 แถวในไฟล์ = 1 รายการจัดซื้อ)' },
  { entity: 'AssetGroup', tables: ['asset_groups'], what: 'ล็อตจัดซื้อ / ชุด / โครงการ (parent) พร้อมราคารวม' },
  { entity: 'Asset', tables: ['assets'], what: '1 แถว = 1 ชิ้น · หมายเลขใหม่ · ราคา · สถานะ · หน่วยงาน · สถานที่ · ผู้ถือครอง' },
  { entity: 'AssetLegacyCode', tables: ['asset_legacy_codes'], what: 'หมายเลขเดิมทุกแบบ ค้นย้อนหลังได้' },
  { entity: 'Movement', tables: ['movements'], what: 'โอน / ย้ายห้อง / เปลี่ยนผู้ถือครอง พร้อมเลขหนังสืออ้างอิง' },
  { entity: 'InventoryCount', tables: ['inventory_rounds', 'inventory_checks'], what: 'รอบตรวจนับ + ผลรายชิ้น (พบ/ไม่พบ/ชำรุด + รูป + GPS)' },
  { entity: 'Disposal', tables: ['disposal_cases', 'disposal_events'], what: 'ชำรุด → คณะกรรมการ → อนุมัติ → จำหน่าย (5 วิธี)' },
  { entity: 'Depreciation', tables: [], what: 'คำนวณสดรายปีแบบเส้นตรง เหลือซาก 1 บาท (lib/depreciation.ts) ไม่เก็บซ้ำในฐานข้อมูล' },
  { entity: 'AuditLog', tables: ['audit_log'], what: 'ทุกการเปลี่ยนแปลง ใคร ทำอะไร เมื่อไร' },
];

// โครงสร้างตารางอ่านสดจาก PostgreSQL (information_schema)
async function tableInfo(t: string) {
  const cols = await all<{ name: string; type: string; pk: number }>(
    `SELECT c.column_name AS name, c.data_type AS type,
       CASE WHEN EXISTS (SELECT 1 FROM information_schema.table_constraints tc
         JOIN information_schema.key_column_usage k ON k.constraint_name = tc.constraint_name AND k.table_schema = tc.table_schema
         WHERE tc.table_schema = 'public' AND tc.table_name = c.table_name AND tc.constraint_type = 'PRIMARY KEY' AND k.column_name = c.column_name) THEN 1 ELSE 0 END AS pk
     FROM information_schema.columns c WHERE c.table_schema = 'public' AND c.table_name = ? ORDER BY c.ordinal_position`,
    t,
  );
  const fks = await all<{ from: string; table: string }>(
    `SELECT k.column_name AS "from", ccu.table_name AS "table" FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage k ON k.constraint_name = tc.constraint_name AND k.table_schema = tc.table_schema
       JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
     WHERE tc.table_schema = 'public' AND tc.constraint_type = 'FOREIGN KEY' AND tc.table_name = ?`,
    t,
  );
  const rows = (await one<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t}`))!.n;
  return { cols, fks, rows };
}

export default async function Model() {
  const info = new Map<string, Awaited<ReturnType<typeof tableInfo>>>();
  for (const t of MODEL.flatMap(m => m.tables)) info.set(t, await tableInfo(t));
  return (
    <>
      <PageHeader
        title="แบบข้อมูล (ตามแบบร่างของอาจารย์)"
        sub="PostgreSQL + Prisma แบบเดียวกับเว็บหลัก · โครงสร้างตารางใน prisma/migrations (คณะ ~6.6 พันชิ้น · ทั้ง ม. 3–8 หมื่นชิ้น ฐานข้อมูลเดียวรองรับสบาย)"
      />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {MODEL.map(m => (
          <Card key={m.entity} title={m.entity} right={m.tables.length ? null : <Tag tone="bg-brand-50 text-brand-700">คำนวณ</Tag>}>
            <p className="mb-2 text-sm text-slate-600">{m.what}</p>
            {m.tables.map(t => {
              const { cols, fks, rows } = info.get(t)!;
              return (
                <details key={t} className="mb-1.5 rounded-lg border border-slate-100 p-2">
                  <summary className="flex cursor-pointer justify-between py-1.5 text-sm">
                    <code className="font-semibold text-brand-700">{t}</code>
                    <span className="tabular text-slate-500">{n(rows)} แถว</span>
                  </summary>
                  <ul className="mt-1.5 space-y-0.5 font-mono text-[12px] text-slate-700">
                    {cols.map(c => {
                      const fk = fks.find(f => f.from === c.name);
                      return (
                        <li key={c.name}>
                          {c.pk ? '🔑 ' : ''}
                          {c.name} <span className="text-slate-500">{c.type}</span>
                          {fk && <span className="text-brand-600"> → {fk.table}</span>}
                        </li>
                      );
                    })}
                  </ul>
                </details>
              );
            })}
          </Card>
        ))}
      </div>
    </>
  );
}
