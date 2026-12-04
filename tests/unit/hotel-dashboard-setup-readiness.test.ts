import assert from "node:assert/strict";
import test from "node:test";
import type { PrismaClient } from "@prisma/client";
import { HotelDashboardSetupReadinessService } from "@/lib/hotel/management/hotel-dashboard-setup-readiness.service";

function makeDb(overrides: Record<string, unknown> = {}) {
  const calls: Array<{ model: string; args: Record<string, unknown> }> = [];
  const record = (model: string, args: Record<string, unknown>) => { calls.push({ model, args }); };
  const property = {
    id: "property-a", organizationId: "org-a", organizationSlug: "damoon", slug: "damoon-demo", name: "Demo Property",
    timezone: "Asia/Tehran", currency: "TOMAN", checkInTime: "14:00", checkOutTime: "12:00", minStayNights: 1,
    maxStayNights: 30, isActive: true, deletedAt: null, createdAt: new Date(), updatedAt: new Date(), description: null,
    localizedContent: null, addressLine1: null, city: null, latitude: null, longitude: null,
  };
  const db = {
    user: { findFirst: async (args: Record<string, unknown>) => { record("user", args); return { id: "user-a" }; } },
    hotelProperty: { findFirst: async (args: Record<string, unknown>) => { record("hotelProperty", args); return property; } },
    organizationMember: { findFirst: async (args: Record<string, unknown>) => { record("organizationMember", args); return { role: "MANAGER" }; } },
    organization: { findFirst: async (args: Record<string, unknown>) => { record("organization", args); return { id: "org-a", name: "Damoon", slug: "damoon-hotel", capabilities: [{ key: "HOTEL_BOOKING" }] }; } },
    hotelRoomType: { findMany: async (args: Record<string, unknown>) => { record("hotelRoomType", args); return [{ id: "type-a" }, { id: "type-b" }]; } },
    hotelRoom: { findMany: async (args: Record<string, unknown>) => { record("hotelRoom", args); return [{ isOutOfService: false }, { isOutOfService: true }]; } },
    hotelInventory: { findMany: async (args: Record<string, unknown>) => { record("hotelInventory", args); return [{ roomTypeId: "type-a" }]; } },
    hotelRatePlan: { count: async (args: Record<string, unknown>) => { record("hotelRatePlan", args); return 0; } },
    hotelDamoonTariffImport: { findMany: async (args: Record<string, unknown>) => { record("hotelDamoonTariffImport", args); return [{ pricingUnitState: "UNCONFIRMED", transactionEligible: false }, { pricingUnitState: "UNKNOWN", transactionEligible: false }]; } },
    hotelAmenity: { count: async (args: Record<string, unknown>) => { record("hotelAmenity", args); return 0; } },
    hotelWebsitePublication: { findMany: async (args: Record<string, unknown>) => { record("hotelWebsitePublication", args); return [{ pageId: "page-a" }, { pageId: "page-a" }]; } },
    hotelDamoonPhysicalUnitImport: { findMany: async (args: Record<string, unknown>) => { record("hotelDamoonPhysicalUnitImport", args); return Array.from({ length: 31 }, (_, index) => ({ sourceCode: String(index + 1) })); } },
    hotelDraftAccommodation: { findMany: async (args: Record<string, unknown>) => {
      record("hotelDraftAccommodation", args);
      return [...Array.from({ length: 31 }, (_, index) => String(index + 1)), ...Array.from({ length: 9 }, (_, index) => `LEGACY-${index + 1}`)]
        .map((temporaryCode) => ({ temporaryCode, archivedAt: null, promotedRoomId: null }));
    } },
    ...overrides,
  };
  return { db: db as unknown as PrismaClient, calls };
}

