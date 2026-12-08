import type { NextConfig } from 'next';
import path from 'node:path';

const config: NextConfig = {
  // โฟลเดอร์แม่มีโปรเจกต์อื่น (asset-manager) บอก Turbopack ให้ใช้โฟลเดอร์นี้เป็นรากของเดโม
  turbopack: { root: path.resolve(import.meta.dirname) },
  serverExternalPackages: ['exceljs', 'qrcode', 'sharp'],
  experimental: {
    // อัปโหลดไฟล์ Excel (≤5 MB) และรูปตรวจนับ (≤6 MB) ผ่านคำสั่งบันทึก
    serverActions: { bodySizeLimit: '8mb' },
    // อัปเดต Next.js แบบเน้นแก้ช่องโหว่ (ตั้งตามคำสั่ง next upgrade --agent=security, 17 พ.ย. 2569)
    agentUpgrade: 'security',
  },
};
export default config;
