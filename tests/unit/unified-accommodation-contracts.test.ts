import assert from "node:assert/strict";
import test from "node:test";
import {
  accommodationUnitListQuerySchema,
  createAccommodationSchema,
  setAccommodationOperationalStatusSchema,
  updateAccommodationUnitSchema,
  updateAccommodationUnitTypeSchema,
  reviewAccommodationDraftSchema,
} from "@/lib/hotel/management/unified-accommodation-contracts";
import { updatePhysicalRoomSchema } from "@/lib/hotel/validation/management-contracts";

test("unit listing keeps kind, archive, active and operational filters independent", () => {
  const query = accommodationUnitListQuerySchema.parse({
    kind: "DRAFT",
    review: "REQUIRED",
    includeArchived: "true",
    active: "INACTIVE",
    operationalStatus: "OUT_OF_SERVICE",
    unitTypeId: "type-a",
    floor: "2",
    search: "A-",
    limit: "50",
  });
  assert.deepEqual(query, {
    kind: "DRAFT", review: "REQUIRED", includeArchived: true, active: "INACTIVE", operationalStatus: "OUT_OF_SERVICE",
    unitTypeId: "type-a", floor: "2", search: "A-", limit: 50,
  });
  assert.throws(() => accommodationUnitListQuerySchema.parse({ active: "ARCHIVED" }));
  assert.equal(accommodationUnitListQuerySchema.parse({}).review, "ALL");
});

test("direct finalized unit contracts cannot choose an in-service status", () => {
  assert.deepEqual(createAccommodationSchema.parse({
    kind: "UNIT",
    unit: { roomTypeId: "type-a", code: "A-101", sizeSqmOverride: 26 },
  }), { kind: "UNIT", unit: { roomTypeId: "type-a", code: "A-101", sizeSqmOverride: 26 } });
  assert.throws(() => createAccommodationSchema.parse({
    kind: "UNIT",
    unit: { roomTypeId: "type-a", code: "A-101", isOutOfService: false },
  }));
  assert.throws(() => updateAccommodationUnitSchema.parse({ code: "A-102" }));
  assert.throws(() => updateAccommodationUnitSchema.parse({ expectedVersion: 1, maxAdults: 4 }));
});

test("operational status and type updates require explicit versioned controls", () => {
  assert.throws(() => updatePhysicalRoomSchema.parse({ isOutOfService: false }));
  assert.deepEqual(updatePhysicalRoomSchema.parse({ expectedVersion: 2, isOutOfService: false, confirmedOperationalReview: true }), {
    expectedVersion: 2, isOutOfService: false, confirmedOperationalReview: true,
  });
  assert.throws(() => setAccommodationOperationalStatusSchema.parse({ expectedVersion: 1, status: "IN_SERVICE" }));
  assert.deepEqual(setAccommodationOperationalStatusSchema.parse({
    expectedVersion: 1, status: "IN_SERVICE", confirmedOperationalReview: true,
  }), { expectedVersion: 1, status: "IN_SERVICE", confirmedOperationalReview: true });
  assert.throws(() => updateAccommodationUnitTypeSchema.parse({ name: "Suite" }));
  assert.deepEqual(updateAccommodationUnitTypeSchema.parse({ expectedVersion: 3, sizeSqm: 40 }), { expectedVersion: 3, sizeSqm: 40 });
});

test("source review is a separate versioned confirmation action", () => {
  assert.deepEqual(reviewAccommodationDraftSchema.parse({
    expectedVersion: 4, roomTypeId: "type-a", confirmedFields: [],
  }), { expectedVersion: 4, roomTypeId: "type-a", confirmedFields: [] });
  assert.deepEqual(reviewAccommodationDraftSchema.parse({
    expectedVersion: 4, roomTypeId: "type-a", confirmedFields: ["floor", "beds"],
  }), { expectedVersion: 4, roomTypeId: "type-a", confirmedFields: ["floor", "beds"] });
  assert.throws(() => reviewAccommodationDraftSchema.parse({
    expectedVersion: 4, roomTypeId: "type-a", confirmedFields: ["beds", "beds"],
  }));
});
