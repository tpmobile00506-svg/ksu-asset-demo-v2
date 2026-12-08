// ฐานข้อมูลของเดโม: PostgreSQL ผ่าน Prisma 7 + @prisma/adapter-pg (แบบเดียวกับเว็บหลัก asset-manager)
// โครงสร้างตาราง = prisma/migrations (npm run db:deploy) · ที่อยู่ฐานข้อมูลอยู่ใน DATABASE_URL (.env)
// โค้ดเดิมเขียน SQL เองผ่าน all / one / run / tx → เก็บหน้าตาเดิมไว้ แต่ทุกตัวเป็น async (ต้อง await)
//   - เขียน ? แทนค่าได้เหมือนเดิม ตัวช่วยแปลงเป็น $1 $2 … ให้ และส่งค่าแยกจากคำสั่งเสมอ (ไม่ต่อสตริง)
//   - ตัวเลขที่ PostgreSQL คืนเป็น bigint/numeric (COUNT, SUM, เงิน BIGINT) แปลงกลับเป็น number ให้ ถ้าเกินช่วงปลอดภัยจะ error ทันที
//   - tx(): Serializable แบบเว็บหลัก ชนกันแล้วลองใหม่เอง · all/one/run ข้างในรู้เองว่าอยู่ใน transaction (AsyncLocalStorage)
import { AsyncLocalStorage } from 'node:async_hooks';
import pg from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, Prisma } from './generated/prisma/client';

const cache = globalThis as unknown as { demoPrisma?: PrismaClient; demoPool?: pg.Pool };

export function prisma(): PrismaClient {
  if (cache.demoPrisma) return cache.demoPrisma;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('ยังไม่ได้ตั้ง DATABASE_URL (ดู .env.example)');
  const connection = new URL(url);
  if (!['postgres:', 'postgresql:'].includes(connection.protocol)) throw new Error('DATABASE_URL ต้องเป็น PostgreSQL');
  // ฐานข้อมูลนอกเครื่อง (เช่น Neon) บังคับตรวจใบรับรอง SSL แบบเว็บหลัก
  if (!['localhost', '127.0.0.1', '[::1]'].includes(connection.hostname)) {
    connection.searchParams.set('sslmode', 'verify-full');
    connection.searchParams.delete('uselibpqcompat');
  }
  cache.demoPool = new pg.Pool({ connectionString: connection.href, max: 5, connectionTimeoutMillis: 10000, idleTimeoutMillis: 20000 });
  cache.demoPrisma = new PrismaClient({ adapter: new PrismaPg(cache.demoPool) });
  return cache.demoPrisma;
}

export async function disconnect() {
  const client = cache.demoPrisma, pool = cache.demoPool;
  delete cache.demoPrisma;
  delete cache.demoPool;
  try {
    await client?.$disconnect();
  } finally {
    await pool?.end();
  }
}

type Runner = Pick<PrismaClient, '$queryRawUnsafe' | '$executeRawUnsafe'>;
const txStore = new AsyncLocalStorage<Runner>();
const runner = (): Runner => txStore.getStore() ?? prisma();

// ? → $1 $2 … (ข้าม ? ที่อยู่ในข้อความ '…') · ชื่อเล่นคอลัมน์ที่มีตัวพิมพ์ใหญ่ (AS maxRow) ใส่ "" ให้
// เพราะ PostgreSQL เปลี่ยนชื่อที่ไม่มี "" เป็นตัวเล็กหมด แต่โค้ดเดิมอ่านชื่อแบบตัวพิมพ์ใหญ่ปน
export function toPg(sql: string): string {
  let out = '', n = 0, quoted = false;
  for (const ch of sql) {
    if (ch === "'") quoted = !quoted;
    out += ch === '?' && !quoted ? `$${++n}` : ch;
  }
  return out.replace(/\bAS\s+([a-z_][a-z0-9_]*[A-Z][A-Za-z0-9_]*)\b/g, 'AS "$1"');
}

// ค่าที่ส่งเข้า: undefined → null · true/false → 1/0 (ตารางเก็บธงเป็นตัวเลข 0/1 แบบเดิม)
const arg = (v: unknown) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);

function num(v: bigint | Prisma.Decimal, col: string): number {
  const n = Number(v);
  const bad = typeof v === 'bigint' ? !Number.isSafeInteger(n) : !Number.isFinite(n) || (Number.isInteger(n) && !Number.isSafeInteger(n));
  if (bad) throw new Error(`ตัวเลขในคอลัมน์ ${col} ใหญ่เกินกว่าจะคำนวณได้แม่นยำ (${String(v)})`);
  return n;
}
function plain<T>(row: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row))
    out[k] = typeof v === 'bigint' || Prisma.Decimal.isDecimal(v) ? num(v as bigint | Prisma.Decimal, k) : v;
  return out as T;
}

export type Row = Record<string, any>;
export async function all<T = Row>(sql: string, ...params: unknown[]): Promise<T[]> {
  const rows = await runner().$queryRawUnsafe<Record<string, unknown>[]>(toPg(sql), ...params.map(arg));
  return rows.map(r => plain<T>(r));
}
export async function one<T = Row>(sql: string, ...params: unknown[]): Promise<T | undefined> {
  return (await all<T>(sql, ...params))[0];
}
// คืนจำนวนแถวที่เปลี่ยน (แทน .changes ของ SQLite)
export async function run(sql: string, ...params: unknown[]): Promise<{ changes: number }> {
  return { changes: await runner().$executeRawUnsafe(toPg(sql), ...params.map(arg)) };
}
// INSERT แล้วเอา id ของแถวใหม่ (แทน .lastInsertRowid ของ SQLite)
export async function insert(sql: string, ...params: unknown[]): Promise<number> {
  const row = await one<{ id: number }>(`${sql} RETURNING id`, ...params);
  if (!row) throw new Error('เพิ่มข้อมูลไม่สำเร็จ');
  return row.id;
}

// รหัสข้อผิดพลาดเมื่อ transaction ชนกัน (40001 serialization, 40P01 deadlock) → ลองใหม่
function conflict(e: unknown): boolean {
  const s = JSON.stringify(e, Object.getOwnPropertyNames(e ?? {})) + String(e);
  return /P2034|40001|40P01|could not serialize|deadlock/i.test(s);
}
// timeout: งานใหญ่ (สร้างเดโมทั้งไฟล์) ขยายเวลาได้ · ปกติ 60 วินาที
export async function tx<T>(fn: () => Promise<T>, o: { timeout?: number } = {}): Promise<T> {
  if (txStore.getStore()) return fn(); // อยู่ใน transaction อยู่แล้ว ใช้ตัวเดิม
  for (let attempt = 1; ; attempt++) {
    try {
      return await prisma().$transaction(t => txStore.run(t, fn), {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        maxWait: 10000,
        timeout: o.timeout ?? 60000,
      });
    } catch (e) {
      if (attempt >= 4 || !conflict(e)) throw e;
      await new Promise(r => setTimeout(r, 30 * attempt + Math.random() * 40));
    }
  }
}
