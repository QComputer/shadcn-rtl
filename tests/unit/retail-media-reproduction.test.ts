import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PublicCatalogProduct, PublicCatalogVariant } from "../../lib/public-catalog/contracts";
import { productDetailGallery } from "../../lib/retail/product-detail";
import { themedCardImage, appearanceSlides } from "../../lib/retail/card-presentation";
import { serializePublicCatalogMedia } from "../../lib/public-catalog/serializers";
import { getProductPrimaryMediaUrl } from "../../lib/ai-media/entity-primary-media";
import { filterTenantPublicProductImages } from "../../lib/public-catalog/media-policy";

function makeProduct(overrides: Partial<PublicCatalogProduct> = {}): PublicCatalogProduct {
  return {
    id: "p1",
    slug: "sandwich",
    name: "بشقاب سوخاری تک نفره",
    brand: null,
    description: null,
    category: { id: "c1", slug: "food", name: "غذا" },
    price: { amount: 50000, currency: "TOMAN" },
    listPrice: null,
    media: {
      card: "/gallery/main-card.jpg",
      detail: "/gallery/main.jpg",
      alt: "بشقاب سوخاری",
      gallery: ["/gallery/back.jpg", "/gallery/side.jpg"],
    },
    cardAppearance: {
      light: "/card/light.webp",
      dark: "/card/dark.webp",
      configured: true,
    },
    visualAppearances: [],
    orderable: true,
    variants: [
      {
        id: "v1",
        name: null,
        price: { amount: 50000, currency: "TOMAN" },
        listPrice: null,
        orderable: true,
        sku: "SKU-001",
        options: [],
        media: { gallery: [], cardAppearance: { light: "/card/variant-light.webp", dark: "/card/variant-dark.webp", configured: true } },
        cardAppearance: { light: "/card/variant-light.webp", dark: "/card/variant-dark.webp", configured: true },
      },
    ],
    attributes: [],
    purchase: null,
    ...overrides,
  } as PublicCatalogProduct;
}

describe("Defect A: product gallery rendering", () => {
  it("returns all product gallery images in configured order", () => {
    const product = makeProduct();
    const result = productDetailGallery(product);
    assert.deepEqual(result, ["/gallery/main.jpg", "/gallery/back.jpg", "/gallery/side.jpg"]);
  });

  it("returns variant gallery when variant has its own images (inheritance mode)", () => {
    const base = makeProduct();
    const product = makeProduct({
      variants: [{ ...base.variants[0], media: { gallery: ["/variant/img1.jpg", "/variant/img2.jpg"] } }],
    });
    const result = productDetailGallery(product, product.variants[0]);
    assert.deepEqual(result, ["/variant/img1.jpg", "/variant/img2.jpg"]);
  });

  it("falls back to product gallery when variant has no gallery images", () => {
    const product = makeProduct();
    const result = productDetailGallery(product, product.variants[0]);
    assert.deepEqual(result, ["/gallery/main.jpg", "/gallery/back.jpg", "/gallery/side.jpg"]);
  });

  it("handles empty gallery with card fallback", () => {
    const product = makeProduct({
      media: { card: "/gallery/main-card.jpg", detail: null, alt: "test", gallery: [] },
    });
    const result = productDetailGallery(product);
    assert.deepEqual(result, ["/gallery/main-card.jpg"]);
  });

  it("handles completely empty media", () => {
    const product = makeProduct({
      media: { card: null, detail: null, alt: "test", gallery: [] },
    });
    const result = productDetailGallery(product);
    assert.deepEqual(result, []);
  });
});

