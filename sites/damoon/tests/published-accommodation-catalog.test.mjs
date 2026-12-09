import assert from "node:assert/strict";
import test from "node:test";
import { applyPublishedAccommodationCatalog, resolveMediaAlt } from "../accommodation.js";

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

test("resolveMediaAlt prefers active-locale alt then category title then generic text", () => {
  assert.equal(resolveMediaAlt({ altText: "Approved alt" }, "Fallback title", "en"), "Approved alt");
  assert.equal(resolveMediaAlt({ altText: null }, "Fallback title", "en"), "Fallback title");
  assert.equal(resolveMediaAlt({ altText: "   " }, "Fallback title", "fa"), "Fallback title", "whitespace alt is ignored");
  assert.equal(resolveMediaAlt({}, "", "en"), "Accommodation image", "empty alt with no title uses generic text");
  assert.equal(resolveMediaAlt(undefined, "", "fa"), "تصویر اقامتگاه");
  assert.equal(resolveMediaAlt({ altText: "صورة معتمدة" }, "", "ar"), "صورة معتمدة");
});

test("published hero image is applied even when its active-locale alt text is missing", () => {
  const image = { src: "/assets/concept.webp", alt: "", removeAttribute() {}, dataset: {} };
  const concept = { hidden: false };
  const mainButton = {
    querySelector: (selector) => selector === "img" ? image : selector === "span" ? concept : null,
    setAttribute(name, value) { this[name] = value; },
    dataset: {},
  };
  const fields = new Map([
    ["[data-accommodation-title]", { textContent: "Published single", querySelector: () => null }],
    ["[data-accommodation-description]", { textContent: "Copy" }],
    ["[data-accommodation-image='0']", mainButton],
  ]);
  const card = {
    dataset: { accommodationCategory: "single", accommodationEditorialSlug: "single" },
    hidden: false,
    matches: (selector) => selector.startsWith("[data-damoon-source-category]"),
    querySelector: (selector) => fields.get(selector) ?? null,
    querySelectorAll: () => [],
    parentElement: null,
  };
  const root = { matches: () => false, querySelectorAll: (selector) => selector.startsWith("[data-damoon-source-category]") ? [card] : [] };
  applyPublishedAccommodationCatalog(root, { categories: [{ slug: "single", visible: true, order: 0, title: "Published single" }] }, "en", [
    { categorySlug: "single", items: [{ src: "/api/hotel/v1/website/media/no-alt", altText: null, sortOrder: 0, slot: "HERO_DESKTOP" }] },
  ]);
  assert.equal(image.src, "/api/hotel/v1/website/media/no-alt", "image is not dropped when alt is null");
  assert.equal(image.alt, "Published single", "alt falls back to the localized category title");
  assert.equal(mainButton["aria-label"], "Published single");
});

test("gallery thumbnails fall back to category title when alt text is whitespace", () => {
  const previousDocument = globalThis.document;
  globalThis.document = {
    createElement(tag) {
      if (tag === "img") return { src: "", alt: "", loading: "" };
      const node = { type: "", dataset: {}, children: [], setAttribute(name, value) { this[name] = value; }, append(...items) { this.children.push(...items); } };
      node.querySelector = (selector) => selector === "img" ? node.children.find((child) => child.src !== undefined) ?? null : null;
      return node;
    },
  };
  try {
  const image = { src: "/assets/concept.webp", alt: "", removeAttribute() {}, dataset: {} };
  const thumbs = { children: [], replaceChildren(...nodes) { this.children = nodes; } };
  const fields = new Map([
    ["[data-accommodation-title]", { textContent: "Quad suite", querySelector: () => null }],
    ["[data-accommodation-description]", { textContent: "Copy" }],
    [".accommodation-card__image img", image],
    ["[data-accommodation-thumbs]", thumbs],
  ]);
  const card = {
    dataset: { accommodationCategory: "quad_suite", accommodationEditorialSlug: "quad_suite" },
    hidden: false,
    matches: (selector) => selector.startsWith("[data-damoon-source-category]"),
    querySelector: (selector) => fields.get(selector) ?? null,
  };
  const root = { matches: () => false, querySelectorAll: (selector) => selector.startsWith("[data-damoon-source-category]") ? [card] : [] };
  applyPublishedAccommodationCatalog(root, { categories: [{ slug: "quad_suite", visible: true, order: 0, title: "Quad suite" }] }, "en", [
    { categorySlug: "quad_suite", items: [
      { src: "/api/hotel/v1/website/media/hero", altText: "Hero", sortOrder: 0, slot: "HERO_DESKTOP" },
      { src: "/api/hotel/v1/website/media/thumb", altText: "  ", sortOrder: 1, slot: "GALLERY" },
    ] },
  ]);
  assert.equal(thumbs.children.length, 1);
  const thumbImage = thumbs.children[0].querySelector("img");
  assert.equal(thumbImage.alt, "Quad suite", "whitespace alt falls back to the category title");
  } finally {
    if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
  }
});

