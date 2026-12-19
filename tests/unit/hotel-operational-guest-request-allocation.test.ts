import assert from "node:assert/strict";
import test from "node:test";
import { Prisma, type PrismaClient } from "@prisma/client";
import { HotelOperationalReservationService } from "../../lib/hotel/services/hotel-operational-reservation.service";

const actor = { userId: "manager-1", role: "MANAGER" as const, organizationId: "org-a" };
const property = {
  id: "property-a", organizationId: "org-a", timezone: "UTC", minStayNights: 1,
  maxStayNights: 31, checkInTime: "14:00", checkOutTime: "12:00",
};
const requestRow = {
  id: "request-a", organizationId: "org-a", propertyId: "property-a", status: "IN_REVIEW",
  version: 4, checkIn: new Date("2027-01-10T00:00:00.000Z"), checkOut: new Date("2027-01-12T00:00:00.000Z"),
  adults: 1, children: 0, childAges: [], guestName: "Guest", guestPhone: "+15555550123", roomTypeSlug: null, ratePlanCode: null,
};
const allocationInput = {
  roomId: "room-a", ratePlanId: "rate-a", expectedVersion: 4, expectedTotal: "200000",
  guests: [{ fullName: "Guest", isPrimary: true }],
};
const reservationResult = { reservationId: "reservation-a", reference: "HD-ALLOCATED", status: "CONFIRMED" };

function fixture(options: { request?: typeof requestRow | null; room?: { roomTypeId: string } | null } = {}) {
  let receipt: { resultJson: unknown } | null = null;
  let requestState: typeof requestRow | null = options.request === undefined ? { ...requestRow } : options.request;
  let createCalls = 0;
  const manualReservationCommands: Array<{ guests: Array<{ phone?: string }> }> = [];
  const requestQueries: Array<{ where: Record<string, unknown> }> = [];
  const roomQueries: Array<{ where: Record<string, unknown> }> = [];
  let transactionTail = Promise.resolve();

  const tx = {
    $queryRaw: async () => [],
    hotelGuestBookingRequestLine: { count: async () => 0 },
    hotelGuestBookingRequest: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        requestQueries.push({ where });
        if (!requestState || where.id !== requestState.id || where.organizationId !== requestState.organizationId || where.propertyId !== requestState.propertyId) return null;
        return requestState;
      },
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: { version: { increment: number }; status: string } }) => {
        if (!requestState || where.id !== requestState.id || where.organizationId !== requestState.organizationId || where.propertyId !== requestState.propertyId || where.version !== requestState.version) return { count: 0 };
        requestState = { ...requestState, status: data.status, version: requestState.version + data.version.increment };
        return { count: 1 };
      },
    },
    hotelInventoryIdempotency: {
      findUnique: async () => receipt,
    },
    hotelRoom: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        roomQueries.push({ where });
        return options.room === undefined ? { roomTypeId: "room-type-a" } : options.room;
      },
    },
    auditLog: { create: async () => ({}) },
  };

  const db = {
    $transaction: async (callback: (transaction: typeof tx) => unknown) => {
      const previous = transactionTail;
      let release!: () => void;
      transactionTail = new Promise<void>(resolve => { release = resolve; });
      await previous;
      try { return await callback(tx); } finally { release(); }
    },
    hotelGuestBookingRequest: tx.hotelGuestBookingRequest,
    hotelInventoryIdempotency: tx.hotelInventoryIdempotency,
  } as unknown as PrismaClient;

  const service = new HotelOperationalReservationService(db, () => new Date("2026-12-12T12:00:00.000Z"));
  const internal = service as unknown as {
    authorizeManual: (...args: unknown[]) => Promise<typeof property>;
    createManualInTransaction: (...args: unknown[]) => Promise<typeof reservationResult>;
  };
  internal.authorizeManual = async () => property;
  internal.createManualInTransaction = async (...args: unknown[]) => {
    manualReservationCommands.push(args[5] as { guests: Array<{ phone?: string }> });
    createCalls++;
    receipt = { resultJson: reservationResult };
    return reservationResult;
  };

  return { service, requestQueries, roomQueries, manualReservationCommands, get createCalls() { return createCalls; }, get requestState() { return requestState; } };
}

