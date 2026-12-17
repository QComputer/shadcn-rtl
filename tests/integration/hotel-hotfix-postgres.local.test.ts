/**
 * Focused PostgreSQL acceptance for the Damoon hotfix:
 *   - gallery write metadata mapping and atomic rollback
 *   - virtual-tour hero read/write without a read transaction
 *   - cross-tenant and stale-version guards
 *
 * Guarded: only runs against an explicitly disposable loopback database.
 *   HOTEL_HOTFIX_PG_ACCEPTANCE=1 DATABASE_URL=postgresql://user:pass@127.0.0.1:<port>/<db>
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { PrismaClient } from "@prisma/client";
import {
  getHotelGallery,
  replaceHotelGallery,
} from "@/lib/hotel/management/hotel-gallery.service";
import {
  getVirtualTourHeroMedia,
  replaceVirtualTourHeroMedia,
} from "@/lib/hotel/management/virtual-tour-hero-media.service";
import { ApiError } from "@/lib/api-guards";

const prisma = new PrismaClient();
const suffix = randomUUID().replaceAll("-", "").slice(0, 10);
const slugPrefix = `hhf-${suffix}`;

function assertDisposableTarget() {
  assert.equal(process.env.HOTEL_HOTFIX_PG_ACCEPTANCE, "1", "set HOTEL_HOTFIX_PG_ACCEPTANCE=1 to run this suite");
  const raw = process.env.DATABASE_URL;
  assert.ok(raw, "DATABASE_URL is required");
  const url = new URL(raw);
  assert.equal(url.hostname, "127.0.0.1", "database must be an explicit loopback endpoint");
  const dbName = decodeURIComponent(url.pathname.slice(1));
  assert.match(dbName, /hotfix|retail_hero_test|hpm/i, "database must be task-scoped");
  process.env.DIRECT_URL = raw;
}

type GalleryItemInput = {
  imageId: string;
  sortOrder: number;
  metadata?: { title?: Record<string, string>; description?: Record<string, string>; linkUrl?: string; linkLabel?: Record<string, string>; altText?: Record<string, string> };
};

type Fixture = {
  organizationId: string;
  propertyId: string;
  imageIds: string[];
  principal: { userId: string; role: string; organizationId: string };
  scope: { organizationId: string; propertyId: string };
};

async function createTenant(tag: string): Promise<Fixture> {
  const slug = `${slugPrefix}-${tag}`;
  const organization = await prisma.organization.create({ data: { name: `Hotfix ${tag}`, slug, type: "SHOP", vertical: "HOTEL" } });
  await prisma.organizationCapability.create({ data: { organizationId: organization.id, key: "HOTEL_WEBSITE", status: "ACTIVE", enabledAt: new Date() } });
  const admin = await prisma.user.create({ data: { name: `hhf-${suffix}-${tag}-admin`, email: `${slug}@example.invalid`, password: "disposable-fixture-only", role: "ADMIN", isActive: true } });
  await prisma.organizationMember.create({ data: { organizationId: organization.id, organizationSlug: slug, userId: admin.id, role: "ADMIN", isActive: true } });
  const property = await prisma.hotelProperty.create({ data: { organizationId: organization.id, organizationSlug: slug, slug: `property-${tag}`, name: `Property ${tag}` } });
  const images = await Promise.all(["a", "b", "c", "d"].map((letter) =>
    prisma.image.create({ data: { organizationId: organization.id, filename: `hhf-${tag}-${letter}.png`, mimeType: "image/png", url: `/uploads/hhf-${tag}-${letter}.png`, access: "PUBLIC" } })
  ));
  return {
    organizationId: organization.id,
    propertyId: property.id,
    imageIds: images.map((img) => img.id),
    principal: { userId: admin.id, role: "ADMIN", organizationId: organization.id },
    scope: { organizationId: organization.id, propertyId: property.id },
  };
}

async function cleanup() {
  const organizations = await prisma.organization.findMany({ where: { slug: { startsWith: `${slugPrefix}-` } }, select: { id: true } });
  const organizationIds = organizations.map(({ id }) => id);
  await prisma.auditLog.deleteMany({ where: { organizationId: { in: organizationIds } } });
  await prisma.hotelPropertyGallery.deleteMany({ where: { organizationId: { in: organizationIds } } });
  await prisma.hotelVirtualTourHeroMedia.deleteMany({ where: { organizationId: { in: organizationIds } } });
  await prisma.hotelVirtualTourHeroMediaSettings.deleteMany({ where: { organizationId: { in: organizationIds } } });
  await prisma.hotelProperty.deleteMany({ where: { organizationId: { in: organizationIds } } });
  await prisma.image.deleteMany({ where: { organizationId: { in: organizationIds } } });
  await prisma.organizationCapability.deleteMany({ where: { organizationId: { in: organizationIds } } });
  await prisma.organizationMember.deleteMany({ where: { organizationId: { in: organizationIds } } });
  await prisma.user.deleteMany({ where: { name: { startsWith: `hhf-${suffix}` } } });
  await prisma.organization.deleteMany({ where: { id: { in: organizationIds } } });
}

async function writeGallery(fixture: Fixture, items: GalleryItemInput[], expectedVersion: string) {
  return replaceHotelGallery(fixture.principal, fixture.scope, { expectedVersion, items });
}

test("Damoon hotel hotfix PostgreSQL acceptance", async (t) => {
  assertDisposableTarget();
  await prisma.$connect();
  t.after(async () => { await cleanup(); await prisma.$disconnect(); });

  const fixture = await createTenant("a");
  const other = await createTenant("b");

  // --- Gallery tests: each sets an explicit baseline, order-independent ---

  await t.test("gallery empty save with multilingual metadata round-trips", async () => {
    const empty = await getHotelGallery(fixture.principal, fixture.scope);
    assert.equal(empty.items.length, 0);
    assert.equal(empty.configured, false);

    const saved = await replaceHotelGallery(fixture.principal, fixture.scope, {
      expectedVersion: empty.version,
      items: [
        {
          imageId: fixture.imageIds[0],
          sortOrder: 0,
          metadata: { title: { fa: "اول", en: "First", ar: "أول" }, description: { fa: "توضیح", en: "Description", ar: "الوصف" }, linkUrl: "https://example.com/gallery", linkLabel: { fa: "افزایش", en: "More", ar: "المزيد" }, altText: { fa: "توضیح تصویر", en: "Image description", ar: "وصف الصورة" } },
        },
        { imageId: fixture.imageIds[1], sortOrder: 1, metadata: { title: { fa: "دوم" }, altText: { en: "Second" } } },
      ],
    });
    assert.equal(saved.items.length, 2);
    assert.equal(saved.configured, true);
    assert.deepEqual(saved.items.map((item) => item.sortOrder), [0, 1]);
    assert.equal(saved.items[0].metadata?.title?.fa, "اول");
    assert.equal(saved.items[0].metadata?.description?.ar, "الوصف");
    assert.equal(saved.items[1].metadata?.title?.fa, "دوم");
    assert.equal(await prisma.hotelPropertyGallery.count({ where: fixture.scope }), 2);
    assert.equal(await prisma.auditLog.count({ where: { organizationId: fixture.organizationId, entityType: "HotelPropertyGallery", entityId: fixture.propertyId, action: "UPDATE" } }), 1);
  });

  await t.test("gallery saves four images with empty metadata and altText preserving order", async () => {
    const empty = await getHotelGallery(fixture.principal, fixture.scope);
    const saved = await replaceHotelGallery(fixture.principal, fixture.scope, {
      expectedVersion: empty.version,
      items: [
        { imageId: fixture.imageIds[0], sortOrder: 0 },
        { imageId: fixture.imageIds[1], sortOrder: 1 },
        { imageId: fixture.imageIds[2], sortOrder: 2 },
        { imageId: fixture.imageIds[3], sortOrder: 3 },
      ],
    });
    assert.equal(saved.items.length, 4);
    assert.equal(saved.configured, true);
    assert.deepEqual(saved.items.map((item) => item.imageId), [...fixture.imageIds]);
    assert.deepEqual(saved.items.map((item) => item.sortOrder), [0, 1, 2, 3]);
    for (const item of saved.items) assert.equal(item.metadata?.title, undefined);
    assert.equal(await prisma.hotelPropertyGallery.count({ where: fixture.scope }), 4);
  });

  await t.test("gallery failed write rollback preserves prior state", async () => {
    const baseline = await writeGallery(fixture, [
      { imageId: fixture.imageIds[0], sortOrder: 0, metadata: { title: { fa: "اول" } } },
      { imageId: fixture.imageIds[1], sortOrder: 1, metadata: { title: { fa: "دوم" } } },
    ], (await getHotelGallery(fixture.principal, fixture.scope)).version);
    assert.equal(baseline.items.length, 2);

    await assert.rejects(
      () => replaceHotelGallery(fixture.principal, fixture.scope, {
        expectedVersion: baseline.version,
        items: [
          { imageId: fixture.imageIds[0], sortOrder: 0, metadata: { title: { fa: "بدون معنا" } } },
          { imageId: other.imageIds[0], sortOrder: 1 },
        ],
      }),
      (error) => error instanceof ApiError && error.status === 422,
    );

    const after = await getHotelGallery(fixture.principal, fixture.scope);
    assert.equal(after.version, baseline.version);
    assert.equal(after.items.length, 2);
    assert.equal(after.items[0].imageId, fixture.imageIds[0]);
    assert.equal(after.items[1].imageId, fixture.imageIds[1]);
  });

  await t.test("gallery createMany failure after delete rolls back the replacement", async (t) => {
    const baseline = await writeGallery(fixture, [
      { imageId: fixture.imageIds[0], sortOrder: 0 },
      { imageId: fixture.imageIds[1], sortOrder: 1 },
    ], (await getHotelGallery(fixture.principal, fixture.scope)).version);
    assert.equal(baseline.items.length, 2);

    t.after(async () => {
      await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS hhf_rollback_probe ON "HotelPropertyGallery"`);
      await prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS hhf_rollback_probe()`);
    });
    await prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION hhf_rollback_probe() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'hotfix rollback probe'; END $$;`);
    await prisma.$executeRawUnsafe(`CREATE TRIGGER hhf_rollback_probe BEFORE INSERT ON "HotelPropertyGallery" FOR EACH ROW WHEN (NEW."imageId" = '${fixture.imageIds[2]}') EXECUTE FUNCTION hhf_rollback_probe()`);

    await assert.rejects(
      () => replaceHotelGallery(fixture.principal, fixture.scope, {
        expectedVersion: baseline.version,
        items: [
          { imageId: fixture.imageIds[0], sortOrder: 0 },
          { imageId: fixture.imageIds[2], sortOrder: 1 },
        ],
      }),
      (error) => String((error as Error | null)?.message ?? "").includes("hotfix rollback probe"),
    );

    const after = await getHotelGallery(fixture.principal, fixture.scope);
    assert.equal(after.version, baseline.version);
    assert.equal(after.items.length, 2);
    assert.equal(after.items[0].imageId, fixture.imageIds[0]);
    assert.equal(after.items[1].imageId, fixture.imageIds[1]);
  });

  await t.test("gallery clear is atomic and marks unconfigured", async () => {
    await writeGallery(fixture, [
      { imageId: fixture.imageIds[0], sortOrder: 0 },
      { imageId: fixture.imageIds[1], sortOrder: 1 },
    ], (await getHotelGallery(fixture.principal, fixture.scope)).version);
    const cleared = await replaceHotelGallery(fixture.principal, fixture.scope, {
      expectedVersion: (await getHotelGallery(fixture.principal, fixture.scope)).version,
      items: [],
    });
    assert.equal(cleared.configured, false);
    assert.equal(cleared.items.length, 0);
    assert.equal(await prisma.hotelPropertyGallery.count({ where: fixture.scope }), 0);
  });

  await t.test("gallery cross-tenant writes are forbidden", async () => {
    const baseline = await getHotelGallery(fixture.principal, fixture.scope);
    await assert.rejects(
      () => replaceHotelGallery(other.principal, fixture.scope, { expectedVersion: baseline.version, items: [{ imageId: fixture.imageIds[0], sortOrder: 0 }] }),
      (error) => error instanceof ApiError && error.status === 403,
    );
    const after = await getHotelGallery(fixture.principal, fixture.scope);
    assert.equal(after.version, baseline.version);
  });

  // --- Virtual-tour tests ---

  await t.test("virtual-tour hero reads, writes and reloads without a read transaction", async () => {
    const empty = await getVirtualTourHeroMedia(fixture.principal, fixture.scope);
    assert.equal(empty.items.length, 0);
    assert.equal(empty.configured, false);

    const saved = await replaceVirtualTourHeroMedia(fixture.principal, fixture.scope, {
      expectedVersion: empty.version,
      items: [
        { imageId: fixture.imageIds[0], slot: "HERO_DESKTOP", sortOrder: 0, altText: { fa: "دسکتاپ", en: "Desktop", ar: "سطح المكتب" } },
        { imageId: fixture.imageIds[1], slot: "HERO_MOBILE", sortOrder: 0, altText: { fa: "موبایل", en: "Mobile", ar: "الهاتف" } },
      ],
      virtualTourUrls: ["https://andarama.bazarbaaz.ir/t/demo"],
      intervalSeconds: 15,
    });
    assert.equal(saved.items.length, 2);
    assert.equal(saved.configured, true);
    assert.equal(saved.virtualTourUrls.length, 1);
    assert.equal(saved.intervalSeconds, 15);

    const reloaded = await getVirtualTourHeroMedia(fixture.principal, fixture.scope);
    assert.equal(reloaded.version, saved.version);
    assert.equal(reloaded.items.length, 2);
    assert.deepEqual(reloaded.virtualTourUrls, saved.virtualTourUrls);
    assert.equal(reloaded.intervalSeconds, 15);

    const concurrent = await Promise.all(Array.from({ length: 12 }, () => getVirtualTourHeroMedia(fixture.principal, fixture.scope)));
    assert.ok(concurrent.every((state) => state.version === saved.version && state.items.length === 2), "concurrent reads observe a consistent snapshot");
  });

  await t.test("virtual-tour stale writes conflict and cross-tenant writes are forbidden", async () => {
    const current = await getVirtualTourHeroMedia(fixture.principal, fixture.scope);
    await assert.rejects(
      () => replaceVirtualTourHeroMedia(fixture.principal, fixture.scope, { expectedVersion: "0".repeat(64), items: [], virtualTourUrls: [], intervalSeconds: 10 }),
      (error) => error instanceof ApiError && error.status === 409,
    );
    await assert.rejects(
      () => replaceVirtualTourHeroMedia(other.principal, fixture.scope, { expectedVersion: current.version, items: [], virtualTourUrls: [], intervalSeconds: 10 }),
      (error) => error instanceof ApiError && error.status === 403,
    );
    const after = await getVirtualTourHeroMedia(fixture.principal, fixture.scope);
    assert.equal(after.version, current.version);
  });

  await t.test("virtual-tour GET remains consistent during overlapping PUTs", async () => {
    const baseline = await getVirtualTourHeroMedia(fixture.principal, fixture.scope);

    // Start a blocking PUT (holds FOR UPDATE lock) and concurrent GETs at the same time.
    const writeB = replaceVirtualTourHeroMedia(fixture.principal, fixture.scope, {
      expectedVersion: baseline.version,
      items: [],
      virtualTourUrls: ["https://andarama.bazarbaaz.ir/t/demo"],
      intervalSeconds: 10,
    });
    const getsDuring = Promise.all(Array.from({ length: 8 }, () => getVirtualTourHeroMedia(fixture.principal, fixture.scope)));
    const [during] = await Promise.all([getsDuring, writeB]);

    // Every GET during the overlapping write must be internally consistent:
    // items present iff tour URLs present (never items without URLs or URLs without items).
    for (const state of during) {
      const hasItems = state.items.length > 0;
      const hasUrls = state.virtualTourUrls.length > 0;
      assert.equal(hasItems, hasUrls, "GET must not observe items without URLs or URLs without items during an overlapping PUT");
    }

    const after = await getVirtualTourHeroMedia(fixture.principal, fixture.scope);
    assert.equal(after.virtualTourUrls.length, 1);
    assert.equal(after.virtualTourUrls[0], "https://andarama.bazarbaaz.ir/t/demo");
    assert.notEqual(after.version, baseline.version);

    // Two concurrent PUTs from the same baseline: exactly one commits, the other gets 409.
    const afterB = await getVirtualTourHeroMedia(fixture.principal, fixture.scope);
    const attempt = (urls: string[]) => replaceVirtualTourHeroMedia(fixture.principal, fixture.scope, {
      expectedVersion: afterB.version,
      items: [],
      virtualTourUrls: urls,
      intervalSeconds: 10,
    });
    const results = await Promise.allSettled([
      attempt(["https://andarama.bazarbaaz.ir/t/one"]),
      attempt(["https://andarama.bazarbaaz.ir/t/two"]),
    ]);
    const fulfilled = results.filter((r) => r.status === "fulfilled").length;
    const rejected = results.flatMap((r) => r.status === "rejected" ? [r.reason] : []);
    assert.equal(fulfilled, 1, "exactly one concurrent PUT may commit");
    assert.equal(rejected.length, 1);
    for (const reason of rejected) assert.ok(reason instanceof ApiError && reason.status === 409, "loser must surface 409 conflict, never 500 or partial state");
    const final = await getVirtualTourHeroMedia(fixture.principal, fixture.scope);
    assert.equal(final.virtualTourUrls.length, 1);
    assert.ok(final.virtualTourUrls[0] === "https://andarama.bazarbaaz.ir/t/one" || final.virtualTourUrls[0] === "https://andarama.bazarbaaz.ir/t/two", "GET returns one committed writer's state, never a mix");
  });
});
