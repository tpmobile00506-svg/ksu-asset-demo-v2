'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Boxes, Building2, ClipboardCheck, FileSpreadsheet, FolderKanban, Gauge, NotebookPen, Recycle, Settings, Shuffle } from 'lucide-react';

const items = [
  { href: '/', label: 'ภาพรวมผู้บริหาร', icon: Gauge },
  { href: '/assets', label: 'ทะเบียนครุภัณฑ์', icon: Boxes },
  { href: '/projects', label: 'โครงการ', icon: FolderKanban },
  { href: '/logs', label: 'บันทึกการดำเนินการ', icon: NotebookPen },
  { href: '/locations', label: 'อาคารและห้อง', icon: Building2 },
  { href: '/movements', label: 'โอน / ย้าย / ผู้ถือครอง', icon: Shuffle },
  { href: '/disposals', label: 'ชำรุด › จำหน่าย', icon: Recycle },
  { href: '/inventory', label: 'ตรวจนับประจำปี', icon: ClipboardCheck },
  { href: '/reports', label: 'รายงาน + Excel', icon: FileSpreadsheet },
  { href: '/settings', label: 'ตั้งค่า', icon: Settings },
];
// ซ่อนจากเมนูก่อนให้อาจารย์ลองใช้ (18 พ.ย. 2569 ผู้ใช้สั่ง): "แก้ปัญหาข้อมูล" (/quality) กับ "แบบข้อมูล" (/model)
// เป็นหน้าของคนทำระบบ ไม่ใช่งานพัสดุ · หน้ายังอยู่ เปิดด้วยลิงก์ตรงได้ · เอากลับ = ใส่ 2 บรรทัดนี้คืนใน items
// { href: '/quality', label: 'แก้ปัญหาข้อมูล', icon: Sparkles },
// { href: '/model', label: 'แบบข้อมูล', icon: BarChart3 },

export default function Nav() {
  const path = usePathname();
  return (
    <nav className="flex gap-1 overflow-x-auto px-2 pb-2 lg:flex-col lg:overflow-visible lg:px-3">
      {items.map(({ href, label, icon: Icon }) => {
        const on = href === '/' ? path === '/' : path.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            className={`flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium ${on ? 'bg-white/15 text-white' : 'text-blue-100 hover:bg-white/10 hover:text-white'}`}
          >
            <Icon size={17} />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
