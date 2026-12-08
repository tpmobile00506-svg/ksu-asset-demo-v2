// จัดการอาคาร / ห้อง (หน้าเจ้าหน้าที่) · ทุกคำสั่งทำใน transaction เดียว และเขียนประวัติทุกครั้ง
// กติกาที่ผู้ใช้ตกลง 17 พ.ย. 2569:
// - 1 อาคาร ผูกหน่วยงานที่ดูแลได้ 1 หน่วย (ไม่เปลี่ยนว่าของแต่ละชิ้นเป็นของสาขาไหน)
// - พัสดุคณะแก้ได้เฉพาะคณะตัวเอง พัสดุ ม. แก้ได้ทุกคณะ (เดโมมีคณะเดียว จึงเช็กแค่ว่าเป็นเจ้าหน้าที่พัสดุ)
// - ห้องแก้และลบได้ ถ้ามีของอยู่ต้องเลือกว่าจะย้ายของไปไหน ระบบลงประวัติการย้ายทุกชิ้น · ลบแบบเก็บไว้ คืนได้
// - อาคารแก้และรวมได้ ยังไม่มีปุ่มลบอาคาร (ผู้ใช้ยังไม่ตัดสินใจ)
import { all, insert, one, run, tx } from './db';
import { cleanPlace } from '../etl/rules';
import { ensureCampus, movePath, UNKNOWN_BUILDING } from '../etl/places';

const now = () => new Date().toISOString();
const need = (ok: unknown, message: string) => {
  if (!ok) throw new Error(message);
};
async function audit(actor: string, action: string, id: number, detail: unknown) {
  await run("INSERT INTO audit_log (at, actor, action, entity, entity_id, detail) VALUES (?, ?, ?, 'location', ?, ?)", now(), actor, action, id, JSON.stringify(detail));
}
type Loc = { id: number; parent_id: number | null; level: string; name: string; path: string; number: string | null; org_unit_id: number | null; named: number; deleted_at: string | null };
const loc = (id: number) => one<Loc>('SELECT * FROM locations WHERE id = ?', id);
const building = async (id: number) => {
  const b = await loc(id);
  need(b && b.level === 'building' && !b.deleted_at, 'ไม่พบอาคาร');
  return b!;
};
const room = async (id: number) => {
  const r = await loc(id);
  need(r && r.level === 'room' && !r.deleted_at, 'ไม่พบห้อง');
  return r!;
};
const clean = (s: string | null | undefined, max = 120) => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const addAlias = (name: string, id: number) => run('INSERT INTO location_names (name, location_id) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET location_id = EXCLUDED.location_id', name, id);
// คำขอโอน/ย้ายที่ยังรออนุมัติ ที่ขอย้ายเข้าที่นี้ หรือของที่อยู่ที่นี้มีคำขอค้าง → ห้ามลบ/รวม จนกว่าจะจัดการคำขอ
// (ถ้าปล่อยไว้ อนุมัติทีหลัง ของจะไปอยู่ห้องที่ลบแล้ว หาไม่เจอ · กติกาเดียวกับหน้าแก้ไขครุภัณฑ์)
async function noPendingMoves(ids: number[], what: string) {
  const marks = ids.map(() => '?').join(', ');
  const n = (await one<{ n: number }>(
    `SELECT COUNT(*) AS n FROM movements WHERE status = 'requested'
       AND (to_location_id IN (${marks}) OR asset_id IN (SELECT id FROM assets WHERE location_id IN (${marks})))`,
    ...ids, ...ids,
  ))!.n;
  need(!n, `${what}มีคำขอโอน/ย้ายรออนุมัติ ${n.toLocaleString('th-TH')} รายการ อนุมัติหรือไม่อนุมัติในหน้า "โอน / ย้าย / ผู้ถือครอง" ก่อน`);
}

