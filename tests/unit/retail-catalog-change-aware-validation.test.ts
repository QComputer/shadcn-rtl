import assert from "node:assert/strict";
import { before, mock, test } from "node:test";

class TestApiError extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}

let variantUpdateCalls: Array<{ id: string; data: Record<string, unknown> }> = [];
let productUpdateCalls: Array<{ data: Record<string, unknown> }> = [];
let productFindCalls: number = 0;
let variantFindManyCalls: number = 0;
let shouldThrowOnUpdate = false;

mock.module("@/lib/api-guards", { namedExports: { ApiError: TestApiError } });
mock.module("@/lib/db", { namedExports: { prisma: {
  $transaction: async (callback: (tx: any) => Promise<unknown>) => {
    const tx = {
      productVariant: {
        findMany: async (args: any) => {
          variantFindManyCalls += 1;
          if (args?.where?.id?.in) {
            return args.where.id.in.map((id: string) => ({
              id, inventory: 10, reservedQuantity: 0, sku: "SKU-1", price: 5.00, name: "Variant 1",
              allowBackOrder: false, manuallyUnavailable: false,
            }));
          }
          return [];
        },
        update: async (args: any) => {
          variantUpdateCalls.push({ id: args.where.id, data: args.data });
          if (shouldThrowOnUpdate) throw new TestApiError(400, "update blocked");
          return { id: args.where.id, inventory: args.data.inventory ?? 0 };
        },
        createMany: async () => ({ count: 1 }),
      },
      product: {
        findFirst: async (args: any) => {
          productFindCalls += 1;
          if (args?.where?.id === "prod-active") {
            return { id: "prod-active", name: "Active Product", isActive: true, trackInventory: true, categoryId: "cat-1", basePrice: 10, gallerySettings: null };
          }
          if (args?.where?.id === "prod-draft") {
            return { id: "prod-draft", name: "Draft Product", isActive: false, trackInventory: true, categoryId: "cat-1", basePrice: 10, gallerySettings: null };
          }
          return null;
        },
        count: async () => 1,
        update: async (args: any) => {
          productUpdateCalls.push({ data: args.data });
          return { id: "prod-active", name: "Active Product", isActive: true, categoryId: "cat-1", basePrice: 10, gallerySettings: null, images: [], variants: [], categoryAssignments: [], tagAssignments: [], attributeValues: [], organizationId: "org-1", organizationSlug: "org-1", slug: "test", brand: null, description: null, trackInventory: true, createdAt: new Date(), updatedAt: new Date() };
        },
        findUniqueOrThrow: async () => ({ id: "prod-active", name: "Active Product", isActive: true, categoryId: "cat-1", basePrice: 10, gallerySettings: null, images: [], variants: [], categoryAssignments: [], tagAssignments: [], attributeValues: [], organizationId: "org-1", organizationSlug: "org-1", slug: "test", brand: null, description: null, trackInventory: true, createdAt: new Date(), updatedAt: new Date() }),
      },
      productVariantAttributeValue: {
        deleteMany: async () => undefined,
        createMany: async () => undefined,
      },
      productCategory: {
        findFirst: async () => ({ id: "cat-1", name: "Test Category", isActive: true, organizationId: "org-1" }),
      },
      productCategoryAssignment: {
        findMany: async () => [],
        deleteMany: async () => undefined,
        createMany: async () => undefined,
      },
      productTag: {
        upsert: async () => ({ id: "tag-1" }),
      },
      productTagAssignment: {
        deleteMany: async () => undefined,
        createMany: async () => undefined,
      },
      image: {
        findMany: async () => [],
      },
      retailAttributeDefinition: {
        findMany: async () => [],
        findFirst: async () => null,
      },
      inventoryMovement: {
        createMany: async () => undefined,
      },
      orderItem: {
        findFirst: async () => null,
      },
      $queryRaw: async () => [],
    };
    return callback(tx);
  },
  productVariant: {
    findMany: async () => [],
  },
  product: {
    findFirst: async () => null,
  },
} } });
mock.module("next/cache", { namedExports: { revalidatePath: () => undefined } });
mock.module("@/lib/retail/product-galleries", { namedExports: { readGallerySettings: () => null, saveGallerySettings: async () => undefined, gallerySettingsInputSchema: (() => { const z = require("zod"); return z.object({}).strict().optional(); })(), orderedImages: () => [] } });
mock.module("@/lib/detail-slugs", { namedExports: { buildUniqueDetailSlug: async (slug: string) => slug } });
mock.module("@/lib/custom-domain-routing", { namedExports: { buildOrganizationPublicPath: () => "/shop" } });
mock.module("@/lib/retail/attribute-validation", { namedExports: { validateRetailAttributeValue: (value: unknown) => value } });
mock.module("@/lib/retail/product-taxonomy-utils", { namedExports: { canonicalCategoryIds: (primary: string, ids: string[]) => ids, canonicalTagNames: (names: string[]) => names.map(n => ({ normalizedName: n })) } });
mock.module("@/lib/validators", { namedExports: { createProductCategorySchema: (() => { const z = require("zod"); return z.object({ name: z.string(), slug: z.string().optional(), image: z.string().optional(), darkImage: z.string().optional() }); })(), updateProductCategorySchema: (() => { const z = require("zod"); return z.object({ name: z.string().optional(), slug: z.string().optional(), image: z.string().optional(), darkImage: z.string().optional() }); })() } });

