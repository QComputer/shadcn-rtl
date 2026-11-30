import assert from "node:assert/strict";
import test from "node:test";
import type { PrismaClient } from "@prisma/client";
import { HotelDashboardMetricsService, summarizeHotelDashboardMetrics } from "@/lib/hotel/management/hotel-dashboard-metrics.service";

test("dashboard metrics keep reservation, guest and room units distinct and preserve real zeros", () => {
  const result = summarizeHotelDashboardMetrics({ businessDate: "2026-11-30", arrivals: 0, departures: 0, checkedInOccupants: [], activeRoomTypeCount: 2, inventoryRows: [{ outOfService: 0 }, { outOfService: 0 }] });
  assert.deepEqual(result.arrivals, { state: "AVAILABLE", value: 0, unit: "RESERVATIONS", asOf: "2026-11-30", source: "HOTEL_RESERVATION" });
  assert.deepEqual(result.departures, { state: "AVAILABLE", value: 0, unit: "RESERVATIONS", asOf: "2026-11-30", source: "HOTEL_RESERVATION" });
  assert.deepEqual(result.inHouse, { state: "AVAILABLE", value: 0, unit: "GUESTS", asOf: "2026-11-30", source: "HOTEL_RESERVATION" });
  assert.deepEqual(result.outOfService, { state: "AVAILABLE", value: 0, unit: "ROOMS", asOf: "2026-11-30", source: "HOTEL_INVENTORY" });
});

test("in-house guest metric sums stored occupants and fails closed for unknown counts", () => {
  const known = summarizeHotelDashboardMetrics({ businessDate: "2026-11-30", arrivals: 2, departures: 1, checkedInOccupants: [{ adults: 2, children: 1 }, { adults: 1, children: 0 }], activeRoomTypeCount: 1, inventoryRows: [{ outOfService: 1 }] });
  assert.equal(known.inHouse.state, "AVAILABLE");
  if (known.inHouse.state === "AVAILABLE") assert.equal(known.inHouse.value, 4);
  const unknown = summarizeHotelDashboardMetrics({ businessDate: "2026-11-30", arrivals: 2, departures: 1, checkedInOccupants: [{ adults: 2, children: null }], activeRoomTypeCount: 1, inventoryRows: [{ outOfService: 1 }] });
  assert.deepEqual(unknown.inHouse, { state: "UNAVAILABLE", reason: "NO_SOURCE", unit: "GUESTS" });
});

test("out-of-service room inventory is unavailable until every active room type has a daily inventory row", () => {
  assert.deepEqual(summarizeHotelDashboardMetrics({ businessDate: "2026-11-30", arrivals: 0, departures: 0, checkedInOccupants: [], activeRoomTypeCount: 2, inventoryRows: [{ outOfService: 1 }] }).outOfService, { state: "UNAVAILABLE", reason: "NOT_CONFIGURED", unit: "ROOMS" });
  assert.deepEqual(summarizeHotelDashboardMetrics({ businessDate: "2026-11-30", arrivals: 0, departures: 0, checkedInOccupants: [], activeRoomTypeCount: 0, inventoryRows: [] }).outOfService, { state: "UNAVAILABLE", reason: "NOT_CONFIGURED", unit: "ROOMS" });
});

