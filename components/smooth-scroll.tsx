'use client';
import { useEffect } from 'react';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';

// เลื่อนหน้าแบบนุ่ม (ผู้ใช้ขอ 10 ธ.ค. 2569 "ตอนเลื่อนขึ้นลงอยากให้ดูสมูส") ด้วย Lenis
// lerp ยิ่งน้อยยิ่งไหลนาน · กรอบที่เลื่อนได้ในหน้า (เช่นตารางทะเบียน) ก็นุ่มด้วย (allowNestedScroll: 'smooth')
// มือถือใช้การเลื่อนปกติของเครื่อง · คนที่ตั้งเครื่องว่าลดการเคลื่อนไหว (prefers-reduced-motion) ได้แบบไม่ไหล
export default function SmoothScroll() {
  useEffect(() => {
    const lenis = new Lenis({ autoRaf: true, lerp: 0.12, anchors: true, allowNestedScroll: 'smooth', stopInertiaOnNavigate: true });
    return () => lenis.destroy();
  }, []);
  return null;
}