let updateMerchantRetailProduct: typeof import("../../lib/retail/merchant-catalog.server").updateMerchantRetailProduct;

before(async () => {
  ({ updateMerchantRetailProduct } = await import("../../lib/retail/merchant-catalog.server"));
});

const context: any = { organizationId: "org-1", actorUserId: "user-1" };

test("metadata-only save on active product with legacy variants missing SKU/price succeeds", async () => {
  variantUpdateCalls = [];
  productUpdateCalls = [];
  variantFindManyCalls = 0;

  await updateMerchantRetailProduct(context, "user-1", "prod-active", {
    name: "Updated Name",
    description: "New description",
  });

  assert.equal(variantUpdateCalls.length, 0, "no variant updates should be sent for metadata-only save");
  assert.equal(productUpdateCalls.length, 1, "product update should be called once");
  assert.equal(productUpdateCalls[0].data.name, "Updated Name");
  assert.equal(productUpdateCalls[0].data.description, "New description");
});

test("genuine variant SKU change to empty on active product is rejected", async () => {
  variantUpdateCalls = [];
  productUpdateCalls = [];
  shouldThrowOnUpdate = false;

  await assert.rejects(
    () => updateMerchantRetailProduct(context, "user-1", "prod-active", {
      variantUpdates: [{ id: "var-1", sku: "" }],
    }),
    (error: unknown) => error instanceof TestApiError && error.status === 400 && error.message === "Each variant needs a SKU."
  );
});

test("genuine variant price change to <= 0 on active product is rejected", async () => {
  variantUpdateCalls = [];
  productUpdateCalls = [];

  await assert.rejects(
    () => updateMerchantRetailProduct(context, "user-1", "prod-active", {
      variantUpdates: [{ id: "var-1", price: 0 }],
    }),
    (error: unknown) => error instanceof TestApiError && error.status === 400 && error.message === "Each variant needs a valid price greater than zero."
  );
});

test("metadata-only save does not validate unchanged variant SKU/price", async () => {
  variantUpdateCalls = [];
  productUpdateCalls = [];

  await updateMerchantRetailProduct(context, "user-1", "prod-active", {
    name: "Just a name change",
  });

  assert.equal(variantUpdateCalls.length, 0, "no variant updates should be included");
  assert.equal(productUpdateCalls.length, 1);
});

test("explicit publish on active product with variants missing SKU is rejected", async () => {
  variantFindManyCalls = 0;
  productUpdateCalls = [];

  await assert.rejects(
    () => updateMerchantRetailProduct(context, "user-1", "prod-active", {
      isActive: true,
      variantUpdates: [{ id: "var-1", sku: "" }],
    }),
    (error: unknown) => error instanceof TestApiError && error.status === 400
  );
});

test("image removal on active product is rejected", async () => {
  variantUpdateCalls = [];
  productUpdateCalls = [];

  await assert.rejects(
    () => updateMerchantRetailProduct(context, "user-1", "prod-active", {
      imageIds: [],
    }),
    (error: unknown) => error instanceof TestApiError && error.status === 400 && error.message === "Active product must retain at least one public image."
  );
});

test("base price change to 0 on active product is rejected", async () => {
  variantUpdateCalls = [];
  productUpdateCalls = [];

  await assert.rejects(
    () => updateMerchantRetailProduct(context, "user-1", "prod-active", {
      basePrice: 0,
    }),
    (error: unknown) => error instanceof TestApiError && error.status === 400 && error.message === "Active product base price must be greater than zero when variants inherit it."
  );
});

test("metadata-only save on draft product does not validate variants", async () => {
  variantUpdateCalls = [];
  productUpdateCalls = [];

  await updateMerchantRetailProduct(context, "user-1", "prod-draft", {
    name: "Draft update",
  });

  assert.equal(variantUpdateCalls.length, 0);
  assert.equal(productUpdateCalls.length, 1);
  assert.equal(productUpdateCalls[0].data.name, "Draft update");
});

test("new variants on active product without SKU are rejected", async () => {
  variantUpdateCalls = [];
  productUpdateCalls = [];

  await assert.rejects(
    () => updateMerchantRetailProduct(context, "user-1", "prod-active", {
      newVariants: [{ name: "New Variant", sku: "", price: 10, inventory: 5, allowBackOrder: false, options: [], imageIds: [], galleryMode: "OVERRIDE" }],
    }),
    (error: unknown) => error instanceof TestApiError && error.status === 400 && error.message === "New variant on active product needs a SKU."
  );
});

test("new variants on active product without price are rejected", async () => {
  variantUpdateCalls = [];
  productUpdateCalls = [];

  await assert.rejects(
    () => updateMerchantRetailProduct(context, "user-1", "prod-active", {
      newVariants: [{ name: "New Variant", sku: "SKU-NEW", price: null, inventory: 5, allowBackOrder: false, options: [], imageIds: [], galleryMode: "OVERRIDE" }],
    }),
    (error: unknown) => error instanceof TestApiError && error.status === 400 && error.message === "New variant on active product needs a price greater than zero."
  );
});