// ผู้รับผิดชอบสาขา (own = id หน่วยงานของสาขา): แก้ได้เฉพาะอาคารที่สาขาตัวเองดูแล (ผู้ใช้ตกลง 18 พ.ย. 2569)
// ทำได้แค่ แก้ชื่อ/เลขอาคาร เพิ่มห้อง แก้ชื่อห้อง · เพิ่มอาคาร เปลี่ยนหน่วยงานที่ดูแล ลบ/ย้ายห้อง รวมอาคาร ยังเป็นของพัสดุ
function needOwn(b: Loc, own: number | undefined) {
  if (own !== undefined) need(b.org_unit_id === own, `${b.name} ไม่ได้อยู่ในความดูแลของสาขาคุณ แก้ได้เฉพาะอาคารที่สาขาตัวเองดูแล`);
}

// ---------- อาคาร ----------
export async function saveBuilding(actor: string, id: number | null, input: { name: string; number: string; orgId: number | null }, own?: number) {
  if (own !== undefined) {
    need(id !== null, 'ผู้รับผิดชอบสาขาเพิ่มอาคารใหม่ไม่ได้ ให้เจ้าหน้าที่พัสดุเพิ่ม');
    needOwn(await building(id!), own);
    need(input.orgId === own, 'เปลี่ยนหน่วยงานที่ดูแลอาคารไม่ได้ ให้เจ้าหน้าที่พัสดุเปลี่ยน');
  }
  const name = clean(input.name);
  const number = clean(input.number, 10) || null;
  need(name, 'กรอกชื่ออาคาร');
  need(name !== UNKNOWN_BUILDING, 'ใช้ชื่อนี้ไม่ได้');
  need(!number || /^[0-9A-Za-zก-๙]{1,10}$/.test(number), 'เลขอาคารใช้ได้แค่ตัวเลขหรือตัวอักษร ไม่เกิน 10 ตัว');
  need(input.orgId, 'เลือกหน่วยงานที่ดูแล');
  need(await one("SELECT 1 FROM org_units WHERE id = ? AND level = 'branch'", input.orgId), 'ไม่พบหน่วยงานที่เลือก');
  const dup = await one<{ id: number }>("SELECT id FROM locations WHERE level = 'building' AND deleted_at IS NULL AND name = ? AND id <> ?", name, id ?? 0);
  need(!dup, `มีอาคารชื่อ "${name}" อยู่แล้ว`);
  return tx(async () => {
    if (id === null) {
      const campus = await ensureCampus();
      need(!await one('SELECT 1 FROM locations WHERE path = ?', `C/${name}`), `มีชื่อ "${name}" อยู่แล้ว`);
      const nid = Number(await insert("INSERT INTO locations (parent_id, level, name, path, number, org_unit_id, named) VALUES (?, 'building', ?, ?, ?, ?, 1)", campus, name, `C/${name}`, number, input.orgId));
      await addAlias(name, nid);
      await audit(actor, 'เพิ่มอาคาร', nid, { name, number, orgId: input.orgId });
      return nid;
    }
    const b = await building(id);
    need(b.name !== UNKNOWN_BUILDING, 'กล่อง "ไม่ระบุอาคาร" แก้ชื่อไม่ได้ ให้ย้ายห้องข้างในไปอาคารที่ถูกแทน');
    const changes: Record<string, [unknown, unknown]> = {};
    if (b.name !== name) {
      changes.name = [b.name, name];
      await addAlias(b.name, id); // ชื่อเดิมยังใช้หาอาคารนี้ได้ (ไฟล์ใหม่ที่ยังเขียนชื่อเดิม)
      await addAlias(name, id);
      await run('UPDATE locations SET name = ?, named = 1 WHERE id = ?', name, id);
      await movePath(id, `C/${name}`);
    } else if (!b.named) await run('UPDATE locations SET named = 1 WHERE id = ?', id);
    if ((b.number ?? null) !== number) changes.number = [b.number, number];
    if ((b.org_unit_id ?? null) !== input.orgId) changes.org = [b.org_unit_id, input.orgId];
    await run('UPDATE locations SET number = ?, org_unit_id = ? WHERE id = ?', number, input.orgId, id);
    await audit(actor, 'แก้ข้อมูลอาคาร', id, changes);
    return id;
  });
}