test("explicitly empty gallery renders no gallery and neutral hero (does not restore conceptual image)", () => {
  const previousDocument = globalThis.document;
  globalThis.document = {
    createElement(tag) {
      if (tag === "img") return { src: "", alt: "", loading: "" };
      const node = { type: "", dataset: {}, children: [], setAttribute(name, value) { this[name] = value; }, append(...items) { this.children.push(...items); } };
      node.querySelector = (selector) => selector === "img" ? node.children.find((child) => child.src !== undefined) ?? null : null;
      return node;
    },
  };
  try {
    const image = { src: "/assets/concept.webp", alt: "", removeAttribute() {}, dataset: {} };
    const concept = { hidden: false };
    const mainButton = {
      querySelector: (selector) => selector === "img" ? image : selector === "span" ? concept : null,
      setAttribute(name, value) { this[name] = value; },
      dataset: {},
    };
    const thumbs = { children: [], replaceChildren(...nodes) { this.children = nodes; } };
    const fields = new Map([
      ["[data-accommodation-title]", { textContent: "Quad suite", querySelector: () => null }],
      ["[data-accommodation-description]", { textContent: "Copy" }],
      [".accommodation-card__image img", image],
      [".accommodation-card__image figcaption", concept],
      ["[data-accommodation-image='0']", mainButton],
      ["[data-accommodation-thumbs]", thumbs],
    ]);
    const card = {
      dataset: { accommodationCategory: "quad_suite", accommodationEditorialSlug: "quad_suite" },
      hidden: false,
      matches: (selector) => selector.startsWith("[data-damoon-source-category]"),
      querySelector: (selector) => fields.get(selector) ?? null,
    };
    const root = { matches: () => false, querySelectorAll: (selector) => selector.startsWith("[data-damoon-source-category]") ? [card] : [] };
    applyPublishedAccommodationCatalog(root, { categories: [{ slug: "quad_suite", visible: true, order: 0, title: "Quad suite" }] }, "en", [
      { categorySlug: "quad_suite", items: [] },
    ]);
    assert.equal(image.src, "/assets/concept.webp", "no CMS hero image applied when explicitly cleared");
    assert.equal(concept.hidden, true, "concept label hidden when hero explicitly removed");
    assert.equal(mainButton["aria-label"], "Quad suite", "hero aria uses category title as neutral placeholder");
    assert.equal(thumbs.children.length, 0, "no gallery rendered when explicitly emptied");
  } finally {
    if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
  }
});