test("dashboard service derives business date in the selected property zone and scopes every metric query", async () => {
  const calls: Array<{ model: string; args: Record<string, unknown> }> = [];
  const record = (model: string, args: Record<string, unknown>) => { calls.push({ model, args }); };
  const db = {
    user: { findFirst: async (args: Record<string, unknown>) => { record("user", args); return { id: "user-a" }; } },
    hotelProperty: { findFirst: async (args: Record<string, unknown>) => { record("hotelProperty", args); return { id: "property-a", organizationId: "org-a", organizationSlug: "hotel-a", slug: "property-a", name: "Property A", timezone: "Asia/Tehran", currency: "TOMAN", checkInTime: "14:00", checkOutTime: "12:00", minStayNights: 1, maxStayNights: 30, isActive: true, deletedAt: null, createdAt: new Date(), updatedAt: new Date(), description: null, localizedContent: null, addressLine1: null, city: null, latitude: null, longitude: null }; } },
    organizationMember: { findFirst: async (args: Record<string, unknown>) => { record("organizationMember", args); return { role: "MANAGER" }; } },
    organization: { findFirst: async (args: Record<string, unknown>) => { record("organization", args); return { id: "org-a", name: "Hotel A", slug: "hotel-a", vertical: "HOTEL", capabilities: [{ key: "HOTEL_BOOKING" }, { key: "HOTEL_WEBSITE" }] }; } },
    hotelRoomType: { findMany: async (args: Record<string, unknown>) => { record("hotelRoomType", args); return [{ id: "type-a" }, { id: "type-b" }]; } },
    hotelInventory: { findMany: async (args: Record<string, unknown>) => { record("hotelInventory", args); return [{ outOfService: 1 }, { outOfService: 0 }]; } },
    hotelReservation: {
      count: async (args: Record<string, unknown>) => { record("hotelReservation.count", args); return (args.where as { status: string }).status === "CONFIRMED" ? 3 : 1; },
      findMany: async (args: Record<string, unknown>) => { record("hotelReservation.findMany", args); return [{ adults: 2, children: 1 }]; },
    },
  } as unknown as PrismaClient;
  const result = await new HotelDashboardMetricsService(db).get({
    actor: { userId: "user-a", role: "MANAGER", organizationId: "org-a" },
    organizationId: "org-a",
    propertyId: "property-a",
    now: new Date("2026-11-30T21:00:00.000Z"),
  });

  assert.equal(result.businessDate, "2026-12-01");
  assert.equal(result.scope.organization.effectiveRole, "MANAGER");
  assert.deepEqual(result.scope.organization.activeCapabilities, ["HOTEL_BOOKING", "HOTEL_WEBSITE"]);
  assert.deepEqual(result.scope.property.environment, "OPERATIONS");
  assert.deepEqual(result.metrics.arrivals, { state: "AVAILABLE", value: 3, unit: "RESERVATIONS", asOf: "2026-12-01", source: "HOTEL_RESERVATION" });
  assert.deepEqual(result.metrics.departures, { state: "AVAILABLE", value: 1, unit: "RESERVATIONS", asOf: "2026-12-01", source: "HOTEL_RESERVATION" });
  assert.deepEqual(result.metrics.inHouse, { state: "AVAILABLE", value: 3, unit: "GUESTS", asOf: "2026-12-01", source: "HOTEL_RESERVATION" });
  assert.deepEqual(result.metrics.outOfService, { state: "AVAILABLE", value: 1, unit: "ROOMS", asOf: "2026-12-01", source: "HOTEL_INVENTORY" });
  for (const { model, args } of calls.filter(({ model }) => ["hotelRoomType", "hotelInventory", "hotelReservation.count", "hotelReservation.findMany"].includes(model))) {
    const where = args.where as { organizationId?: string; propertyId?: string };
    assert.equal(where.organizationId, "org-a", `${model} is organization-scoped`);
    assert.equal(where.propertyId, "property-a", `${model} is property-scoped`);
  }
  const inventoryQuery = calls.find(({ model }) => model === "hotelInventory")?.args as { where: { date: Date } } | undefined;
  assert.equal(inventoryQuery?.where.date.toISOString(), "2026-12-01T00:00:00.000Z");
});

test("dashboard service denies a tenant-selected organization outside its session scope", async () => {
  const db = {
    user: { findFirst: async () => ({ id: "user-a" }) },
    hotelProperty: { findFirst: async () => ({ id: "property-b", organizationId: "org-b" }) },
  } as unknown as PrismaClient;
  await assert.rejects(() => new HotelDashboardMetricsService(db).get({
    actor: { userId: "user-a", role: "MANAGER", organizationId: "org-a" },
    organizationId: "org-b",
    propertyId: "property-b",
    now: new Date("2026-11-30T12:00:00.000Z"),
  }), { status: 403 });
});
