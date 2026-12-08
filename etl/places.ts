// อาคาร / ห้อง ในฐานข้อมูล (ไม่มีชั้นแล้ว ตามที่อาจารย์บอก 17 พ.ย. 2569)
// ใช้ร่วมกัน: สร้างเดโม (etl/write.ts) · ฟอร์มเพิ่มครุภัณฑ์ (lib/asset-entry.ts) · หน้าจัดการอาคาร/ห้อง (lib/places-admin.ts)
// ทุกฟังก์ชันเรียกฐานข้อมูลผ่าน lib/db (async) · อยู่ใน tx() ของผู้เรียกก็จะทำใน transaction เดียวกันเอง
import { all, insert, one, run } from '../lib/db';
import type { ParsedLocation } from './rules';

export const UNKNOWN_BUILDING = 'ไม่ระบุอาคาร (รอตรวจ)';
const FLOOR_SUFFIX = / \(ชั้น [^)]+\)$/;

// ห้องที่มีหมายเลข เช่น 1455, MT201, PE203
export const isNumberedRoom = (room: string) => /^[A-Z]{0,3}\d{2,4}[A-Z]?$/.test(room);
// เลขอาคารจากชื่อแบบ "อาคาร 14"
export const buildingNumber = (name: string) => name.match(/^อาคาร (\d{1,2})$/)?.[1] ?? null;
// ชื่อห้องที่แสดง: มีหมายเลข → "ห้อง 1455" (ชั้นไหนก็ห้องเดียวกัน)
// มีแต่ชื่อ และไฟล์บอกชั้น → ใส่ชั้นไว้ท้ายชื่อก่อน (ห้องพักอาจารย์ คนละชั้นอาจเป็นคนละห้อง) ถ้าไม่ซ้ำกับห้องอื่น tidyFloorSuffix ตัดออกทีหลัง
export function roomNameOf(p: Pick<ParsedLocation, 'room' | 'floor'>): string | null {
  if (!p.room) return null;
  if (isNumberedRoom(p.room)) return `ห้อง ${p.room}`;
  // ชื่อที่มีเลขห้องอยู่ด้วย เช่น "ห้องพักอาจารย์ 1021" = ห้องเดียวกันทุกชั้น ไม่ต้องใส่ชั้น
  if (/\d{3,4}/.test(p.room)) return p.room;
  return p.floor ? `${p.room} (ชั้น ${p.floor})` : p.room;
}

type Row = { id: number; path: string };
export async function findBuilding(name: string): Promise<number | null> {
  const r = await one<{ id: number }>('SELECT location_id AS id FROM location_names WHERE name = ?', name);
  return r?.id ?? null;
}
// วิทยาเขต: มีแห่งเดียว สร้างตอนมีอาคารแรก (เว็บเปล่ายังไม่มี)
export async function ensureCampus(): Promise<number> {
  return (
    (await one<Row>("SELECT id FROM locations WHERE level = 'campus' ORDER BY id LIMIT 1"))?.id ??
    (await insert("INSERT INTO locations (level, name, path) VALUES ('campus', 'วิทยาเขตหลัก (รอยืนยันชื่อวิทยาเขต)', 'C')"))
  );
}
export async function ensureBuilding(name: string): Promise<number> {
  const hit = await findBuilding(name);
  if (hit) return hit;
  const campus = await ensureCampus();
  const id = await insert("INSERT INTO locations (parent_id, level, name, path, number) VALUES (?, 'building', ?, ?, ?)", campus, name, `C/${name}`, buildingNumber(name));
  await run('INSERT INTO location_names (name, location_id) VALUES (?, ?)', name, id);
  return id;
}
// หาห้องในอาคาร: ชื่อตรงกัน · ไม่เจอและชื่อมีชั้นต่อท้าย → ลองชื่อที่ตัดชั้นออกแล้ว (ห้องที่ tidyFloorSuffix ตัดชั้นไปแล้ว)
// ตอนสร้างเดโมทั้งไฟล์ไม่ลองชื่อที่ตัดชั้น (fallback = false) ไม่อย่างนั้นห้องชื่อเดียวกันคนละชั้นจะถูกรวมก่อนเจ้าหน้าที่ได้ดู
export async function findRoom(buildingId: number, name: string, fallback = true): Promise<number | null> {
  const by = async (n: string) =>
    (await one<Row>("SELECT id FROM locations WHERE parent_id = ? AND level = 'room' AND deleted_at IS NULL AND name = ?", buildingId, n))?.id ?? null;
  return (await by(name)) ?? (fallback && FLOOR_SUFFIX.test(name) ? await by(name.replace(FLOOR_SUFFIX, '')) : null);
}
export async function ensureRoom(buildingId: number, name: string, fallback = true): Promise<number> {
  const hit = await findRoom(buildingId, name, fallback);
  if (hit) return hit;
  const b = await one<Row>('SELECT path FROM locations WHERE id = ?', buildingId);
  const number = name.match(/^ห้อง ([A-Z]{0,3}\d{2,4}[A-Z]?)$/)?.[1] ?? null;
  return insert("INSERT INTO locations (parent_id, level, name, path, number) VALUES (?, 'room', ?, ?, ?)", buildingId, name, `${b!.path}/${name}`, number);
}
// ข้อความที่แยกแล้ว → id ของห้อง (หรืออาคาร ถ้าไฟล์บอกแค่อาคาร/ชั้น) · create = สร้างอาคาร/ห้องที่ยังไม่มี
export async function placeOf(p: ParsedLocation, create: boolean, fallback = true): Promise<number | null> {
  const building = p.building ?? (p.room ? UNKNOWN_BUILDING : null);
  if (!building) return null;
  const bid = create ? await ensureBuilding(building) : await findBuilding(building);
  if (!bid) return null;
  const room = roomNameOf(p);
  if (!room) return bid;
  return create ? await ensureRoom(bid, room, fallback) : await findRoom(bid, room, fallback);
}
// เปลี่ยน path ของอาคาร/ห้อง และห้องข้างใน (ตอนแก้ชื่อ ย้าย หรือลบ)
export async function movePath(id: number, newPath: string) {
  const old = (await one<Row>('SELECT path FROM locations WHERE id = ?', id))!.path;
  if (old === newPath) return;
  await run('UPDATE locations SET path = ?::text || substr(path, ?::int) WHERE path = ? OR path ILIKE ?', newPath, old.length + 1, old, `${old}/%`);
}
// ห้องที่ใส่ชั้นต่อท้ายชื่อไว้ แต่ในอาคารเดียวกันไม่มีห้องชื่อเดียวกันอีก → ตัดชั้นออก (เหลืออาคาร + ห้อง ตามที่อาจารย์ต้องการ)
export async function tidyFloorSuffix() {
  const rooms = await all<{ id: number; parent_id: number; name: string }>("SELECT id, parent_id, name FROM locations WHERE level = 'room' AND deleted_at IS NULL");
  const base = (n: string) => n.replace(FLOOR_SUFFIX, '');
  let fixed = 0;
  for (const r of rooms) {
    if (!FLOOR_SUFFIX.test(r.name)) continue;
    const same = rooms.filter(x => x.parent_id === r.parent_id && x.id !== r.id && base(x.name) === base(r.name));
    if (same.length) continue;
    const b = await one<Row>('SELECT path FROM locations WHERE id = ?', r.parent_id);
    await run('UPDATE locations SET name = ? WHERE id = ?', base(r.name), r.id);
    await movePath(r.id, `${b!.path}/${base(r.name)}`);
    fixed++;
  }
  return fixed;
}