test("unconfigured category (not listed in roomGalleries) keeps static conceptual fallback", () => {
  const previousDocument = globalThis.document;
  globalThis.document = {
    createElement(tag) {
      if (tag === "img") return { src: "", alt: "", loading: "" };
      const node = { type: "", dataset: {}, children: [], setAttribute(name, value) { this[name] = value; }, append(...items) { this.children.push(...items); } };
      node.querySelector = (selector) => selector === "img" ? node.children.find((child) => child.src !== undefined) ?? null : null;
      return node;
    },
  };
  try {
    const image = { src: "/assets/concept.webp", alt: "", removeAttribute() {}, dataset: {} };
    const concept = { hidden: false };
    const mainButton = {
      querySelector: (selector) => selector === "img" ? image : selector === "span" ? concept : null,
      setAttribute(name, value) { this[name] = value; },
      dataset: {},
    };
    const thumbs = { children: [], replaceChildren(...nodes) { this.children = nodes; } };
    const fields = new Map([
      ["[data-accommodation-title]", { textContent: "Quad suite", querySelector: () => null }],
      ["[data-accommodation-description]", { textContent: "Copy" }],
      [".accommodation-card__image img", image],
      [".accommodation-card__image figcaption", concept],
      ["[data-accommodation-thumbs]", thumbs],
    ]);
    const card = {
      dataset: { accommodationCategory: "quad_suite", accommodationEditorialSlug: "quad_suite" },
      hidden: false,
      matches: (selector) => selector.startsWith("[data-damoon-source-category]"),
      querySelector: (selector) => fields.get(selector) ?? null,
    };
    const root = { matches: () => false, querySelectorAll: (selector) => selector.startsWith("[data-damoon-source-category]") ? [card] : [] };
    // quad_suite NOT listed in roomGalleries => unconfigured => static fallback preserved.
    applyPublishedAccommodationCatalog(root, { categories: [{ slug: "quad_suite", visible: true, order: 0, title: "Quad suite" }] }, "en", []);
    assert.equal(image.src, "/assets/concept.webp", "static fallback preserved for unconfigured category");
    assert.equal(concept.hidden, false, "concept image remains visible for unconfigured category");
    assert.equal(thumbs.children.length, 0, "thumbs untouched for unconfigured category (server-rendered lobby remains)");
    assert.equal(card.hidden, false, "unconfigured category card remains visible");
  } finally {
    if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
  }
});

// ---------------------------------------------------------------------------
// Operational room-type media (`/api/hotel/v1/room-type-media`), independent of the
// Website Studio publication. Damoon's HOME publication is revoked, so this is the path
// that actually feeds the public room pages.
// ---------------------------------------------------------------------------
function operationalCard(slug) {
  // The rendered card wraps the image in a <button>, never a <picture> (A03).
  const button = { tagName: "BUTTON", dataset: { accommodationImage: "0" }, hidden: false, setAttribute() {}, removeAttribute() {}, querySelector: () => null, querySelectorAll: () => [], insertBefore(node) { this.children.unshift(node); node.parentElement = this; }, children: [] };
  const image = { src: "/assets/room-concept-1.webp", alt: "", loading: "lazy", hidden: false, parentElement: button, removeAttribute() {}, setAttribute() {} };
  button.children.push(image);
  button.querySelector = (selector) => (selector === "img" ? image : selector === "span" ? concept : null);
  const concept = { hidden: false };
  const thumbs = { children: [], replaceChildren(...nodes) { this.children = nodes; } };
  return {
    dataset: { accommodationCategory: slug, accommodationEditorialSlug: slug },
    hidden: false, matches: () => false, image, concept, button, thumbs,
    querySelector: (selector) => selector === "[data-accommodation-image='0']" ? button : selector === "[data-accommodation-thumbs]" ? thumbs : selector === "[data-accommodation-title]" ? { textContent: "اتاق یک نفره" } : null,
    document: undefined,
    querySelectorAll: (selector) => selector.startsWith("[data-damoon-source-category]") ? [] : [],
  };
}

