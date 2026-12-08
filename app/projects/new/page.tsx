// หน้าเพิ่มโครงการแบบตารางเดิม รวมเข้าหน้าเพิ่มครุภัณฑ์หน้าเดียวแล้ว (18 พ.ย. 2569 ตามตัวอย่าง 15)
// ลิงก์เก่าที่ยังชี้มาที่นี่ พาไปหน้าใหม่: ?project=<id> = เพิ่มเข้าโครงการนั้น · ไม่มี = สร้างโครงการใหม่
import { redirect } from 'next/navigation';

export default async function NewProject({ searchParams }: { searchParams: Promise<{ project?: string }> }) {
  const sp = await searchParams;
  redirect(`/assets/new?project=${encodeURIComponent(sp.project && /^\d+$/.test(sp.project) ? sp.project : 'new')}`);
}
