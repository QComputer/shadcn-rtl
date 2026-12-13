import assert from "node:assert/strict";
import { test } from "node:test";
import { unitReadinessIssues } from "../../lib/hotel/dashboard/unit-operational-readiness";

test("unit operational readiness reports all actual blockers", () => {
  const unit = { isActive: true, deletedAt: null, isOutOfService: false, unitType: { isActive: true, deletedAt: null } };
  assert.deepEqual(unitReadinessIssues(unit), []);
  assert.deepEqual(unitReadinessIssues({ ...unit, isActive: false, isOutOfService: true, unitType: { ...unit.unitType, isActive: false } }), ["inactive", "out", "type"]);
  assert.deepEqual(unitReadinessIssues({ ...unit, deletedAt: "2026-01-01", unitType: { ...unit.unitType, deletedAt: "2026-01-01" } }), ["archived", "type"]);
});
