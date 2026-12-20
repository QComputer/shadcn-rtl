import assert from "node:assert/strict";
import { test } from "node:test";
import type { Prisma } from "@prisma/client";
import { physicalWindowCapacities } from "../../lib/hotel/services/automatic-inventory";
import { priceHotelStay } from "../../lib/hotel/services/booking-quote";

const scope = ["org", "property", ["double", "suite"], "2027-01-01", "2027-01-03"] as const;
function fixture(maintenance: string[], assigned: string[]) {
  const seen: unknown[] = [];
  const db = {
    hotelRoom: { findMany: async (args: unknown) => { seen.push(args); return [
      { id: "a", roomTypeId: "double" }, { id: "b", roomTypeId: "double" },
      { id: "c", roomTypeId: "double" }, { id: "d", roomTypeId: "double" }, { id: "e", roomTypeId: "suite" },
    ]; } },
    hotelRoomMaintenanceBlock: { findMany: async (args: unknown) => { seen.push(args); return maintenance.map(roomId => ({ roomId })); } },
    hotelReservationRoom: { findMany: async (args: unknown) => { seen.push(args); return assigned.map(roomId => ({ roomId })); } },
  } as unknown as Prisma.TransactionClient;
  return { db, seen };
}

test("rotating maintenance or assigned claims leave no continuous physical room", async () => {
  const { db, seen } = fixture(["a", "c"], ["b", "d", "e"]);
  const counts = await physicalWindowCapacities(db, ...scope);
  assert.equal(counts.get("double"), 0);
  assert.equal(counts.get("suite"), 0);
  const [rooms, blocks, claims] = seen as Array<{ where: Record<string, unknown> }>;
  assert.deepEqual(rooms.where, { organizationId: "org", propertyId: "property", roomTypeId: { in: ["double", "suite"] }, isActive: true, deletedAt: null, isOutOfService: false });
  assert.deepEqual(blocks.where.from, { lt: new Date("2027-01-03T00:00:00.000Z") });
  assert.deepEqual(blocks.where.to, { gt: new Date("2027-01-01T00:00:00.000Z") });
  assert.deepEqual(claims.where.date, { gte: new Date("2027-01-01T00:00:00.000Z"), lt: new Date("2027-01-03T00:00:00.000Z") });
  assert.deepEqual(claims.where.reservation, { organizationId: "org", propertyId: "property", status: { in: ["HELD", "PENDING_PAYMENT", "CONFIRMED", "CHECKED_IN"] } });
});

test("counts distinct clear rooms by type without subtracting duplicate blocks twice", async () => {
  const { db } = fixture(["a", "a"], ["a", "b"]);
  const counts = await physicalWindowCapacities(db, ...scope);
  assert.equal(counts.get("double"), 2);
  assert.equal(counts.get("suite"), 1);
});

test("multi-room pricing caps physical continuity by the tightest nightly inventory", async () => {
  let lastAllotment = 4;
  const date = (day: string) => new Date(`2027-01-0${day}T00:00:00.000Z`);
  const tx = {
    $queryRaw: async () => [],
    hotelRoomType: { findFirst: async () => ({ id: "double", maxAdults: 2, maxChildren: 0, maxOccupancy: 2, beds: [{ kind: "double", count: 1 }], totalAllotment: 4 }) },
    hotelRatePlan: { findFirst: async () => ({ id: "rate", currency: "IRR", baseNightlyRate: BigInt(100), isActive: true, minNights: 1, nightlyRates: [] }) },
    hotelInventory: { findMany: async () => [
      { date: date("1"), allotment: 4, booked: 0, held: 1, outOfService: 0 },
      { date: date("2"), allotment: lastAllotment, booked: 0, held: 1, outOfService: 0 },
    ] },
    hotelRoom: { findMany: async () => ["a", "b", "c", "d"].map(id => ({ id, roomTypeId: "double", isActive: true, deletedAt: null, isOutOfService: false })) },
    hotelRoomMaintenanceBlock: { findMany: async () => [] },
    hotelReservationRoom: { findMany: async () => [{ roomId: "a" }, { roomId: "b" }] },
  } as unknown as Prisma.TransactionClient;
  const property = { id: "property", organizationId: "org", currency: "IRR", timezone: "UTC", minStayNights: 1, maxStayNights: 31 };
  const query = { action: "search" as const, roomTypeId: "double", ratePlanId: "rate", checkIn: "2027-01-01", checkOut: "2027-01-03", adults: 2, childAges: [] };
  const search = () => priceHotelStay(tx, property, "guest", query, new Date("2026-12-20T00:00:00Z"), { requirePhysicalContinuity: true });
  assert.equal((await search()).remaining, 2);
  lastAllotment = 2;
  assert.equal((await search()).remaining, 1);
  lastAllotment = 1;
  assert.equal((await search()).remaining, 0);
});
