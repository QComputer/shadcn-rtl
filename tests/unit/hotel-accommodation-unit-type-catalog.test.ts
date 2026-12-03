import assert from "node:assert/strict";
import { test } from "node:test";
import { accommodationUnitSafeError, parseHotelAccommodationCategories, suggestUniqueUnitTypeSlug, unitTypeSafeError } from "../../components/hotel-operations/hotel-accommodation-unit-type-catalog";

const categories = {
  contractVersion: 1,
  scope: { organizationId: "org-1", propertyId: "property-1" },
  items: [
    { id: "category-room", key: "ROOM", kind: "STANDARD", labels: { fa: "اتاق", en: "Room", ar: "غرفة" }, sortOrder: 0, isActive: true, archivedAt: null, version: 1, assignedUnitTypeCount: 0, permittedActions: { rename: false, reorder: true, archive: false, assign: true } },
    { id: "category-custom", key: null, kind: "CUSTOM", labels: { fa: "Loft", en: "Loft", ar: "Loft" }, sortOrder: 10, isActive: true, archivedAt: null, version: 1, assignedUnitTypeCount: 0, permittedActions: { rename: true, reorder: true, archive: true, assign: true } },
  ],
};

test("parses localized standard and exact custom category entries", () => {
  assert.deepEqual(parseHotelAccommodationCategories(categories, "org-1", "property-1"), categories.items);
});

test("rejects malformed or relabeled custom category DTOs", () => {
  assert.equal(parseHotelAccommodationCategories({ ...categories, items: "ROOM" }, "org-1", "property-1"), null);
  assert.equal(parseHotelAccommodationCategories({ ...categories, scope: { organizationId: "org-2", propertyId: "property-1" } }, "org-1", "property-1"), null);
  assert.equal(parseHotelAccommodationCategories({ ...categories, scope: { organizationId: "org-1", propertyId: "property-2" } }, "org-1", "property-1"), null);
  assert.equal(parseHotelAccommodationCategories({ ...categories, items: [{ ...categories.items[0], labels: { fa: "", en: "Room", ar: "غرفة" } }] }, "org-1", "property-1"), null);
  assert.equal(parseHotelAccommodationCategories({ ...categories, items: [{ ...categories.items[1], permittedActions: { ...categories.items[1].permittedActions, assign: "true" } }] }, "org-1", "property-1"), null);
});

test("suggests editable slugs and avoids loaded property-local collisions", () => {
  assert.equal(suggestUniqueUnitTypeSlug("Quiet Suite", []), "quiet-suite");
  assert.equal(suggestUniqueUnitTypeSlug("Quiet Suite", ["quiet-suite"]), "quiet-suite-2");
  assert.equal(suggestUniqueUnitTypeSlug("اتاق ویژه", ["unit-type"]), "unit-type-2");
});

test("maps safe status outcomes without exposing API response text", () => {
  assert.equal(unitTypeSafeError(409, "create"), "slug-conflict");
  assert.equal(unitTypeSafeError(409, "update"), "conflict");
  assert.equal(unitTypeSafeError(409, "archive"), "archive-conflict");
  assert.equal(unitTypeSafeError(422, "create"), "invalid");
  assert.equal(unitTypeSafeError(503, "update"), "unavailable");
  assert.equal(unitTypeSafeError(500, "archive"), "failed");
  assert.equal(unitTypeSafeError(409, "create", "HOTEL_RESOURCE_CONFLICT"), "slug-conflict");
  assert.equal(unitTypeSafeError(422, "update", "HOTEL_MANAGEMENT_VALIDATION_FAILED"), "invalid");
  assert.equal(unitTypeSafeError(503, "create", "HOTEL_ACCOMMODATION_MANAGEMENT_MIGRATION_REQUIRED"), "unavailable");
  assert.equal(unitTypeSafeError(422, "update", "HOTEL_ACCOMMODATION_CATEGORY_ARCHIVED"), "category-archived");
  assert.equal(unitTypeSafeError(422, "category", "HOTEL_ACCOMMODATION_STANDARD_CATEGORY_LABELS_FIXED"), "standard-category-labels-fixed");
});

test("maps accommodation-unit API failures to safe actionable message keys", () => {
  assert.equal(accommodationUnitSafeError(422, "HOTEL_MANAGEMENT_VALIDATION_FAILED"), "validation");
  assert.equal(accommodationUnitSafeError(403, "HOTEL_MANAGEMENT_FORBIDDEN"), "forbidden");
  assert.equal(accommodationUnitSafeError(409, "HOTEL_MANAGEMENT_CONFLICT"), "conflict");
  assert.equal(accommodationUnitSafeError(409, "HOTEL_RESOURCE_CONFLICT"), "conflict");
  assert.equal(accommodationUnitSafeError(404, "HOTEL_RESOURCE_NOT_FOUND"), "not-found");
  assert.equal(accommodationUnitSafeError(503, "HOTEL_ACCOMMODATION_MANAGEMENT_MIGRATION_REQUIRED"), "unavailable");
  assert.equal(accommodationUnitSafeError(500, "UPSTREAM_HTML_OR_DATABASE_DETAILS"), "failed");
});
