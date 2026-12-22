import assert from "node:assert/strict";
import test from "node:test";
import { catalogProfile } from "@/lib/retail/product-workspace";
import { buildSingleDimensionDrafts } from "@/lib/retail/single-dimension-variants";

const definition = { id: "portion", key: "portion", label: "اندازه پرس", valueType: "ENUM", allowedValues: ["تک", "دو نفره"] };
const input = { definition, values: ["تک", "دو نفره", "تک"], existing: [{ options: { portion: "تک" } }], price: "", inventory: "4", allowBackOrder: false };

test("catalog profiles preserve fashion and restaurant distinctions", () => {
  assert.equal(catalogProfile("RESTAURANT"), "restaurant");
  assert.equal(catalogProfile("CLOTHING_STORE"), "fashion");
  assert.equal(catalogProfile("SHOE_STORE"), "fashion");
  assert.equal(catalogProfile("ELECTRONICS_STORE"), "electronics");
  assert.equal(catalogProfile("SUPERMARKET"), "general");
});

test("single dimension generates only missing variants without color or size", () => {
  const drafts = buildSingleDimensionDrafts(input);
  assert.equal(drafts.length, 1);
  assert.deepEqual(drafts[0]?.options, { portion: "دو نفره" });
  assert.equal(drafts[0]?.inventory, "4");
  assert.equal(drafts[0]?.galleryMode, "INHERIT");
});

test("single dimension validates choices and limits", () => {
  assert.throws(() => buildSingleDimensionDrafts({ ...input, values: ["نامعتبر"] }));
  assert.throws(() => buildSingleDimensionDrafts({ ...input, inventory: "-1" }));
  assert.throws(() => buildSingleDimensionDrafts({ ...input, price: "0" }));
  assert.throws(() => buildSingleDimensionDrafts({ ...input, existing: Array.from({ length: 100 }, () => ({ options: {} })) }));
  assert.throws(() => buildSingleDimensionDrafts({ ...input, definition: { ...definition, valueType: "BOOLEAN" }, values: ["yes"] }));
});
