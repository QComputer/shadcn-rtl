import assert from "node:assert/strict";
import test from "node:test";
import { isInventorySetupComplete, parseHotelSetupReadiness } from "@/components/hotel-operations/hotel-setup-readiness";

const readiness = {
  contractVersion: 1,
  scope: {
    organization: { id: "org-a", name: "Hotel", vertical: "HOTEL", effectiveRole: "MANAGER", activeCapabilities: ["HOTEL_BOOKING"] },
    property: { id: "property-a", name: "Operations", timezone: "Asia/Tehran", environment: "OPERATIONS", environmentSource: "ACTIVE_PROPERTY_DEFAULT" },
  },
  businessDate: "2026-12-01",
  generatedAt: "2026-12-01T10:00:00.000Z",
  sourceAccommodation: { importedRows: 31, matchedDrafts: 31, draftsWithoutSourceMatch: 9 },
  operationalSetup: {
    inventory: { activeRoomTypes: 0, activePhysicalRooms: 0, outOfServicePhysicalRooms: 0, roomTypesWithInventoryForBusinessDate: 0, state: "NO_ACTIVE_ROOM_TYPES" },
    rates: { activeRatePlans: 0, sourceTariffs: 8, sourceTariffsWithoutConfirmedUnit: 8, transactionEligibleSourceTariffs: 0 },
    amenities: { activePropertyAmenities: 0 },
    website: { activePublishedPages: 0 },
  },
};

test("readiness UI accepts current property-scoped contract and preserves genuine zero counts", () => {
  const parsed = parseHotelSetupReadiness(readiness, "org-a", "property-a");
  assert.ok(parsed);
  assert.equal(parsed.sourceAccommodation.draftsWithoutSourceMatch, 9);
  assert.equal(parsed.operationalSetup.inventory.activeRoomTypes, 0);
  assert.equal(parsed.operationalSetup.rates.transactionEligibleSourceTariffs, 0);
  assert.equal(isInventorySetupComplete(parsed.operationalSetup.inventory.state), false);
});

test("readiness UI rejects mismatched scope, malformed counts, and unknown inventory states", () => {
  assert.equal(parseHotelSetupReadiness(readiness, "org-b", "property-a"), null);
  assert.equal(parseHotelSetupReadiness({ ...readiness, operationalSetup: { ...readiness.operationalSetup, amenities: { activePropertyAmenities: null } } }, "org-a", "property-a"), null);
  assert.equal(parseHotelSetupReadiness({ ...readiness, operationalSetup: { ...readiness.operationalSetup, inventory: { ...readiness.operationalSetup.inventory, state: "READY_TO_BOOK" } } }, "org-a", "property-a"), null);
});

test("readiness parser supports older responses and validates optional reconciliation counters", () => {
  const parsedOld = parseHotelSetupReadiness(readiness, "org-a", "property-a");
  assert.ok(parsedOld);
  assert.equal(parsedOld.sourceAccommodation.matchedArchivedDrafts, undefined);
  const parsedNew = parseHotelSetupReadiness({ ...readiness, sourceAccommodation: { ...readiness.sourceAccommodation, matchedArchivedDrafts: 0, matchedPromotedDrafts: 4, sourceRowsWithoutOpenDraftOrPromotion: 5 } }, "org-a", "property-a");
  assert.ok(parsedNew);
  assert.equal(parsedNew.sourceAccommodation.matchedArchivedDrafts, 0);
  assert.equal(parsedNew.sourceAccommodation.matchedPromotedDrafts, 4);
  assert.equal(parsedNew.sourceAccommodation.sourceRowsWithoutOpenDraftOrPromotion, 5);
  for (const invalid of [-1, 1.5, "2", null]) {
    assert.equal(parseHotelSetupReadiness({ ...readiness, sourceAccommodation: { ...readiness.sourceAccommodation, matchedPromotedDrafts: invalid } }, "org-a", "property-a"), null);
  }
});

test("only the API's CONFIGURED inventory state is presented as complete", () => {
  assert.equal(isInventorySetupComplete("CONFIGURED"), true);
  assert.equal(isInventorySetupComplete("NO_ACTIVE_ROOM_TYPES"), false);
  assert.equal(isInventorySetupComplete("NO_PHYSICAL_ROOMS"), false);
  assert.equal(isInventorySetupComplete("DAILY_INVENTORY_INCOMPLETE"), false);
});
