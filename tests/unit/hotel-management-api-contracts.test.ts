import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "@/lib/api-guards";
import { HotelManagementValidationError } from "@/lib/hotel/management/hotel-management.service";
import { managementError } from "@/lib/hotel/management/api-adapter";
import {
  createPropertySchema,
  createRoomTypeSchema,
  createHotelAccommodationCategorySchema,
  updateHotelAccommodationCategorySchema,
  archiveHotelAccommodationCategorySchema,
  updatePropertySchema,
  updateRoomTypeSchema,
} from "@/lib/hotel/validation/management-contracts";

test("hotel management property contracts accept only service-supported fields", () => {
  const property = createPropertySchema.parse({ slug: "main-hotel", name: "Main Hotel" });
  assert.deepEqual(property, { slug: "main-hotel", name: "Main Hotel" });
  assert.throws(() => createPropertySchema.parse({ slug: "Main Hotel", name: "x" }));
  assert.throws(() => updatePropertySchema.parse({ organizationId: "client-controlled" }));
});

test("room type contracts enforce occupancy and localized-content shape", () => {
  const roomType = createRoomTypeSchema.parse({
    slug: "standard",
    name: "Standard",
    maxAdults: 2,
    maxOccupancy: 3,
    beds: [{ kind: "queen", count: 1 }],
    localizedContent: { fa: "استاندارد" },
  });
  assert.equal(roomType.maxOccupancy, 3);
  assert.throws(() => createRoomTypeSchema.parse({ ...roomType, organizationId: "client-controlled" }));
  assert.throws(() => updateRoomTypeSchema.parse({ localizedContent: { de: "unsupported" } }));
  assert.deepEqual(updateRoomTypeSchema.parse({ categoryId: null }), { categoryId: null });
  assert.equal(createRoomTypeSchema.parse({
    slug: "standard", name: "Standard", maxAdults: 2, maxOccupancy: 2, beds: [{ kind: "queen", count: 1 }], categoryId: "hotel-standard-room",
  }).categoryId, "hotel-standard-room");
});

test("operational category contracts require localized names and versioned mutations", () => {
  const labels = { fa: "اتاق", en: "Room", ar: "غرفة" };
  assert.deepEqual(createHotelAccommodationCategorySchema.parse({ labels }), { labels });
  assert.deepEqual(createHotelAccommodationCategorySchema.parse({ labels, sortOrder: 20 }), { labels, sortOrder: 20 });
  assert.deepEqual(updateHotelAccommodationCategorySchema.parse({ expectedVersion: 3, labels }), { expectedVersion: 3, labels });
  assert.deepEqual(updateHotelAccommodationCategorySchema.parse({ expectedVersion: 3, sortOrder: 40 }), { expectedVersion: 3, sortOrder: 40 });
  assert.deepEqual(archiveHotelAccommodationCategorySchema.parse({ expectedVersion: 3 }), { expectedVersion: 3 });
  for (const invalid of [
    { labels: { fa: "اتاق", en: "Room" } },
    { labels: { fa: "اتاق", en: "Room", ar: "غرفة" }, sortOrder: -1 },
    { expectedVersion: 3 },
    { expectedVersion: 0, sortOrder: 20 },
  ]) assert.throws(() => updateHotelAccommodationCategorySchema.parse(invalid));
});

test("operational bed changes validate each row and retain supplied metadata", () => {
  const beds = [{ kind: "queen", count: 1, widthCm: 160 }, { kind: "single", count: 2 }];
  assert.deepEqual(updateRoomTypeSchema.parse({ beds }), { beds });
  assert.deepEqual(updateRoomTypeSchema.parse({ name: "Renamed" }), { name: "Renamed" });
  for (const invalid of [[], [{ kind: "unknown", count: 1 }], [{ kind: "queen" }], [{ kind: "single", count: 0 }]]) {
    assert.throws(() => updateRoomTypeSchema.parse({ beds: invalid }));
  }
});

test("accommodation management failures return stable safe codes and private responses", async () => {
  const validation = managementError(new HotelManagementValidationError("private internal detail"), true);
  assert.equal(validation.status, 422);
  assert.equal(validation.headers.get("cache-control"), "private, no-store, max-age=0");
  assert.equal(validation.headers.get("vary"), "cookie");
  assert.deepEqual(await validation.json(), { error: "Invalid hotel management input", code: "HOTEL_MANAGEMENT_VALIDATION_FAILED" });

  const migration = managementError(new ApiError(503, "Accommodation management is unavailable", undefined, "HOTEL_ACCOMMODATION_MANAGEMENT_MIGRATION_REQUIRED"), true);
  assert.equal(migration.status, 503);
  assert.equal(migration.headers.get("cache-control"), "private, no-store, max-age=0");
  assert.deepEqual(await migration.json(), { error: "Accommodation management is unavailable", code: "HOTEL_ACCOMMODATION_MANAGEMENT_MIGRATION_REQUIRED" });
});