// Minimal DOM so gallery thumbnails can be built the way the browser does it.
function installDocument() {
  const previous = globalThis.document;
  globalThis.document = {
    createElement(tag) {
      const attributes = new Map();
      const element = {
        tagName: tag.toUpperCase(), dataset: {}, children: [], attributes,
        append(child) { this.children.push(child); child.parentElement = this; },
        removeAttribute(name) { attributes.delete(name); delete this[name]; },
        setAttribute(name, value) { attributes.set(name, String(value)); this[name] = String(value); },
        getAttribute(name) { return attributes.has(name) ? attributes.get(name) : null; },
        querySelectorAll(selector) {
          const key = selector.match(/^source\[data-([a-z-]+)="true"\]$/)?.[1];
          const prop = key ? key.replace(/-([a-z])/g, (_, c) => c.toUpperCase()) : null;
          return prop ? this.children.filter((child) => child.tagName === "SOURCE" && child.dataset[prop] === "true") : [];
        },
        querySelector() { return null; },
        insertBefore(node, reference) {
          const at = reference ? this.children.indexOf(reference) : -1;
          if (at >= 0) this.children.splice(at, 0, node); else this.children.push(node);
          node.parentElement = this;
        },
      };
      return element;
    },
  };
  return () => { if (previous === undefined) delete globalThis.document; else globalThis.document = previous; };
}

function operationalRoot(cards) {
  return {
    matches: () => false,
    querySelectorAll: (selector) => selector.startsWith("[data-damoon-source-category]") ? cards : [],
  };
}

test("P01 every verified production RoomType slug resolves to its public card", async () => {
  const { applyRoomTypeMedia } = await import("../accommodation.js");
  const restore = installDocument();
  const mapping = [
    ["single", "single-room"], ["double", "double-room"], ["twin", "twin-room"],
    ["triple_suite", "triple-suite"], ["quad_suite", "quadruple-suite"], ["quint_suite", "quintuple-suite"],
    ["royal", "royal-apartment"], ["vip", "special-one-bedroom-suite"],
  ];
  for (const [sourceCode, slug] of mapping) {
    const card = operationalCard(sourceCode);
    card.dataset.accommodationEditorialSlug = "";
    const applied = applyRoomTypeMedia(operationalRoot([card]), [{
      roomTypeSlug: slug, migrated: true,
      items: [{ src: "/api/media/org/tenants/org/uploads/hero.webp", slot: "HERO_DESKTOP", sortOrder: 0, altText: { fa: "اتاق" } }],
    }], "fa");
    assert.equal(applied, true, `${sourceCode} must resolve the operational slug ${slug}`);
    assert.equal(card.image.src, "/api/media/org/tenants/org/uploads/hero.webp");
  }
  restore();
});

test("P01 the eight public room URLs still resolve", async () => {
  const { roomForPath } = await import("../content.js");
  // `roomForPath` is the single resolver the public router uses; every verified URL must land on
  // a room, so changing the editorial slug map can never break a public link.
  // The eight published URLs (EIGHT-PAGE-MAPPING.local.md), exactly as linked on the site.
  for (const path of ["/rooms/single", "/rooms/double", "/rooms/twin", "/rooms/suite-3-person", "/rooms/suite-4-person", "/rooms/suite-5-person", "/rooms/royal-apartment", "/rooms/vip-suite"]) {
    assert.ok(roomForPath(path), `${path} must resolve`);
  }
  for (const legacy of ["/rooms/single-room", "/rooms/vip-suite", "/rooms/suite-3-person", "/rooms/suite-4-person", "/rooms/suite-5-person"]) {
    assert.ok(roomForPath(legacy), `${legacy} must keep resolving through the alias map`);
  }
});

