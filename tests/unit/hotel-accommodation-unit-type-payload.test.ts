import assert from "node:assert/strict";
import { test } from "node:test";
import { buildUnitTypeUpdatePayload, type UnitTypeEditBaseline, type UnitTypeEditValues } from "../../components/hotel-operations/hotel-accommodation-unit-type-payload";

const baseline: UnitTypeEditBaseline = {
  category: "ROOM",
  name: "Standard",
  description: "",
  localizedContent: { fa: "اتاق", en: "Room", ar: "غرفة" },
  maxAdults: 2,
  maxChildren: 0,
  maxOccupancy: 2,
  beds: [{ kind: "queen", count: 1 }],
  sizeSqm: 30,
  isActive: true,
};

const unchanged: UnitTypeEditValues = {
  category: "ROOM",
  name: "Standard",
  description: "",
  localizedContent: { fa: "اتاق", en: "Room", ar: "غرفة" },
  maxAdults: "2",
  maxChildren: "0",
  maxOccupancy: "2",
  sizeSqm: "30",
  beds: [{ kind: "queen", count: "1" }],
  isActive: true,
};

test("unchanged type editor values produce a no-op version-only payload", () => {
  assert.deepEqual(buildUnitTypeUpdatePayload(7, baseline, unchanged), { expectedVersion: 7 });
});

test("editable name and description do not resend protected category or capacity fields", () => {
  assert.deepEqual(buildUnitTypeUpdatePayload(8, baseline, { ...unchanged, name: "Quiet Standard", description: "Quiet room" }), {
    expectedVersion: 8,
    name: "Quiet Standard",
    description: "Quiet room",
  });
});

test("nullable category and area resets are sent only when their values actually change", () => {
  assert.deepEqual(buildUnitTypeUpdatePayload(9, baseline, { ...unchanged, category: "", sizeSqm: "" }), {
    expectedVersion: 9,
    category: null,
    sizeSqm: null,
  });
  assert.deepEqual(buildUnitTypeUpdatePayload(10, { ...baseline, category: null, sizeSqm: null }, { ...unchanged, category: "", sizeSqm: "" }), {
    expectedVersion: 10,
  });
});

test("capacity changes include only the explicitly changed capacity value", () => {
  assert.deepEqual(buildUnitTypeUpdatePayload(11, baseline, { ...unchanged, maxChildren: "1" }), {
    expectedVersion: 11,
    maxChildren: 1,
  });
});