test("manager readiness keeps source, inventory, rates and publication counts distinct and property scoped", async () => {
  const { db, calls } = makeDb();
  const result = await new HotelDashboardSetupReadinessService(db).get({
    actor: { userId: "user-a", role: "MANAGER", organizationId: "org-a" },
    organizationId: "org-a", propertyId: "property-a", now: new Date("2026-12-01T12:00:00.000Z"),
  });

  assert.equal(result.businessDate, "2026-12-01");
  assert.equal(result.scope.organization.effectiveRole, "MANAGER");
  assert.equal(result.scope.organization.vertical, "HOTEL");
  assert.deepEqual(result.scope.property.environment, "TRAINING");
  assert.deepEqual(result.sourceAccommodation, {
    importedRows: 31, matchedDrafts: 31, draftsWithoutSourceMatch: 9,
    matchedArchivedDrafts: 0, matchedPromotedDrafts: 0, sourceRowsWithoutOpenDraftOrPromotion: 0,
  });
  assert.deepEqual(result.operationalSetup.inventory, {
    activeRoomTypes: 2, activePhysicalRooms: 2, outOfServicePhysicalRooms: 1,
    roomTypesWithInventoryForBusinessDate: 1, state: "DAILY_INVENTORY_INCOMPLETE",
  });
  assert.deepEqual(result.operationalSetup.rates, {
    activeRatePlans: 0, sourceTariffs: 2, sourceTariffsWithoutConfirmedUnit: 2, transactionEligibleSourceTariffs: 0,
  });
  assert.deepEqual(result.operationalSetup.amenities, { activePropertyAmenities: 0 });
  assert.deepEqual(result.operationalSetup.website, { activePublishedPages: 1 });
  for (const { model, args } of calls.filter(({ model }) => model !== "user" && model !== "organization" && model !== "organizationMember" && model !== "hotelProperty")) {
    const where = args.where as { organizationId?: string; propertyId?: string };
    assert.equal(where.organizationId, "org-a", `${model} is organization-scoped`);
    assert.equal(where.propertyId, "property-a", `${model} is property-scoped`);
  }
  const inventoryQuery = calls.find(({ model }) => model === "hotelInventory")?.args as { where: { date: Date } };
  assert.equal(inventoryQuery.where.date.toISOString(), "2026-12-01T00:00:00.000Z");
  assert.equal(JSON.stringify(result).includes("sourceDigest"), false);
});
test("readiness distinguishes editable drafts, promoted units, archived drafts, and missing source codes", async () => {
  const archivedAt = new Date("2026-12-01T00:00:00Z");
  const { db } = makeDb({
    hotelDamoonPhysicalUnitImport: { findMany: async () => ["editable", "archived", "promoted", "missing"].map((sourceCode) => ({ sourceCode })) },
    hotelDraftAccommodation: { findMany: async () => [
      { temporaryCode: "editable", archivedAt: null, promotedRoomId: null },
      { temporaryCode: "archived", archivedAt, promotedRoomId: null },
      { temporaryCode: "promoted", archivedAt, promotedRoomId: "physical-unit" },
      { temporaryCode: "legacy", archivedAt: null, promotedRoomId: null },
    ] },
  });
  const readiness = await new HotelDashboardSetupReadinessService(db).get({
    actor: { userId: "user-a", role: "MANAGER", organizationId: "org-a" },
    organizationId: "org-a", propertyId: "property-a", now: archivedAt,
  });
  assert.deepEqual(readiness.sourceAccommodation, {
    importedRows: 4, matchedDrafts: 3, draftsWithoutSourceMatch: 1,
    matchedArchivedDrafts: 2, matchedPromotedDrafts: 1, sourceRowsWithoutOpenDraftOrPromotion: 2,
  });
});

test("readiness denies STAFF and cross-organization tenant selection", async () => {
  const staff = makeDb();
  await assert.rejects(() => new HotelDashboardSetupReadinessService(staff.db).get({
    actor: { userId: "user-a", role: "STAFF", organizationId: "org-a" }, organizationId: "org-a", propertyId: "property-a",
  }), { status: 403 });

  const tenant = makeDb({ hotelProperty: { findFirst: async () => null } });
  await assert.rejects(() => new HotelDashboardSetupReadinessService(tenant.db).get({
    actor: { userId: "user-a", role: "MANAGER", organizationId: "org-a" }, organizationId: "org-b", propertyId: "property-b",
  }), { status: 403 });
});
