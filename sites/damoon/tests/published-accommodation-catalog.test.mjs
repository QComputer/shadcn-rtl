import assert from "node:assert/strict";
import test from "node:test";
import { applyPublishedAccommodationCatalog } from "../accommodation.js";

function card(slug) {
  const fields = new Map(["[data-accommodation-title]", "[data-accommodation-description]", "[data-accommodation-count]"].map((selector) => [selector, { textContent: "bundle value", querySelector: () => null }]));
  return { dataset: { accommodationCategory: slug }, hidden: false, matches: () => false, querySelector: (selector) => fields.get(selector) ?? null, fields };
}

test("published Damoon catalog updates locale labels and counts on stable room cards", () => {
  const single = card("single");
  const double = card("double");
  const root = { matches: () => false, querySelectorAll: (selector) => selector.startsWith("[data-damoon-source-category]") ? [] : [single, double] };
  assert.equal(applyPublishedAccommodationCatalog(root, { categories: [
    { slug: "single", title: "Single room", description: "Published description", count: 4 },
  ] }, "en"), true);
  assert.equal(single.fields.get("[data-accommodation-title]").textContent, "Single room");
  assert.equal(single.fields.get("[data-accommodation-description]").textContent, "Published description");
  assert.match(single.fields.get("[data-accommodation-count]").textContent, /4/);
  assert.equal(double.hidden, true, "unpublished/hidden category is not rendered from the public response");
});

test("published catalog rejects unsafe category identifiers and malformed values", () => {
  const single = card("single");
  const root = { matches: () => false, querySelectorAll: (selector) => selector.startsWith("[data-damoon-source-category]") ? [] : [single] };
  applyPublishedAccommodationCatalog(root, { categories: [
    { slug: "<script>", title: "Injected", count: 9 },
    { slug: "single", title: "", count: -1 },
  ] });
  assert.equal(single.fields.get("[data-accommodation-title]").textContent, "bundle value");
});

test("Damoon source categories keep verified counts, use editorial fallback, hide explicit unpublished entries, and apply same-revision approved media", () => {
  const title = { textContent: "Source title", querySelector: () => null };
  const description = { textContent: "Source description", querySelector: () => null };
  const count = { textContent: "31 source units" };
  const image = { src: "/assets/concept.webp", alt: "", removeAttribute() {} };
  const concept = { hidden: false };
  const mainButton = {
    querySelector: (selector) => selector === "img" ? image : selector === "span" ? concept : null,
    setAttribute(name, value) { this[name] = value; },
    dataset: {},
  };
  const fields = new Map([["[data-accommodation-title]", title], ["[data-accommodation-description]", description], ["[data-accommodation-count]", count], ["[data-accommodation-image='0']", mainButton]]);
  const root = {
    dataset: { accommodationCategory: "single", accommodationEditorialSlug: "single" },
    hidden: false,
    matches: (selector) => selector.startsWith("[data-damoon-source-category]"),
    querySelector: (selector) => fields.get(selector) ?? null,
    querySelectorAll: () => [],
    parentElement: null,
  };
  applyPublishedAccommodationCatalog(root, { categories: [
    { slug: "single", kind: "ROOM", order: 4, count: 300, visible: true, title: "Published single", description: "Published copy" },
    { slug: "twin", kind: "ROOM", order: 2, count: 0, visible: false },
  ] }, "en", [{ categorySlug: "single", items: [{ src: "/api/hotel/v1/website/media/approved-id", altText: "Approved category image", sortOrder: 0, slot: "HERO_DESKTOP" }] }]);
  assert.equal(title.textContent, "Published single");
  assert.equal(description.textContent, "Published copy");
  assert.equal(count.textContent, "31 source units", "CMS cannot rewrite verified source facts");
  assert.equal(image.src, "/api/hotel/v1/website/media/approved-id");
  assert.equal(image.alt, "Approved category image");
  assert.equal(concept.hidden, true, "approved media replaces the conceptual-image disclosure for that slot");
  assert.equal(root.hidden, false);
});

test("approved category media replaces the conceptual image on public room-list cards", () => {
  const image = { src: "/assets/concept.webp", alt: "", removeAttribute() {} };
  const concept = { hidden: false };
  const fields = new Map([
    ["[data-accommodation-title]", { textContent: "Suite", querySelector: () => null }],
    ["[data-accommodation-description]", { textContent: "Static copy" }],
    [".accommodation-card__image img", image],
    [".accommodation-card__image figcaption", concept],
  ]);
  const card = {
    dataset: { accommodationCategory: "triple_suite", accommodationEditorialSlug: "triple_suite" },
    hidden: false,
    matches: () => false,
    querySelector: (selector) => fields.get(selector) ?? null,
  };
  const root = { matches: () => false, querySelectorAll: (selector) => selector.startsWith("[data-damoon-source-category]") ? [card] : [] };
  applyPublishedAccommodationCatalog(root, { categories: [{ slug: "triple_suite", visible: true, order: 0, title: "Triple suite" }] }, "en", [
    { categorySlug: "triple_suite", items: [{ src: "/api/hotel/v1/website/media/approved-suite", altText: "Approved suite photography", sortOrder: 0, slot: "GALLERY" }] },
  ]);
  assert.equal(image.src, "/api/hotel/v1/website/media/approved-suite");
  assert.equal(image.alt, "Approved suite photography");
  assert.equal(concept.hidden, true);
});

test("missing editorial category fields preserve static fallback and explicit hidden entries suppress a category", () => {
  const single = card("single");
  single.dataset.damoonSourceCategory = "";
  single.dataset.accommodationEditorialSlug = "single";
  const twin = card("twin");
  twin.dataset.damoonSourceCategory = "";
  twin.dataset.accommodationEditorialSlug = "twin";
  const root = { matches: () => false, querySelectorAll: (selector) => selector.startsWith("[data-damoon-source-category]") ? [single, twin] : [] };
  applyPublishedAccommodationCatalog(root, { categories: [{ slug: "twin", kind: "ROOM", order: 1, count: 8, visible: false }] });
  assert.equal(single.hidden, false, "an absent category keeps the static fallback visible");
  assert.equal(single.fields.get("[data-accommodation-title]").textContent, "bundle value");
  assert.equal(twin.hidden, true, "an explicit publication-level visibility decision is applied");
});


test("published tour appears in the matching room gallery and rejects other origins", () => {
  const tour = { innerHTML: "" };
  const root = { dataset: { accommodationCategory: "single", accommodationEditorialSlug: "single" }, hidden: false, matches: (selector) => selector.startsWith("[data-damoon-source-category]"), querySelector: (selector) => selector === "[data-category-tour]" ? tour : null, querySelectorAll: () => [], parentElement: null };
  applyPublishedAccommodationCatalog(root, { categories: [{ slug: "single", title: "Single", virtualTourUrl: "https://andarama.bazarbaaz.ir/t/single" }] });
  assert.match(tour.innerHTML, /https:\/\/andarama\.bazarbaaz\.ir\/t\/single/);
  applyPublishedAccommodationCatalog(root, { categories: [{ slug: "single", title: "Single", virtualTourUrl: "https://evil.example/t/single" }] });
  assert.equal(tour.innerHTML, "");
});
