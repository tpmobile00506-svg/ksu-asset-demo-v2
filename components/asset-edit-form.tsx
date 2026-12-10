'use client';
// ฟอร์มหน้าแก้ไขแบบใหม่ (ขั้น 4): ช่องที่แก้เปลี่ยนสีเหลือง · สรุปว่าแก้อะไรจากอะไรเป็นอะไรก่อนกดบันทึก · ต้องมีเหตุผล
// ตรวจจริงที่เซิร์ฟเวอร์ (saveAssetEdit) ฝั่งนี้ช่วยให้เห็นก่อนเท่านั้น
import { useMemo, useState } from 'react';
import { saveAssetEdit } from '@/app/entry-actions';

export type EditData = {
  id: number; asset_code: string; name: string; category_id: number; unit_word: string | null; legacy: string | null; siblings: number;
  fiscal_year: number | null; fund: string | null; method: string | null; contract_no: string | null; received_date: string | null;
  org_unit_id: number; building_id: number | null; room_id: number | null; custodian: string | null;
  project_id: number | null; photo: string | null; line_photo: string | null; added_at: string | null;
};
type Props = {
  a: EditData;
  cats: { id: number; code: string; short: string }[];
  orgs: { id: number; abbr: string; name: string }[];
  buildings: { id: number; name: string }[];
  rooms: { id: number; parent_id: number; name: string }[];
  projects: { id: number; name: string; fiscal_year: number | null; fund: string | null }[];
  funds: string[];
  siblingCodes: { piece_no: number; code: string; id: number }[];
};
const input =
  'w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100 disabled:bg-slate-50 disabled:text-slate-500';
const changed = '!border-amber-400 !bg-amber-50';
const label = 'mb-1 block text-xs font-medium text-slate-600';
const box = 'rounded-xl border border-slate-200 p-4';

