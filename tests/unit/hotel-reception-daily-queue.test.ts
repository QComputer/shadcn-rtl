import assert from "node:assert/strict";
import test from "node:test";
import type { PrismaClient } from "@prisma/client";
import { ApiError } from "@/lib/api-guards";
import { HotelReceptionDailyQueueService } from "@/lib/hotel/management/hotel-reception-daily-queue.service";

const organizationId = "org-hotel-a";
const propertyId = "property-a";
const manager = { userId: "manager-a", role: "MANAGER", organizationId } as const;
const businessDate = new Date("2026-12-01T00:00:00.000Z");

function reservation(overrides: Record<string, unknown> = {}) {
  return {
    id: "reservation-a",
    reference: "HTL-1001",
    status: "CONFIRMED",
    checkIn: businessDate,
    checkOut: new Date("2026-12-03T00:00:00.000Z"),
    checkedInAt: null,
    checkedOutAt: null,
    createdAt: new Date("2026-11-30T12:00:00.000Z"),
    roomType: { id: "type-a", name: "Standard" },
    guests: [{ fullName: "Guest A" }],
    nights: [{ date: businessDate, roomId: "room-a" }],
    ...overrides,
  };
}

function fakeDb(input: { reservations?: unknown[]; rooms?: Array<{ id: string; code: string }> } = {}) {
  const calls: Array<{ model: string; args: Record<string, unknown> }> = [];
  const record = (model: string, args: Record<string, unknown>) => calls.push({ model, args });
  const db = {
    user: { findFirst: async (args: Record<string, unknown>) => { record("user", args); return { id: manager.userId }; } },
    hotelProperty: { findFirst: async (args: Record<string, unknown>) => {
      record("hotelProperty", args);
      return {
        id: propertyId, organizationId, organizationSlug: "hotel-a", slug: "property-a", name: "Property A",
        timezone: "Asia/Tehran", currency: "TOMAN", checkInTime: "14:00", checkOutTime: "12:00", minStayNights: 1,
        maxStayNights: 30, isActive: true, deletedAt: null, createdAt: new Date(), updatedAt: new Date(), description: null,
        localizedContent: null, addressLine1: null, city: null, latitude: null, longitude: null,
      };
    } },
    organizationMember: { findFirst: async (args: Record<string, unknown>) => { record("organizationMember", args); return { role: "MANAGER" }; } },
    hotelReservation: { findMany: async (args: Record<string, unknown>) => { record("hotelReservation", args); return input.reservations ?? []; } },
    hotelRoom: { findMany: async (args: Record<string, unknown>) => { record("hotelRoom", args); return input.rooms ?? []; } },
  };
  return { db: db as unknown as PrismaClient, calls };
}

test("daily queue uses the authorized property calendar and returns only scoped reception fields", async () => {
  const { db, calls } = fakeDb({ reservations: [reservation()], rooms: [{ id: "room-a", code: "101" }] });
  const result = await new HotelReceptionDailyQueueService(db).get({
    actor: manager,
    organizationId,
    propertyId,
    queue: "ARRIVALS",
    now: new Date("2026-11-30T21:00:00.000Z"),
  });

  assert.equal(result.businessDate, "2026-12-01");
  assert.equal(result.timezone, "Asia/Tehran");
  assert.equal(result.queue, "ARRIVALS");
  assert.deepEqual(result.items[0], {
    id: "reservation-a",
    reference: "HTL-1001",
    status: "CONFIRMED",
    checkIn: "2026-12-01",
    checkOut: "2026-12-03",
    checkedInAt: null,
    checkedOutAt: null,
    primaryGuest: { fullName: "Guest A" },
    roomType: { id: "type-a", name: "Standard" },
    assigned: true,
    currentRoom: { id: "room-a", code: "101" },
  });

  const reservationQuery = calls.find((call) => call.model === "hotelReservation")!;
  assert.deepEqual(reservationQuery.args.where, {
    organizationId,
    propertyId,
    status: "CONFIRMED",
    checkIn: businessDate,
  });
  assert.deepEqual(reservationQuery.args.orderBy, [{ createdAt: "desc" }, { id: "desc" }]);
  assert.equal(reservationQuery.args.take, 26);
  const select = reservationQuery.args.select as Record<string, unknown>;
  assert.equal("totalAmount" in select, false);
  assert.equal("paymentMethod" in select, false);
  assert.equal("ratePlan" in select, false);
  const roomQuery = calls.find((call) => call.model === "hotelRoom")!;
  assert.deepEqual(roomQuery.args.where, { organizationId, propertyId, id: { in: ["room-a"] } });
});