test("P05 a mobile hero never replaces the desktop hero", async () => {
  const { applyRoomTypeMedia } = await import("../accommodation.js");
  const restore = installDocument();
  const card = operationalCard("single");
  applyRoomTypeMedia(operationalRoot([card]), [{
    roomTypeSlug: "single-room", migrated: true,
    items: [
      { src: "/api/media/org/tenants/org/uploads/desktop.webp", slot: "HERO_DESKTOP", sortOrder: 0, altText: { fa: "دسکتاپ" } },
      { src: "/api/media/org/tenants/org/uploads/mobile.webp", slot: "HERO_MOBILE", sortOrder: 0, altText: { fa: "موبایل" } },
    ],
  }], "fa");
  // The overlay creates the <picture> itself: the button is the rendered parent.
  const picture = card.image.parentElement;
  assert.equal(picture.tagName, "PICTURE");
  const source = picture.children.find((child) => child.tagName === "SOURCE");
  assert.ok(source, "a <source> is inserted for the mobile hero");
  assert.equal(source.getAttribute("media"), "(max-width: 640px)");
  assert.equal(source.getAttribute("srcset"), "/api/media/org/tenants/org/uploads/mobile.webp");
  assert.equal(source.dataset.altText, "موبایل", "the mobile alt text travels with the source");
  assert.equal(card.image.src, "/api/media/org/tenants/org/uploads/desktop.webp", "the desktop hero is untouched");
  restore();
});

test("A03 the mobile hero lives in a real <picture>, not in the button", async () => {
  const { applyRoomTypeMedia } = await import("../accommodation.js");
  const restore = installDocument();
  const card = operationalCard("single");
  // The rendered parent of the hero image is a <button>, exactly as the card markup has it.
  const button = { tagName: "BUTTON", dataset: {}, children: [card.image], querySelector: () => null, querySelectorAll: () => [], insertBefore(node) { this.children.unshift(node); node.parentElement = this; } };
  card.image.parentElement = button;
  applyRoomTypeMedia(operationalRoot([card]), [{
    roomTypeSlug: "single-room", migrated: true,
    items: [
      { src: "/api/media/org/tenants/org/uploads/desktop.webp", slot: "HERO_DESKTOP", sortOrder: 0, altText: { fa: "دسکتاپ" } },
      { src: "/api/media/org/tenants/org/uploads/mobile.webp", slot: "HERO_MOBILE", sortOrder: 0, altText: { fa: "موبایل" } },
    ],
  }], "fa");
  const picture = button.children.find((child) => child.tagName === "PICTURE");
  assert.ok(picture, "a <picture> is created inside the button");
  const source = picture.children.find((child) => child.tagName === "SOURCE");
  assert.equal(source.getAttribute("media"), "(max-width: 640px)");
  assert.equal(source.getAttribute("srcset"), "/api/media/org/tenants/org/uploads/mobile.webp");
  assert.equal(source.dataset.altText, "موبایل");
  assert.equal(card.image.alt, "دسکتاپ", "the desktop image keeps the desktop alt text");
  assert.equal(card.image.src, "/api/media/org/tenants/org/uploads/desktop.webp");
  restore();
});

test("A04 valid media after a clear restores the image, button, thumbnails and dialog", async () => {
  const { applyRoomTypeMedia } = await import("../accommodation.js");
  const restore = installDocument();
  const card = operationalCard("single");
  const dialogImage = { src: "", alt: "", hidden: false, removeAttribute(name) { delete this[name]; }, setAttribute() {} };
  const root = { matches: () => false, querySelectorAll: (selector) => selector.startsWith("[data-damoon-source-category]") ? [card] : [] };
  // 1) clear it
  applyRoomTypeMedia(root, [{ roomTypeSlug: "single-room", migrated: true, items: [] }], "fa");
  assert.equal(card.image.hidden, true);
  assert.equal(card.button.hidden, true);
  assert.equal(card.thumbs.hidden, true);
  // 2) configure it again
  applyRoomTypeMedia(root, [{
    roomTypeSlug: "single-room", migrated: true,
    items: [
      { src: "/api/media/org/tenants/org/uploads/a.webp", slot: "HERO_DESKTOP", sortOrder: 0, altText: { fa: "الف" } },
      { src: "/api/media/org/tenants/org/uploads/b.webp", slot: "GALLERY", sortOrder: 0, altText: { fa: "ب" } },
    ],
  }], "fa");
  assert.equal(card.image.hidden, false, "the hero image is visible again");
  assert.equal(card.button.hidden, false, "the lightbox trigger works again");
  assert.equal(card.thumbs.hidden, false, "the thumbnail strip is visible again");
  assert.equal(card.image.src, "/api/media/org/tenants/org/uploads/a.webp");
  assert.equal(card.thumbs.children.length, 1);
  restore();
});