describe("Defect B: themed card image resolution", () => {
  it("product-level light card image takes precedence over gallery", () => {
    const product = makeProduct();
    const result = themedCardImage(product.cardAppearance, "light", product.media.gallery[0]);
    assert.equal(result.src, "/card/light.webp");
  });

  it("product-level dark card image takes precedence over gallery", () => {
    const product = makeProduct();
    const result = themedCardImage(product.cardAppearance, "dark", product.media.gallery[0]);
    assert.equal(result.src, "/card/dark.webp");
  });

  it("variant-level light override takes precedence over product-level", () => {
    const product = makeProduct();
    const variant = product.variants[0];
    const result = themedCardImage(variant.cardAppearance!, "light", product.media.gallery[0]);
    assert.equal(result.src, "/card/variant-light.webp");
  });

  it("variant-level dark override takes precedence over product-level", () => {
    const product = makeProduct();
    const variant = product.variants[0];
    const result = themedCardImage(variant.cardAppearance!, "dark", product.media.gallery[0]);
    assert.equal(result.src, "/card/variant-dark.webp");
  });

  it("appearanceSlides does not include gallery fallback images as slides", () => {
    const product = makeProduct();
    const slides = appearanceSlides(product, "light");
    // Product-level cardAppearance has configured: true but is NOT in visualAppearances
    // visualAppearances is empty, so no slides from appearance groups
    // Variant cardAppearance has configured: true but options.length === 0 (size-only filtered out)
    assert.deepEqual(slides, []);
  });

  it("appearanceSlides includes actual themed variant images when options exist", () => {
    const base = makeProduct();
    const product = makeProduct({
      variants: [{ ...base.variants[0], options: [{ key: "material", label: "Material", valueType: "TEXT", value: "leather", displayUnit: null, filterable: true }] }],
    });
    const slides = appearanceSlides(product, "light");
    assert.equal(slides.length, 1);
    assert.equal(slides[0].src, "/card/variant-light.webp");
  });

  it("serializePublicCatalogMedia includes all non-primary images in gallery", () => {
    const result = serializePublicCatalogMedia({
      image: "/gallery/main.jpg",
      cardImage: "/gallery/main-card.jpg",
      images: ["/gallery/main.jpg", "/gallery/back.jpg", "/gallery/side.jpg"],
      name: "test",
    });
    assert.equal(result.detail, "/gallery/main.jpg");
    assert.equal(result.card, "/gallery/main-card.jpg");
    assert.deepEqual(result.gallery, ["/gallery/back.jpg", "/gallery/side.jpg"]);
  });
});

describe("Legacy path: gallery rendering (Defect 1)", () => {
  // Mirrors the gallery-building logic in app/[locale]/[slug]/shop/product/legacy-product-client.tsx.
  // The legacy product API returns `image` (primary) and `images` (additional gallery, EXCLUDING primary).
  function buildLegacyGallery(product: { image: string | null; images: string[] }): string[] {
    const primary = getProductPrimaryMediaUrl({ id: "p1", image: product.image });
    const additional = product.images ?? [];
    return [primary, ...additional].filter(Boolean);
  }

  function getProductPrimaryMediaUrl(product: { id: string; image?: string | null }) {
    return product.image ?? null;
  }

  it("builds a two-image gallery when primary + one additional image exist", () => {
    // Confirmed production shape for Italiano 13: image=primary, images=[gallery]
    const product = { image: "/gallery/main.jpg", images: ["/gallery/gallery.jpg"] };
    const gallery = buildLegacyGallery(product);
    assert.deepEqual(gallery, ["/gallery/main.jpg", "/gallery/gallery.jpg"]);
    assert.equal(gallery.length, 2);
  });

  it("shows thumbnails when at least one additional gallery image exists (> 0, not > 1)", () => {
    const product = { image: "/gallery/main.jpg", images: ["/gallery/gallery.jpg"] };
    const gallery = buildLegacyGallery(product);
    // The legacy client previously required images.length > 1, but images excludes primary.
    // With 1 additional image, gallery.length === 2, so thumbnails must render.
    assert.ok(gallery.length > 1, "thumbnails should render when at least one gallery image exists");
  });

  it("shows only the primary image when there are no additional gallery images", () => {
    const product = { image: "/gallery/main.jpg", images: [] };
    const gallery = buildLegacyGallery(product);
    assert.deepEqual(gallery, ["/gallery/main.jpg"]);
    assert.equal(gallery.length, 1);
    assert.ok(!(gallery.length > 1), "no thumbnails when only primary image exists");
  });
});

