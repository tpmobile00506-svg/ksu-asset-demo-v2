'use client';
// ปุ่มที่ถามยืนยันก่อนส่งฟอร์ม (เช่น ลบสาขา/หมวด) · กดยกเลิกแล้วฟอร์มไม่ถูกส่ง
import type { ButtonHTMLAttributes } from 'react';

export function ConfirmButton({ message, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { message: string }) {
  return (
    <button
      {...props}
      onClick={e => {
        if (!window.confirm(message)) e.preventDefault();
      }}
    />
  );
}