test("A04 an obsolete responsive source is removed when the new gallery has no mobile hero", async () => {
  const { applyRoomTypeMedia } = await import("../accommodation.js");
  const restore = installDocument();
  const card = operationalCard("single");
  const root = { matches: () => false, querySelectorAll: (selector) => selector.startsWith("[data-damoon-source-category]") ? [card] : [] };
  applyRoomTypeMedia(root, [{ roomTypeSlug: "single-room", migrated: true, items: [
    { src: "/api/media/org/tenants/org/uploads/d.webp", slot: "HERO_DESKTOP", sortOrder: 0, altText: {} },
    { src: "/api/media/org/tenants/org/uploads/m.webp", slot: "HERO_MOBILE", sortOrder: 0, altText: {} },
  ] }], "fa");
  const picture = card.image.parentElement;
  assert.equal(picture.children.filter((child) => child.tagName === "SOURCE").length, 1);
  applyRoomTypeMedia(root, [{ roomTypeSlug: "single-room", migrated: true, items: [
    { src: "/api/media/org/tenants/org/uploads/d2.webp", slot: "HERO_DESKTOP", sortOrder: 0, altText: {} },
  ] }], "fa");
  assert.equal(picture.children.filter((child) => child.tagName === "SOURCE").length, 0, "no stale mobile source survives");
  restore();
});

test("P07 only canonical tenant-disk media URLs are accepted", async () => {
  const { isCanonicalRoomTypeMediaSrc } = await import("../accommodation.js");
  assert.equal(isCanonicalRoomTypeMediaSrc("/api/media/org1/tenants/org1/uploads/a.webp"), true);
  assert.equal(isCanonicalRoomTypeMediaSrc("/api/media/org1/tenants/org2/uploads/a.webp"), false, "cross-tenant path");
  assert.equal(isCanonicalRoomTypeMediaSrc("https://evil.example/api/media/org1/tenants/org1/uploads/a.webp"), false, "absolute host");
  assert.equal(isCanonicalRoomTypeMediaSrc("/api/media/org1/tenants/org1/uploads/../secret"), false);
  assert.equal(isCanonicalRoomTypeMediaSrc("/assets/room-concept-1.webp"), false);
  assert.equal(isCanonicalRoomTypeMediaSrc("/uploads/a.webp"), false, "legacy shape is not served by this overlay");
});

test("operational media replaces the concept image and builds the gallery", async () => {
  const { applyRoomTypeMedia } = await import("../accommodation.js");
  const restore = installDocument();
  const card = operationalCard("single");
  const applied = applyRoomTypeMedia(operationalRoot([card]), [{
    roomTypeSlug: "single",
    migrated: true,
    items: [
      { src: "/api/media/org/tenants/org/uploads/hero.webp", slot: "HERO_DESKTOP", sortOrder: 0, altText: { fa: "اتاق" } },
      { src: "/api/media/org/tenants/org/uploads/g1.webp", slot: "GALLERY", sortOrder: 0, altText: {} },
    ],
  }], "fa");
  assert.equal(applied, true);
  assert.equal(card.image.src, "/api/media/org/tenants/org/uploads/hero.webp");
  assert.equal(card.image.alt, "اتاق");
  assert.equal(card.concept.hidden, true, "the concept caption is removed once a real image is shown");
  assert.equal(card.thumbs.children.length, 1);
  assert.equal(card.thumbs.children[0].children[0].src, "/api/media/org/tenants/org/uploads/g1.webp");
  restore();
});

test("an unconfigured gallery keeps the site's static imagery exactly as it is", async () => {
  const { applyRoomTypeMedia } = await import("../accommodation.js");
  const card = operationalCard("single");
  applyRoomTypeMedia(operationalRoot([card]), [{ roomTypeSlug: "single", migrated: false, items: [] }], "fa");
  assert.equal(card.image.src, "/assets/room-concept-1.webp", "static imagery is preserved until a manager configures the gallery");
  assert.equal(card.concept.hidden, false);
  assert.equal(card.thumbs.children.length, 0, "the markup's own thumbnails are untouched");
});

