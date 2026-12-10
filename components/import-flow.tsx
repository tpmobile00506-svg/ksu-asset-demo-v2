'use client';
import { useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { CircleCheck, Download, FileSpreadsheet, LoaderCircle, TriangleAlert, Upload } from 'lucide-react';
import { checkUpload, commitUpload, recheckUpload, type CheckResult, type CommitResult } from '@/app/entry-actions';
import type { RowOverride } from '@/etl/parse';
import StaffReview from '@/components/staff-review';
import { FIELD_LABEL } from '@/lib/entry-rules';
import { btnGhost, btnPrimary } from '@/components/ui';

const baht = (s: number) => (s / 100).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf = (n: number) => n.toLocaleString('th-TH');

export default function ImportFlow() {
  const [check, setCheck] = useState<CheckResult | null>(null);
  const [done, setDone] = useState<CommitResult | null>(null);
  // คำตอบเรื่องที่ต้องยืนยัน (เก็บไว้กับไฟล์ที่ตรวจอยู่เท่านั้น)
  const [decisions, setDecisions] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);
  const step = done?.ok ? 4 : check ? 3 : pending ? 2 : 1;

  const upload = () => {
    const f = fileRef.current?.files?.[0];
    if (!f) return;
    const fd = new FormData();
    fd.append('file', f);
    setDone(null);
    setDecisions({});
    start(async () => setCheck(await checkUpload(fd)));
  };
  // เปลี่ยนประเภทแถว → ให้ระบบอ่านไฟล์เดิมใหม่ (ยังไม่บันทึกอะไร)
  const override = (key: string, value: RowOverride | null) => {
    if (!check?.token || !check.staff) return;
    const next = { ...check.staff.overrides };
    if (value) next[key] = value;
    else delete next[key];
    const { token, fileName } = check;
    setDone(null);
    start(async () => setCheck(await recheckUpload(token!, fileName, next)));
  };
  const commit = () => {
    if (!check?.token) return;
    start(async () => {
      const r = await commitUpload(check.token!, check.fileName, check.staff ? { overrides: check.staff.overrides, decisions } : undefined);
      setDone(r);
      if (r.check) setCheck(r.check);
    });
  };
  const reset = () => {
    setCheck(null);
    setDone(null);
    setDecisions({});
    if (fileRef.current) fileRef.current.value = '';
  };

  // ปัญหาต่อแถว (แสดงในตาราง)
  const byRow = new Map<number, { level: string; text: string }[]>();
  for (const p of check?.problems ?? []) {
    const list = byRow.get(p.row ?? 0) ?? [];
    list.push({ level: p.level, text: `${FIELD_LABEL[p.field] ? FIELD_LABEL[p.field] + ': ' : ''}${p.message}` });
    byRow.set(p.row ?? 0, list);
  }
  const steps = ['อัปโหลดไฟล์', 'ระบบอ่านไฟล์', 'ตรวจไฟล์', 'นำเข้า'];
  return (
    <div className="space-y-4">
      <ol className="grid grid-cols-2 gap-2 text-center text-xs sm:grid-cols-4">
        {steps.map((t, i) => {
          const n = i + 1;
          const tone = n < step || (n === 4 && done?.ok) ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : n === step ? 'bg-brand-50 text-brand-700 border-brand-600' : 'bg-white text-slate-500 border-slate-200';
          return (
            <li key={t} className={`rounded-lg border px-2 py-2 font-medium ${tone}`}>
              {n} {t}
            </li>
          );
        })}
      </ol>

      {done?.ok ? (
        <div className="space-y-3">
          <div className="flex gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            <CircleCheck size={18} className="mt-0.5 shrink-0" />
            <span>
              นำเข้า {check?.fileName} แล้ว · {nf(done.created.length)} รายการจัดซื้อ → {nf(done.created.reduce((t, c) => t + c.ids.length, 0))} ชิ้น · รวม{' '}
              {baht(done.created.reduce((t, c) => t + c.total, 0))} บาท
            </span>
          </div>
          <div className="max-h-80 overflow-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-medium">รายการ</th>
                  <th className="px-3 py-2 font-medium">ชิ้น</th>
                  <th className="px-3 py-2 font-medium">รหัสใหม่</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {done.created.map(c => (
                  <tr key={c.acquisitionId}>
                    <td className="px-3 py-2">{c.name}</td>
                    <td className="tabular px-3 py-2">{nf(c.ids.length)}</td>
                    <td className="px-3 py-2 font-mono text-xs">
                      <Link href={`/assets/${c.ids[0]}`} className="py-1 text-brand-700 hover:underline">
                        {c.codes[0]}
                      </Link>
                      {c.codes.length > 1 && ` ถึง ${c.codes[c.codes.length - 1]}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/assets" className={btnPrimary}>
              ไปทะเบียนครุภัณฑ์
            </Link>
            <button type="button" onClick={reset} className={btnGhost}>
              นำเข้าไฟล์อื่น
            </button>
          </div>
        </div>
      ) : (
        <>
          {!check?.staff && (
            <div className="grid gap-3 lg:grid-cols-[3fr_2fr]">
              <div className="rounded-xl border-2 border-brand-600 bg-brand-50/40 p-4 text-sm">
                <div className="font-semibold text-slate-900">อัปโหลดไฟล์ Excel</div>
                <p className="mt-1 text-slate-600">
                  ใช้<b>ไฟล์ครุภัณฑ์คงเหลือของงานพัสดุทั้งไฟล์</b>ได้เลย ระบบหาเองว่าแถวไหนเป็นของใหม่ · ของที่มีแล้วไม่แตะ · .xlsx ไม่เกิน 5 MB · ตรวจก่อน ยังไม่บันทึกอะไร
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <input ref={fileRef} type="file" accept=".xlsx" aria-label="ไฟล์ Excel" className="max-w-full text-sm file:mr-2 file:rounded-lg file:border-0 file:bg-white file:px-3 file:py-2 file:text-sm file:font-medium file:ring-1 file:ring-slate-300" />
                  <button type="button" onClick={upload} disabled={pending} className={`${btnPrimary} disabled:opacity-70`}>
                    {pending ? <LoaderCircle size={16} className="animate-spin" /> : <Upload size={16} />} {pending ? 'กำลังอ่านไฟล์…' : 'ตรวจไฟล์'}
                  </button>
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
                <div className="font-medium text-slate-800">หรือใช้แม่แบบของระบบ</div>
                <p className="mt-1 text-slate-600">สำหรับของที่ซื้อใหม่ ยังไม่อยู่ในไฟล์งานพัสดุ · 1 แถว = 1 รายการจัดซื้อ · มีชีตตัวอย่าง และรายการหมวด/สาขาให้เลือกในเซลล์</p>
                <a href="/api/import-template" className={`${btnGhost} mt-3`}>
                  <Download size={16} /> แม่แบบนำเข้าครุภัณฑ์.xlsx
                </a>
              </div>
            </div>
          )}

          {done && !done.ok && (
            <div role="alert" className="flex gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
              <TriangleAlert size={16} className="mt-0.5 shrink-0" /> {done.message}
            </div>
          )}

          {check?.staff && (
            <StaffReview
              staff={check.staff}
              fileName={check.fileName}
              decisions={decisions}
              pending={pending}
              onOverride={override}
              onDecide={(k, v) => setDecisions(d => ({ ...d, [k]: v }))}
              onCommit={commit}
              onReset={reset}
            />
          )}

          {check && !check.staff && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <FileSpreadsheet size={16} className="text-emerald-700" />
                <b>{check.fileName}</b>
                {!check.headerError && (
                  <span className="text-slate-600">
                    · {nf(check.rows)} แถว → {nf(check.pieces)} ชิ้น · {baht(check.total)} บาท (นับเฉพาะแถวที่ผ่าน)
                  </span>
                )}
              </div>
              {check.headerError ? (
                <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-800">
                  {check.headerError}
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2 text-xs font-medium">
                    <span className="rounded-md bg-emerald-50 px-2 py-1 text-emerald-700">ผ่าน {nf(check.rows - new Set(check.problems.filter(p => p.level === 'error').map(p => p.row)).size)}</span>
                    <span className="rounded-md bg-amber-50 px-2 py-1 text-amber-800">เตือน {nf(check.warnings)}</span>
                    <span className="rounded-md bg-rose-50 px-2 py-1 text-rose-700">ต้องแก้ {nf(new Set(check.problems.filter(p => p.level === 'error').map(p => p.row)).size)} แถว</span>
                  </div>
                  <div className="max-h-[28rem] overflow-auto rounded-lg border border-slate-200">
                    <table className="w-full text-sm">
                      <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500">
                        <tr>
                          <th className="px-3 py-2 font-medium">แถว</th>
                          <th className="px-3 py-2 font-medium">รายการ</th>
                          <th className="px-3 py-2 font-medium">จำนวน</th>
                          <th className="px-3 py-2 text-right font-medium">รวม (บาท)</th>
                          <th className="px-3 py-2 font-medium">ผลตรวจ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {check.lines.map(l => {
                          const ps = byRow.get(l.row) ?? [];
                          const hasErr = ps.some(p => p.level === 'error');
                          return (
                            <tr key={l.row} className={hasErr ? 'bg-rose-50/50' : ''}>
                              <td className="tabular px-3 py-2 text-slate-500">{l.row}</td>
                              <td className="px-3 py-2">{l.name || <span className="text-slate-500">(ว่าง)</span>}</td>
                              <td className="tabular px-3 py-2">{l.quantity}</td>
                              <td className="tabular px-3 py-2 text-right">{l.total !== null ? baht(l.total) : '—'}</td>
                              <td className="px-3 py-2 text-xs">
                                {ps.length === 0 ? (
                                  <span className="text-emerald-700">ผ่าน</span>
                                ) : (
                                  ps.map((p, i) => (
                                    <div key={i} className={p.level === 'error' ? 'text-rose-700' : 'text-amber-800'}>
                                      {p.text}
                                    </div>
                                  ))
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
              {check.ok ? (
                <div className="flex flex-wrap items-center gap-3">
                  <button type="button" onClick={commit} disabled={pending} className={`${btnPrimary} disabled:opacity-70`}>
                    {pending ? <LoaderCircle size={16} className="animate-spin" /> : null} นำเข้า {nf(check.pieces)} ชิ้น
                  </button>
                  <span className="text-xs text-slate-500">{`${check.warnings > 0 ? 'มีคำเตือน แต่นำเข้าได้ · ' : ''}นำเข้าทั้งไฟล์ในครั้งเดียว`}</span>
                </div>
              ) : (
                <p className="text-sm text-slate-600">แก้แถวที่ต้องแก้ในไฟล์ แล้วอัปโหลดใหม่ · ยังไม่มีอะไรถูกนำเข้า</p>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
