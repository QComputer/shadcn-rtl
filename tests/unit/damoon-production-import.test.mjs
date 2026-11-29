import assert from "node:assert/strict";
import test from "node:test";
import { requireProductionAcknowledgement } from "../../scripts/hotel/damoon-production-import.mjs";
import { damoonPhysicalCategorySummary, damoonPrintedTariffs } from "../../sites/damoon/real-accommodation-data.js";

test("production importer requires two explicit acknowledgements and one mode", () => {
  assert.throws(() => requireProductionAcknowledgement(new Set()), /--production/);
  assert.throws(() => requireProductionAcknowledgement(new Set(["--production", "--apply"])), /--import-reviewed-source/);
  assert.throws(() => requireProductionAcknowledgement(new Set(["--production", "--import-reviewed-source"])), /Choose --apply or --dry-run/);
  assert.throws(() => requireProductionAcknowledgement(new Set(["--production", "--import-reviewed-source", "--apply", "--dry-run"])), /exactly one/);
  assert.doesNotThrow(() => requireProductionAcknowledgement(new Set(["--production", "--import-reviewed-source", "--apply"])));
});

test("public source transcription includes 31 identified units and eight exact IRR amounts", () => {
  assert.equal(damoonPhysicalCategorySummary.reduce((sum, item) => sum + item.count, 0), 31);
  assert.equal(new Set(damoonPhysicalCategorySummary.map((item) => item.code)).size, 8);
  assert.equal(damoonPrintedTariffs.length, 8);
  assert.ok(damoonPrintedTariffs.every((item) => /^\d+$/.test(item.amountIrr)));
  assert.equal(damoonPrintedTariffs.find((item) => item.code === "double_or_twin").amountIrr, "39785746");
  assert.equal(damoonPrintedTariffs.find((item) => item.code === "quint_suite").amountIrr, "80286206");
});
