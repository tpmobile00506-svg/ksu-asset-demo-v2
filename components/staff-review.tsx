'use client';
// หน้าตรวจไฟล์แบบงานพัสดุ (ตามต้นแบบที่ผู้ใช้ดู 15 พ.ย. 2569)
// ต้องแก้ในไฟล์ก่อน · ต้องยืนยัน · ของใหม่ (จัดตามโครงการ) · ต่างจากระบบ (ไม่แก้) · ระบบไม่ได้อ่าน · ปุ่มนำเข้าล็อกจนเคลียร์ครบ
import Link from 'next/link';
import { LoaderCircle } from 'lucide-react';
import type { StaffCheck, StaffRow } from '@/lib/staff-import';
import type { Block, Confirm } from '@/lib/staff-check';
import type { RowOverride } from '@/etl/parse';
import { btnPrimary } from '@/components/ui';

const baht = (s: number) => (s / 100).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf = (n: number) => n.toLocaleString('th-TH');
const COLS = ['ลำดับ', 'หมายเลขครุภัณฑ์', 'รายการ', 'จำนวน', 'ราคาต่อหน่วย', 'จำนวนเงิน', 'หมายเหตุ', 'สาขา'];
const ROW_TYPES: [RowOverride, string][] = [
  ['item', 'ครุภัณฑ์ (ตามที่ระบบอ่าน)'],
  ['heading', 'หัวโครงการ'],
  ['cont', 'บรรทัดต่อของแถวบน'],
  ['skip', 'ข้ามแถวนี้ (ไม่นำเข้า)'],
];
const ROW_TYPE_LABEL: Record<string, string> = { item: 'ครุภัณฑ์', heading: 'หัวโครงการ', cont: 'บรรทัดต่อ', skip: 'ข้าม' };
const decided = (c: Confirm, d: Record<string, string>) => c.choices.some(([v]) => v === d[c.key]);

type Props = {
  staff: StaffCheck;
  fileName: string;
  decisions: Record<string, string>;
  pending: boolean;
  onOverride: (key: string, value: RowOverride | null) => void;
  onDecide: (key: string, value: string) => void;
  onCommit: () => void;
  onReset: () => void;
};

