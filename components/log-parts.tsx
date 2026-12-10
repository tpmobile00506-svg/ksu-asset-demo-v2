// ชิ้นส่วนหน้าจอบันทึกการดำเนินการ (ใช้ทั้งหน้าครุภัณฑ์และหน้ารวม) · server component ล้วน
import { CircleCheck, CircleDot, FileSpreadsheet, PenLine } from 'lucide-react';
import { Tag, btnGhost, btnPrimary, input } from '@/components/ui';
import { LOG_TYPES, type LogType } from '@/etl/note-types';
import { thaiDateTime } from '@/lib/format';
import { addAssetLog, closeAssetLogs } from '@/app/log-actions';

const TONE = Object.fromEntries(LOG_TYPES.map(t => [t.key, t])) as Record<LogType, (typeof LOG_TYPES)[number]>;

export function TypeChips({ types }: { types: string }) {
  return (
    <span className="flex flex-wrap gap-1">
      {types
        .split(',')
        .filter(Boolean)
        .map(t => (
          <Tag key={t} tone={TONE[t as LogType]?.tone}>
            {TONE[t as LogType]?.label ?? t}
          </Tag>
        ))}
    </span>
  );
}

// ที่มา + ปี + คนที่พูดถึง (บรรทัดเล็กใต้ข้อความ)
export function LogMeta(l: { source: string; source_ref: string | null; created_by: string; created_at: string; years: string | null; people: string | null }) {
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
      {l.source === 'excel' ? (
        <span className="inline-flex items-center gap-1">
          <FileSpreadsheet size={13} /> จากไฟล์เดิม {l.source_ref}
        </span>
      ) : (
        <span className="inline-flex items-center gap-1">
          <PenLine size={13} /> {l.created_by} · {thaiDateTime(l.created_at)}
        </span>
      )}
      {l.years && <span>ปีที่พูดถึง {l.years.split(',').join(', ')}</span>}
      {l.people && <span>คนที่พูดถึง {l.people}</span>}
    </div>
  );
}

// สถานะงานค้าง: เปิดอยู่ (ปิดได้ถ้ามีสิทธิ์) / ทำแล้ว (ใคร ทำอะไร เมื่อไร)
export function TodoState({
  status,
  ids,
  doneNote,
  doneBy,
  doneAt,
  canClose,
  back,
  label = 'ปิดงานค้าง',
}: {
  status: string;
  ids: number[];
  doneNote?: string | null;
  doneBy?: string | null;
  doneAt?: string | null;
  canClose: boolean;
  back: string;
  label?: string;
}) {
  if (status === 'done')
    return (
      <div className="mt-2 flex gap-1.5 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
        <CircleCheck size={14} className="mt-0.5 shrink-0" />
        <span>
          ทำแล้ว: {doneNote} {doneBy && <span className="text-emerald-700/80">— {doneBy}{doneAt ? ` · ${thaiDateTime(doneAt)}` : ''}</span>}
        </span>
      </div>
    );
  if (status !== 'open') return null;
  return (
    <div className="mt-2">
      <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-800">
        <CircleDot size={13} /> งานค้าง ยังไม่ปิด
      </span>
      {canClose && (
        <details className="mt-1">
          <summary className="cursor-pointer py-2 text-xs text-brand-700 hover:underline">{label}</summary>
          <form action={closeAssetLogs} className="mt-2 flex flex-wrap items-end gap-2">
            <input type="hidden" name="ids" value={ids.join(',')} />
            <input type="hidden" name="back" value={back} />
            <label className="flex min-w-0 flex-1 flex-col text-xs text-slate-600">
              ทำอะไรไปแล้ว
              <input name="done_note" required minLength={3} maxLength={500} placeholder="เช่น หาซากได้แล้ว ส่งเรื่องแทงชำรุด" className={`${input} mt-1`} />
            </label>
            <button className={btnGhost}>ทำแล้ว</button>
          </form>
        </details>
      )}
    </div>
  );
}

// ฟอร์มเพิ่มบันทึก (หน้าครุภัณฑ์)
export function AddLogForm({ assetId, back }: { assetId: number; back: string }) {
  return (
    <form action={addAssetLog} className="space-y-2 text-sm">
      <input type="hidden" name="asset_id" value={assetId} />
      <input type="hidden" name="back" value={back} />
      <label className="block text-xs text-slate-600">
        ข้อความบันทึก
        <textarea name="text" required minLength={3} maxLength={1000} rows={2} placeholder="เช่น อ.สมชายแจ้งว่าเครื่องนี้ย้ายไปอาคาร 4 แล้ว รอยืนยันห้อง" className={`${input} mt-1`} />
      </label>
      <fieldset className="flex flex-wrap gap-x-3 gap-y-1">
        <legend className="mb-1 text-xs text-slate-500">ประเภท (ติ๊กได้หลายอัน · ไม่ติ๊ก = ระบบจัดให้)</legend>
        {LOG_TYPES.filter(t => t.key !== 'other' && t.key !== 'entry').map(t => (
          <label key={t.key} className="inline-flex items-center gap-1.5 py-1 text-xs text-slate-700" title={t.help}>
            <input type="checkbox" name="types" value={t.key} className="h-3.5 w-3.5" /> {t.label}
          </label>
        ))}
      </fieldset>
      <div className="grid gap-2 sm:grid-cols-[8rem_1fr_auto]">
        <input name="year" inputMode="numeric" maxLength={4} placeholder="ปีงบ เช่น 2569" className={input} aria-label="ปีงบที่พูดถึง" />
        <input name="people" maxLength={200} placeholder="คนที่เกี่ยวข้อง เช่น อ.สมชาย (ไม่ใส่ = ระบบหาให้)" className={input} aria-label="คนที่เกี่ยวข้อง" />
        <button className={btnPrimary}>เพิ่มบันทึก</button>
      </div>
      <p className="text-xs text-slate-500">บันทึกแก้หรือลบไม่ได้ ถ้าเขียนผิดให้เขียนบันทึกใหม่ต่อท้าย · ติ๊ก "งานค้าง" ถ้ายังต้องตามต่อ</p>
    </form>
  );
}
