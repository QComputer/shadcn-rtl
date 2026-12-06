import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCancellationTiers } from "../../components/hotel-operations/cancellation-tier-editor";

test("tiers sort by descending hours and convert percentages exactly", () => {
  assert.deepEqual(parseCancellationTiers([{ id: 1, hours: "12", percent: "75.25" }, { id: 2, hours: "24", percent: "25" }], "24"), [
    { cutoffHours: 24, retentionBasisPoints: 2500, penaltyBasis: "RESERVATION_TOTAL" },
    { cutoffHours: 12, retentionBasisPoints: 7525, penaltyBasis: "RESERVATION_TOTAL" },
  ]);
});

test("rejects empty, duplicate, out-of-range and ambiguous values", () => {
  for (const [hours, percent, cutoff] of [["", "0", "24"], ["25", "0", "24"], ["0", "10", "24"], ["12", "", "24"], ["12", "101", "24"], ["12", "1.001", "24"], ["12", "50", ""]]) {
    assert.equal(parseCancellationTiers([{ id: 1, hours, percent }], cutoff), null);
  }
  assert.equal(parseCancellationTiers([{ id: 1, hours: "12", percent: "5" }, { id: 2, hours: "12", percent: "6" }], "24"), null);
  assert.deepEqual(parseCancellationTiers([], "24"), []);
});