test("P04 an intentionally cleared gallery removes the concept image, caption and lightbox", async () => {
  const { applyRoomTypeMedia } = await import("../accommodation.js");
  const card = operationalCard("single");
  applyRoomTypeMedia(operationalRoot([card]), [{ roomTypeSlug: "single-room", migrated: true, items: [] }], "fa");
  // Never present an undisclosed concept image as real hotel photography: the image goes too.
  assert.equal(card.image.hidden, true, "the concept image itself is removed");
  assert.equal(card.image.src, undefined, "its src is dropped");
  assert.equal(card.image.alt, "");
  assert.equal(card.concept.hidden, true);
  assert.equal(card.button.hidden, true, "the lightbox trigger is removed");
  assert.equal(card.button.dataset.accommodationImage, undefined, "no lightbox index remains");
  assert.equal(card.thumbs.children.length, 0, "the gallery is emptied, not restored");
  assert.equal(card.thumbs.hidden, true, "an empty gallery exposes no thumbnail strip");
});

test("operational media rejects foreign URLs and unknown room types", async () => {
  const { applyRoomTypeMedia } = await import("../accommodation.js");
  const card = operationalCard("single");
  // A gallery whose only image is not an operational media URL must never replace anything.
  // (`migrated: false` so the intentional-clear path cannot apply either.)
  const foreignOnly = applyRoomTypeMedia(operationalRoot([card]), [
    { roomTypeSlug: "single", migrated: false, items: [{ src: "https://evil.example/x.webp", slot: "HERO_DESKTOP", sortOrder: 0, altText: {} }] },
  ], "fa");
  assert.equal(foreignOnly, false);
  assert.equal(card.image.src, "/assets/room-concept-1.webp");
  // twin-window is deliberately unmapped, so its gallery is ignored even though it is well formed.
  const unmapped = applyRoomTypeMedia(operationalRoot([operationalCard("twin")]), [
    { roomTypeSlug: "twin-window", migrated: true, items: [{ src: "/api/media/org/tenants/org/uploads/x.webp", slot: "HERO_DESKTOP", sortOrder: 0, altText: {} }] },
  ], "fa");
  assert.equal(unmapped, false, "twin-window stays independent and unmapped");
  assert.equal(card.image.src, "/assets/room-concept-1.webp", "a non-operational URL never reaches the page");
  assert.equal(applyRoomTypeMedia(null, []), false);
});

test("A01/A02 the rendered detail page carries the operational slug for all eight pages", async () => {
  const { renderAccommodation } = await import("../accommodation.js");
  const { damoonPhysicalCategorySummary } = await import("../real-accommodation-data.js");
  const expected = {
    single: "single-room", double: "double-room", twin: "twin-room",
    "suite-3-person": "triple-suite", "suite-4-person": "quadruple-suite", "suite-5-person": "quintuple-suite",
    "royal-apartment": "royal-apartment", "vip-suite": "special-one-bedroom-suite",
  };
  assert.equal(damoonPhysicalCategorySummary.length, 8, "eight physical room types");
  for (const category of damoonPhysicalCategorySummary) {
    const html = renderAccommodation({ path: `/rooms/${category.detailSlug}`, locale: "fa", site: { phone: "0", phoneDisplay: "0" }, routeHref: (p) => p, stayHref: (p) => p, escapeHtml: (v) => String(v) });
    assert.ok(html, `/rooms/${category.detailSlug} must render`);
    assert.match(html, new RegExp(`data-accommodation-detail-slug="${expected[category.detailSlug]}"`), `${category.detailSlug} -> ${expected[category.detailSlug]}`);
    assert.match(html, /data-accommodation-image="0"/, "the hero is a lightbox control");
  }
});
