'use client';
// หน้าเพิ่มครุภัณฑ์หน้าเดียว (18 พ.ย. 2569 ตามตัวอย่าง 15 ที่ผู้ใช้ตกลง · ยังไม่มี "วางจาก Excel")
// 1 อยู่ในโครงการไหม: ไม่อยู่ / โครงการที่มีอยู่ / สร้างโครงการใหม่ (บังคับแค่ ชื่อ ปีงบ ประเภทงบ)
// 2 ค่าเริ่มต้นของทุกรายการ: สาขา อาคาร ห้อง · 3 การ์ดรายการ: บังคับแค่ ชื่อ หมวด จำนวน ราคาต่อหน่วย
// เลขครุภัณฑ์ใส่เลขชิ้นแรก ระบบนับต่อให้ (1 เลข = 1 ชิ้น) · มีแถบงบเมื่อโครงการมีงบ · เกินงบต้องติ๊กยืนยัน
// แทนฟอร์มเพิ่มทีละรายการเดิมและหน้าเพิ่มโครงการแบบตาราง (/projects/new พามาหน้านี้แทน)
import { useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CircleCheck, ImagePlus, Plus, Trash2, TriangleAlert } from 'lucide-react';
import { saveEntriesAction } from '@/app/project-actions';
import type { EntryInput, EntryResult } from '@/lib/projects';
import { FIELD_LABEL, MAX_QUANTITY, budgetState, parseMoney, seqCodes } from '@/lib/entry-rules';
import { btnGhost, btnPrimary, input } from '@/components/ui';

export type ProjectOption = { id: number; name: string; fiscal_year: number | null; fund: string | null; budget: number | null; used: number; lines: number; pieces: number };
type Props = {
  categories: { code: string; short: string; life_years: number }[];
  orgs: { code: string; abbr: string; name: string }[];
  buildings: { id: number; name: string }[];
  rooms: { id: number; parent_id: number; name: string }[];
  projects: ProjectOption[];
  funds: string[];
  custodians: string[];
  taken: string[]; // เลขที่มีในทะเบียนแล้ว (เตือนก่อนบันทึก เซิร์ฟเวอร์ตรวจอีกที)
  reportYear: number;
  initialMode: Mode;
  initialProject: string;
};
type Mode = 'none' | 'old' | 'new';
// รูปของการ์ด: 1 รูป ใช้ร่วมทุกชิ้นในรายการนั้น (acquisitions.photo) · file = รูปที่ย่อในเครื่องแล้ว
type Photo = { file: File; url: string; name: string };
type Item = { key: number; name: string; category: string; quantity: string; unitWord: string; unitPrice: string; first: string; kit: boolean; kitItems: string; custodian: string; branch: string; buildingId: string; roomId: string; photo: Photo | null; photoErr: string };
let nextKey = 1;
const blank = (): Item => ({ key: nextKey++, name: '', category: '', quantity: '1', unitWord: '', unitPrice: '', first: '', kit: false, kitItems: '', custodian: '', branch: '', buildingId: '', roomId: '', photo: null, photoErr: '' });
// เหมือน PHOTO_MAX / PHOTO_TYPES ใน lib/asset-edit.ts (ไฟล์นั้นใช้ฝั่งเครื่องเราไม่ได้) · เซิร์ฟเวอร์ตรวจอีกที
const PHOTO_MAX = 4 * 1024 * 1024;
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const SEND_MAX = 7 * 1024 * 1024; // รูปทุกการ์ดรวมกันต่อการบันทึก 1 ครั้ง (เซิร์ฟเวอร์รับได้ 8 MB)
// ย่อในเครื่องก่อนส่ง (ด้านยาวไม่เกิน 1600 px เท่ากับที่เซิร์ฟเวอร์ย่อ) ให้ส่งหลายรูปทีเดียวได้ · เซิร์ฟเวอร์ย่อและลบพิกัดอีกรอบ
async function shrink(f: File): Promise<File> {
  const src = URL.createObjectURL(f);
  try {
    const img = await new Promise<HTMLImageElement>((ok, bad) => {
      const im = new Image();
      im.onload = () => ok(im);
      im.onerror = bad;
      im.src = src;
    });
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff'; // PNG พื้นใสให้เป็นพื้นขาว
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>(ok => c.toBlob(ok, 'image/jpeg', 0.85));
    if (!blob) throw new Error('ย่อรูปไม่ได้');
    return new File([blob], `${f.name.replace(/\.[^.]+$/, '')}.jpg`, { type: 'image/jpeg' });
  } finally {
    URL.revokeObjectURL(src);
  }
}
const baht = (s: number) => (s / 100).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const th = (n: number) => n.toLocaleString('th-TH');
const label = 'mb-1 block text-xs font-medium text-slate-600';
const qtyOf = (q: string) => (/^\d+$/.test(q.trim()) && Number(q) > 0 ? Number(q) : 0);
const priceOf = (p: string) => (p.trim() ? parseMoney(p).satang : null);