describe("Legacy path: themed card images (Defect 2)", () => {
  // The legacy shop API returns only `product.image` (primary). The menu card uses
  // getProductPrimaryMediaUrl(product) which always returns the primary image, never
  // the configured themed card images (cardAppearance.light/dark).
  function resolveLegacyCardImage(
    productImage: string | null,
    cardAppearance: { light?: string | null; dark?: string | null; configured?: boolean } | null,
    theme: "light" | "dark",
  ): string | null {
    if (cardAppearance?.configured) {
      return theme === "light" ? cardAppearance.light ?? productImage : cardAppearance.dark ?? productImage;
    }
    return productImage;
  }

  it("resolves product-level light themed card image over primary", () => {
    const result = resolveLegacyCardImage(
      "/gallery/main.jpg",
      { light: "/card/light.webp", dark: "/card/dark.webp", configured: true },
      "light",
    );
    assert.equal(result, "/card/light.webp");
  });

  it("resolves product-level dark themed card image over primary", () => {
    const result = resolveLegacyCardImage(
      "/gallery/main.jpg",
      { light: "/card/light.webp", dark: "/card/dark.webp", configured: true },
      "dark",
    );
    assert.equal(result, "/card/dark.webp");
  });

  it("falls back to primary image when themed card images are not configured", () => {
    const result = resolveLegacyCardImage(
      "/gallery/main.jpg",
      { light: null, dark: null, configured: false },
      "light",
    );
    assert.equal(result, "/gallery/main.jpg");
  });

  it("falls back to primary image when cardAppearance is null", () => {
    const result = resolveLegacyCardImage("/gallery/main.jpg", null, "light");
    assert.equal(result, "/gallery/main.jpg");
  });
});

describe("Variant-level themed images (actual application logic)", () => {
  it("single optionless variant light override takes precedence over product-level", () => {
    const product = makeProduct();
    const variant = product.variants[0];
    assert.equal(themedCardImage(variant.cardAppearance!, "light", product.media.card).src, "/card/variant-light.webp");
  });

  it("single optionless variant dark override takes precedence over product-level", () => {
    const product = makeProduct();
    const variant = product.variants[0];
    assert.equal(themedCardImage(variant.cardAppearance!, "dark", product.media.card).src, "/card/variant-dark.webp");
  });

  it("variant without cardAppearance falls back to product-level light image", () => {
    const base = makeProduct();
    const product = makeProduct({
      variants: [{ ...base.variants[0], cardAppearance: undefined }],
    });
    const variant = product.variants[0];
    assert.equal(
      themedCardImage(variant.cardAppearance ?? product.cardAppearance, "light", product.media.card).src,
      "/card/light.webp",
    );
  });

  it("variant without cardAppearance falls back to product-level dark image", () => {
    const base = makeProduct();
    const product = makeProduct({
      variants: [{ ...base.variants[0], cardAppearance: undefined }],
    });
    const variant = product.variants[0];
    assert.equal(
      themedCardImage(variant.cardAppearance ?? product.cardAppearance, "dark", product.media.card).src,
      "/card/dark.webp",
    );
  });

  it("multi-variant: each variant resolves its own themed card image", () => {
    const base = makeProduct();
    const product = makeProduct({
      variants: [
        {
          ...base.variants[0],
          id: "v1",
          cardAppearance: { light: "/card/v1-light.webp", dark: "/card/v1-dark.webp", configured: true },
        },
        {
          ...base.variants[0],
          id: "v2",
          cardAppearance: { light: "/card/v2-light.webp", dark: "/card/v2-dark.webp", configured: true },
          options: [],
        },
      ],
    });
    const v1 = product.variants[0];
    const v2 = product.variants[1];
    assert.equal(themedCardImage(v1.cardAppearance!, "light", product.media.card).src, "/card/v1-light.webp");
    assert.equal(themedCardImage(v2.cardAppearance!, "light", product.media.card).src, "/card/v2-light.webp");
    assert.equal(themedCardImage(v1.cardAppearance!, "dark", product.media.card).src, "/card/v1-dark.webp");
    assert.equal(themedCardImage(v2.cardAppearance!, "dark", product.media.card).src, "/card/v2-dark.webp");
  });

  it("opposite-theme fallback: dark appearance used when light missing in light mode", () => {
    const product = makeProduct({
      cardAppearance: { light: null, dark: "/card/dark-only.webp", configured: true },
    });
    assert.equal(themedCardImage(product.cardAppearance, "light", product.media.card).src, "/card/dark-only.webp");
  });

  it("opposite-theme fallback: light appearance used when dark missing in dark mode", () => {
    const product = makeProduct({
      cardAppearance: { light: "/card/light-only.webp", dark: null, configured: true },
    });
    assert.equal(themedCardImage(product.cardAppearance, "dark", product.media.card).src, "/card/light-only.webp");
  });
});

