import "server-only";
import { type Prisma, type PrismaClient } from "@prisma/client";

type Db = Prisma.TransactionClient | PrismaClient;
const day = (value: string) => new Date(`${value}T00:00:00.000Z`);

/** Counts physical rooms and overlapping maintenance without exposing guest data. */
export async function physicalNightCapacities(db: Db, organizationId: string, propertyId: string, roomTypeId: string, nights: readonly string[]) {
  const rooms = await db.hotelRoom.findMany({ where: { organizationId, propertyId, roomTypeId }, select: { id: true, isActive: true, deletedAt: true, isOutOfService: true } });
  const active = rooms.filter(room => room.isActive && !room.deletedAt && !room.isOutOfService);
  if (!nights.length || !active.length) return { configured: rooms.length, capacity: new Map(nights.map(date => [date, 0])) };
  const ordered = [...nights].sort();
  const end = day(ordered[ordered.length - 1]); end.setUTCDate(end.getUTCDate() + 1);
  const blocks = await db.hotelRoomMaintenanceBlock.findMany({ where: { organizationId, propertyId, roomId: { in: active.map(room => room.id) }, releasedAt: null, from: { lt: end }, to: { gt: day(ordered[0]) } }, select: { roomId: true, from: true, to: true } });
  return { configured: rooms.length, capacity: new Map(nights.map(date => [date, active.length - new Set(blocks.filter(block => block.from <= day(date) && block.to > day(date)).map(block => block.roomId)).size])) };
}

/** Count distinct physical rooms usable for the entire requested stay. Inventory
 * ceilings are applied separately by the caller, including unassigned holds.
 */
export async function physicalWindowCapacities(db: Db, organizationId: string, propertyId: string, roomTypeIds: readonly string[], checkIn: string, checkOut: string) {
  const counts = new Map(roomTypeIds.map(id => [id, 0]));
  if (!roomTypeIds.length || checkIn >= checkOut) return counts;
  const rooms = await db.hotelRoom.findMany({
    where: { organizationId, propertyId, roomTypeId: { in: [...roomTypeIds] }, isActive: true, deletedAt: null, isOutOfService: false },
    select: { id: true, roomTypeId: true }, take: 5001,
  });
  // Fail closed on an unusually large property rather than truncate the count.
  if (rooms.length > 5000 || !rooms.length) return counts;
  const ids = rooms.map(room => room.id), from = day(checkIn), to = day(checkOut);
  const [maintenance, assigned] = await Promise.all([
    db.hotelRoomMaintenanceBlock.findMany({ where: { organizationId, propertyId, roomId: { in: ids }, releasedAt: null, from: { lt: to }, to: { gt: from } }, distinct: ["roomId"], select: { roomId: true } }),
    db.hotelReservationRoom.findMany({ where: { organizationId, roomId: { in: ids }, date: { gte: from, lt: to }, reservation: { organizationId, propertyId, status: { in: ["HELD", "PENDING_PAYMENT", "CONFIRMED", "CHECKED_IN"] } } }, distinct: ["roomId"], select: { roomId: true } }),
  ]);
  const blocked = new Set([...maintenance, ...assigned].map(row => row.roomId));
  for (const room of rooms) if (!blocked.has(room.id)) counts.set(room.roomTypeId, (counts.get(room.roomTypeId) ?? 0) + 1);
  return counts;
}

/** Must run while the scoped room-type row is locked. */
export async function ensureAutomaticInventory(db: Prisma.TransactionClient, organizationId: string, propertyId: string, roomTypeId: string, nights: readonly string[], configuredRooms: number) {
  if (!configuredRooms || !nights.length) return;
  await db.hotelInventory.createMany({ data: nights.map(date => ({ organizationId, propertyId, roomTypeId, date: day(date), allotment: configuredRooms, automatic: true })), skipDuplicates: true });
  const rows = await db.hotelInventory.findMany({ where: { organizationId, propertyId, roomTypeId, automatic: true, date: { in: nights.map(day) } }, select: { id: true, booked: true, held: true, outOfService: true } });
  for (const row of rows) await db.hotelInventory.update({ where: { id: row.id }, data: { allotment: Math.max(configuredRooms, row.booked + row.held + row.outOfService) } });
}
