import assert from "node:assert/strict";
import { test } from "node:test";
import { legacyGuestRequestReservationKey, publicTrackingStatusInput, readPublicTrackingStatus } from "@/lib/hotel/public-tracking-status.server";
import { checkHotelPublicCodeRateLimit } from "@/lib/hotel/guest-request-rate-limit.server";

test("public status accepts mixed digits and rejects extra credentials", () => {
  const parsed = publicTrackingStatusInput.parse({ property: "damoon-hotel", trackingCode: "۰١2۳٤5" });
  assert.equal(parsed.trackingCode, "012345");
  assert.equal(publicTrackingStatusInput.safeParse({ ...parsed, reference: "secret" }).success, false);
  assert.equal(publicTrackingStatusInput.safeParse({ ...parsed, trackingCode: "ABC123" }).success, false);
});

test("both coordination and priced requests return only coarse status in the scoped lookup", async () => {
  const input = publicTrackingStatusInput.parse({ property: "damoon-hotel", trackingCode: "012345" });
  for (const lines of [[], [{ id: "private-line" }]]) {
    const db = { hotelGuestBookingRequest: { findFirst: async (query: unknown) => {
      assert.deepEqual(query, {
        where: { organizationId: "org", trackingCode: "012345", property: { slug: "damoon-hotel", isActive: true, deletedAt: null } },
        select: { id: true, propertyId: true, status: true, lines: { select: { reservation: { select: { status: true } } } } },
      });
      return { id: "request", propertyId: "property", status: "IN_REVIEW", guestName: "private", lines, managerMessage: "private" };
    } } };
    assert.deepEqual(await readPublicTrackingStatus("org", input, db as never), { status: "IN_REVIEW" });
  }
  for (const row of [null, { status: "UNKNOWN" }]) {
    const db = { hotelGuestBookingRequest: { findFirst: async () => row } };
    await assert.rejects(() => readPublicTrackingStatus("org", input, db as never));
  }
});

test("closed requests show confirmation only while every allocation remains active", async () => {
  const input = publicTrackingStatusInput.parse({ property: "damoon-hotel", trackingCode: "012345" });
  const read = async (lines: unknown[], legacyStatus?: string) => {
    const db = {
      hotelGuestBookingRequest: { findFirst: async () => ({ id: "request", propertyId: "property", status: "CLOSED", lines }) },
      hotelReservation: { findFirst: async (query: unknown) => {
        assert.deepEqual(query, {
          where: { organizationId: "org", propertyId: "property", idempotencyKey: legacyGuestRequestReservationKey("org", "property", "request") },
          select: { status: true },
        });
        return legacyStatus ? { status: legacyStatus } : null;
      } },
    };
    return readPublicTrackingStatus("org", input, db as never);
  };
  assert.deepEqual(await read([{ reservation: { status: "CONFIRMED" } }, { reservation: { status: "CHECKED_IN" } }]), { status: "CONFIRMED" });
  assert.deepEqual(await read([{ reservation: { status: "CONFIRMED" } }, { reservation: { status: "CANCELLED" } }]), { status: "CLOSED" });
  assert.deepEqual(await read([{ reservation: null }]), { status: "CLOSED" });
  assert.deepEqual(await read([], "CONFIRMED"), { status: "CONFIRMED" });
  assert.deepEqual(await read([], "CANCELLED"), { status: "CLOSED" });
  assert.deepEqual(await read([]), { status: "CLOSED" });
});

test("public code limits use shared and bounded IP buckets and fail closed", async () => {
  const queries: Array<{ values: unknown[] }> = [];
  const db = { $queryRaw: async (query: { values: unknown[] }) => {
    queries.push(query);
    return [{ count: 1, windowStartedAt: new Date(0), dbNow: new Date(0) }];
  } };
  const headers = new Headers({ "x-forwarded-for": "192.0.2.1" });
  assert.equal((await checkHotelPublicCodeRateLimit({ organizationId: "org", headers, db })).allowed, true);
  assert.equal(queries[0].values[1], "public-code-status");
  assert.match(String(queries[1].values[1]), /^public-code-status-ip-\d{1,4}$/);
  assert.ok(Number(String(queries[1].values[1]).split("-").at(-1)) < 1024);
  const blocked = { $queryRaw: async () => [{ count: 31, windowStartedAt: new Date(0), dbNow: new Date(0) }] };
  assert.equal((await checkHotelPublicCodeRateLimit({ organizationId: "org", headers, db: blocked })).allowed, false);
  let calls = 0;
  const ipBlocked = { $queryRaw: async () => [{ count: ++calls === 1 ? 1 : 6, windowStartedAt: new Date(0), dbNow: new Date(0) }] };
  assert.equal((await checkHotelPublicCodeRateLimit({ organizationId: "org", headers, db: ipBlocked })).allowed, false);
  assert.equal(calls, 2);
  const unavailable = { $queryRaw: async () => { throw Error("database unavailable"); } };
  assert.equal((await checkHotelPublicCodeRateLimit({ organizationId: "org", headers, db: unavailable })).storeUnavailable, true);
});
