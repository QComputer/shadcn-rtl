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

type Fixture = {
  organizationId: string;
  propertyId: string;
  imageAId: string;
  imageBId: string;
  imageCId: string;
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
  const imageA = await prisma.image.create({ data: { organizationId: organization.id, filename: `hhf-${tag}-a.png`, mimeType: "image/png", url: `/uploads/hhf-${tag}-a.png`, access: "PUBLIC" } });
  const imageB = await prisma.image.create({ data: { organizationId: organization.id, filename: `hhf-${tag}-b.png`, mimeType: "image/png", url: `/uploads/hhf-${tag}-b.png`, access: "PUBLIC" } });
  const imageC = await prisma.image.create({ data: { organizationId: organization.id, filename: `hhf-${tag}-c.png`, mimeType: "image/png", url: `/uploads/hhf-${tag}-c.png`, access: "PUBLIC" } });
  return {
    organizationId: organization.id,
    propertyId: property.id,
    imageAId: imageA.id,
    imageBId: imageB.id,
    imageCId: imageC.id,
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

test("Damoon hotel hotfix PostgreSQL acceptance", async (t) => {
  assertDisposableTarget();
  await prisma.$connect();
  t.after(async () => { await cleanup(); await prisma.$disconnect(); });

  const fixture = await createTenant("a");
  const other = await createTenant("b");

  await t.test("gallery writes explicit metadata columns and round-trips multilingual values", async () => {
    const empty = await getHotelGallery(fixture.principal, fixture.scope);
    assert.equal(empty.items.length, 0);
    assert.equal(empty.configured, false);

    const saved = await replaceHotelGallery(fixture.principal, fixture.scope, {
      expectedVersion: empty.version,
      items: [
        {
          imageId: fixture.imageAId,
          sortOrder: 0,
          metadata: {
            title: { fa: "اول", en: "First", ar: "أول" },
            description: { fa: "توضیح", en: "Description", ar: "الوصف" },
            linkUrl: "https://example.com/gallery",
            linkLabel: { fa: "افزایش", en: "More", ar: "المزيد" },
            altText: { fa: "توضیح تصویر", en: "Image description", ar: "وصف الصورة" },
          },
        },
        { imageId: fixture.imageBId, sortOrder: 1, metadata: { title: { fa: "دوم" }, altText: { en: "Second" } } },
      ],
    });

    assert.equal(saved.items.length, 2);
    assert.equal(saved.configured, true);
    assert.deepEqual(saved.items.map((item) => item.sortOrder), [0, 1]);
    assert.equal(saved.items[0].metadata?.title?.fa, "اول");
    assert.equal(saved.items[0].metadata?.title?.en, "First");
    assert.equal(saved.items[0].metadata?.description?.ar, "الوصف");
    assert.equal(saved.items[0].metadata?.linkUrl, "https://example.com/gallery");
    assert.equal(saved.items[0].metadata?.linkLabel?.fa, "افزایش");
    assert.equal(saved.items[0].metadata?.altText?.ar, "وصف الصورة");
    assert.equal(saved.items[1].metadata?.title?.fa, "دوم");
    assert.equal(saved.items[1].metadata?.altText?.en, "Second");
    assert.equal(await prisma.hotelPropertyGallery.count({ where: fixture.scope }), 2);
    assert.equal(await prisma.auditLog.count({ where: { organizationId: fixture.organizationId, entityType: "HotelPropertyGallery", entityId: fixture.propertyId, action: "UPDATE" } }), 1);
  });

  await t.test("gallery failed writes roll back completely and preserve the prior version", async () => {
    const current = await getHotelGallery(fixture.principal, fixture.scope);
    await assert.rejects(
      () => replaceHotelGallery(fixture.principal, fixture.scope, {
        expectedVersion: current.version,
        items: [
          { imageId: fixture.imageAId, sortOrder: 0, metadata: { title: { fa: "بدون معنا" } } },
          { imageId: other.imageAId, sortOrder: 1 },
        ],
      }),
      (error) => error instanceof ApiError && error.status === 422,
    );
    const after = await getHotelGallery(fixture.principal, fixture.scope);
    assert.equal(after.version, current.version);
    assert.equal(after.items.length, 2);
    assert.equal(after.items[0].metadata?.title?.fa, "اول");
    assert.equal(after.items[1].imageId, fixture.imageBId);
  });

  await t.test("gallery createMany failure after delete rolls back the replacement", async (t) => {
    const current = await getHotelGallery(fixture.principal, fixture.scope);
    t.after(async () => {
      await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS hhf_rollback_probe ON "HotelPropertyGallery"`);
      await prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS hhf_rollback_probe()`);
    });
    await prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION hhf_rollback_probe() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'hotfix rollback probe'; END $$;`);
    await prisma.$executeRawUnsafe(`CREATE TRIGGER hhf_rollback_probe BEFORE INSERT ON "HotelPropertyGallery" FOR EACH ROW WHEN (NEW."imageId" = '${fixture.imageCId}') EXECUTE FUNCTION hhf_rollback_probe()`);

    await assert.rejects(
      () => replaceHotelGallery(fixture.principal, fixture.scope, {
        expectedVersion: current.version,
        items: [
          { imageId: fixture.imageAId, sortOrder: 0 },
          { imageId: fixture.imageCId, sortOrder: 1 },
        ],
      }),
      (error) => String((error as Error | null)?.message ?? "").includes("hotfix rollback probe"),
    );

    const after = await getHotelGallery(fixture.principal, fixture.scope);
    assert.equal(after.version, current.version);
    assert.equal(after.items.length, 2);
    assert.equal(after.items[0].imageId, fixture.imageAId);
    assert.equal(after.items[1].imageId, fixture.imageBId);
  });

  await t.test("gallery clear is atomic and marks the property unconfigured", async () => {
    const current = await getHotelGallery(fixture.principal, fixture.scope);
    const cleared = await replaceHotelGallery(fixture.principal, fixture.scope, { expectedVersion: current.version, items: [] });
    assert.equal(cleared.configured, false);
    assert.equal(cleared.items.length, 0);
    assert.equal(await prisma.hotelPropertyGallery.count({ where: fixture.scope }), 0);
  });

  await t.test("gallery cross-tenant writes are forbidden without changes", async () => {
    const current = await getHotelGallery(fixture.principal, fixture.scope);
    await assert.rejects(
      () => replaceHotelGallery(other.principal, fixture.scope, { expectedVersion: current.version, items: [{ imageId: fixture.imageAId, sortOrder: 0 }] }),
      (error) => error instanceof ApiError && error.status === 403,
    );
    const after = await getHotelGallery(fixture.principal, fixture.scope);
    assert.equal(after.version, current.version);
    assert.equal(after.items.length, 0);
  });

  await t.test("gallery saves four images in one operation with empty metadata and altText preserving order", async () => {
    const empty = await getHotelGallery(fixture.principal, fixture.scope);
    const auditsBefore = await prisma.auditLog.count({ where: { organizationId: fixture.organizationId, entityType: "HotelPropertyGallery", entityId: fixture.propertyId, action: "UPDATE" } });
    const saved = await replaceHotelGallery(fixture.principal, fixture.scope, {
      expectedVersion: empty.version,
      items: [
        { imageId: fixture.imageAId, sortOrder: 0 },
        { imageId: fixture.imageBId, sortOrder: 1 },
        { imageId: fixture.imageCId, sortOrder: 2 },
        { imageId: fixture.imageAId, sortOrder: 3 },
      ],
    });
    assert.equal(saved.items.length, 4);
    assert.equal(saved.configured, true);
    assert.deepEqual(saved.items.map((item) => item.imageId), [fixture.imageAId, fixture.imageBId, fixture.imageCId, fixture.imageAId]);
    assert.deepEqual(saved.items.map((item) => item.sortOrder), [0, 1, 2, 3]);
    for (const item of saved.items) assert.equal(item.metadata?.title, undefined);
    assert.equal(await prisma.hotelPropertyGallery.count({ where: fixture.scope }), 4);
    const auditsAfter = await prisma.auditLog.count({ where: { organizationId: fixture.organizationId, entityType: "HotelPropertyGallery", entityId: fixture.propertyId, action: "UPDATE" } });
    assert.equal(auditsAfter, auditsBefore + 1, "four-image save must add exactly one audit");
  });

  await t.test("virtual-tour hero reads, writes and reloads without a read transaction", async () => {
    const empty = await getVirtualTourHeroMedia(fixture.principal, fixture.scope);
    assert.equal(empty.items.length, 0);
    assert.equal(empty.configured, false);

    const saved = await replaceVirtualTourHeroMedia(fixture.principal, fixture.scope, {
      expectedVersion: empty.version,
      items: [
        { imageId: fixture.imageAId, slot: "HERO_DESKTOP", sortOrder: 0, altText: { fa: "دسکتاپ", en: "Desktop", ar: "سطح المكتب" } },
        { imageId: fixture.imageBId, slot: "HERO_MOBILE", sortOrder: 0, altText: { fa: "موبایل", en: "Mobile", ar: "الهاتف" } },
      ],
      virtualTourUrls: ["https://andarama.bazarbaaz.ir/t/demo"],
      intervalSeconds: 15,
    });
    assert.equal(saved.items.length, 2);
    assert.equal(saved.configured, true);
    assert.equal(saved.virtualTourUrls.length, 1);
    assert.equal(saved.intervalSeconds, 15);
    assert.equal((saved.items.find((item) => item.slot === "HERO_DESKTOP")?.altText as { fa?: string } | undefined)?.fa, "دسکتاپ");
    assert.equal((saved.items.find((item) => item.slot === "HERO_MOBILE")?.altText as { en?: string } | undefined)?.en, "Mobile");

    const reloaded = await getVirtualTourHeroMedia(fixture.principal, fixture.scope);
    assert.equal(reloaded.version, saved.version);
    assert.equal(reloaded.items.length, 2);
    assert.deepEqual(reloaded.virtualTourUrls, saved.virtualTourUrls);
    assert.equal(reloaded.intervalSeconds, 15);

    const concurrent = await Promise.all(Array.from({ length: 12 }, () => getVirtualTourHeroMedia(fixture.principal, fixture.scope)));
    assert.ok(concurrent.every((state) => state.version === saved.version && state.items.length === 2), "concurrent reads must observe a consistent snapshot");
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
    assert.equal(after.items.length, 2);
  });

  await t.test("virtual-tour concurrent PUTs serialize: exactly one commits, GET never observes a mix", async () => {
    const current = await getVirtualTourHeroMedia(fixture.principal, fixture.scope);
    const baseVersion = current.version;
    const attempt = (urls: string[]) => replaceVirtualTourHeroMedia(fixture.principal, fixture.scope, {
      expectedVersion: baseVersion,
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
    const after = await getVirtualTourHeroMedia(fixture.principal, fixture.scope);
    assert.equal(after.virtualTourUrls.length, 1, "GET observes a single committed writer's state, never a mix");
    assert.ok(after.virtualTourUrls[0] === "https://andarama.bazarbaaz.ir/t/one" || after.virtualTourUrls[0] === "https://andarama.bazarbaaz.ir/t/two", "GET returns one of the two committed URL sets");
    assert.notEqual(after.version, baseVersion, "committing PUT advances the version");
  });
});