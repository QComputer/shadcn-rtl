import assert from "node:assert/strict";
import { test } from "node:test";
import type { PrismaClient } from "@prisma/client";
import { HotelTestResetService, isPrelaunchResetAllowed } from "@/lib/hotel/services/hotel-test-reset.service";

const actor = { userId: "admin", role: "ADMIN", organizationId: "org" };
const scope = JSON.stringify({ organizationId: "org", propertyId: "property" });
const enabled = { HOTEL_PRELAUNCH_TEST_RESET_ENABLED: "1", HOTEL_PRELAUNCH_TEST_RESET_SCOPE: scope };
const key = "12345678-1234-4234-8234-123456789abc";

test("prelaunch reset requires exact explicit server scope", () => {
  assert.equal(isPrelaunchResetAllowed("org", "property", {}), false);
  assert.equal(isPrelaunchResetAllowed("org", "property", { ...enabled, HOTEL_PRELAUNCH_TEST_RESET_ENABLED: "true" }), false);
  assert.equal(isPrelaunchResetAllowed("org", "property", { ...enabled, HOTEL_PRELAUNCH_TEST_RESET_SCOPE: "*" }), false);
  assert.equal(isPrelaunchResetAllowed("org", "property", enabled), true);
  assert.equal(isPrelaunchResetAllowed("other", "property", enabled), false);
  assert.equal(isPrelaunchResetAllowed("org", "other", enabled), false);
});

function fixture(protectedStatus = "CONFIRMED") {
  const writes: string[] = [];
  const tx = {
    user: { findFirst: async () => ({ id: "admin", role: "ADMIN", isTeamMember: true }) },
    organizationMember: { findFirst: async () => ({ id: "member" }) },
    hotelProperty: { findFirst: async () => ({ id: "property", organizationId: "org" }) },
    hotelReservation: { findMany: async () => [{ id: "reservation", version: 1, status: protectedStatus, holdId: null, checkIn: new Date("2099-01-01"), checkOut: new Date("2099-01-02"), paidAmount: BigInt(0), refundedAmount: BigInt(0), paymentMethod: null, guestCustomerId: null, _count: { allocations: 0, offlinePayments: 0, guestProfileLinks: 0 }, customerOwnership: null, guestClaimProof: null, guestRecoveryCredential: null }], deleteMany: async () => { writes.push("reservations"); } },
    hotelBookingHold: { findMany: async () => [], deleteMany: async () => { writes.push("holds"); } },
    hotelGuestBookingRequest: { findMany: async () => [], deleteMany: async () => { writes.push("requests"); } },
    hotelStayRequest: { findMany: async () => [], deleteMany: async () => { writes.push("stays"); } },
    hotelStayQuote: { findMany: async () => [], deleteMany: async () => { writes.push("quotes"); } },
    hotelReceptionWaitlist: { count: async () => 0 },
    hotelInventoryIdempotency: { count: async () => 0, findUnique: async () => null, deleteMany: async () => { writes.push("receipts"); }, create: async () => { writes.push("receipt"); } },
    paymentRequest: { count: async () => 0 },
    hotelBookingHoldIdempotency: { deleteMany: async () => { writes.push("hold-receipts"); } },
    auditLog: { create: async () => { writes.push("audit"); } },
  };
  const db = { $transaction: async (callback: (transaction: typeof tx) => unknown) => callback(tx) } as unknown as PrismaClient;
  return { service: new HotelTestResetService(db), writes };
}

test("reset rejects non-admin and protected data before any writes", async () => {
  const previous = { enabled: process.env.HOTEL_PRELAUNCH_TEST_RESET_ENABLED, scope: process.env.HOTEL_PRELAUNCH_TEST_RESET_SCOPE };
  Object.assign(process.env, enabled);
  try {
    const { service, writes } = fixture("CHECKED_OUT");
    await assert.rejects(service.preview({ ...actor, role: "MANAGER" }, "org", "property"));
    const preview = await service.preview(actor, "org", "property");
    assert.equal(preview.blockers.protectedReservations, 1);
    await assert.rejects(service.reset(actor, "org", "property", key, preview.review));
    assert.deepEqual(writes, []);
    const safe = fixture("CANCELLED");
    const safePreview = await safe.service.preview(actor, "org", "property");
    assert.equal(safePreview.blockers.protectedReservations, 0);
    await assert.rejects(safe.service.reset(actor, "org", "property", key, "0".repeat(64)));
    assert.deepEqual(safe.writes, []);
    const result = await safe.service.reset(actor, "org", "property", key, safePreview.review);
    assert.equal((result as { reservations: number }).reservations, 1);
    assert.deepEqual(safe.writes.slice(-2), ["audit", "receipt"]);
  } finally {
    if (previous.enabled === undefined) delete process.env.HOTEL_PRELAUNCH_TEST_RESET_ENABLED; else process.env.HOTEL_PRELAUNCH_TEST_RESET_ENABLED = previous.enabled;
    if (previous.scope === undefined) delete process.env.HOTEL_PRELAUNCH_TEST_RESET_SCOPE; else process.env.HOTEL_PRELAUNCH_TEST_RESET_SCOPE = previous.scope;
  }
});
