import assert from "node:assert/strict";
import test from "node:test";
import {
  damoonSourceCategoryFacts,
  damoonSourceCategoryTotals,
  isDamoonSourceAccommodation,
  isValidDamoonSourceCatalog,
} from "../../lib/hotel/content/damoon-source-accommodation";

test("source facts derive the reviewed eight-category map and totals", () => {
  assert.deepEqual(damoonSourceCategoryFacts.map(({ slug, kind, count }) => [slug, kind, count]), [
    ["single", "ROOM", 3], ["double", "ROOM", 9], ["twin", "ROOM", 8],
    ["triple_suite", "SUITE", 6], ["quad_suite", "SUITE", 2], ["quint_suite", "SUITE", 1],
    ["royal", "SUITE", 1], ["vip", "SUITE", 1],
  ]);
  assert.deepEqual(damoonSourceCategoryTotals, { totalRooms: 20, totalSuites: 11 });
});

test("catalog validation permits absence and rejects forged or embellished source facts", () => {
  assert.equal(isValidDamoonSourceCatalog(undefined), true);
  const catalog = {
    ...damoonSourceCategoryTotals,
    categories: damoonSourceCategoryFacts.map((fact) => ({ ...fact, visible: true })),
  };
  assert.equal(isValidDamoonSourceCatalog(catalog), true);
  assert.equal(isValidDamoonSourceCatalog({ ...catalog, categories: catalog.categories.map((item) => ({ ...item, order: 7 - item.order })) }), true);
  assert.equal(isValidDamoonSourceCatalog({ ...catalog, totalRooms: 21 }), false);
  assert.equal(isValidDamoonSourceCatalog({ ...catalog, categories: catalog.categories.map((item, i) => i ? item : { ...item, count: 4 }) }), false);
  assert.equal(isValidDamoonSourceCatalog({ ...catalog, categories: catalog.categories.map((item, i) => i ? item : { ...item, kind: "SUITE" }) }), false);
  assert.equal(isValidDamoonSourceCatalog({ ...catalog, categories: [...catalog.categories, catalog.categories[0]] }), false);
  assert.equal(isValidDamoonSourceCatalog({ ...catalog, categories: catalog.categories.map((item, i) => i ? item : { ...item, amenities: [{ fa: "Wi-Fi" }] }) }), false);
  assert.equal(isValidDamoonSourceCatalog({ ...catalog, categories: catalog.categories.map((item, i) => i ? item : { ...item, capacitySpecification: { fa: "3 نفر" } }) }), false);
});

test("Damoon source facts are restricted to approved organization and property aliases", () => {
  assert.equal(isDamoonSourceAccommodation("damoon", "damoon"), true);
  assert.equal(isDamoonSourceAccommodation("damoon-hotel", "damoon"), true);
  assert.equal(isDamoonSourceAccommodation("damoon-hotel", "damoon-hotel"), true);
  assert.equal(isDamoonSourceAccommodation("other", "damoon"), false);
  assert.equal(isDamoonSourceAccommodation("demo", "damoon-hotel"), false);
  assert.equal(isDamoonSourceAccommodation("damoon", "other"), false);
  assert.equal(isDamoonSourceAccommodation(null, "damoon"), false);
});
