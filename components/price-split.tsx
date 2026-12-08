'use client';
// ช่องราคารวมใหม่ของทั้งรายการจัดซื้อ + ดูทันทีว่าแบ่งได้ชิ้นละเท่าไร (คิดเป็นสตางค์ เศษไปที่ชิ้นแรกๆ เหมือนตอนบันทึกจริง)
import { useState } from 'react';
import { parseMoney } from '@/lib/entry-rules';

const baht = (st: number) => (st / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function PriceSplit({ pieces, current, className }: { pieces: number; current: number; className: string }) {
  const [v, setV] = useState('');
  const m = v.trim() ? parseMoney(v) : null;
  let note = 'แบ่งใหม่ให้ทุกชิ้นเท่ากัน เศษสตางค์ไปที่ชิ้นแรกๆ · แก้ทีละชิ้นไม่ได้ เพราะยอดรวมต้องตรงกับสัญญา';
  if (m?.error) note = m.error;
  else if (m?.satang !== null && m?.satang !== undefined) {
    const each = Math.floor(m.satang / pieces);
    const rem = m.satang - each * pieces;
    note = `แบ่ง ${pieces.toLocaleString('th-TH')} ชิ้น: ชิ้นละ ${baht(each)} บาท${rem ? ` · ${rem.toLocaleString('th-TH')} ชิ้นแรกได้เพิ่มชิ้นละ 0.01 บาท` : ' · ลงตัวพอดี'} · รวม ${baht(each * pieces + rem)} บาท`;
  }
  return (
    <>
      <input name="total" value={v} onChange={e => setV(e.target.value)} inputMode="decimal" required placeholder={baht(current)} className={`${className} text-right`} aria-label="ราคารวมใหม่ของทั้งรายการจัดซื้อ (บาท)" />
      <p className={`rounded-lg px-3 py-2 text-xs ${m?.error ? 'bg-rose-50 text-rose-800' : 'bg-slate-50 text-slate-600'}`}>{note}</p>
    </>
  );
}