export default function AssetEditForm({ a, cats, orgs, buildings, rooms, projects, funds, siblingCodes }: Props) {
  const orig = {
    name: a.name, category_id: String(a.category_id), unit_word: a.unit_word ?? '', legacy_code: a.legacy ?? '',
    project: a.project_id ? String(a.project_id) : 'none', project_name: '',
    fiscal_year: a.fiscal_year ? String(a.fiscal_year) : '', fund: a.fund ?? '', method: a.method ?? '', contract_no: a.contract_no ?? '', received_date: a.received_date ?? '',
    org_id: String(a.org_unit_id), building_id: a.building_id ? String(a.building_id) : '', room_id: a.room_id ? String(a.room_id) : '', custodian: a.custodian ?? '',
  };
  const [v, setV] = useState(orig);
  const [applyAll, setApplyAll] = useState(true);
  const [photo, setPhoto] = useState<{ name: string; url: string; size: number } | null>(null);
  const [photoErr, setPhotoErr] = useState('');
  const [removePhoto, setRemovePhoto] = useState(false);
  const [scope, setScope] = useState<'piece' | 'line'>('piece');
  const set = (k: keyof typeof orig) => (e: { target: { value: string } }) => setV(x => ({ ...x, [k]: e.target.value }));
  const cls = (k: keyof typeof orig) => `${input} ${v[k] !== orig[k] ? changed : ''}`;
  const inProject = v.project !== 'none' && v.project !== 'new';
  const proj = projects.find(p => String(p.id) === v.project);

  // เลขจริงซ้ำกับชิ้นอื่นในรายการจัดซื้อเดียวกัน (ชิ้นอื่นนอกรายการ เซิร์ฟเวอร์ตรวจอีกที)
  const codeErr = useMemo(() => {
    const c = v.legacy_code.trim();
    if (!c || c === orig.legacy_code) return '';
    const hit = siblingCodes.find(x => x.code === c && x.id !== a.id);
    return hit ? `เลขนี้เป็นของชิ้นที่ ${hit.piece_no} ในรายการนี้อยู่แล้ว` : '';
  }, [v.legacy_code, orig.legacy_code, siblingCodes, a.id]);

  const labelOf = (k: keyof typeof orig, val: string) => {
    if (k === 'category_id') return cats.find(c => String(c.id) === val)?.short ?? val;
    if (k === 'org_id') return orgs.find(o => String(o.id) === val)?.abbr ?? val;
    if (k === 'building_id') return buildings.find(b => String(b.id) === val)?.name ?? 'ไม่ระบุ';
    if (k === 'room_id') return rooms.find(r => String(r.id) === val)?.name ?? 'ไม่ระบุห้อง';
    if (k === 'project') return val === 'none' ? 'ไม่อยู่ในโครงการ' : val === 'new' ? `โครงการใหม่: ${v.project_name || '(ยังไม่ตั้งชื่อ)'}` : (projects.find(p => String(p.id) === val)?.name ?? val);
    return val || '(ว่าง)';
  };
  const NAMES: Partial<Record<keyof typeof orig, [string, string]>> = {
    name: ['ชื่อรายการ', applyAll ? `ทั้ง ${a.siblings} ชิ้น` : 'เฉพาะชิ้นนี้'],
    category_id: ['หมวด', applyAll ? `ทั้ง ${a.siblings} ชิ้น` : 'เฉพาะชิ้นนี้'],
    unit_word: ['หน่วยนับ', applyAll ? `ทั้ง ${a.siblings} ชิ้น` : 'เฉพาะชิ้นนี้'],
    legacy_code: ['หมายเลขครุภัณฑ์', 'เฉพาะชิ้นนี้'],
    project: ['โครงการ', `ทั้ง ${a.siblings} ชิ้น`],
    fiscal_year: ['ปีงบ', `ทั้ง ${a.siblings} ชิ้น`],
    fund: ['ประเภทงบ', `ทั้ง ${a.siblings} ชิ้น`],
    method: ['วิธีได้มา', `ทั้ง ${a.siblings} ชิ้น`],
    contract_no: ['เลขที่สัญญา', `ทั้ง ${a.siblings} ชิ้น`],
    received_date: ['วันที่ตรวจรับ', `ทั้ง ${a.siblings} ชิ้น`],
    org_id: ['สาขา', 'เฉพาะชิ้นนี้'],
    building_id: ['อาคาร', 'เฉพาะชิ้นนี้'],
    room_id: ['ห้อง', 'เฉพาะชิ้นนี้'],
    custodian: ['ผู้ถือครอง', 'เฉพาะชิ้นนี้'],
  };
  const diffs = (Object.keys(NAMES) as (keyof typeof orig)[])
    .filter(k => v[k] !== orig[k] || (k === 'project' && v.project === 'new'))
    .map(k => ({ k, label: NAMES[k]![0], scope: NAMES[k]![1], from: labelOf(k, orig[k]), to: labelOf(k, v[k]) }));
  if (photo) diffs.push({ k: 'name', label: 'รูป', scope: scope === 'line' ? `ทั้ง ${a.siblings} ชิ้น` : 'เฉพาะชิ้นนี้', from: a.photo || a.line_photo ? 'รูปเดิม' : 'ไม่มีรูป', to: photo.name });
  if (removePhoto && !photo) diffs.push({ k: 'name', label: 'รูป', scope: 'เฉพาะชิ้นนี้', from: 'รูปของชิ้นนี้', to: 'เอาออก' });
  const shownPhoto = photo?.url ?? (!removePhoto && a.photo ? `/uploads/${a.photo}` : a.line_photo ? `/uploads/${a.line_photo}` : null);

  function pickPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    setPhotoErr('');
    if (!f) return setPhoto(null);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.type)) {
      e.target.value = '';
      setPhoto(null);
      return setPhotoErr('ใช้ได้เฉพาะรูป JPEG PNG หรือ WebP');
    }
    if (f.size > 4 * 1024 * 1024) {
      e.target.value = '';
      setPhoto(null);
      return setPhotoErr(`รูปใหญ่ ${(f.size / 1048576).toFixed(1)} MB เกิน 4 MB ลองย่อรูปก่อน`);
    }
    setPhoto({ name: f.name, url: URL.createObjectURL(f), size: f.size });
    setRemovePhoto(false);
  }

  const roomsHere = rooms.filter(r => String(r.parent_id) === v.building_id);
  return (
    <form action={saveAssetEdit} className="space-y-4">
      <input type="hidden" name="id" value={a.id} />
      {/* ปีงบ/ประเภทงบ/วิธีได้มา/เลขสัญญา: อยู่ในโครงการ = แก้ที่หน้าโครงการ ส่งค่าเดิมไป (ไม่เปลี่ยน) */}
      {inProject && (
        <>
          <input type="hidden" name="fiscal_year" value={orig.fiscal_year} />
          <input type="hidden" name="fund" value={orig.fund} />
          <input type="hidden" name="method" value={orig.method} />
          <input type="hidden" name="contract_no" value={orig.contract_no} />
        </>
      )}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-3 font-semibold text-slate-800">ข้อมูลรายการ</h2>
        <div className="grid items-start gap-3 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,0.7fr)_minmax(0,1.5fr)]">
          <label className="grid content-start sm:col-span-3">
            <span className={label}>ชื่อรายการ</span>
            <input name="name" value={v.name} onChange={set('name')} required maxLength={200} className={cls('name')} />
          </label>
          <label className="grid content-start">
            <span className={label}>หมวด</span>
            <select name="category_id" value={v.category_id} onChange={set('category_id')} className={cls('category_id')}>
              {cats.map(c => (
                <option key={c.id} value={c.id}>
                  {c.code} {c.short}
                </option>
              ))}
            </select>
          </label>
          <label className="grid content-start">
            <span className={label}>หน่วยนับ</span>
            <input name="unit_word" value={v.unit_word} onChange={set('unit_word')} maxLength={30} placeholder="ตัว" className={cls('unit_word')} />
          </label>
          <label className="grid content-start">
            <span className={label}>หมายเลขครุภัณฑ์ (เลขจริงของชิ้นนี้)</span>
            <input name="legacy_code" value={v.legacy_code} onChange={set('legacy_code')} maxLength={120} className={`${cls('legacy_code')} font-mono`} />
            {codeErr && <span className="mt-1 text-xs text-rose-700">{codeErr}</span>}
          </label>
        </div>
        {a.siblings > 1 && (
          <label className="mt-3 flex items-start gap-2 text-sm text-slate-700">
            <input type="checkbox" name="apply_all" value="1" checked={applyAll} onChange={e => setApplyAll(e.target.checked)} className="mt-0.5 h-4 w-4" />
            ใช้ชื่อ หมวด และหน่วยนับกับทั้ง {a.siblings} ชิ้นในรายการจัดซื้อนี้ (เลขจริงแก้เฉพาะชิ้นนี้เสมอ)
          </label>
        )}

        <div className={`${box} mt-4 space-y-3`}>
          <div className="text-sm font-semibold text-slate-700">
            โครงการ <span className="font-normal text-slate-500">· ใช้ทั้งรายการจัดซื้อ {a.siblings} ชิ้น</span>
          </div>
          <div className="grid items-start gap-3 text-sm sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <label className="grid content-start">
              <span className={label}>อยู่ในโครงการ</span>
              <select name="project" value={v.project} onChange={set('project')} className={cls('project')}>
                <option value="none">ไม่อยู่ในโครงการ</option>
                {projects.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name.length > 90 ? `${p.name.slice(0, 89)}…` : p.name}
                  </option>
                ))}
                <option value="new">+ สร้างโครงการใหม่…</option>
              </select>
            </label>
            {v.project === 'new' ? (
              <label className="grid content-start">
                <span className={label}>ชื่อโครงการใหม่</span>
                <input name="project_name" value={v.project_name} onChange={set('project_name')} maxLength={300} placeholder="ครุภัณฑ์ห้อง… ประกอบด้วย" className={`${input} ${changed}`} />
              </label>
            ) : (
              <p className="pt-6 text-xs text-slate-500">
                {proj ? (
                  <>
                    ปีงบ {proj.fiscal_year ?? '—'} · {proj.fund ?? '—'} ·{' '}
                    <a href={`/projects/${proj.id}`} className="py-1 text-brand-700 hover:underline">
                      เปิดหน้าโครงการ
                    </a>
                  </>
                ) : (
                  'ของที่ซื้อจากเงินก้อนเดียวกับรายการอื่น ให้เลือกโครงการ'
                )}
              </p>
            )}
          </div>
          {v.project !== orig.project && proj?.fiscal_year && <p className="text-xs text-amber-800">เข้าโครงการนี้แล้ว ปีงบและประเภทงบของรายการนี้จะเปลี่ยนเป็นของโครงการ</p>}
        </div>

        <div className={`${box} mt-4 space-y-3`}>
          <div className="text-sm font-semibold text-slate-700">
            การได้มา <span className="font-normal text-slate-500">· ใช้ร่วมทั้งรายการจัดซื้อ {a.siblings} ชิ้น</span>
          </div>
          {inProject && (
            <p className="text-xs text-slate-500">
              รายการนี้อยู่ในโครงการ ปีงบ ประเภทงบ วิธีได้มา และเลขสัญญา แก้ที่หน้าโครงการครั้งเดียว มีผลทุกรายการในโครงการ
            </p>
          )}
          <div className="grid items-start gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
            <label className="grid content-start">
              <span className={label}>ปีงบที่ได้มา</span>
              <input name={inProject ? undefined : 'fiscal_year'} value={v.fiscal_year} onChange={set('fiscal_year')} disabled={inProject} inputMode="numeric" maxLength={4} className={cls('fiscal_year')} />
            </label>
            <label className="grid content-start">
              <span className={label}>ประเภทงบ</span>
              <input name={inProject ? undefined : 'fund'} value={v.fund} onChange={set('fund')} disabled={inProject} list="ae-funds" maxLength={120} className={cls('fund')} />
              <datalist id="ae-funds">
                {funds.map(f => (
                  <option key={f} value={f} />
                ))}
              </datalist>
            </label>
            <label className="grid content-start">
              <span className={label}>วิธีได้มา</span>
              <input name={inProject ? undefined : 'method'} value={v.method} onChange={set('method')} disabled={inProject} maxLength={60} className={cls('method')} />
            </label>
            <label className="grid content-start">
              <span className={label}>เลขที่สัญญา / หนังสือ</span>
              <input name={inProject ? undefined : 'contract_no'} value={v.contract_no} onChange={set('contract_no')} disabled={inProject} maxLength={80} className={cls('contract_no')} />
            </label>
            <label className="grid content-start">
              <span className={label}>วันที่ตรวจรับ</span>
              <input type="date" name="received_date" value={v.received_date} onChange={set('received_date')} className={cls('received_date')} />
            </label>
            <label className="grid content-start">
              <span className={label}>วันที่เพิ่มเข้าระบบ</span>
              <input value={a.added_at ? new Date(a.added_at).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' }) : 'นำเข้าจากไฟล์ (ณ 29 ต.ค. 2569)'} readOnly className={`${input} bg-slate-50 text-slate-500`} />
              <span className="mt-1 text-xs text-slate-500">ระบบใส่ให้เอง แก้ไม่ได้</span>
            </label>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold text-slate-800">สาขา ห้อง ผู้ถือครอง</h2>
          <span className="text-xs text-slate-500">เจ้าหน้าที่เปลี่ยนได้เลย ไม่ต้องรออนุมัติ ระบบลงประวัติการย้ายทุกครั้ง</span>
        </div>
        <div className="grid items-start gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <label className="grid content-start">
            <span className={label}>สาขา</span>
            <select name="org_id" value={v.org_id} onChange={set('org_id')} className={cls('org_id')}>
              {orgs.map(o => (
                <option key={o.id} value={o.id}>
                  {o.abbr} · {o.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid content-start">
            <span className={label}>อาคาร</span>
            <select name="building_id" value={v.building_id} onChange={e => setV(x => ({ ...x, building_id: e.target.value, room_id: '' }))} className={cls('building_id')}>
              <option value="">ไม่ระบุ</option>
              {buildings.map(b => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid content-start">
            <span className={label}>ห้อง</span>
            <select name="room_id" value={v.room_id} onChange={set('room_id')} disabled={!v.building_id} className={cls('room_id')}>
              <option value="">ไม่ระบุห้อง</option>
              {roomsHere.map(r => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid content-start">
            <span className={label}>ผู้ถือครอง</span>
            <input name="custodian" value={v.custodian} onChange={set('custodian')} maxLength={120} placeholder="ยังไม่ระบุ" className={cls('custodian')} />
          </label>
        </div>
      </section>

      {/* id="photo": ลิงก์ "ใส่รูป" จากหน้ารายละเอียดเลื่อนมาตรงนี้ */}
      <section id="photo" className="scroll-mt-24 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold text-slate-800">รูป</h2>
          <span className="text-xs text-slate-500">1 รูป ไม่เกิน 4 MB · JPEG PNG WebP</span>
        </div>
        <div className="grid items-start gap-4 sm:grid-cols-[140px_minmax(0,1fr)]">
          <div className="grid aspect-square w-[140px] place-items-center overflow-hidden rounded-xl border border-dashed border-slate-300 bg-slate-50 text-center text-xs text-slate-500">
            {shownPhoto ? <img src={shownPhoto} alt="รูปครุภัณฑ์" className="h-full w-full object-cover" /> : 'ยังไม่มีรูป'}
          </div>
          <div className="grid content-start gap-2 text-sm">
            <input type="file" name="photo" accept="image/jpeg,image/png,image/webp" onChange={pickPhoto} className="text-sm file:mr-3 file:min-h-9 file:cursor-pointer file:rounded-lg file:border file:border-slate-200 file:bg-white file:px-3 file:font-semibold file:text-slate-700 file:shadow-sm hover:file:bg-slate-50" aria-label="เลือกรูป" />
            {photoErr && <span className="text-xs text-rose-700">{photoErr}</span>}
            <fieldset className="grid gap-1">
              <legend className="mb-1 text-xs text-slate-500">ใช้รูปนี้กับ</legend>
              <label className="flex items-start gap-2 py-0.5">
                <input type="radio" name="photo_scope" value="piece" checked={scope === 'piece'} onChange={() => setScope('piece')} className="mt-1" /> เฉพาะชิ้นนี้
              </label>
              {a.siblings > 1 && (
                <label className="flex items-start gap-2 py-0.5">
                  <input type="radio" name="photo_scope" value="line" checked={scope === 'line'} onChange={() => setScope('line')} className="mt-1" /> ทั้งรายการจัดซื้อ {a.siblings} ชิ้น (ชิ้นไหนมีรูปของตัวเองใช้รูปของตัวเอง)
                </label>
              )}
            </fieldset>
            {a.photo && !photo && (
              <label className="flex items-start gap-2 text-rose-700">
                <input type="checkbox" name="remove_photo" value="1" checked={removePhoto} onChange={e => setRemovePhoto(e.target.checked)} className="mt-1" /> เอารูปของชิ้นนี้ออก
              </label>
            )}
            <p className="text-xs text-slate-500">ตอนบันทึก ระบบย่อรูปให้ด้านยาวไม่เกิน 1600 px และลบพิกัด GPS ออก · เปลี่ยนรูปแล้วรูปเดิมถูกลบ แต่ประวัติยังบอกว่าใครเปลี่ยนเมื่อไร</p>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-3 font-semibold text-slate-800">บันทึกการแก้ไข</h2>
        {diffs.length ? (
          <ul className="mb-3 space-y-2 text-sm">
            {diffs.map((d, i) => (
              <li key={i} className="border-l-[3px] border-amber-400 pl-3">
                <div>
                  <b className="font-semibold">{d.label}</b> <span className="text-xs text-slate-500">· {d.scope}</span>
                </div>
                <div>
                  <s className="text-slate-500">{d.from}</s> → {d.to}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mb-3 text-sm text-slate-500">ยังไม่ได้แก้อะไร ช่องที่แก้จะขึ้นที่นี่</p>
        )}
        <label className="grid content-start text-sm">
          <span className={label}>เหตุผล * (เก็บไว้ในประวัติ)</span>
          <input name="reason" required minLength={5} maxLength={300} placeholder="พิมพ์ชื่อรุ่นผิด ตามใบส่งของเลขที่ 028/2569" className={input} />
        </label>
        <button disabled={!!codeErr} className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60">
          บันทึกการแก้ไข
        </button>
      </section>
    </form>
  );
}