test("allocation lookup scopes request reads to both organization and property", async () => {
  const f = fixture({ request: null });
  await assert.rejects(() => f.service.listGuestRequestAllocation(actor, "org-a", "property-b", "request-a"), (error: unknown) => {
    assert.equal((error as { status?: number }).status, 404);
    return true;
  });
  assert.deepEqual(f.requestQueries, [{ where: { id: "request-a", organizationId: "org-a", propertyId: "property-b" } }]);
});

test("allocation refuses a request outside the caller tenant/property before touching a room", async () => {
  const f = fixture({ request: null });
  await assert.rejects(() => f.service.allocateGuestRequest(actor, "org-a", "property-b", "request-a", allocationInput), (error: unknown) => {
    assert.equal((error as { status?: number }).status, 404);
    return true;
  });
  assert.deepEqual(f.requestQueries, [{ where: { id: "request-a", organizationId: "org-a", propertyId: "property-b" } }]);
  assert.deepEqual(f.roomQueries, []);
  assert.equal(f.createCalls, 0);
});

test("allocation rejects stale request versions without creating a reservation", async () => {
  const f = fixture();
  await assert.rejects(() => f.service.allocateGuestRequest(actor, "org-a", "property-a", "request-a", { ...allocationInput, expectedVersion: 3 }), /Request changed/);
  assert.equal(f.createCalls, 0);
});

test("allocation rejects rooms outside the requested property", async () => {
  const f = fixture({ room: null });
  await assert.rejects(() => f.service.allocateGuestRequest(actor, "org-a", "property-a", "request-a", allocationInput), /physical room is unavailable/i);
  assert.deepEqual(f.roomQueries, [{ where: { id: "room-a", organizationId: "org-a", propertyId: "property-a", isActive: true, deletedAt: null, isOutOfService: false } }]);
  assert.equal(f.createCalls, 0);
});

test("allocation accepts an international contact number without passing it to the Iranian-only identity hash", async () => {
  const internationalPhone = "+14155552671";
  const f = fixture({ request: { ...requestRow, guestPhone: internationalPhone } });

  await f.service.allocateGuestRequest(actor, "org-a", "property-a", "request-a", allocationInput);

  assert.equal(f.createCalls, 1);
  assert.equal(f.requestState?.guestPhone, internationalPhone);
  assert.equal(f.manualReservationCommands[0].guests[0].phone, undefined);
});

test("allocation transfers a valid Iranian contact number to the primary reservation guest", async () => {
  const iranianPhone = "+989121234567";
  const f = fixture({ request: { ...requestRow, guestPhone: iranianPhone } });

  await f.service.allocateGuestRequest(actor, "org-a", "property-a", "request-a", allocationInput);

  assert.equal(f.createCalls, 1);
  assert.equal(f.requestState?.guestPhone, iranianPhone);
  assert.equal(f.manualReservationCommands[0].guests[0].phone, iranianPhone);
});

test("raw-query SQLSTATE 40001 from a serializable allocation is returned as 409", async () => {
  const serializationFailure = new Prisma.PrismaClientKnownRequestError("Raw query failed", {
    code: "P2010", clientVersion: "test", meta: { code: "40001" },
  });
  const service = new HotelOperationalReservationService({
    $transaction: async () => { throw serializationFailure; },
  } as unknown as PrismaClient);
  (service as unknown as { authorizeManual: (...args: unknown[]) => Promise<typeof property> }).authorizeManual = async () => property;

  await assert.rejects(
    () => service.allocateGuestRequest(actor, "org-a", "property-a", "request-a", allocationInput),
    (error: unknown) => {
      assert.equal((error as { status?: number }).status, 409);
      return true;
    },
  );
});

test("concurrent allocations serialize and create at most one reservation for a guest request", async () => {
  const f = fixture();
  const results = await Promise.all([
    f.service.allocateGuestRequest(actor, "org-a", "property-a", "request-a", allocationInput),
    f.service.allocateGuestRequest(actor, "org-a", "property-a", "request-a", allocationInput),
  ]);
  assert.deepEqual(results, [reservationResult, reservationResult]);
  assert.equal(f.createCalls, 1);
  assert.equal(f.requestState?.status, "CLOSED");
  assert.equal(f.requestState?.version, 5);
});
