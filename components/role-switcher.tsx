'use client';
import { useRef } from 'react';
import { setRole } from '@/app/actions';
import { branchScoped, type RoleKey } from '@/lib/roles';

type Props = {
  role: string;
  branch: string;
  holder: string;
  roles: { key: string; label: string }[];
  branches: { code: string; abbr: string; name: string }[];
  holders: string[];
};
// เลือกบทบาทของโหมดสาธิต: เปลี่ยนแล้วทุกหน้ากรองข้อมูลตามสิทธิ์ทันที
// key: หลังกด React 19 ล้างฟอร์มกลับเป็นค่าเริ่มต้นเดิม ช่องเลยเด้งกลับเป็นบทบาทเก่าทั้งที่ข้อมูลเปลี่ยนแล้ว (บัค 18 พ.ย. 2569)
// สร้างฟอร์มใหม่ทุกครั้งที่บทบาท/สาขา/ผู้ถือครองเปลี่ยน ช่องจะขึ้นตรงกับที่ใช้อยู่จริง
export default function RoleSwitcher({ role, branch, holder, roles, branches, holders }: Props) {
  const form = useRef<HTMLFormElement>(null);
  const submit = () => form.current?.requestSubmit();
  const select = 'rounded-lg border border-white/20 bg-white/10 px-2 py-1.5 text-sm text-white [&>option]:text-slate-900';
  return (
    <form key={`${role}|${branch}|${holder}`} ref={form} action={setRole} className="flex flex-wrap items-center gap-2">
      <span className="text-xs text-blue-100">ดูในฐานะ</span>
      <select name="role" defaultValue={role} onChange={submit} className={select} aria-label="บทบาท">
        {roles.map(r => (
          <option key={r.key} value={r.key}>
            {r.label}
          </option>
        ))}
      </select>
      {branchScoped(role as RoleKey) && (
        <select name="branch" defaultValue={branch} onChange={submit} className={select} aria-label="สาขา">
          {branches.map(b => (
            <option key={b.code} value={b.code}>
              {b.abbr} · {b.name}
            </option>
          ))}
        </select>
      )}
      {role === 'holder' && (
        <select name="holder" defaultValue={holder} onChange={submit} className={select} aria-label="ผู้ถือครอง">
          <option value="">— เลือกผู้ถือครอง —</option>
          {holders.map(h => (
            <option key={h} value={h}>
              {h}
            </option>
          ))}
        </select>
      )}
    </form>
  );
}