test("departure and in-house queues mirror the dashboard's property-date boundaries", async () => {
  const { db: departureDb, calls: departureCalls } = fakeDb();
  await new HotelReceptionDailyQueueService(departureDb).get({
    actor: manager, organizationId, propertyId, queue: "DEPARTURES", now: new Date("2026-12-01T08:00:00.000Z"),
  });
  assert.deepEqual(departureCalls.find((call) => call.model === "hotelReservation")?.args.where, {
    organizationId, propertyId, status: "CHECKED_IN", checkOut: businessDate,
  });

  const { db: inHouseDb, calls: inHouseCalls } = fakeDb();
  await new HotelReceptionDailyQueueService(inHouseDb).get({
    actor: manager, organizationId, propertyId, queue: "IN_HOUSE", now: new Date("2026-12-01T08:00:00.000Z"),
  });
  assert.deepEqual(inHouseCalls.find((call) => call.model === "hotelReservation")?.args.where, {
    organizationId, propertyId, status: "CHECKED_IN", checkIn: { lte: businessDate }, checkOut: { gt: businessDate },
  });
});

test("queue cursor is bounded to property, date, and queue and paginates by creation time plus id", async () => {
  const first = reservation({ id: "reservation-b", createdAt: new Date("2026-11-30T13:00:00.000Z") });
  const second = reservation({ id: "reservation-a", createdAt: new Date("2026-11-30T12:00:00.000Z") });
  const { db } = fakeDb({ reservations: [first, second] });
  const service = new HotelReceptionDailyQueueService(db);
  const page = await service.get({ actor: manager, organizationId, propertyId, queue: "ARRIVALS", limit: 1, now: new Date("2026-12-01T08:00:00.000Z") });

  assert.equal(page.items.length, 1);
  assert.ok(page.nextCursor);
  const cursor = JSON.parse(Buffer.from(page.nextCursor!, "base64url").toString("utf8"));
  assert.deepEqual(cursor, {
    version: 1, organizationId, propertyId, businessDate: "2026-12-01", queue: "ARRIVALS",
    createdAt: "2026-11-30T13:00:00.000Z", id: "reservation-b",
  });

  const { db: nextDb, calls: nextCalls } = fakeDb({ reservations: [second] });
  const next = await new HotelReceptionDailyQueueService(nextDb).get({ actor: manager, organizationId, propertyId, queue: "ARRIVALS", cursor: page.nextCursor, limit: 1, now: new Date("2026-12-01T08:00:00.000Z") });
  assert.equal(next.items[0]?.id, second.id);
  assert.equal(next.nextCursor, null);
  const pagedWhere = nextCalls.find((call) => call.model === "hotelReservation")?.args.where as Record<string, unknown>;
  assert.deepEqual(pagedWhere.OR, [
    { createdAt: { lt: new Date("2026-11-30T13:00:00.000Z") } },
    { createdAt: new Date("2026-11-30T13:00:00.000Z"), id: { lt: "reservation-b" } },
  ]);

  await assert.rejects(() => service.get({ actor: manager, organizationId, propertyId: "other-property", queue: "ARRIVALS", cursor: page.nextCursor, now: new Date("2026-12-01T08:00:00.000Z") }), (error: unknown) => error instanceof ApiError && error.status === 400);
  await assert.rejects(() => service.get({ actor: manager, organizationId, propertyId, queue: "ARRIVALS", limit: 51 }), (error: unknown) => error instanceof ApiError && error.status === 400);
});

test("daily queue rejects customer access before querying reservation data", async () => {
  const { db, calls } = fakeDb();
  await assert.rejects(() => new HotelReceptionDailyQueueService(db).get({
    actor: { userId: "guest-a", role: "CUSTOMER", organizationId, customerContextVerified: true },
    organizationId, propertyId, queue: "ARRIVALS",
  }), (error: unknown) => error instanceof ApiError && error.status === 403);
  assert.equal(calls.some((call) => call.model === "hotelReservation"), false);
});
