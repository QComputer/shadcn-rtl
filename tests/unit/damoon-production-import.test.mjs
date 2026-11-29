import assert from "node:assert/strict";
import test from "node:test";
import { acquireImportLock, buildImportedDraftRows, planImportedDraftRows, requireProductionAcknowledgement } from "../../scripts/hotel/damoon-production-import.mjs";
import { damoonPhysicalCategorySummary, damoonPrintedTariffs } from "../../sites/damoon/real-accommodation-data.js";

test("production importer requires two explicit acknowledgements and one mode", () => {
  assert.throws(() => requireProductionAcknowledgement(new Set()), /--production/);
  assert.throws(() => requireProductionAcknowledgement(new Set(["--production", "--apply"])), /--import-reviewed-source/);
  assert.throws(() => requireProductionAcknowledgement(new Set(["--production", "--import-reviewed-source"])), /Choose --apply or --dry-run/);
  assert.throws(() => requireProductionAcknowledgement(new Set(["--production", "--import-reviewed-source", "--apply", "--dry-run"])), /exactly one/);
  assert.doesNotThrow(() => requireProductionAcknowledgement(new Set(["--production", "--import-reviewed-source", "--apply"])));
});

test("production import advisory lock selects a Prisma-supported scalar", async () => {
  let captured;
  const tx = { $queryRaw: async (query, ...values) => { captured = { query, values }; return [{ result: "locked" }]; } };
  const result = await acquireImportLock(tx, "org-real", "property-real");
  assert.deepEqual(result, [{ result: "locked" }]);
  assert.match(captured.query.join("?"), /SELECT 'locked'::text AS "result" FROM \(SELECT pg_advisory_xact_lock\(hashtext\(\?\)::bigint\)\)/);
  assert.deepEqual(captured.values, ["damoon-real-import:org-real:property-real"]);
});

test("reviewed physical identifiers create deterministic internal drafts with unknowns left unset", () => {
  const rows = buildImportedDraftRows({ organizationId: "org-real", propertyId: "property-real" }, [
    { unit_code: "104", category_fa: "اتاق دوتخته دبل", floor: 1, capacity_as_written: { adults: 2, children: null }, bed_configuration_read: { double: 1 } },
    { unit_code: "301", category_fa: "سوئیت سه‌تخته", floor: null, capacity_as_written: { adults: 2, children: 1 }, bed_configuration_read: { double: 1, single: 1 } },
  ]);
  assert.deepEqual(rows, [
    { id: "damoon-source-property-real-104", organizationId: "org-real", propertyId: "property-real", temporaryCode: "104", category: "اتاق دوتخته دبل", floor: "1" },
    { id: "damoon-source-property-real-301", organizationId: "org-real", propertyId: "property-real", temporaryCode: "301", category: "سوئیت سه‌تخته", floor: null },
  ]);
  assert.equal("maxAdults" in rows[0], false);
  assert.equal("maxOccupancy" in rows[0], false);
  assert.equal("beds" in rows[0], false);
  assert.throws(() => buildImportedDraftRows({ organizationId: "org-real", propertyId: "property-real" }, [
    { unit_code: "104", category_fa: "اتاق دبل", floor: 1 },
    { unit_code: "104", category_fa: "اتاق دبل", floor: 1 },
  ]), /Duplicate source unit code/);
});

test("Production draft import preserves exact prior imports and rejects manual-code collisions", () => {
  const rows = buildImportedDraftRows({ organizationId: "org-real", propertyId: "property-real" }, [
    { unit_code: "104", category_fa: "اتاق دوتخته دبل", floor: 1 },
    { unit_code: "105", category_fa: "اتاق یک‌تخته", floor: 1 },
  ]);
  const existing = [{ ...rows[0], promotedRoomId: null }];
  const plan = planImportedDraftRows(rows, existing);
  assert.equal(plan.preserved, 1);
  assert.deepEqual(plan.toCreate, [rows[1]]);
  assert.throws(() => planImportedDraftRows(rows, [{ ...existing[0], id: "owner-authored-draft" }]), /reconcile manually/);
  assert.throws(() => planImportedDraftRows(rows, [{ ...existing[0], category: "owner-edited category" }]), /reconcile manually/);
});

test("public source transcription includes 31 identified units and eight exact IRR amounts", () => {
  assert.equal(damoonPhysicalCategorySummary.reduce((sum, item) => sum + item.count, 0), 31);
  assert.equal(new Set(damoonPhysicalCategorySummary.map((item) => item.code)).size, 8);
  assert.equal(damoonPrintedTariffs.length, 8);
  assert.ok(damoonPrintedTariffs.every((item) => /^\d+$/.test(item.amountIrr)));
  assert.equal(damoonPrintedTariffs.find((item) => item.code === "double_or_twin").amountIrr, "39785746");
  assert.equal(damoonPrintedTariffs.find((item) => item.code === "quint_suite").amountIrr, "80286206");
});
