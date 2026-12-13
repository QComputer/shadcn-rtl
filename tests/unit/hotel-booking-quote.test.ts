import assert from "node:assert/strict";
import { test } from "node:test";
import type { Prisma } from "@prisma/client";
import { priceHotelStay } from "../../lib/hotel/services/booking-quote";

test("booking quote preserves an exact whole-rial nightly rate and total", async () => {
  const property = {
    id: "property",
    organizationId: "organization",
    currency: "IRR",
    timezone: "Asia/Tehran",
    minStayNights: 1,
    maxStayNights: 31,
  };
  const checkIn = "2026-12-20";
  const transaction = {
    $queryRaw: async () => [],
    hotelRoomType: {
      findFirst: async () => ({
        id: "room-type", maxAdults: 2, maxChildren: 0, maxOccupancy: 2,
        beds: [{ kind: "single", count: 2 }], totalAllotment: 1,
      }),
    },
    hotelRatePlan: {
      findFirst: async () => ({
        id: "rate-plan", currency: "IRR", baseNightlyRate: BigInt(9_000_001),
        isActive: true, minNights: 1, nightlyRates: [],
        cancellationPolicy: {
          id: "policy", key: "standard", name: "Standard", isActive: true,
          organizationId: property.organizationId, propertyId: property.id,
          freeCancellationCutoffHours: 24, fullCancellationRetention: 10_000,
          cancellationTiers: null, version: 1,
        },
      }),
    },
    hotelInventory: {
      findMany: async () => [{
        date: new Date(checkIn + "T00:00:00Z"),
        allotment: 1, booked: 0, held: 0, outOfService: 0,
      }],
    },
    hotelRoom: { findMany: async () => [] },
  } as unknown as Prisma.TransactionClient;

  const { quote } = await priceHotelStay(transaction, property, "guest", {
    action: "quote", roomTypeId: "room-type", ratePlanId: "rate-plan",
    checkIn, checkOut: "2026-12-21", adults: 2, childAges: [],
  }, new Date("2026-12-17T00:00:00Z"));

  assert.ok(quote);
  assert.equal(quote.currency, "IRR");
  assert.equal(quote.totalAmount, "9000001");
  assert.deepEqual(quote.nightlyRates, [9_000_001]);
});
