import assert from "node:assert/strict";
import { before, mock, test } from "node:test";
import { z } from "zod";

process.env.AUTH_SECRET = "test-secret-at-least-32-chars-long-for-hmac-sha256";

let rateResult: { allowed: boolean; storeUnavailable: boolean; retryAfterSeconds: number } = { allowed: true, storeUnavailable: false, retryAfterSeconds: 0 };
let requestRow: unknown = null;

const prisma = {
  hotelGuestBookingRequest: {
    findFirst: async () => requestRow,
  },
  auditLog: {
    findMany: async () => [],
  },
  hotelWebsitePublication: {
    findFirst: async () => null,
  },
};

mock.module("@/lib/db-runtime", { namedExports: { prisma } });
mock.module("@/lib/hotel/tracking-display-code", { namedExports: {
  normalizeTrackingDisplayCode: (value: string) => {
    const c = value.trim().replace(/[۰-۹٠-٩]/g, d => String(d.charCodeAt(0) - (d >= "۰" ? 0x6f0 : 0x660)));
    return /^[0-9]{6}$/.test(c) ? c : null;
  },
  assertTrackingDisplayCode: (stored: string | null, input?: string) => {
    if (input === undefined) return true;
    if (!stored) return false;
    const c = input.trim().replace(/[۰-۹٠-٩]/g, d => String(d.charCodeAt(0) - (d >= "۰" ? 0x6f0 : 0x660)));
    if (!/^[0-9]{6}$/.test(c)) return false;
    return Buffer.from(c).equals(Buffer.from(stored));
  },
  trackingDisplayCodeInput: z.string().trim().refine(value => /^([0-9]{6})$/.test(value.trim().replace(/[۰-۹٠-٩]/g, d => String(d.charCodeAt(0) - (d >= "۰" ? 0x6f0 : 0x660)))), "Invalid tracking code"),
  createTrackingDisplayCode: () => "123456",
} });
mock.module("@/lib/hotel/guest-request-rate-limit.server", { namedExports: {
  checkHotelMultiRoomTrackRateLimit: async () => rateResult,
} });
mock.module("@/lib/hotel/services/hotel-publication.service", { namedExports: {
  resolveHotelTenantForHost: async () => ({ organizationId: "org-1" }),
} });
mock.module("@/lib/api-guards", { namedExports: { ApiError: class ApiError extends Error { constructor(public status: number, message: string) { super(message); } } } });

let readMultiRoomProjection: typeof import("../../lib/hotel/multi-room-request.server").readMultiRoomProjection;

before(async () => {
  ({ readMultiRoomProjection } = await import("../../lib/hotel/multi-room-request.server"));
});

const makeRequest = (trackingCode: string) => ({
  id: "req-1",
  trackingCode,
  organizationId: "org-1",
  status: "RECEIVED",
  createdAt: new Date("2026-01-01T00:00:00Z"),
  checkIn: new Date("2026-01-10T00:00:00Z"),
  checkOut: new Date("2026-01-12T00:00:00Z"),
  decisionAt: null,
  managerMessage: null,
  guestNote: null,
  propertyId: "prop-1",
  property: { name: "Test Hotel", addressLine1: "1 Test St", checkInTime: "14:00", checkOutTime: "12:00" },
  lines: [{
    id: "line-1",
    roomTypeId: "rt-1",
    ratePlanId: "rp-1",
    adults: 1,
    childAges: [],
    guestNames: ["Guest"],
    totalAmount: BigInt(100000),
    currency: "IRR",
    roomSnapshot: {},
    policySnapshot: {},
    reservation: null,
    reservationReference: null,
    reservationStatus: null,
    paidAmount: BigInt(0),
    refundedAmount: BigInt(0),
  }],
});

test("multi-room tracking without trackingCode is rejected", async () => {
  requestRow = null;
  await assert.rejects(
    () => readMultiRoomProjection({ reference: "r".repeat(43), trackingToken: "t".repeat(43) }, "hotel.example"),
    /trackingCode|Invalid tracking code|Request not found/,
  );
});

test("multi-room tracking with trackingToken but no trackingCode cannot authorize access", async () => {
  requestRow = null;
  await assert.rejects(
    () => readMultiRoomProjection({ reference: "r".repeat(43), trackingToken: "t".repeat(43) }, "hotel.example"),
    /trackingCode|Invalid tracking code|Request not found/,
  );
});

test("multi-room tracking with valid trackingCode and no trackingToken succeeds", async () => {
  requestRow = makeRequest("123456");
  const result = await readMultiRoomProjection({ reference: "r".repeat(43), trackingCode: "123456" }, "hotel.example");
  assert.ok(result.lines);
  assert.equal(result.status, "RECEIVED");
});

test("multi-room tracking with invalid trackingToken is rejected even with valid trackingCode", async () => {
  requestRow = makeRequest("123456");
  await assert.rejects(
    () => readMultiRoomProjection({ reference: "r".repeat(43), trackingToken: "z".repeat(43), trackingCode: "123456" }, "hotel.example"),
    /Request not found/,
  );
});

test("multi-room tracking with wrong trackingCode is rejected", async () => {
  requestRow = makeRequest("123456");
  await assert.rejects(
    () => readMultiRoomProjection({ reference: "r".repeat(43), trackingCode: "654321" }, "hotel.example"),
    /Request not found/,
  );
});

test("multi-room tracking with leading-zero trackingCode works", async () => {
  requestRow = makeRequest("012345");
  const result = await readMultiRoomProjection({ reference: "r".repeat(43), trackingCode: "012345" }, "hotel.example");
  assert.ok(result.lines);
  assert.equal(result.status, "RECEIVED");
});

test("multi-room tracking with non-6-digit trackingCode is rejected", async () => {
  await assert.rejects(
    () => readMultiRoomProjection({ reference: "r".repeat(43), trackingCode: "12345" }, "hotel.example"),
    /Invalid tracking code/,
  );
  await assert.rejects(
    () => readMultiRoomProjection({ reference: "r".repeat(43), trackingCode: "1234567" }, "hotel.example"),
    /Invalid tracking code/,
  );
  await assert.rejects(
    () => readMultiRoomProjection({ reference: "r".repeat(43), trackingCode: "ABC123" }, "hotel.example"),
    /Invalid tracking code/,
  );
});

test("multi-room tracking rate limiting denies after per-reference budget exhausted", async () => {
  rateResult = { allowed: false, storeUnavailable: false, retryAfterSeconds: 30 };
  requestRow = makeRequest("123456");
  await assert.rejects(
    () => readMultiRoomProjection({ reference: "r".repeat(43), trackingCode: "123456" }, "hotel.example"),
    /Please try again later/,
  );
  rateResult = { allowed: true, storeUnavailable: false, retryAfterSeconds: 0 };
});

test("multi-room tracking with Persian digit trackingCode normalizes and succeeds", async () => {
  requestRow = makeRequest("123456");
  const result = await readMultiRoomProjection({ reference: "r".repeat(43), trackingCode: "۱۲۳۴۵۶" }, "hotel.example");
  assert.ok(result.lines);
  assert.equal(result.status, "RECEIVED");
});

test("multi-room tracking with non-numeric trackingCode is rejected", async () => {
  requestRow = makeRequest("123456");
  await assert.rejects(
    () => readMultiRoomProjection({ reference: "r".repeat(43), trackingCode: "ABCDEF" }, "hotel.example"),
    /Invalid tracking code/,
  );
});