export default function AddAssetsForm(p: Props) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>(p.initialMode);
  const [projectId, setProjectId] = useState(p.initialProject);
  const [head, setHead] = useState({ name: '', fiscalYear: String(p.reportYear), fund: '', method: 'ซื้อ', contractNo: '', receivedDate: '', budget: '' });
  const [def, setDef] = useState({ branch: '', buildingId: '', roomId: '' });
  const [items, setItems] = useState<Item[]>([blank()]);
  const [confirmOver, setConfirmOver] = useState(false);
  const [tried, setTried] = useState(false);
  const [result, setResult] = useState<EntryResult | null>(null);
  const [pending, start] = useTransition();
  const taken = useMemo(() => new Set(p.taken), [p.taken]);
  const proj = mode === 'old' ? (p.projects.find(x => String(x.id) === projectId) ?? null) : null;
  const setH = (k: keyof typeof head) => (e: { target: { value: string } }) => setHead(v => ({ ...v, [k]: e.target.value }));
  const setItem = (i: number, patch: Partial<Item>) => setItems(list => list.map((it, j) => (j === i ? { ...it, ...patch } : it)));
  // รูป: อ้างการ์ดด้วย key (ย่อรูปใช้เวลา ระหว่างนั้นการ์ดอาจถูกลบหรือเลื่อนลำดับ)
  const setByKey = (key: number, patch: (it: Item) => Partial<Item>) => setItems(list => list.map(it => (it.key === key ? { ...it, ...patch(it) } : it)));
  const pickPhoto = async (key: number, f: File) => {
    if (!PHOTO_TYPES.includes(f.type)) return setByKey(key, () => ({ photoErr: 'ใช้ได้เฉพาะรูป JPEG PNG หรือ WebP' }));
    if (f.size > PHOTO_MAX) return setByKey(key, () => ({ photoErr: `รูปใหญ่ ${(f.size / 1048576).toFixed(1)} MB เกิน 4 MB ลองย่อรูปก่อน` }));
    try {
      const small = await shrink(f);
      const url = URL.createObjectURL(small);
      setByKey(key, it => {
        if (it.photo) URL.revokeObjectURL(it.photo.url);
        return { photo: { file: small, url, name: f.name }, photoErr: '' };
      });
    } catch {
      setByKey(key, () => ({ photoErr: 'เปิดรูปนี้ไม่ได้ ลองรูปอื่น' }));
    }
  };
  const dropPhoto = (key: number) =>
    setByKey(key, it => {
      if (it.photo) URL.revokeObjectURL(it.photo.url);
      return { photo: null, photoErr: '' };
    });

  // เลขครุภัณฑ์ของแต่ละการ์ด + ปัญหาเลข (นับต่อไม่ได้ / ซ้ำกันเอง / ซ้ำการ์ดอื่น / มีในทะเบียนแล้ว)
  const view = useMemo(() => {
    const codes = items.map(it => {
      const n = qtyOf(it.quantity);
      const first = it.first.trim();
      if (!first || !n) return { codes: [] as string[], err: '' };
      const list = n === 1 ? [first] : seqCodes(first, n);
      if (!list) return { codes: [], err: 'นับเลขต่อไม่ได้ เลขต้องลงท้ายด้วยตัวเลข เช่น …-001 หรือ …-001(030) · เลขไม่เรียงกัน เว้นว่างไว้แล้วใส่ทีหลังในหน้าแก้ไขทีละชิ้น' };
      return { codes: list, err: '' };
    });
    const seen = new Map<string, number>();
    codes.forEach((c, i) => {
      if (c.err) return;
      for (const code of c.codes) {
        if (taken.has(code)) { c.err = `เลข ${code} มีในทะเบียนแล้ว (ของชิ้นอื่น)`; break; }
        if (seen.has(code)) { c.err = seen.get(code) === i ? `เลข ${code} ซ้ำกันเองในรายการนี้` : `เลข ${code} ซ้ำกับรายการที่ ${seen.get(code)! + 1}`; break; }
        seen.set(code, i);
      }
    });
    let pieces = 0, money = 0, lines = 0;
    const cats = new Set<string>();
    items.forEach(it => {
      if (!it.name.trim() && !it.unitPrice.trim() && !it.category) return;
      lines++;
      const n = qtyOf(it.quantity), u = priceOf(it.unitPrice);
      pieces += n;
      if (n && u !== null) money += n * u;
      if (it.category) cats.add(it.category);
    });
    return { codes, pieces, money, lines, cats: cats.size };
  }, [items, taken]);

  const budget = proj?.budget ?? (mode === 'new' && head.budget.trim() ? parseMoney(head.budget).satang : null);
  const already = proj?.used ?? 0;
  const bar = budget ? budgetState(budget, already, view.money) : null;

  // ปัญหาจากเซิร์ฟเวอร์: row = ลำดับการ์ด
  const serverBad = new Set((result?.problems ?? []).filter(x => x.level === 'error').map(x => `${x.row ?? 0}:${x.field}`));
  const bad = (row: number, field: string, emptyNow: boolean) => (tried && emptyNow) || serverBad.has(`${row}:${field}`);
  const headBad = (field: string, emptyNow: boolean) => (tried && emptyNow) || serverBad.has(`0:${field}`) || serverBad.has(`undefined:${field}`);
  const cls = (isBad: boolean) => `${input} ${isBad ? 'border-rose-400 ring-2 ring-rose-100' : ''}`;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (view.codes.some(c => c.err)) return;
    const sending = items.reduce((t, it) => t + (it.photo?.file.size ?? 0), 0);
    if (sending > SEND_MAX) {
      setResult({ ok: false, problems: [{ level: 'error', field: 'photo', message: `รูปรวมกัน ${(sending / 1048576).toFixed(1)} MB มากเกินไปสำหรับการบันทึกครั้งเดียว · บันทึกทีละน้อยรายการ (กด "เพิ่มต่อ" หลังบันทึก) หรือใส่รูปทีหลังในหน้าแก้ไข` }], projectId: null, firstId: null, lines: 0, pieces: 0, total: 0, over: null, acquisitionIds: [] });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    start(async () => {
      const loc = (b: string, r: string) => Number(r) || Number(b) || null;
      const input: EntryInput = {
        mode,
        projectId: mode === 'old' ? Number(projectId) || null : null,
        name: head.name, fiscalYear: head.fiscalYear, fund: head.fund, method: head.method, contractNo: head.contractNo, receivedDate: head.receivedDate, budget: head.budget,
        branch: def.branch, locationId: loc(def.buildingId, def.roomId),
        lines: items.map((it, i) => ({
          name: it.name, category: it.category, quantity: it.quantity, unitWord: it.unitWord, unitPrice: it.unitPrice,
          branch: it.branch, locationId: it.buildingId ? loc(it.buildingId, it.roomId) : null, custodian: it.custodian,
          legacyCodes: view.codes[i].codes, kit: it.kit, kitItems: it.kitItems,
        })),
        confirmOver,
      };
      const fd = new FormData();
      fd.set('input', JSON.stringify(input));
      items.forEach((it, i) => it.photo && fd.set(`photo-${i}`, it.photo.file));
      const r = await saveEntriesAction(fd);
      setResult(r);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      if (r.ok) router.refresh();
    });
  };
  // เพิ่มต่อ: เก็บโครงการ (โครงการใหม่ที่เพิ่งสร้าง → เลือกเป็นโครงการที่มีอยู่) และค่าเริ่มต้นไว้ ล้างการ์ด
  const again = () => {
    if (result?.projectId) {
      setMode('old');
      setProjectId(String(result.projectId));
    }
    items.forEach(it => it.photo && URL.revokeObjectURL(it.photo.url));
    setItems([blank()]);
    setTried(false);
    setConfirmOver(false);
    setResult(null);
  };

  if (result?.ok)
    return (
      <div className="space-y-4">
        <div className="flex gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <CircleCheck size={18} className="mt-0.5 shrink-0" />
          <div>
            บันทึกแล้ว <b>{th(result.lines)}</b> รายการ <b>{th(result.pieces)}</b> ชิ้น (ชิ้นละ 1 เลข) · รวม {baht(result.total)} บาท
            {result.projectId ? ' · อยู่ในโครงการแล้ว' : ''}
            {result.problems.length > 0 && <div className="mt-1 text-amber-800">หมายเหตุ: {result.problems.map(x => x.message).join(' · ')}</div>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={again} className={btnPrimary}>
            <Plus size={16} /> เพิ่มต่อ{result.projectId ? ' (โครงการเดิม)' : ''}
          </button>
          {result.projectId && (
            <Link href={`/projects/${result.projectId}`} className={btnGhost}>
              ดูโครงการ
            </Link>
          )}
          {result.firstId && (
            <Link href={`/assets/${result.firstId}`} className={btnGhost}>
              ดูชิ้นแรกที่เพิ่ม
            </Link>
          )}
          <Link href="/assets" className={btnGhost}>
            กลับทะเบียน
          </Link>
        </div>
      </div>
    );

  const roomsOf = (buildingId: string) => p.rooms.filter(r => String(r.parent_id) === buildingId);
  const orgAbbr = (code: string) => p.orgs.find(o => o.code === code)?.abbr ?? '';
  const placeOf = (b: string, r: string) => {
    const bn = p.buildings.find(x => String(x.id) === b)?.name;
    if (!bn) return '';
    const rn = p.rooms.find(x => String(x.id) === r)?.name;
    return rn ? `${bn} › ${rn}` : `${bn} (ไม่ระบุห้อง)`;
  };
  const headProblems = (result?.problems ?? []).filter(x => x.level === 'error');
  return (
    <form onSubmit={submit} className="space-y-6" noValidate>
      {headProblems.length > 0 && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <div className="flex items-center gap-2 font-medium">
            <TriangleAlert size={16} /> ยังบันทึกไม่ได้ แก้ตามนี้ก่อน
          </div>
          <ul className="mt-1 list-disc pl-6">
            {headProblems.map((x, i) => (
              <li key={i}>
                {!x.row && FIELD_LABEL[x.field] ? `${FIELD_LABEL[x.field]}: ` : ''}
                {x.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* จอกว้าง: ฟอร์มซ้าย + กล่อง "จะได้อะไร" ขวา · จอเล็ก: กล่องอยู่ใต้การ์ด (ปุ่ม "ดูทีละชิ้น" ในแถบล่าง) */}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_21rem] xl:items-start">
      <div className="min-w-0 space-y-6">
      {/* 1 · โครงการ */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-800">1 · อยู่ในโครงการไหม</h2>
        <div className="grid grid-cols-3 overflow-hidden rounded-xl border border-slate-200 text-sm" role="group" aria-label="โครงการ">
          {(
            [
              ['none', 'ไม่อยู่ในโครงการ'],
              ['old', 'โครงการที่มีอยู่'],
              ['new', 'สร้างโครงการใหม่'],
            ] as [Mode, string][]
          ).map(([m, t], i) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
              className={`px-2 py-2.5 ${i ? 'border-l border-slate-200' : ''} ${mode === m ? 'bg-brand-50 font-semibold text-brand-700' : 'bg-white text-slate-700 hover:bg-slate-50'}`}
            >
              {t}
            </button>
          ))}
        </div>

        {mode === 'old' && (
          <>
            <label className="grid">
              <span className={label}>เลือกโครงการ *</span>
              <select value={projectId} onChange={e => setProjectId(e.target.value)} className={cls(headBad('project', !projectId))}>
                <option value="">— เลือกโครงการ —</option>
                {p.projects.map(x => (
                  <option key={x.id} value={x.id}>
                    {x.fiscal_year ? `${x.fiscal_year} · ` : ''}
                    {x.name.length > 110 ? `${x.name.slice(0, 109)}…` : x.name}
                  </option>
                ))}
              </select>
              {!p.projects.length && <span className="mt-1 text-xs text-amber-700">ยังไม่มีโครงการในระบบ · เลือก "สร้างโครงการใหม่" แทน</span>}
            </label>
            {proj && (
              <div className="flex flex-wrap gap-x-4 gap-y-1 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
                <span>ปีงบ <b className="text-slate-900">{proj.fiscal_year ?? '?'}</b></span>
                <span><b className="text-slate-900">{proj.fund ?? 'ไม่ระบุประเภทงบ'}</b></span>
                <span>มีแล้ว <b className="text-slate-900">{th(proj.lines)}</b> รายการ <b className="text-slate-900">{th(proj.pieces)}</b> ชิ้น</span>
                <span>รวม <b className="text-slate-900">{baht(proj.used)}</b> บาท</span>
                {proj.budget ? <span>งบ <b className="text-slate-900">{baht(proj.budget)}</b> บาท</span> : null}
              </div>
            )}
            <p className="text-xs text-slate-500">อยู่ในโครงการแล้ว ปีงบ ประเภทงบ วิธีได้มา ใช้ของโครงการให้เอง ไม่ต้องกรอกซ้ำ</p>
          </>
        )}

        {mode === 'new' && (
          <label className="grid">
            <span className={label}>ชื่อโครงการ *</span>
            <input value={head.name} onChange={setH('name')} placeholder="เช่น ครุภัณฑ์ห้องปฏิบัติการคอมพิวเตอร์ ปี 2570" className={cls(headBad('projectName', !head.name.trim()))} />
          </label>
        )}
        {mode !== 'old' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid">
              <span className={label}>ปีงบประมาณ *</span>
              <input value={head.fiscalYear} onChange={setH('fiscalYear')} inputMode="numeric" maxLength={4} className={cls(headBad('fiscalYear', !head.fiscalYear.trim()))} />
            </label>
            <label className="grid">
              <span className={label}>ประเภทงบ *</span>
              <input value={head.fund} onChange={setH('fund')} list="fund-list" placeholder="เงินงบประมาณแผ่นดิน" className={cls(headBad('fund', !head.fund.trim()))} />
              <datalist id="fund-list">
                {p.funds.map(f => (
                  <option key={f} value={f} />
                ))}
              </datalist>
            </label>
            {mode === 'new' && (
              <label className="grid sm:col-span-2">
                <span className={label}>งบโครงการ (บาท · ไม่บังคับ ใส่แล้วมีแถบบอกว่าเหลือ/เกินเท่าไร)</span>
                <input value={head.budget} onChange={setH('budget')} inputMode="decimal" placeholder="เช่น 250,000" className={cls(headBad('budget', false))} />
              </label>
            )}
          </div>
        )}
        <details className="text-sm">
          <summary className="cursor-pointer py-2 text-brand-700">
            รายละเอียดเพิ่ม (ไม่บังคับ): {mode === 'old' ? 'วันที่ตรวจรับ' : 'วิธีได้มา · เลขสัญญา · วันที่ตรวจรับ'}
          </summary>
          <div className="mt-2 grid gap-3 sm:grid-cols-3">
            {mode !== 'old' && (
              <>
                <label className="grid">
                  <span className={label}>วิธีได้มา</span>
                  <select value={head.method} onChange={setH('method')} className={input}>
                    {['ซื้อ', 'จ้างทำ', 'รับบริจาค', 'รับโอน', 'อื่นๆ'].map(m => (
                      <option key={m}>{m}</option>
                    ))}
                  </select>
                </label>
                <label className="grid">
                  <span className={label}>เลขที่สัญญา / หนังสือ</span>
                  <input value={head.contractNo} onChange={setH('contractNo')} placeholder="028/2569" className={input} />
                </label>
              </>
            )}
            <label className="grid">
              <span className={label}>วันที่ตรวจรับ</span>
              <input type="date" value={head.receivedDate} onChange={setH('receivedDate')} className={cls(headBad('receivedDate', false))} />
            </label>
          </div>
        </details>
      </section>

      {/* 2 · ค่าเริ่มต้น */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-800">2 · ค่าเริ่มต้นของทุกรายการ</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="grid">
            <span className={label}>สาขาที่ดูแล *</span>
            <select value={def.branch} onChange={e => setDef(v => ({ ...v, branch: e.target.value }))} className={cls(tried && !def.branch && items.some(it => !it.branch))}>
              <option value="">— เลือก —</option>
              {p.orgs.map(o => (
                <option key={o.code} value={o.code}>
                  {o.abbr} · {o.name}
                </option>
              ))}
            </select>
          </label>
          <PlacePick buildings={p.buildings} rooms={roomsOf(def.buildingId)} buildingId={def.buildingId} roomId={def.roomId} onChange={(b, r) => setDef(v => ({ ...v, buildingId: b, roomId: r }))} />
        </div>
        <p className="text-xs text-slate-500">ทุกรายการใช้ค่านี้ ถ้ามีรายการไหนอยู่สาขาหรือห้องอื่น เปลี่ยนเฉพาะรายการนั้นได้ที่ท้ายการ์ด</p>
      </section>

      {/* แถบงบโครงการ */}
      {bar && budget !== null && (
        <div className="sticky top-2 z-10 space-y-1.5 rounded-xl border border-slate-200 bg-white/95 px-4 py-2.5 shadow-sm backdrop-blur" aria-live="polite">
          <div className="flex flex-wrap justify-between gap-x-3 text-sm">
            <span>
              งบโครงการ <b>{baht(budget)}</b> บาท
            </span>
            {bar.state === 'left' ? (
              <b className="text-brand-700">เหลือ {baht(bar.left)} บาท</b>
            ) : bar.state === 'full' ? (
              <b className="text-emerald-700">ครบงบพอดี</b>
            ) : (
              <b className="text-rose-700">เกินงบ {baht(-bar.left)} บาท</b>
            )}
          </div>
          <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100" aria-hidden>
            <i className="block h-full bg-brand-600/40" style={{ width: `${(Math.min(already, budget) / Math.max(budget, bar.total)) * 100}%` }} />
            <i className="block h-full bg-brand-600" style={{ width: `${(Math.max(0, Math.min(view.money, budget - already)) / Math.max(budget, bar.total)) * 100}%` }} />
            <i className="block h-full bg-rose-500" style={{ width: `${(Math.max(0, -bar.left) / Math.max(budget, bar.total)) * 100}%` }} />
          </div>
          <div className="text-xs text-slate-500">
            ของเดิมในโครงการ {baht(already)} + ใส่ใหม่ {baht(view.money)} = {baht(bar.total)} บาท
          </div>
        </div>
      )}

      {/* 3 · การ์ดรายการ */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-800">3 · รายการ</h2>
          <span className="text-xs text-slate-500">1 การ์ด = ของ 1 ชนิด จะกี่ชิ้นก็ได้ ระบบแยกเก็บทีละชิ้น ชิ้นละ 1 เลข</span>
        </div>
        {items.map((it, i) => {
          const row = i + 1;
          const n = qtyOf(it.quantity), u = priceOf(it.unitPrice);
          const c = view.codes[i];
          const cardErrors = (result?.problems ?? []).filter(x => x.level === 'error' && x.row === row);
          return (
            <div key={it.key} className={`space-y-3 rounded-xl border p-3 sm:p-4 ${cardErrors.length ? 'border-rose-300' : 'border-slate-200'}`}>
              <div className="flex items-center justify-between gap-2">
                <b className="text-sm text-slate-700">รายการที่ {row}</b>
                <span className="tabular text-sm text-slate-500">{n && u !== null ? <>รวม <b className="text-slate-900">{baht(n * u)}</b> บาท</> : ''}</span>
                {items.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (it.photo) URL.revokeObjectURL(it.photo.url);
                      setItems(list => list.filter(x => x.key !== it.key));
                    }}
                    className="inline-flex items-center gap-1 text-xs text-rose-700 hover:underline"
                    aria-label={`ลบรายการที่ ${row}`}
                  >
                    <Trash2 size={13} /> ลบ
                  </button>
                )}
              </div>
              <div className="grid gap-3 sm:grid-cols-[minmax(0,2.2fr)_minmax(0,1.4fr)_minmax(0,.8fr)_minmax(0,1.2fr)]">
                <label className="grid min-w-0 max-sm:col-span-2">
                  <span className={label}>ชื่อรายการ *</span>
                  <input value={it.name} onChange={e => setItem(i, { name: e.target.value })} placeholder="เช่น เก้าอี้สำนักงาน ยี่ห้อ …" className={cls(bad(row, 'name', !it.name.trim()))} />
                </label>
                <label className="grid min-w-0 max-sm:col-span-2">
                  <span className={label}>หมวด *</span>
                  <select value={it.category} onChange={e => setItem(i, { category: e.target.value })} className={cls(bad(row, 'category', !it.category))}>
                    <option value="">— เลือก —</option>
                    {p.categories.map(x => (
                      <option key={x.code} value={x.code}>
                        {x.code} {x.short}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="grid min-w-0">
                  <span className={label}>จำนวน{it.kit ? ' (ชุด)' : ''} *</span>
                  <input value={it.quantity} onChange={e => setItem(i, { quantity: e.target.value })} inputMode="numeric" className={`${cls(bad(row, 'quantity', !n))} text-right`} />
                </label>
                <label className="grid min-w-0">
                  <span className={label}>ราคาต่อ{it.kit ? 'ชุด' : 'หน่วย'} (บาท) *</span>
                  <input value={it.unitPrice} onChange={e => setItem(i, { unitPrice: e.target.value })} inputMode="decimal" placeholder="0.00" className={`${cls(bad(row, 'unitPrice', u === null))} text-right`} />
                </label>
              </div>
              {/* เป็นชุด อยู่ใต้ช่องจำนวน (ตัวอย่าง 16): ติ๊กแล้วจำนวนกับราคาเป็น "ต่อชุด" · หน่วยนับระบบใส่ "ชุด" ให้เอง */}
              <label className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 text-sm ${it.kit ? 'border-brand-600/40 bg-brand-50' : 'border-slate-200 bg-slate-50'}`}>
                <input type="checkbox" checked={it.kit} onChange={e => setItem(i, { kit: e.target.checked })} className="mt-1 h-4 w-4 shrink-0" />
                <span>
                  <b className="font-semibold text-slate-800">เป็นชุด</b>
                  <span className="block text-xs text-slate-500">ของหลายอย่างที่ใช้เลขเดียว เช่น คอมพิวเตอร์ 1 ชุด = จอ + CPU + คีย์บอร์ด (1 ชุด = 1 เลข)</span>
                </span>
              </label>
              {it.kit && (
                <label className="grid">
                  <span className={label}>ของในชุด</span>
                  <textarea value={it.kitItems} onChange={e => setItem(i, { kitItems: e.target.value })} rows={2} placeholder="จอ 24 นิ้ว; CPU; คีย์บอร์ด; เมาส์" className={input} />
                </label>
              )}
              <label className="grid">
                <span className={label}>เลขครุภัณฑ์ชิ้นแรก (ไม่บังคับ)</span>
                <input value={it.first} onChange={e => setItem(i, { first: e.target.value })} placeholder="เช่น KSU169-1630-060-008-028(001)" className={`${cls(!!c.err || bad(row, 'legacyCode', false))} font-mono`} />
                {c.err ? (
                  <span role="alert" className="mt-1 text-xs text-rose-700">{c.err}</span>
                ) : c.codes.length ? (
                  <span className="mt-1 break-all text-xs text-slate-600">
                    {c.codes.length > 1 ? (
                      <>
                        {th(c.codes.length)} {it.kit ? 'ชุด' : 'ชิ้น'}: <span className="font-mono">{c.codes[0]}</span> ถึง <span className="font-mono">{c.codes[c.codes.length - 1]}</span>
                      </>
                    ) : (
                      <>
                        เลข <span className="font-mono">{c.codes[0]}</span>
                      </>
                    )}
                  </span>
                ) : (
                  <span className="mt-1 text-xs text-slate-500">หลายชิ้นใส่เลขของชิ้นแรก ระบบนับต่อให้ · เว้นว่าง = ใส่ทีหลังในหน้าแก้ไขทีละชิ้น</span>
                )}
              </label>
              {/* รูป 1 รูปต่อการ์ด ใช้กับทุกชิ้นในรายการนี้ · รูปแยกชิ้นเปลี่ยนทีหลังในหน้าแก้ไข */}
              <div className="flex items-center gap-3">
                <div className="grid h-[76px] w-[76px] shrink-0 place-items-center overflow-hidden rounded-xl border border-dashed border-slate-300 bg-slate-50 text-center text-xs leading-tight text-slate-500">
                  {it.photo ? <img src={it.photo.url} alt={`รูปของรายการที่ ${row}`} className="h-full w-full object-cover" /> : 'ยังไม่มีรูป'}
                </div>
                <div className="grid min-w-0 gap-1 text-xs text-slate-500">
                  <span className="text-sm font-medium text-slate-700">
                    รูป <span className="text-xs font-normal text-slate-500">(ไม่บังคับ)</span>
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 focus-within:ring-2 focus-within:ring-brand-600/40 hover:bg-slate-50">
                      <ImagePlus size={15} /> {it.photo ? 'เปลี่ยนรูป' : 'เลือกรูป / ถ่ายรูป'}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={e => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (f) pickPhoto(it.key, f);
                        }}
                        className="sr-only"
                        aria-label={`เลือกรูปของรายการที่ ${row}`}
                      />
                    </label>
                    {it.photo && (
                      <button type="button" onClick={() => dropPhoto(it.key)} className="text-xs text-rose-700 hover:underline">
                        เอารูปออก
                      </button>
                    )}
                  </div>
                  <span className={it.photoErr || bad(row, 'photo', false) ? 'text-rose-700' : ''}>
                    {it.photoErr ||
                      `${it.photo ? `${it.photo.name} · ` : '1 รูป ไม่เกิน 4 MB · '}ใช้กับ${n ? `ทั้ง ${th(n)} ${it.kit ? 'ชุด' : 'ชิ้น'}` : 'ทุกชิ้น'}ในรายการนี้${it.photo ? '' : ' · อยากได้รูปแยกแต่ละชิ้น เปลี่ยนทีหลังในหน้าแก้ไขได้'}`}
                  </span>
                </div>
              </div>
              {/* สาขา/ห้อง/ผู้ถือครองของการ์ดนี้ โชว์เลยไม่ต้องกดเปิด (ตัวอย่าง 16) · ปล่อยว่าง = ใช้ค่าเริ่มต้นข้อ 2 */}
              <div className="space-y-2 border-t border-dashed border-slate-200 pt-3">
                <p className="text-sm font-medium text-slate-700">
                  ถ้ารายการนี้อยู่สาขา/ห้องอื่น หรือมีผู้ถือครอง <span className="text-xs font-normal text-slate-500">(ไม่บังคับ · ปล่อยว่าง = ใช้ค่าเริ่มต้นในข้อ 2)</span>
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="grid">
                    <span className={label}>สาขา</span>
                    <select value={it.branch} onChange={e => setItem(i, { branch: e.target.value })} className={cls(bad(row, 'branch', !it.branch && !def.branch))}>
                      <option value="">ใช้ค่าเริ่มต้น{def.branch ? ` (${orgAbbr(def.branch)})` : ''}</option>
                      {p.orgs.map(o => (
                        <option key={o.code} value={o.code}>
                          {o.abbr} · {o.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="grid">
                    <span className={label}>ผู้ถือครอง</span>
                    <input value={it.custodian} onChange={e => setItem(i, { custodian: e.target.value })} list="custodian-list" placeholder="เช่น อ.สมชาย" className={input} />
                  </label>
                  <PlacePick buildings={p.buildings} rooms={roomsOf(it.buildingId)} buildingId={it.buildingId} roomId={it.roomId} onChange={(b, r) => setItem(i, { buildingId: b, roomId: r })} emptyLabel="ใช้ค่าเริ่มต้น" />
                </div>
              </div>
              {cardErrors.length > 0 && <p className="text-xs text-rose-700">{cardErrors.map(x => x.message.replace(/^รายการที่ \d+: /, '')).join(' · ')}</p>}
            </div>
          );
        })}
        <datalist id="custodian-list">
          {p.custodians.map(c => (
            <option key={c} value={c} />
          ))}
        </datalist>
        <button type="button" onClick={() => setItems(list => [...list, blank()])} className={btnGhost}>
          <Plus size={16} /> เพิ่มอีกรายการ
        </button>
        <p className="text-xs text-slate-500">จำนวนสูงสุดรายการละ {th(MAX_QUANTITY)} ชิ้น · ครั้งละไม่เกิน 50 รายการ</p>
      </section>
      </div>

      {/* จะได้อะไร: เปลี่ยนตามที่กรอกทันที · แยกตามการ์ด โชว์ทีละชิ้น (เกิน 5 ชิ้นโชว์ 3 ชิ้นแรก + ชิ้นสุดท้าย) */}
      <aside id="got" aria-label="จะได้อะไร" className="scroll-mt-4 space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:overflow-y-auto">
        <h2 className="text-sm font-semibold text-slate-800">จะได้อะไร</h2>
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="tabular text-3xl font-bold text-slate-900">{th(view.pieces)}</span>
          <span className="text-sm text-slate-600">
            ชิ้น จาก {th(view.lines)} รายการ · รวม <b className="tabular text-slate-900">{baht(view.money)}</b> บาท
          </span>
        </div>
        <p className="text-xs text-slate-500">1 ชิ้นได้ 1 เลข แต่ละชิ้นย้ายห้อง แจ้งชำรุด หรือตรวจนับแยกกันได้</p>
        {items.map((it, i) => {
          const n = qtyOf(it.quantity), u = priceOf(it.unitPrice), c = view.codes[i], word = it.kit ? 'ชุด' : 'ชิ้น';
          const cat = p.categories.find(x => x.code === it.category);
          const branch = orgAbbr(it.branch || def.branch);
          const place = it.buildingId ? placeOf(it.buildingId, it.roomId) : placeOf(def.buildingId, def.roomId);
          const kitCount = it.kit ? it.kitItems.split(/[;\n]/).filter(x => x.trim()).length : 0;
          const miss = [!it.name.trim() && 'ชื่อ', !it.category && 'หมวด', !n && 'จำนวน', (u === null || Number.isNaN(u)) && 'ราคา'].filter(Boolean);
          const show = n <= 5 ? [...Array(n).keys()] : [0, 1, 2, -1, n - 1];
          return (
            <div key={it.key} className="space-y-1.5 rounded-xl border border-slate-200 bg-white p-3">
              <div className="flex items-start gap-2.5">
                {it.photo && <img src={it.photo.url} alt="" className="h-11 w-11 shrink-0 rounded-lg border border-slate-200 object-cover" />}
                <div className="min-w-0 space-y-0.5">
                  <h3 className="text-sm font-semibold text-slate-900">
                    {i + 1}. {it.name.trim() || <span className="font-normal text-slate-500">ยังไม่ใส่ชื่อ</span>}
                  </h3>
                  <div className="grid text-xs text-slate-500">
                    <span>
                      {n ? `${th(n)} ${it.kit ? 'ชุด (ชุดละ 1 เลข)' : 'ชิ้น (ชิ้นละ 1 เลข)'}` : '—'}
                      {cat ? ` · หมวด${cat.short}` : ''}
                      {kitCount ? ` · ของในชุด ${kitCount} อย่าง` : ''}
                    </span>
                    <span>อยู่ที่ {branch || 'ยังไม่เลือกสาขา'} · {place || 'ยังไม่ระบุสถานที่'}</span>
                    {it.custodian.trim() && <span>ผู้ถือครอง {it.custodian.trim()}</span>}
                    <span>{it.photo ? `มีรูป ใช้กับทุก${word}` : 'ยังไม่มีรูป'}</span>
                  </div>
                </div>
              </div>
              {miss.length > 0 && <p className="text-xs text-rose-700">ยังไม่ได้กรอก: {miss.join(', ')}</p>}
              {c.err && <p className="text-xs text-rose-700">{c.err}</p>}
              {n > 0 && (
                <table className="w-full text-xs">
                  <thead className="text-left text-slate-500">
                    <tr className="border-b border-slate-200">
                      <th className="py-1 pr-2 font-medium">{it.kit ? 'ชุดที่' : 'ชิ้นที่'}</th>
                      <th className="py-1 pr-2 font-medium">หมายเลข</th>
                      <th className="py-1 text-right font-medium">ราคา</th>
                    </tr>
                  </thead>
                  <tbody>
                    {show.map((k, j) =>
                      k === -1 ? (
                        <tr key={`gap${j}`} className="border-b border-slate-100">
                          <td colSpan={3} className="py-1 text-center text-slate-500">
                            … อีก {th(n - 4)} {word} …
                          </td>
                        </tr>
                      ) : (
                        <tr key={k} className="border-b border-slate-100 align-top">
                          <td className="py-1 pr-2">{k + 1}</td>
                          <td className="break-all py-1 pr-2 font-mono">{c.codes[k] ?? <span className="font-sans text-slate-500">ยังไม่มีเลข</span>}</td>
                          <td className="tabular whitespace-nowrap py-1 text-right">{u !== null && !Number.isNaN(u) ? baht(u) : '—'}</td>
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
              )}
              {n > 0 && u !== null && !Number.isNaN(u) && (
                <div className="flex justify-between text-xs text-slate-500">
                  <span>รวมรายการนี้</span>
                  <b className="tabular text-slate-900">{baht(n * u)} บาท</b>
                </div>
              )}
            </div>
          );
        })}
      </aside>
      </div>

      {/* แถบสรุป + บันทึก (ติดล่างจอ) */}
      <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur sm:-mx-5 sm:px-5">
        <span className="text-sm text-slate-600">
          จะเพิ่ม <b className="text-slate-900">{th(view.lines)}</b> รายการ <b className="text-slate-900">{th(view.pieces)}</b> ชิ้น · รวม <b className="tabular text-slate-900">{baht(view.money)}</b> บาท
          {mode !== 'none' && (proj || head.name.trim()) ? ' · เข้าโครงการ' : ''}
        </span>
        <div className="flex flex-wrap items-center gap-3">
          <a href="#got" className={`${btnGhost} xl:hidden`}>
            ดูทีละชิ้น
          </a>
          {bar?.state === 'over' && (
            <label className="flex items-center gap-1.5 text-sm text-rose-700">
              <input type="checkbox" checked={confirmOver} onChange={e => setConfirmOver(e.target.checked)} className="h-4 w-4" /> ยืนยัน เกินงบ
            </label>
          )}
          <button disabled={pending} className={`${btnPrimary} disabled:opacity-70`}>
            {pending ? 'กำลังบันทึก…' : 'บันทึก'}
          </button>
          <Link href="/assets" className={btnGhost}>
            ยกเลิก
          </Link>
        </div>
      </div>
    </form>
  );
}

// อาคาร → ห้อง (ห้องเลือกได้เมื่อเลือกอาคารแล้ว)
function PlacePick({ buildings, rooms, buildingId, roomId, onChange, emptyLabel = '— ยังไม่ระบุ —' }: { buildings: { id: number; name: string }[]; rooms: { id: number; name: string }[]; buildingId: string; roomId: string; onChange: (b: string, r: string) => void; emptyLabel?: string }) {
  return (
    <>
      <label className="grid">
        <span className={label}>อาคาร</span>
        <select value={buildingId} onChange={e => onChange(e.target.value, '')} className={input}>
          <option value="">{emptyLabel}</option>
          {buildings.map(b => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </label>
      <label className="grid">
        <span className={label}>ห้อง</span>
        <select value={roomId} onChange={e => onChange(buildingId, e.target.value)} disabled={!buildingId} className={`${input} disabled:bg-slate-50`}>
          <option value="">ไม่ระบุห้อง</option>
          {rooms.map(r => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}
