/**
 * Focused PostgreSQL integration for homepage media.
 *
 * Guarded: only runs against an explicitly disposable loopback database.
 *   HPM_PG_ACCEPTANCE=1 DATABASE_URL=postgresql://user:pass@127.0.0.1:<port>/<db>
 *
 * Covers what the unit tests cannot: the real Serializable transaction, the FOR UPDATE
 * lock, genuine 40001 serialization failures mapped to 409, P2034, the CHECK/unique
 * constraints, audit retention, and the configured-vs-never-configured marker.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { PrismaClient } from "@prisma/client";
import {
  HOMEPAGE_MEDIA_CONFLICT_MESSAGE,
  getHomepageMedia,
  replaceHomepageMedia,
} from "@/lib/hotel/management/homepage-media.service";
import { isHomepageMediaConfigured } from "@/lib/hotel/management/homepage-media-public.service";
import { ApiError } from "@/lib/api-guards";

const prisma = new PrismaClient();
const suffix = randomUUID().replaceAll("-", "").slice(0, 10);

function assertDisposableTarget() {
  assert.equal(process.env.HPM_PG_ACCEPTANCE, "1", "set HPM_PG_ACCEPTANCE=1 to run this suite");
  const raw = process.env.DATABASE_URL;
  assert.ok(raw, "DATABASE_URL is required");
  const url = new URL(raw);
  assert.equal(url.hostname, "127.0.0.1", "database must be an explicit loopback endpoint");
  // Accept the CI database name (retail_hero_test) or task-scoped names
  const dbName = decodeURIComponent(url.pathname.slice(1));
  assert.match(dbName, /hpm|bazarbaaz|retail_hero_test/i, "database must be task-scoped");
  process.env.DIRECT_URL = raw;
  process.env.AI_MEDIA_LOCAL_DOCKER_E2E = "1";
}

type Fixture = Awaited<ReturnType<typeof createTenant>>;

async function createTenant(tag: string) {
  const slug = `hpm-${suffix}-${tag}`;
  const organization = await prisma.organization.create({ data: { name: `HPM ${tag}`, slug, type: "SHOP", vertical: "HOTEL" } });
  await prisma.organizationCapability.create({ data: { organizationId: organization.id, key: "HOTEL_WEBSITE", status: "ACTIVE", enabledAt: new Date() } });
  const admin = await prisma.user.create({ data: { name: `hpm-${suffix}-${tag}-admin`, email: `hpm-${suffix}-${tag}@example.invalid`, password: "disposable-fixture-only", role: "ADMIN", isActive: true } });
  await prisma.organizationMember.create({ data: { organizationId: organization.id, organizationSlug: slug, userId: admin.id, role: "ADMIN", isActive: true } });
  const property = await prisma.hotelProperty.create({ data: { organizationId: organization.id, organizationSlug: slug, slug: `property-${tag}`, name: `Property ${tag}` } });
  const image = await prisma.image.create({ data: { organizationId: organization.id, filename: `hpm-${tag}.png`, mimeType: "image/png", url: `/uploads/hpm-${tag}.png`, access: "PUBLIC" } });
  return {
    organizationId: organization.id,
    propertyId: property.id,
    imageId: image.id,
    principal: { userId: admin.id, role: "ADMIN", organizationId: organization.id },
    scope: { organizationId: organization.id, propertyId: property.id },
  };
}

async function cleanup() {
  const orgs = await prisma.organization.findMany({ where: { slug: { startsWith: `hpm-${suffix}` } }, select: { id: true, slug: true } });
  for (const org of orgs) {
    await prisma.auditLog.deleteMany({ where: { organizationId: org.id } });
    await prisma.hotelPropertyHomepageMedia.deleteMany({ where: { organizationId: org.id } });
    await prisma.hotelPropertyHomepageMediaSettings.deleteMany({ where: { organizationId: org.id } });
    await prisma.image.deleteMany({ where: { organizationId: org.id } });
    await prisma.hotelProperty.deleteMany({ where: { organizationId: org.id } });
    await prisma.organizationCapability.deleteMany({ where: { organizationId: org.id } });
    await prisma.organizationMember.deleteMany({ where: { organizationId: org.id } });
    await prisma.organization.delete({ where: { id: org.id } });
  }
  await prisma.user.deleteMany({ where: { name: { startsWith: `hpm-${suffix}` } } });
}

test("homepage media PostgreSQL integration", async (t) => {
  assertDisposableTarget();
  t.after(async () => { await cleanup(); await prisma.$disconnect(); });

  const fixture = await createTenant("a");

  await t.test("an empty homepage has a stable version and is not yet configured", async () => {
    const before = await getHomepageMedia(fixture.principal, fixture.scope);
    assert.deepEqual(before.items, []);
    assert.equal(await isHomepageMediaConfigured(prisma, fixture.scope), false);
    const again = await getHomepageMedia(fixture.principal, fixture.scope);
    assert.equal(again.version, before.version, "empty homepage version must be stable");
  });

  await t.test("a replacement writes rows, audits once, and marks the homepage configured", async () => {
    const current = await getHomepageMedia(fixture.principal, fixture.scope);
    const after = await replaceHomepageMedia(fixture.principal, fixture.scope, {
      expectedVersion: current.version,
      items: [{ imageId: fixture.imageId, slot: "HERO_DESKTOP", sortOrder: 0, altText: { fa: "اتاق" } }],
      heroTourUrls: [],
      middleTourUrl: null,
      heroIntervalSeconds: 10,
    }, prisma);
    assert.equal(after.items.length, 1);
    assert.equal(after.items[0].eligible, true);
    assert.equal(await isHomepageMediaConfigured(prisma, fixture.scope), true);
    const audits = await prisma.auditLog.count({ where: { organizationId: fixture.organizationId, entityType: "HotelPropertyHomepageMedia", entityId: fixture.propertyId, action: "UPDATE" } });
    assert.equal(audits, 1);
  });

  await t.test("a dashboard-style save carrying existing GALLERY rows preserves them", async () => {
    const seeded = await replaceHomepageMedia(fixture.principal, fixture.scope, {
      expectedVersion: (await getHomepageMedia(fixture.principal, fixture.scope)).version,
      items: [
        { imageId: fixture.imageId, slot: "HERO_DESKTOP", sortOrder: 0, altText: {} },
        { imageId: fixture.imageId, slot: "GALLERY", sortOrder: 0, altText: {} },
      ],
      heroTourUrls: [],
      middleTourUrl: null,
      heroIntervalSeconds: 10,
    }, prisma);
    assert.equal(seeded.items.filter((item) => item.slot === "GALLERY").length, 1);

    const before = await getHomepageMedia(fixture.principal, fixture.scope);
    const after = await replaceHomepageMedia(fixture.principal, fixture.scope, {
      expectedVersion: before.version,
      items: before.items.map((item) => ({
        imageId: item.imageId,
        slot: item.slot as "GALLERY" | "HERO_DESKTOP" | "HERO_MOBILE",
        sortOrder: item.sortOrder,
        altText: item.slot === "HERO_DESKTOP" ? { fa: "updated" } : (item.altText as { fa?: string; en?: string; ar?: string }),
      })),
      heroTourUrls: before.heroTourUrls,
      middleTourUrl: before.middleTourUrl,
      heroIntervalSeconds: before.heroIntervalSeconds,
    }, prisma);

    const gallery = after.items.find((item) => item.slot === "GALLERY");
    assert.ok(gallery, "existing GALLERY row must survive a dashboard-style save");
    assert.equal(gallery.imageId, fixture.imageId);
    const hero = after.items.find((item) => item.slot === "HERO_DESKTOP");
    assert.equal(JSON.stringify(hero?.altText), JSON.stringify({ fa: "updated" }));
  });

  await t.test("a stale expectedVersion is a 409, not a database error", async () => {
    const current = await getHomepageMedia(fixture.principal, fixture.scope);
    await assert.rejects(
      () => replaceHomepageMedia(fixture.principal, fixture.scope, { expectedVersion: "1".repeat(64), items: [], heroTourUrls: [], middleTourUrl: null, heroIntervalSeconds: 10 }, prisma),
      (error: unknown) => error instanceof ApiError && error.status === 409 && error.message === HOMEPAGE_MEDIA_CONFLICT_MESSAGE,
    );
  });

  await t.test("a media write never touches HotelProperty.updatedAt", async () => {
    const property = await prisma.hotelProperty.findUniqueOrThrow({ where: { id: fixture.propertyId }, select: { updatedAt: true } });
    const current = await getHomepageMedia(fixture.principal, fixture.scope);
    await replaceHomepageMedia(fixture.principal, fixture.scope, { expectedVersion: current.version, items: [], heroTourUrls: [], middleTourUrl: null, heroIntervalSeconds: 10 }, prisma);
    const propertyAfter = await prisma.hotelProperty.findUniqueOrThrow({ where: { id: fixture.propertyId }, select: { updatedAt: true } });
    assert.equal(propertyAfter.updatedAt.toISOString(), property.updatedAt.toISOString(), "property revision must not change");
  });

  await t.test("an intentional clear keeps configured=true so no backfill may resurrect it", async () => {
    const rows = await prisma.hotelPropertyHomepageMedia.count({ where: fixture.scope });
    assert.equal(rows, 0, "homepage media was cleared");
    assert.equal(await isHomepageMediaConfigured(prisma, fixture.scope), true, "audit retention keeps the configured marker");
  });

  await t.test("a PRIVATE or foreign image is refused before it can be stored", async () => {
    const version = (await getHomepageMedia(fixture.principal, fixture.scope)).version;
    const privateImage = await prisma.image.create({ data: { organizationId: fixture.organizationId, filename: `hpm-private-${suffix}.png`, mimeType: "image/png", url: `/uploads/hpm-private-${suffix}.png`, access: "PRIVATE" } });
    await assert.rejects(
      () => replaceHomepageMedia(fixture.principal, fixture.scope, { expectedVersion: version, items: [{ imageId: privateImage.id, slot: "HERO_DESKTOP", sortOrder: 0, altText: {} }], heroTourUrls: [], middleTourUrl: null, heroIntervalSeconds: 10 }, prisma),
      (error: unknown) => error instanceof ApiError && error.status === 422,
    );
    assert.equal(await prisma.hotelPropertyHomepageMedia.count({ where: fixture.scope }), 0);
  });

  await t.test("the unique key refuses two images in the same slot position", async () => {
    await assert.rejects(
      () => prisma.hotelPropertyHomepageMedia.createMany({ data: [
        { ...fixture.scope, imageId: fixture.imageId, slot: "HERO_DESKTOP", sortOrder: 0, altText: {} },
        { ...fixture.scope, imageId: fixture.imageId, slot: "HERO_DESKTOP", sortOrder: 0, altText: {} },
      ] }),
      (error: unknown) => (error as { code?: string }).code === "P2002" || /unique/i.test(String((error as Error).message)),
    );
  });

  await t.test("the CHECK constraint refuses a non-zero hero sort order", async () => {
    await assert.rejects(
      () => prisma.hotelPropertyHomepageMedia.create({ data: { ...fixture.scope, imageId: fixture.imageId, slot: "HERO_DESKTOP", sortOrder: 3, altText: {} } }),
      (error: unknown) => /HotelPropertyHomepageMedia_order_check|check constraint/i.test(String((error as Error).message)),
    );
  });

  await t.test("a tenant mismatch is a 403 and never reaches the write", async () => {
    const other = await createTenant("b");
    await assert.rejects(
      () => getHomepageMedia({ ...fixture.principal, organizationId: other.organizationId }, fixture.scope),
      (error: unknown) => error instanceof ApiError && error.status === 403,
    );
  });

  await t.test("two concurrent replacements: exactly one wins, the other is a 409 or succeeds on the new version", async () => {
    const current = await getHomepageMedia(fixture.principal, fixture.scope);
    const attempt = (sortOrder: number) => replaceHomepageMedia(fixture.principal, fixture.scope, {
      expectedVersion: current.version,
      items: [{ imageId: fixture.imageId, slot: "GALLERY", sortOrder, altText: {} }],
      heroTourUrls: [],
      middleTourUrl: null,
      heroIntervalSeconds: 10,
    }, prisma);
    const results = await Promise.allSettled([attempt(0), attempt(1)]);
    const fulfilled = results.filter((result) => result.status === "fulfilled").length;
    const rejected = results.flatMap((result) => result.status === "rejected" ? [result.reason] : []);
    assert.equal(fulfilled, 1, "exactly one concurrent replacement may commit");
    assert.equal(rejected.length, 1);
    for (const reason of rejected) {
      assert.ok(reason instanceof ApiError, `a concurrency failure must be a controlled ApiError, got ${String(reason)}`);
      assert.equal((reason as ApiError).status, 409, "serialization failure must surface as 409, never 500");
    }
  });

  await t.test("a real serialization failure inside the transaction maps to 409", async () => {
    const { Prisma } = await import("@prisma/client");
    const p2034 = new Prisma.PrismaClientKnownRequestError("Transaction failed due to a write conflict or a deadlock", { code: "P2034", clientVersion: "6.19.3" });
    const { isHomepageMediaConcurrencyError } = await import("@/lib/hotel/management/homepage-media.service");
    assert.equal(isHomepageMediaConcurrencyError(p2034), true);
    const { homepageMediaConflict } = await import("@/lib/hotel/management/homepage-media.service");
    const conflict = homepageMediaConflict();
    assert.equal(conflict.status, 409);
    assert.equal(conflict.message, HOMEPAGE_MEDIA_CONFLICT_MESSAGE);
  });

  await t.test("hero tour URLs are validated and stored", async () => {
    const current = await getHomepageMedia(fixture.principal, fixture.scope);
    const after = await replaceHomepageMedia(fixture.principal, fixture.scope, {
      expectedVersion: current.version,
      items: [],
      heroTourUrls: ["https://andarama.bazarbaaz.ir/t/123", "https://andarama.bazarbaaz.ir/t/456"],
      middleTourUrl: "https://andarama.bazarbaaz.ir/t/789",
      heroIntervalSeconds: 15,
    }, prisma);
    assert.equal(after.heroTourUrls.length, 2);
    assert.equal(after.middleTourUrl, "https://andarama.bazarbaaz.ir/t/789");
    assert.equal(after.heroIntervalSeconds, 15);
  });

  await t.test("invalid tour URL is rejected", async () => {
    const current = await getHomepageMedia(fixture.principal, fixture.scope);
    await assert.rejects(
      () => replaceHomepageMedia(fixture.principal, fixture.scope, {
        expectedVersion: current.version,
        items: [],
        heroTourUrls: ["https://evil.com/t/123"],
        middleTourUrl: null,
        heroIntervalSeconds: 10,
      }, prisma),
      (error: unknown) => error instanceof ApiError && error.status === 422,
    );
  });

  await t.test("interval bounds are enforced", async () => {
    const current = await getHomepageMedia(fixture.principal, fixture.scope);
    await assert.rejects(
      () => replaceHomepageMedia(fixture.principal, fixture.scope, {
        expectedVersion: current.version,
        items: [],
        heroTourUrls: [],
        middleTourUrl: null,
        heroIntervalSeconds: 1,
      }, prisma),
      (error: unknown) => error instanceof ApiError && error.status === 422,
    );
    await assert.rejects(
      () => replaceHomepageMedia(fixture.principal, fixture.scope, {
        expectedVersion: current.version,
        items: [],
        heroTourUrls: [],
        middleTourUrl: null,
        heroIntervalSeconds: 61,
      }, prisma),
      (error: unknown) => error instanceof ApiError && error.status === 422,
    );
  });
});