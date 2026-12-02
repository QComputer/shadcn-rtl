import assert from "node:assert/strict";
import test from "node:test";
import type { PrismaClient } from "@prisma/client";
import { ApiError } from "../../lib/api-guards";
import { assertCustomerHotelDashboardPrincipal, classifyOwnedHotelStay, CustomerHotelDashboardService } from "../../lib/hotel/services/customer-hotel-dashboard.service";

test("owned stay phase uses the property's business date and lifecycle status", () => {
  const dates = { checkIn: "2026-12-03", checkOut: "2026-12-06", businessDate: "2026-12-03" };
  assert.equal(classifyOwnedHotelStay({ ...dates, status: "CONFIRMED" }), "AWAITING_CHECK_IN");
  assert.equal(classifyOwnedHotelStay({ ...dates, businessDate: "2026-12-02", status: "CONFIRMED" }), "UPCOMING");
  assert.equal(classifyOwnedHotelStay({ ...dates, businessDate: "2026-12-05", status: "CONFIRMED" }), "AWAITING_CHECK_IN");
  assert.equal(classifyOwnedHotelStay({ ...dates, businessDate: "2026-12-06", status: "CONFIRMED" }), "AWAITING_CHECK_IN");
  assert.equal(classifyOwnedHotelStay({ ...dates, status: "CANCELLED" }), "CANCELLED");
  assert.equal(classifyOwnedHotelStay({ ...dates, status: "EXPIRED" }), "CANCELLED");
  assert.equal(classifyOwnedHotelStay({ ...dates, status: "REFUNDED" }), "CANCELLED");
  assert.equal(classifyOwnedHotelStay({ ...dates, status: "NO_SHOW" }), "NO_SHOW");
  assert.equal(classifyOwnedHotelStay({ ...dates, status: "CHECKED_OUT" }), "COMPLETED");
  assert.equal(classifyOwnedHotelStay({ ...dates, status: "PENDING_PAYMENT" }), "OTHER");
  assert.equal(classifyOwnedHotelStay({ ...dates, status: "CHECKED_IN" }), "CURRENT");
});

test("customer dashboard principal must match the tenant and cannot be a team member", () => {
  assert.doesNotThrow(() => assertCustomerHotelDashboardPrincipal({
    role: "CUSTOMER", isTeamMember: false, sessionOrganizationId: "org-a", contextOrganizationId: "org-a", tenantOrganizationId: "org-a",
  }));
  for (const principal of [
    { role: "MANAGER", sessionOrganizationId: "org-a", contextOrganizationId: "org-a", tenantOrganizationId: "org-a" },
    { role: "CUSTOMER", isTeamMember: true, sessionOrganizationId: "org-a", contextOrganizationId: "org-a", tenantOrganizationId: "org-a" },
    { role: "CUSTOMER", sessionOrganizationId: "org-a", contextOrganizationId: "org-b", tenantOrganizationId: "org-a" },
  ]) {
    assert.throws(() => assertCustomerHotelDashboardPrincipal(principal), (error) => error instanceof ApiError && error.status === 403);
  }
});

test("dashboard projection queries only permanent customer ownership and returns property-local classifications", async () => {
  const where: unknown[] = [];
  const propertyQueries: unknown[] = [];
  const db = {
    $queryRaw: async () => [{ ready: true }],
    hotelStayRequest: { findMany: async (args: { where: unknown }) => { where.push(args.where); return [{
      id: "request-a", status: "NEW", guestName: "Guest A", message: "Quiet room", snapshot: { checkIn: "2026-12-04", checkOut: "2026-12-06" },
      createdAt: new Date("2026-12-01T10:00:00Z"), updatedAt: new Date("2026-12-01T11:00:00Z"),
      property: { id: "property-a", slug: "damoon", name: "Damoon", timezone: "Asia/Tehran", operationalMode: "REQUEST_ONLY", isActive: true, deletedAt: null },
    }]; } },
    hotelReservationOwnership: { findMany: async (args: { where: unknown }) => { where.push(args.where); return [{
      reservationId: "reservation-a", claimedAt: new Date("2026-12-01T11:00:00Z"), propertyId: "property-a",
      reservation: {
        id: "reservation-a", reference: "R-1", status: "CONFIRMED", checkIn: new Date("2026-12-04T00:00:00Z"), checkOut: new Date("2026-12-06T00:00:00Z"),
        checkedInAt: null, checkedOutAt: null, property: { id: "property-a", slug: "damoon", name: "Damoon", timezone: "Asia/Tehran" }, roomType: { name: "Standard" },
      },
    }]; } },
    hotelProperty: { findMany: async (args: unknown) => { propertyQueries.push(args); return [{ id: "property-a", slug: "damoon", name: "Damoon", timezone: "Asia/Tehran" }]; } },
  } as unknown as PrismaClient;
  const service = new CustomerHotelDashboardService(db, () => new Date("2026-12-02T21:00:00Z"));
  const originalPortalFlag = process.env.HOTEL_GUEST_PORTAL_ENABLED;
  let result;
  let portalEnabledResult;
  try {
    process.env.HOTEL_GUEST_PORTAL_ENABLED = "0";
    result = await service.get("org-a", "customer-a");
    process.env.HOTEL_GUEST_PORTAL_ENABLED = "1";
    portalEnabledResult = await service.get("org-a", "customer-a");
  } finally {
    if (originalPortalFlag === undefined) delete process.env.HOTEL_GUEST_PORTAL_ENABLED;
    else process.env.HOTEL_GUEST_PORTAL_ENABLED = originalPortalFlag;
  }
  assert.deepEqual(where, [
    { organizationId: "org-a", userId: "customer-a" },
    { organizationId: "org-a", userId: "customer-a" },
    { organizationId: "org-a", userId: "customer-a" },
    { organizationId: "org-a", userId: "customer-a" },
  ]);
  assert.equal(result.organizationId, "org-a");
  assert.equal(result.requests[0].checkIn, "2026-12-04");
  assert.equal(result.requests[0].property.businessDate, "2026-12-03");
  assert.deepEqual(result.requests[0].permittedActions, ["VIEW"]);
  assert.deepEqual(portalEnabledResult.requests[0].permittedActions, ["VIEW", "CANCEL"]);
  assert.deepEqual(result.requestProperties, []);
  assert.deepEqual(portalEnabledResult.requestProperties, [{ id: "property-a", slug: "damoon", name: "Damoon", timezone: "Asia/Tehran" }]);
  assert.deepEqual(propertyQueries, [{
    where: { organizationId: "org-a", isActive: true, deletedAt: null, operationalMode: { not: "DISABLED" } },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: 51,
    select: { id: true, slug: true, name: true, timezone: true },
  }]);
  assert.equal(result.stays[0].phase, "UPCOMING");
  assert.equal(result.stays[0].property.businessDate, "2026-12-03");
  assert.deepEqual(result.stays[0].permittedActions, ["VIEW"], "future confirmed stays are not mislabeled as current or contact-required");
});
