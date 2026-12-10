'use client';
// ช่องในกล่อง "ขอเคลื่อนย้าย": แสดงเฉพาะช่องที่ใช้กับประเภทที่เลือก (เดิมโชว์ครบ 3 ช่องพร้อมคำว่า "ถ้า…" ให้คนเดาเอง)
// เซิร์ฟเวอร์อ่านเฉพาะช่องของประเภทนั้นอยู่แล้ว (doRequestMovement) · ช่องที่ต้องใช้ใส่ required ให้เบราว์เซอร์เตือนก่อนส่ง
import { useState } from 'react';

type Opt = { id: number; label: string };

export function MoveFields({ rooms, orgs, className }: { rooms: Opt[]; orgs: Opt[]; className: string }) {
  const [kind, setKind] = useState('room');
  return (
    <>
      <select name="kind" className={className} value={kind} onChange={e => setKind(e.target.value)} aria-label="ประเภท">
        <option value="room">ย้ายห้อง</option>
        <option value="transfer">โอนไปหน่วยงานอื่น</option>
        <option value="holder">เปลี่ยนผู้ถือครอง</option>
      </select>
      {kind === 'room' && (
        <select name="to_location" className={className} defaultValue="" required aria-label="ห้องปลายทาง">
          <option value="">— เลือกห้อง/อาคารปลายทาง —</option>
          {rooms.map(r => (
            <option key={r.id} value={r.id}>
              {r.label}
            </option>
          ))}
        </select>
      )}
      {kind === 'transfer' && (
        <select name="to_org" className={className} defaultValue="" required aria-label="หน่วยงานปลายทาง">
          <option value="">— เลือกหน่วยงานปลายทาง —</option>
          {orgs.map(o => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      )}
      {kind === 'holder' && <input name="to_custodian" required placeholder="ชื่อผู้ถือครองใหม่ เช่น อ.สมชาย" aria-label="ผู้ถือครองใหม่" className={className} />}
    </>
  );
}