// ย้ายของ + ห้อง + ชื่อเดิม จากอาคารหนึ่งไปอีกอาคาร (ชื่อในไฟล์หลายชื่อที่เป็นที่เดียวกัน เช่น "อาคารคอมพิวเตอร์")
export async function mergeBuildings(actor: string, fromId: number, toId: number) {
  need(fromId !== toId, 'เลือกคนละอาคาร');
  const from = await building(fromId);
  const to = await building(toId);
  need(to.name !== UNKNOWN_BUILDING, 'รวมเข้ากับ "ไม่ระบุอาคาร" ไม่ได้');
  const fromRooms = (await all<{ id: number }>("SELECT id FROM locations WHERE parent_id = ? AND level = 'room' AND deleted_at IS NULL", fromId)).map(r => r.id);
  await noPendingMoves([fromId, ...fromRooms], `${from.name} `);
  return tx(async () => {
    const moved = { rooms: 0, merged: 0, pieces: 0 };
    for (const r of await all<Loc>("SELECT * FROM locations WHERE parent_id = ? AND level = 'room' AND deleted_at IS NULL", fromId)) {
      const res = await moveRoomInto(r, to);
      if (res === 'merged') moved.merged++;
      else moved.rooms++;
    }
    moved.pieces = Number((await run('UPDATE assets SET location_id = ? WHERE location_id = ?', toId, fromId)).changes);
    await run('UPDATE location_aliases SET location_id = ? WHERE location_id = ?', toId, fromId);
    await run('UPDATE location_names SET location_id = ? WHERE location_id = ?', toId, fromId);
    if (from.name !== UNKNOWN_BUILDING) {
      await addAlias(from.name, toId);
      await run('UPDATE locations SET deleted_at = ?, merged_into = ?, path = ? WHERE id = ?', now(), toId, `${from.path}#รวม${fromId}`, fromId);
    }
    await audit(actor, 'รวมอาคาร', toId, { from: from.name, to: to.name, ...moved });
    return moved;
  });
}