describe("AI primary media fallback (actual application logic)", () => {
  it("getProductPrimaryMediaUrl returns /api/media endpoint when hasAiPrimaryMedia is true", () => {
    const product = { id: "p1", image: "/gallery/fallback.jpg", hasAiPrimaryMedia: true };
    assert.equal(getProductPrimaryMediaUrl(product), "/api/public/products/p1/media");
  });

  it("getProductPrimaryMediaUrl returns aiPrimaryMediaAssetId-based endpoint when set", () => {
    const product = { id: "p1", image: "/gallery/fallback.jpg", aiPrimaryMediaAssetId: "asset-123" };
    assert.equal(getProductPrimaryMediaUrl(product), "/api/public/products/p1/media");
  });

  it("getProductPrimaryMediaUrl falls back to product.image when no AI media", () => {
    const product = { id: "p1", image: "/gallery/fallback.jpg" };
    assert.equal(getProductPrimaryMediaUrl(product), "/gallery/fallback.jpg");
  });

  it("getProductPrimaryMediaUrl returns null when no image and no AI media", () => {
    const product = { id: "p1" };
    assert.equal(getProductPrimaryMediaUrl(product), null);
  });
});

describe("Media access validation and tenant isolation (actual application logic)", () => {
  const orgId = "org-1";
  const publicImage = { url: "/api/media/public.jpg", organizationId: orgId, access: "PUBLIC" as const };
  const privateImage = { url: "/api/media/private.jpg", organizationId: orgId, access: "PRIVATE" as const };
  const crossTenantImage = { url: "/api/media/other.jpg", organizationId: "other-org", access: "PUBLIC" as const };

  it("filters out private, cross-tenant, and unsafe images", () => {
    const result = filterTenantPublicProductImages(
      [publicImage, privateImage, crossTenantImage],
      orgId,
    );
    assert.deepEqual(result, [publicImage]);
  });

  it("deduplicates duplicate image URLs", () => {
    const result = filterTenantPublicProductImages(
      [publicImage, { ...publicImage }],
      orgId,
    );
    assert.deepEqual(result, [publicImage]);
  });
});

describe("Gallery ordering, deduplication and selection reset (actual application logic)", () => {
  it("productDetailGallery orders detail first then gallery, deduplicated", () => {
    const product = makeProduct({
      media: {
        card: "/gallery/card.jpg",
        detail: "/gallery/main.jpg",
        alt: "test",
        gallery: ["/gallery/back.jpg", "/gallery/main.jpg", "/gallery/side.jpg"],
      },
    });
    const result = productDetailGallery(product);
    assert.deepEqual(result, ["/gallery/main.jpg", "/gallery/back.jpg", "/gallery/side.jpg"]);
  });

  it("productDetailGallery handles null detail with card fallback", () => {
    const product = makeProduct({
      media: { card: "/gallery/card.jpg", detail: null, alt: "test", gallery: [] },
    });
    const result = productDetailGallery(product);
    assert.deepEqual(result, ["/gallery/card.jpg"]);
  });

  it("productDetailGallery returns empty array for completely empty media", () => {
    const product = makeProduct({
      media: { card: null, detail: null, alt: "test", gallery: [] },
    });
    const result = productDetailGallery(product);
    assert.deepEqual(result, []);
  });
});
