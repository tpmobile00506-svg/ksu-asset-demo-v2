'use client';
// ช่องค้นหาแบบค้นทันทีที่พิมพ์ (ผู้ใช้ขอ 18 พ.ย. 2569 · แบบเว็บทั่วไป "search as you type")
// - หยุดพิมพ์ 0.3 วินาที แล้วค่อยค้น (ไม่ยิงทุกตัวอักษร) · ยังค้นที่เซิร์ฟเวอร์ทีละหน้าเหมือนเดิม รองรับหลายหมื่นชิ้น
// - เปลี่ยนลิงก์ในแถบที่อยู่ (router.replace) ตัวกรองอื่นยังอยู่ · กลับไปหน้า 1
// - พิมพ์ผ่านแป้นแบบประกอบคำ (composition เช่นบางแป้นบนมือถือ) จะรอให้ประกอบเสร็จก่อน
// - กด Enter / ปุ่มค้นหา ยังส่งฟอร์มแบบเดิมได้ (ช่องนี้มี name="q")
import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';

export function LiveSearch({ initial, base, className }: { initial?: string; base: string; className: string }) {
  const router = useRouter();
  const [q, setQ] = useState(initial ?? '');
  const [pending, start] = useTransition();
  const box = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const composing = useRef(false);

  // คำค้นเปลี่ยนจากที่อื่น (เช่นกด × ที่ป้าย "ค้น: …") → ช่องตามด้วย ยกเว้นกำลังพิมพ์อยู่
  useEffect(() => {
    if (document.activeElement !== box.current) setQ(initial ?? '');
  }, [initial]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const go = (v: string) => {
    const p = new URLSearchParams(base);
    if (v.trim()) p.set('q', v.trim());
    const qs = p.toString();
    start(() => router.replace(qs ? `/assets?${qs}` : '/assets', { scroll: false }));
  };
  const later = (v: string) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => go(v), 300);
  };

  return (
    <div className="relative lg:col-span-2">
      <input
        ref={box}
        name="q"
        type="search"
        value={q}
        onChange={e => {
          setQ(e.target.value);
          if (!composing.current) later(e.target.value);
        }}
        onCompositionStart={() => (composing.current = true)}
        onCompositionEnd={e => {
          composing.current = false;
          later(e.currentTarget.value);
        }}
        placeholder="ค้นชื่อ / หมายเลขครุภัณฑ์ / สถานที่ (พิมพ์แล้วค้นเลย)"
        aria-label="ค้นหา (พิมพ์แล้วค้นเลย)"
        aria-busy={pending}
        autoComplete="off"
        className={`${className} w-full pr-20`}
      />
      {pending && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">กำลังค้น…</span>}
    </div>
  );
}