// ---------- ห้อง ----------
function roomLabel(number: string | null, name: string) {
  return number ? `ห้อง ${number}${name ? ` ${name}` : ''}` : name;
}
async function checkRoom(b: Loc, number: string | null, name: string, selfId: number) {
  need(number || name, 'กรอกหมายเลขห้องหรือชื่อห้องอย่างน้อย 1 ช่อง');
  need(!number || /^[0-9A-Za-z-]{1,10}$/.test(number), 'หมายเลขห้องใช้ได้แค่ตัวเลข ตัวอักษรอังกฤษ และ - ไม่เกิน 10 ตัว');
  // ห้องเลขล้วนต้องขึ้นต้นด้วยเลขอาคาร เช่น อาคาร 14 → ห้อง 14xx
  if (number && b.number && /^\d+$/.test(number) && /^\d+$/.test(b.number))
    need(number.startsWith(b.number), `ห้อง ${number} ไม่ได้ขึ้นต้นด้วยเลขอาคาร ${b.number} ตรวจอีกครั้ง หรือแก้เลขอาคาร`);
  const label = roomLabel(number, name);
  const dup = await one<{ name: string }>(
    "SELECT name FROM locations WHERE parent_id = ? AND level = 'room' AND deleted_at IS NULL AND id <> ? AND (name = ? OR (?::text IS NOT NULL AND number = ?))",
    b.id, selfId, label, number, number,
  );
  need(!dup, `อาคารนี้มีห้อง "${dup?.name}" อยู่แล้ว`);
  return label;
}
export async function addRoom(actor: string, buildingId: number, number: string, name: string, own?: number) {
  const b = await building(buildingId);
  needOwn(b, own);
  const n = clean(number, 10).toUpperCase() || null;
  const label = await checkRoom(b, n, clean(name), 0);
  return tx(async () => {
    const id = Number(await insert("INSERT INTO locations (parent_id, level, name, path, number) VALUES (?, 'room', ?, ?, ?)", b.id, label, `${b.path}/${label}`, n));
    await audit(actor, 'เพิ่มห้อง', id, { building: b.name, room: label });
    return id;
  });
}
export async function renameRoom(actor: string, roomId: number, number: string, name: string, own?: number) {
  const r = await room(roomId);
  const b = await building(r.parent_id!);
  needOwn(b, own);
  const n = clean(number, 10).toUpperCase() || null;
  const label = await checkRoom(b, n, clean(name), r.id);
  return tx(async () => {
    await run('UPDATE locations SET name = ?, number = ? WHERE id = ?', label, n, r.id);
    await movePath(r.id, `${b.path}/${label}`);
    await audit(actor, 'แก้ชื่อห้อง', r.id, { from: r.name, to: label });
  });
}
// ย้ายห้องไปอาคารอื่น: อาคารปลายทางมีห้องชื่อเดียวกัน → รวมเป็นห้องเดียว
async function moveRoomInto(r: Loc, to: Loc): Promise<'moved' | 'merged'> {
  const same = await one<{ id: number }>("SELECT id FROM locations WHERE parent_id = ? AND level = 'room' AND deleted_at IS NULL AND name = ?", to.id, r.name);
  if (same) {
    await run('UPDATE assets SET location_id = ? WHERE location_id = ?', same.id, r.id);
    await run('UPDATE location_aliases SET location_id = ? WHERE location_id = ?', same.id, r.id);
    await run('UPDATE locations SET deleted_at = ?, merged_into = ?, path = ? WHERE id = ?', now(), same.id, `${r.path}#รวม${r.id}`, r.id);
    return 'merged';
  }
  await run('UPDATE locations SET parent_id = ? WHERE id = ?', to.id, r.id);
  await movePath(r.id, `${to.path}/${r.name}`);
  return 'moved';
}
export async function moveRoom(actor: string, roomId: number, toBuildingId: number) {
  const r = await room(roomId);
  const to = await building(toBuildingId);
  need(r.parent_id !== to.id, 'ห้องนี้อยู่อาคารนี้อยู่แล้ว');
  need(to.name !== UNKNOWN_BUILDING, 'ย้ายเข้า "ไม่ระบุอาคาร" ไม่ได้');
  // อาคารปลายทางมีห้องชื่อเดียวกัน = ห้องนี้จะถูกรวมแล้วหายไป
  if (await one("SELECT 1 FROM locations WHERE parent_id = ? AND level = 'room' AND deleted_at IS NULL AND name = ?", to.id, r.name)) await noPendingMoves([r.id], 'ห้องนี้');
  return tx(async () => {
    const from = (await loc(r.parent_id!))!;
    const res = await moveRoomInto(r, to);
    await audit(actor, res === 'merged' ? 'ย้ายห้อง (รวมกับห้องเดิม)' : 'ย้ายห้องไปอาคารอื่น', r.id, { room: r.name, from: from.name, to: to.name });
    return res;
  });
}
// ลบห้อง: มีของอยู่ → ต้องเลือกห้องปลายทาง (ห้องอื่นในอาคารเดียวกัน หรือ "ไม่ระบุห้อง" = ตัวอาคาร) ลงประวัติการย้ายทุกชิ้น
export async function deleteRoom(actor: string, roomId: number, targetId: number | null) {
  const r = await room(roomId);
  await noPendingMoves([r.id], 'ห้องนี้');
  const pieces = await all<{ id: number }>('SELECT id FROM assets WHERE location_id = ?', r.id);
  let target: Loc | null = null;
  if (pieces.length) {
    need(targetId, `ห้องนี้มีของ ${pieces.length.toLocaleString('th-TH')} ชิ้น เลือกก่อนว่าจะย้ายไปไหน`);
    target = await loc(targetId!) ?? null;
    need(target && !target.deleted_at && target.id !== r.id && (target.id === r.parent_id || target.parent_id === r.parent_id), 'ย้ายได้เฉพาะไปห้องอื่นในอาคารเดียวกัน หรือ "ไม่ระบุห้อง" ของอาคารนี้');
  }
  return tx(async () => {
    const at = now();
    for (const p of pieces) {
      await run(
        `INSERT INTO movements (asset_id, kind, from_location_id, to_location_id, note, status, requested_by, decided_by, created_at, decided_at)
         VALUES (?, 'room', ?, ?, ?, 'done', ?, ?, ?, ?)`,
        p.id, r.id, target!.id, `ย้ายเพราะลบห้อง ${r.name}`, actor, actor, at, at,
      );
    }
    if (target) {
      await run('UPDATE assets SET location_id = ? WHERE location_id = ?', target.id, r.id);
      await run('UPDATE location_aliases SET location_id = ? WHERE location_id = ?', target.id, r.id);
    }
    await run('UPDATE locations SET deleted_at = ?, path = ? WHERE id = ?', at, `${r.path}#ลบ${r.id}`, r.id);
    await audit(actor, 'ลบห้อง', r.id, { room: r.name, moved: pieces.length, to: target?.name ?? null });
    return pieces.length;
  });
}
export async function restoreRoom(actor: string, roomId: number) {
  const r = await loc(roomId);
  need(r && r.level === 'room' && r.deleted_at && !await one('SELECT merged_into FROM locations WHERE id = ? AND merged_into IS NOT NULL', roomId), 'คืนได้เฉพาะห้องที่ลบ (ไม่ใช่ห้องที่รวมไปแล้ว)');
  const b = await building(r!.parent_id!);
  const path = `${b.path}/${r!.name}`;
  need(!await one('SELECT 1 FROM locations WHERE path = ?', path), `อาคารนี้มีห้องชื่อ "${r!.name}" แล้ว แก้ชื่อห้องนั้นก่อน`);
  return tx(async () => {
    await run('UPDATE locations SET deleted_at = NULL, path = ? WHERE id = ?', path, r!.id);
    await audit(actor, 'คืนห้องที่ลบ', r!.id, { room: r!.name });
  });
}

