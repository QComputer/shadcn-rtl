import assert from "node:assert/strict";
import { test } from "node:test";
import { summarizeUnitRateSetup, type UnitRateSummary } from "../../lib/hotel/dashboard/unit-rate-summary";

const readySummary: UnitRateSummary = {
  plans: [
    { id: "rate-a", roomTypeId: "type-a", name: "Flexible A", baseNightlyRate: "1200000", currency: "TOMAN", cancellationPolicyId: "policy-active" },
    { id: "rate-b", roomTypeId: "type-b", name: "Flexible B", baseNightlyRate: "1800000", currency: "TOMAN", cancellationPolicyId: "policy-active" },
  ],
  policies: [{ id: "policy-active", isActive: true }],
  inventory: [
    ...Array.from({ length: 7 }, () => ({ roomTypeId: "type-a", available: 2 })),
    ...Array.from({ length: 7 }, () => ({ roomTypeId: "type-b", available: 3 })),
  ],
};

test("summarizes only the selected unit type's plans and inventory", () => {
  const result = summarizeUnitRateSetup({ id: "type-a", isActive: true, deletedAt: null }, readySummary);
  assert.deepEqual(result.plans.map((plan) => plan.id), ["rate-a"]);
  assert.deepEqual(result.reasons, []);
});

test("reports no rate when this unit type has only another type's rate plan", () => {
  const result = summarizeUnitRateSetup({ id: "type-c", isActive: true, deletedAt: null }, readySummary);
  assert.deepEqual(result, { plans: [], reasons: ["noRate", "missingInventory"] });
});

test("reports inactive type, no active cancellation policy, and missing inventory", () => {
  const summary: UnitRateSummary = {
    plans: [{ id: "rate-a", roomTypeId: "type-a", name: "Flexible A", baseNightlyRate: "1200000", currency: "TOMAN", cancellationPolicyId: "policy-old" }],
    policies: [{ id: "policy-old", isActive: false }],
    inventory: Array.from({ length: 6 }, () => ({ roomTypeId: "type-a", available: 2 })),
  };
  const result = summarizeUnitRateSetup({ id: "type-a", isActive: false, deletedAt: "2026-01-01" }, summary);
  assert.deepEqual(result.plans.map((plan) => plan.id), ["rate-a"]);
  assert.deepEqual(result.reasons, ["inactive", "noPolicy", "missingInventory"]);
});

test("reports zero or unknown capacity on any included night", () => {
  const summary: UnitRateSummary = {
    ...readySummary,
    inventory: Array.from({ length: 7 }, (_, index) => ({ roomTypeId: "type-a", available: index === 0 ? 0 : index === 1 ? null : 1 })),
  };
  assert.deepEqual(summarizeUnitRateSetup({ id: "type-a", isActive: true, deletedAt: null }, summary).reasons, ["noCapacity"]);
});

test("complete setup reports no readiness issues and does not claim booking eligibility", () => {
  const result = summarizeUnitRateSetup({ id: "type-a", isActive: true, deletedAt: null }, readySummary);
  assert.deepEqual(result.reasons, []);
  assert.deepEqual(Object.keys(result).sort(), ["plans", "reasons"]);
});