export default function StaffReview({ staff, fileName, decisions, pending, onOverride, onDecide, onCommit, onReset }: Props) {
  const confirmOf = new Map(staff.confirms.map(c => [c.key, c]));
  const undecided = staff.confirms.filter(c => !decided(c, decisions));
  // ของใหม่หลังใช้คำตอบ: "เป็นชิ้นเดิม" ไม่นับ · เลือกยอดเงินแล้วใช้ยอดนั้น
  const rowTotal = (r: StaffRow) => {
    const pc = confirmOf.get('price:' + r.key);
    return pc && decisions[pc.key] && pc.alt ? pc.alt[decisions[pc.key]] : r.total;
  };
  const dropped = (r: StaffRow) => decisions['same:' + r.key] === 'same';
  const kept = staff.newRows.filter(r => !dropped(r));
  // รายการแสดงแค่ 500 แถวแรก: แถวที่เกินมานับจากยอดรวมของระบบ
  const cut = staff.newRowsTotal > staff.newRows.length;
  const pieces = kept.reduce((t, r) => t + r.pieces, 0) + (cut ? staff.newPieces - staff.newRows.reduce((t, r) => t + r.pieces, 0) : 0);
  const total = kept.reduce((t, r) => t + rowTotal(r), 0) + (cut ? staff.newTotal - staff.newRows.reduce((t, r) => t + r.total, 0) : 0);
  const ready = staff.blocks.length === 0 && undecided.length === 0 && pieces > 0;
  const overrides = Object.entries(staff.overrides);

  // ของใหม่จัดตามโครงการ/ชุด (เรียงตามแถวในไฟล์)
  const groups = new Map<string, StaffRow[]>();
  for (const r of staff.newRows) {
    const k = r.group?.key ?? `single:${r.sheet}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(r);
  }
  const counts: [string, number, string, string][] = [
    ['rose', staff.blocks.length, 'ต้องแก้ในไฟล์ก่อน', 'sr-block'],
    ['amber', undecided.length, 'ต้องยืนยัน', 'sr-confirm'],
    ['emerald', pieces, 'ของใหม่ (ชิ้น)', 'sr-new'],
    ['slate', staff.existing, 'มีในระบบแล้ว (ข้าม)', ''],
    ['sky', staff.diffRowsTotal, 'ต่างจากระบบ (ไม่แก้)', 'sr-diff'],
    ['slate', staff.notRead.length, 'ระบบไม่ได้อ่าน', 'sr-notread'],
  ];
  const tone: Record<string, string> = {
    rose: 'border-rose-200 bg-rose-50 text-rose-700',
    amber: 'border-amber-200 bg-amber-50 text-amber-800',
    emerald: 'border-slate-200 bg-white text-emerald-700',
    sky: 'border-slate-200 bg-white text-sky-700',
    slate: 'border-slate-200 bg-white text-slate-900',
  };
  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <b>{fileName}</b>
        <span className="text-slate-600">
          · ไฟล์ครุภัณฑ์คงเหลือแบบงานพัสดุ · อ่าน {nf(staff.sheets)} ชีต · {nf(staff.filePieces)} ชิ้นในไฟล์
        </span>
        {pending && <LoaderCircle size={16} className="animate-spin text-brand-600" aria-label="กำลังตรวจใหม่" />}
        <button type="button" onClick={onReset} className="ml-auto text-sm font-medium text-brand-700 hover:underline">
          อัปโหลดไฟล์ใหม่
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
        {counts.map(([t, n, label, target]) => (
          <button
            key={label}
            type="button"
            disabled={!target || n === 0}
            onClick={() => jump(target)}
            className={`rounded-xl border px-3 py-2 text-left disabled:cursor-default ${tone[t]} ${n === 0 ? 'opacity-60' : ''}`}
          >
            <div className="tabular text-2xl font-bold leading-tight">{nf(n)}</div>
            <div className="text-xs text-slate-600">{label}</div>
          </button>
        ))}
      </div>

      {(staff.blocks.length > 0 || overrides.length > 0) && (
        <section id="sr-block" className="overflow-hidden rounded-xl border border-rose-200 bg-white">
          <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-rose-200 bg-rose-50 px-4 py-2.5">
            <h2 className="font-semibold text-rose-700">ต้องแก้ในไฟล์ก่อน ({nf(staff.blocks.length)})</h2>
            <p className="text-xs text-slate-600">แก้ใน Excel แล้วกด "อัปโหลดไฟล์ใหม่" · ถ้าระบบอ่านผิดประเภท เปลี่ยนประเภทแถวได้ · ยังมีแถวในกล่องนี้ นำเข้าไม่ได้ทั้งไฟล์</p>
          </header>
          {staff.blocks.map(b => (
            <BlockItem key={b.key} b={b} value={staff.overrides[b.key] ?? 'item'} disabled={pending} onChange={v => onOverride(b.key, v === 'item' ? null : v)} />
          ))}
          {overrides.length > 0 && (
            <div className="border-t border-slate-100 bg-slate-50 px-4 py-2.5 text-sm">
              <span className="text-slate-600">เปลี่ยนประเภทแถวแล้ว: </span>
              {overrides.map(([k, v]) => (
                <span key={k} className="mr-3 inline-flex items-center gap-1">
                  {k.replace(':', ' · แถว ')} → <b>{ROW_TYPE_LABEL[v]}</b>
                  <button type="button" disabled={pending} onClick={() => onOverride(k, null)} className="text-xs font-medium text-brand-700 hover:underline">
                    ยกเลิก
                  </button>
                </span>
              ))}
            </div>
          )}
        </section>
      )}

      {staff.confirms.length > 0 && (
        <section id="sr-confirm" className="overflow-hidden rounded-xl border border-amber-200 bg-white">
          <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-amber-200 bg-amber-50 px-4 py-2.5">
            <h2 className="font-semibold text-amber-800">ต้องยืนยัน ({nf(undecided.length)})</h2>
            <p className="text-xs text-slate-600">เลือกให้ครบก่อน ปุ่มนำเข้าจึงกดได้</p>
          </header>
          {staff.confirms.map(c => (
            <ConfirmItem key={c.key} c={c} value={decisions[c.key]} onDecide={v => onDecide(c.key, v)} />
          ))}
        </section>
      )}

      <section id="sr-new" className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-200 px-4 py-2.5">
          <h2 className="font-semibold text-emerald-700">
            ของใหม่ {nf(pieces)} ชิ้น · {baht(total)} บาท
          </h2>
          <p className="text-xs text-slate-600">
            จัดตามโครงการ/ชุด · กดหัวเพื่อพับหรือกาง{staff.newRowsTotal > staff.newRows.length ? ` · แสดง ${nf(staff.newRows.length)} แถวแรกจาก ${nf(staff.newRowsTotal)}` : ''}
          </p>
        </header>
        {staff.newRows.length === 0 ? (
          <p className="px-4 py-4 text-sm text-slate-600">{staff.blocks.length ? 'ยังไม่มีของใหม่ที่นำเข้าได้ · แก้แถวในกล่อง "ต้องแก้" ก่อน' : 'ไม่มีของใหม่ในไฟล์ · ทุกแถวมีในระบบแล้ว ไม่ต้องนำเข้า'}</p>
        ) : (
          [...groups].map(([k, rows]) => {
            const g = rows[0].group;
            const live = rows.filter(r => !dropped(r));
            return (
              <details key={k} open className="group border-t border-slate-100 first:border-t-0">
                <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] gap-3 px-4 py-2.5 hover:bg-slate-50">
                  <div className="min-w-0">
                    <div className="font-semibold">
                      <span className="mr-1 inline-block text-slate-400 transition group-open:rotate-90">›</span>
                      {g ? `${g.kind}: ${g.name}` : `ของเดี่ยว · ชีต ${rows[0].sheet}`}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                      {g && <span>{g.sheet} แถว {g.row}</span>}
                      {g && (g.linked ? <Pill tone="bg-brand-50 text-brand-700">{g.kind}เดิม · ผูกเข้ากลุ่มเดิมในระบบ</Pill> : <Pill tone="bg-emerald-50 text-emerald-700">หัว{g.kind}ใหม่</Pill>)}
                      {g?.tail && <Pill tone="bg-amber-50 text-amber-800">อยู่ท้ายชีต ระบบนับเข้า{g.kind}สุดท้ายของชีต · ถ้าไม่ใช่ ให้ขึ้นหัวใหม่ใน Excel</Pill>}
                    </div>
                  </div>
                  <div className="tabular text-right font-semibold">
                    {baht(live.reduce((t, r) => t + rowTotal(r), 0))}
                    <div className="text-xs font-normal text-slate-500">{nf(live.reduce((t, r) => t + r.pieces, 0))} ชิ้น</div>
                  </div>
                </summary>
                <ul className="space-y-1.5 px-4 pb-3 sm:pl-8">
                  {rows.map(r => {
                    const waiting = staff.confirms.filter(c => c.sheet === r.sheet && c.row === r.row && !decided(c, decisions));
                    return (
                      <li key={r.key} className={`grid grid-cols-[minmax(0,1fr)_auto] gap-3 rounded-lg bg-slate-50 px-3 py-2 text-sm ${dropped(r) ? 'opacity-50' : ''}`}>
                        <div className="min-w-0">
                          <div className={`font-medium ${dropped(r) ? 'line-through' : ''}`}>{r.name}</div>
                          <div className="break-words text-xs text-slate-500">
                            {r.sheet} แถว {r.row} · {r.code ? <span className="font-mono">{r.code}</span> : 'ไม่มีหมายเลข'} · สาขา {r.branch}
                            {r.status !== 'ใช้งาน' && ` · สถานะ ${r.status}`}
                          </div>
                          {dropped(r) && <div className="text-xs font-medium text-slate-600">เลือก "เป็นชิ้นเดิม" · ไม่นำเข้า</div>}
                          {waiting.map(c => (
                            <div key={c.key} className="text-xs font-medium text-amber-800">
                              รอยืนยัน: {c.title}
                            </div>
                          ))}
                          {r.notes.map((n, i) => (
                            <div key={i} className="text-xs text-amber-800">
                              {n}
                            </div>
                          ))}
                        </div>
                        <div className="tabular text-right">
                          {nf(r.pieces)} ชิ้น
                          <div className="text-xs text-slate-500">{baht(rowTotal(r))}</div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </details>
            );
          })
        )}
      </section>

      <section id="sr-diff" className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-200 px-4 py-2.5">
          <h2 className="font-semibold text-sky-700">ต่างจากระบบ ({nf(staff.diffRowsTotal)})</h2>
          <p className="text-xs text-slate-600">ไม่แก้ให้ ถ้าจะเปลี่ยน แก้ที่หน้าครุภัณฑ์ชิ้นนั้น (มีประวัติการแก้)</p>
        </header>
        {staff.diffs.length === 0 ? (
          <p className="px-4 py-3 text-sm text-slate-600">ไม่มีแถวที่ต่างจากระบบ</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {staff.diffs.map((d, i) => (
              <li key={i} className="grid gap-x-3 gap-y-0.5 px-4 py-2.5 text-sm sm:grid-cols-[8rem_minmax(0,1fr)_auto] sm:items-center">
                <span className="tabular text-xs text-slate-500">
                  {d.sheet} · {d.row}
                </span>
                <div className="min-w-0">
                  <div className="font-medium">
                    {d.name} <span className="text-xs font-normal text-slate-500">({nf(d.pieces)} ชิ้น)</span>
                  </div>
                  <div className="break-words">
                    {d.field}: <span className="text-slate-500 line-through decoration-slate-300">{d.system}</span> → <span className="font-medium text-amber-800">{d.file}</span>
                  </div>
                </div>
                <Link href={`/assets/${d.assetId}`} className="font-mono text-xs text-brand-700 hover:underline">
                  {d.assetCode}
                </Link>
              </li>
            ))}
            {staff.diffRowsTotal > staff.diffs.length && <li className="px-4 py-2 text-xs text-slate-500">แสดง {nf(staff.diffs.length)} จุดแรกจาก {nf(staff.diffRowsTotal)}</li>}
          </ul>
        )}
      </section>

      {staff.notRead.length > 0 && (
        <section id="sr-notread" className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-200 px-4 py-2.5">
            <h2 className="font-semibold text-amber-800">ระบบไม่ได้อ่านเป็นครุภัณฑ์ ({nf(staff.notRead.length)})</h2>
            <p className="text-xs text-slate-600">ตรวจว่ามีของที่ควรนับไหม ถ้ามี ให้ย้ายเข้าตารางใน Excel แล้วอัปโหลดใหม่</p>
          </header>
          <ul className="divide-y divide-slate-100">
            {staff.notRead.map((n, i) => (
              <li key={i} className="grid gap-x-3 gap-y-0.5 px-4 py-2.5 text-sm sm:grid-cols-[12rem_minmax(0,1fr)]">
                <span className="text-xs text-slate-500">
                  {n.row ? `${n.sheet} · แถว ${n.row}` : `ชีต "${n.sheet}"`} · {n.kind === 'right-side' ? 'นอกตารางทางขวา (เก็บเป็นโน้ตของแถวบน)' : n.kind === 'above-header' ? 'เหนือหัวตาราง' : 'ไม่ได้อ่านทั้งชีต'}
                </span>
                <span className="break-words">{n.text}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="sticky bottom-0 z-10 -mx-5 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-200 bg-white/95 px-5 py-3 backdrop-blur">
        <div className="text-sm">
          นำเข้า <b className="tabular">{nf(pieces)}</b> ชิ้น · <b className="tabular">{baht(total)}</b> บาท
        </div>
        <div className={`text-xs ${ready ? 'text-emerald-700' : 'text-rose-700'}`}>
          {ready ? (
            'พร้อมนำเข้า · ของที่มีแล้วไม่แตะ · ของที่ต่างจากระบบไม่แก้'
          ) : (
            <>
              {staff.blocks.length > 0 && <div>ต้องแก้ในไฟล์อีก {nf(staff.blocks.length)} แถว</div>}
              {undecided.length > 0 && <div>ต้องยืนยันอีก {nf(undecided.length)} เรื่อง</div>}
              {staff.blocks.length === 0 && undecided.length === 0 && <div>ไม่มีของใหม่ให้นำเข้า</div>}
            </>
          )}
        </div>
        <button type="button" onClick={onCommit} disabled={!ready || pending} className={`${btnPrimary} ml-auto disabled:cursor-not-allowed disabled:bg-slate-300`}>
          {pending ? <LoaderCircle size={16} className="animate-spin" /> : null} นำเข้าเฉพาะของใหม่ {nf(pieces)} ชิ้น
        </button>
      </div>
    </div>
  );
}

function Pill({ tone, children }: { tone: string; children: React.ReactNode }) {
  return <span className={`inline-flex rounded-md px-1.5 py-0.5 text-[11px] font-medium ${tone}`}>{children}</span>;
}

function BlockItem({ b, value, disabled, onChange }: { b: Block; value: RowOverride; disabled: boolean; onChange: (v: RowOverride) => void }) {
  const id = `rt-${b.key}`;
  return (
    <div className="space-y-2 border-t border-slate-100 px-4 py-3 first:border-t-0">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <span className="tabular text-xs text-slate-500">
          {b.sheet} · แถว {b.row}
        </span>
        <span className="font-semibold">{b.title}</span>
      </div>
      <p className="text-sm text-slate-700">{b.why}</p>
      <div className="overflow-x-auto">
        <table className="min-w-[760px] border-collapse text-xs">
          <thead>
            <tr>
              <th className="whitespace-nowrap border border-slate-300 bg-slate-100 px-2 py-0.5 font-normal text-slate-500"></th>
              {COLS.map((c, i) => (
                <th key={c} className="border border-slate-300 bg-slate-100 px-2 py-0.5 font-normal text-slate-500">
                  {'ABCDEFGH'[i]} · {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="border border-slate-300 bg-slate-100 px-2 py-0.5 text-center text-slate-500">{b.row}</td>
              {b.cells.map((c, i) => (
                <td key={i} className={`whitespace-nowrap border border-slate-300 px-2 py-0.5 ${b.hi.includes(i) ? 'bg-rose-100 font-semibold text-rose-800 outline outline-2 -outline-offset-2 outline-rose-500' : ''} ${[0, 3, 4, 5].includes(i) ? 'text-right' : ''}`}>
                  {c}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label htmlFor={id} className="text-xs text-slate-600">
          ระบบอ่านแถวนี้เป็น
        </label>
        <select id={id} value={value} disabled={disabled} onChange={e => onChange(e.target.value as RowOverride)} className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm">
          {ROW_TYPES.map(([v, t]) => (
            <option key={v} value={v}>
              {t}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

function ConfirmItem({ c, value, onDecide }: { c: Confirm; value: string | undefined; onDecide: (v: string) => void }) {
  const ok = c.choices.some(([v]) => v === value);
  const id = `cf-${c.key}`;
  return (
    <div className={`space-y-2 border-t border-slate-100 px-4 py-3 first:border-t-0 ${ok ? 'bg-slate-50' : ''}`}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        {c.sheet && (
          <span className="tabular text-xs text-slate-500">
            {c.sheet} · แถว {c.row}
          </span>
        )}
        <span className="font-semibold">{c.title}</span>
        {ok && <span className="text-xs font-semibold text-emerald-700">เลือกแล้ว</span>}
      </div>
      <p className="text-sm text-slate-700">{c.why}</p>
      <div className="flex flex-wrap items-center gap-2">
        {c.kind === 'branch' ? (
          <>
            <label htmlFor={id} className="text-xs text-slate-600">
              สาขาเจ้าของ
            </label>
            <select id={id} value={value ?? ''} onChange={e => onDecide(e.target.value)} className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm">
              <option value="">เลือกสาขา…</option>
              {c.choices.map(([v, t]) => (
                <option key={v} value={v}>
                  {t}
                </option>
              ))}
            </select>
          </>
        ) : (
          c.choices.map(([v, t]) => (
            <button
              key={v}
              type="button"
              aria-pressed={value === v}
              onClick={() => onDecide(v)}
              className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${value === v ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}
            >
              {t}
            </button>
          ))
        )}
        {c.kind === 'price' && <span className="text-xs text-slate-500">หรือแก้ใน Excel แล้วอัปโหลดใหม่</span>}
      </div>
    </div>
  );
}
