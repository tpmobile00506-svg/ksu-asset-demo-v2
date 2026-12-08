'use client';
// เลือกของที่มีอยู่หลายชิ้นใส่เข้าโครงการ (18 พ.ย. 2569 ตามตัวอย่าง 15 ขั้น 4)
// ค้นทันทีที่พิมพ์ + chips สาขา (เลือกได้หลายสาขา) · ติ๊กชิ้นหนึ่ง = ทั้งรายการจัดซื้อ (ซื้อพร้อมกัน ย้ายพร้อมกัน) · เหตุผลครั้งเดียว
import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { TriangleAlert } from 'lucide-react';
import { moveIntoProjectAction } from '@/app/project-actions';
import { btnPrimary, input } from '@/components/ui';

export type Candidate = { id: number; name: string; legacy: string | null; asset_code: string; org: string; cost: number; acq: number; k: number; n: number; other: string | null };
const baht = (s: number) => (s / 100).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const th = (n: number) => n.toLocaleString('th-TH');
const key = (s: string) => s.toLowerCase().replace(/[\s\-().\/]/g, '');
const SHOW = 200; // แสดงทีละไม่เกิน 200 แถว (ค้นหรือเลือกสาขาให้แคบลง)

export default function PullIntoProject({ projectId, candidates, orgs }: { projectId: number; candidates: Candidate[]; orgs: { code: string; abbr: string; name: string }[] }) {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [pickedOrgs, setPickedOrgs] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const abbr = (code: string) => orgs.find(o => o.code === code)?.abbr ?? code;

  const list = useMemo(() => {
    const t = q.trim().toLowerCase(), tk = key(q);
    return candidates.filter(c => {
      if (pickedOrgs.size && !pickedOrgs.has(c.org)) return false;
      if (!t) return true;
      return c.name.toLowerCase().includes(t) || (tk.length >= 3 && (key(c.legacy ?? '').includes(tk) || key(c.asset_code).includes(tk)));
    });
  }, [candidates, q, pickedOrgs]);
  const perOrg = useMemo(() => {
    const m: Record<string, number> = {};
    for (const c of candidates) m[c.org] = (m[c.org] ?? 0) + 1;
    return m;
  }, [candidates]);
  const chosen = candidates.filter(c => picked.has(c.id));
  const fromOther = new Set(chosen.filter(c => c.other).map(c => c.other));

  // ติ๊ก/เอาออก ทั้งรายการจัดซื้อของชิ้นนั้น
  const toggle = (c: Candidate, on: boolean) =>
    setPicked(prev => {
      const next = new Set(prev);
      for (const x of candidates) if (x.acq === c.acq) (on ? next.add(x.id) : next.delete(x.id));
      return next;
    });
  const toggleOrg = (code: string) =>
    setPickedOrgs(prev => {
      const next = new Set(prev);
      if (!code) next.clear();
      else if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  const submit = () => {
    if (!picked.size) return setMsg({ ok: false, text: 'ติ๊กเลือกของก่อน' });
    if (!reason.trim()) return setMsg({ ok: false, text: 'ใส่เหตุผลก่อน' });
    start(async () => {
      const r = await moveIntoProjectAction(projectId, [...picked], reason);
      if (r.ok) router.push(`/projects/${projectId}?saved=${encodeURIComponent(r.message)}`);
      else setMsg({ ok: false, text: r.message });
    });
  };

  if (!candidates.length) return <p className="text-sm text-slate-600">ไม่มีของที่ยังไม่อยู่ในโครงการนี้</p>;
  return (
    <div className="space-y-3">
      <input value={q} onChange={e => setQ(e.target.value)} type="search" placeholder="ค้นชื่อหรือหมายเลขครุภัณฑ์ (พิมพ์แล้วค้นเลย)" aria-label="ค้นหาของที่มีอยู่" className={input} />
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="เลือกสาขา (ได้หลายสาขา)">
        <button type="button" aria-pressed={!pickedOrgs.size} onClick={() => toggleOrg('')} className={chip(!pickedOrgs.size)}>
          ทุกสาขา ({th(candidates.length)})
        </button>
        {orgs.map(o =>
          perOrg[o.code] ? (
            <button key={o.code} type="button" title={o.name} aria-pressed={pickedOrgs.has(o.code)} onClick={() => toggleOrg(o.code)} className={chip(pickedOrgs.has(o.code))}>
              {o.abbr === '?' ? 'ไม่ทราบสาขา' : o.abbr} ({th(perOrg[o.code])})
            </button>
          ) : null,
        )}
      </div>
      <div className="max-h-[28rem] overflow-y-auto rounded-xl border border-slate-200">
        {list.slice(0, SHOW).map(c => {
          const on = picked.has(c.id);
          return (
            <label key={c.id} className={`grid cursor-pointer grid-cols-[1.25rem_minmax(0,1fr)_auto] items-start gap-3 border-t border-slate-100 px-3 py-2 first:border-t-0 ${on ? 'bg-brand-50' : 'hover:bg-slate-50'}`}>
              <input type="checkbox" checked={on} onChange={e => toggle(c, e.target.checked)} className="mt-1 h-4 w-4" />
              <span className="min-w-0">
                <span className="block font-semibold text-slate-900">{c.name}</span>
                <span className="block break-all font-mono text-xs text-brand-700">{c.legacy ?? c.asset_code}</span>
                {c.n > 1 && <span className="block text-[11px] text-amber-700">ซื้อพร้อมกัน {th(c.n)} ชิ้น (ชิ้นที่ {th(c.k)}) · ย้ายพร้อมกันทั้งชุด</span>}
                {c.other && <span className="block text-[11px] text-rose-700">ตอนนี้อยู่โครงการ: {c.other}</span>}
              </span>
              <span className="tabular text-right text-xs text-slate-500">
                {abbr(c.org)}
                <br />
                {baht(c.cost)}
              </span>
            </label>
          );
        })}
        {!list.length && <p className="px-3 py-6 text-center text-sm text-slate-500">ไม่พบของตามที่ค้น</p>}
        {list.length > SHOW && <p className="px-3 py-2 text-center text-xs text-slate-500">แสดง {th(SHOW)} จาก {th(list.length)} ชิ้น · ค้นหรือเลือกสาขาให้แคบลง</p>}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
        <span>
          เลือกแล้ว <b className="text-slate-900">{th(chosen.length)}</b> ชิ้น · รวม <b className="tabular text-slate-900">{baht(chosen.reduce((t, c) => t + c.cost, 0))}</b> บาท
        </span>
        {chosen.length > 0 && (
          <button type="button" onClick={() => setPicked(new Set())} className="text-brand-700 hover:underline">
            ล้างที่เลือก
          </button>
        )}
      </div>
      {fromOther.size > 0 && (
        <p className="flex items-start gap-1.5 text-sm text-rose-700">
          <TriangleAlert size={15} className="mt-0.5 shrink-0" /> มีของที่ตอนนี้อยู่โครงการอื่น ({[...fromOther].join(', ')}) จะถูกย้ายออกมาเข้าโครงการนี้
        </p>
      )}
      <label className="grid">
        <span className="mb-1 block text-xs font-medium text-slate-600">เหตุผล *</span>
        <input value={reason} onChange={e => setReason(e.target.value)} placeholder="เช่น ซื้อจากโครงการนี้ แต่ตอนลงทะเบียนไม่ได้ใส่โครงการ" className={`${input} ${msg && !msg.ok && !reason.trim() ? 'border-rose-400 ring-2 ring-rose-100' : ''}`} />
      </label>
      {msg && (
        <p role="alert" className={msg.ok ? 'text-sm text-emerald-700' : 'text-sm text-rose-700'}>
          {msg.text}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={submit} disabled={pending} className={`${btnPrimary} disabled:opacity-70`}>
          {pending ? 'กำลังบันทึก…' : chosen.length ? `ใส่ ${th(chosen.length)} ชิ้นเข้าโครงการ` : 'ใส่เข้าโครงการ'}
        </button>
        <span className="text-xs text-slate-500">เข้าโครงการแล้ว ปีงบและประเภทงบของของเหล่านี้จะใช้ของโครงการ · ลงประวัติทุกชิ้น</span>
      </div>
    </div>
  );
}

const chip = (on: boolean) =>
  `inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[13px] ${on ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-brand-600/50'}`;