// ---------- ข้อความสถานที่ในไฟล์ที่ยังไม่รู้ว่าอยู่ไหน ----------
export async function assignAlias(actor: string, raw: string, placeId: number) {
  const a = await one<{ raw: string; location_id: number | null }>('SELECT raw, location_id FROM location_aliases WHERE raw = ?', raw);
  need(a, 'ไม่พบข้อความนี้');
  const p = await loc(placeId);
  need(p && !p.deleted_at && (p.level === 'building' || p.level === 'room'), 'เลือกอาคารหรือห้อง');
  return tx(async () => {
    await run('UPDATE location_aliases SET location_id = ?, confidence = ? WHERE raw = ?', placeId, p!.level === 'room' ? 'room' : 'building', raw);
    // ของที่เขียนข้อความนี้และยังไม่มีสถานที่ → ย้ายไปที่ที่เลือก (เทียบหลังทำความสะอาดข้อความแบบเดียวกับตอนนำเข้า)
    const ids = (await all<{ id: number; location_raw: string }>('SELECT id, location_raw FROM assets WHERE location_id IS NULL AND location_raw IS NOT NULL'))
      .filter(x => cleanPlace(x.location_raw) === raw)
      .map(x => x.id);
    for (const id of ids) await run('UPDATE assets SET location_id = ? WHERE id = ?', placeId, id);
    await audit(actor, 'ระบุสถานที่ของข้อความในไฟล์', placeId, { raw, pieces: ids.length });
    return ids.length;
  });
}
