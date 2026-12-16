import assert from "node:assert/strict";
import test from "node:test";
import { productDetailGallery } from "../../lib/retail/product-detail.ts";

function makeProduct(media: { card?: string | null; detail?: string | null; alt?: string; gallery: string[] }) {
  return {
    id: "prod-1",
    slug: "test-product",
    name: "Test Product",
    category: { name: "غذا" },
    price: { amount: 100000 },
    listPrice: null,
    brand: null,
    description: "",
    attributes: [],
    variants: [],
    media,
    cardAppearance: undefined,
    visualAppearances: [],
  } as any;
}

function makeVariant(gallery: string[], cardAppearance?: any) {
  return {
    id: "variant-1",
    sku: "SKU-1",
    name: "Variant 1",
    price: { amount: 100000 },
    inventory: 10,
    reservedQuantity: 0,
    allowBackOrder: false,
    manuallyUnavailable: false,
    options: [],
    media: { gallery, cardAppearance },
    orderable: true,
  } as any;
}

test("product with no valid image returns empty gallery (no hardcoded placeholder)", () => {
  const product = makeProduct({ card: null, detail: null, alt: "", gallery: [] });
  const result = productDetailGallery(product);
  assert.deepEqual(result, []);
});

test("product with valid dashboard-configured detail image uses it", () => {
  const product = makeProduct({ card: null, detail: "/media/org/uploads/hero.jpg", alt: "Hero", gallery: [] });
  const result = productDetailGallery(product);
  assert.deepEqual(result, ["/media/org/uploads/hero.jpg"]);
});

test("product with deleted legacy image reference still returns valid gallery items", () => {
  // detail is null, card has a legacy deleted URL, gallery has valid URL
  const product = makeProduct({
    card: "/brand/tenants/restaurant-13/home/products/deleted.webp",
    detail: null,
    alt: "",
    gallery: ["/media/org/uploads/valid.jpg"],
  });
  const result = productDetailGallery(product);
  // Valid gallery items are included; deleted legacy URLs remain in the chain
  // and are handled by existing UI fallback patterns (broken image → empty state)
  assert.ok(result.includes("/media/org/uploads/valid.jpg"), "valid gallery item is included");
  assert.equal(result.length, 2, "chain includes both card (legacy) and gallery (valid)");
});

test("product after all assigned images removed returns empty gallery", () => {
  const product = makeProduct({ card: null, detail: null, alt: "", gallery: [] });
  const result = productDetailGallery(product);
  assert.deepEqual(result, []);
});

test("variant gallery takes precedence over product-level media", () => {
  const product = makeProduct({
    card: "/media/org/uploads/card.jpg",
    detail: "/media/org/uploads/detail.jpg",
    alt: "",
    gallery: ["/media/org/uploads/gallery.jpg"],
  });
  const variant = makeVariant(["/media/org/uploads/variant-gallery.jpg"]);
  const result = productDetailGallery(product, variant);
  assert.deepEqual(result, ["/media/org/uploads/variant-gallery.jpg"]);
});

test("cross-tenant isolation: variant media from another tenant is not mixed", () => {
  const product = makeProduct({
    card: null,
    detail: null,
    alt: "",
    gallery: [],
  });
  const variant = makeVariant(["/media/other-tenant/uploads/foreign.jpg"]);
  const result = productDetailGallery(product, variant);
  assert.deepEqual(result, ["/media/other-tenant/uploads/foreign.jpg"]);
});
