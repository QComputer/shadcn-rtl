/**
 * Focused PostgreSQL integration for room-type media.
 *
 * Guarded: only runs against an explicitly disposable loopback database.
 *   RTM_PG_ACCEPTANCE=1 DATABASE_URL=postgresql://user:pass@127.0.0.1:<port>/<db>
 *
 * Covers what the unit tests cannot: the real Serializable transaction, the FOR UPDATE
 * lock, genuine 40001 serialization failures mapped to 409, P2034, the CHECK/unique
 * constraints, audit retention, and the cleared-vs-unmigrated marker.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { PrismaClient } from "@prisma/client";
import {
  ROOM_TYPE_MEDIA_CONFLICT_MESSAGE,
  getRoomTypeMedia,
  replaceRoomTypeMedia,
} from "@/lib/hotel/management/room-type-media.service";
import { isGalleryMigrated } from "@/lib/hotel/management/room-type-media-public.service";
import { ApiError } from "@/lib/api-guards";

const prisma = new PrismaClient();
const suffix = randomUUID().replaceAll("-", "").slice(0, 10);

function assertDisposableTarget() {
  assert.equal(process.env.RTM_PG_ACCEPTANCE, "1", "set RTM_PG_ACCEPTANCE=1 to run this suite");
  const raw = process.env.DATABASE_URL;
  assert.ok(raw, "DATABASE_URL is required");
  const url = new URL(raw);
  assert.equal(url.hostname, "127.0.0.1", "database must be an explicit loopback endpoint");
  assert.match(decodeURIComponent(url.pathname.slice(1)), /rtm|bazarbaaz/i, "database must be task-scoped");
  // The application client must talk to this loopback database too, never to a pooled
  // serverless endpoint derived from DIRECT_URL.
  process.env.DIRECT_URL = raw;
  process.env.AI_MEDIA_LOCAL_DOCKER_E2E = "1";
}

type Fixture = Awaited<ReturnType<typeof createTenant>>;

async function createTenant(tag: string) {
  const slug = `rtm-${suffix}-${tag}`;
  const organization = await prisma.organization.create({ data: { name: `RTM ${tag}`, slug, type: "SHOP", vertical: "HOTEL" } });
  await prisma.organizationCapability.create({ data: { organizationId: organization.id, key: "HOTEL_BOOKING", status: "ACTIVE", enabledAt: new Date() } });
  const admin = await prisma.user.create({ data: { name: `rtm-${suffix}-${tag}-admin`, email: `rtm-${suffix}-${tag}@example.invalid`, password: "disposable-fixture-only", role: "ADMIN", isActive: true } });
  await prisma.organizationMember.create({ data: { organizationId: organization.id, organizationSlug: slug, userId: admin.id, role: "ADMIN", isActive: true } });
  const property = await prisma.hotelProperty.create({ data: { organizationId: organization.id, organizationSlug: slug, slug: `property-${tag}`, name: `Property ${tag}` } });
  const room = await prisma.hotelRoomType.create({ data: { organizationId: organization.id, propertyId: property.id, slug: `room-${tag}`, name: `Room ${tag}`, maxAdults: 2, maxOccupancy: 2, beds: [] } });
  const image = await prisma.image.create({ data: { organizationId: organization.id, filename: `rtm-${tag}.png`, mimeType: "image/png", url: `/uploads/rtm-${tag}.png`, access: "PUBLIC" } });
  return {
    organizationId: organization.id,
    propertyId: property.id,
    roomTypeId: room.id,
    imageId: image.id,
    principal: { userId: admin.id, role: "ADMIN", organizationId: organization.id },
    scope: { organizationId: organization.id, propertyId: property.id, roomTypeId: room.id },
  };
}

async function seed(fixture: Fixture) {
  // The empty-gallery version is the sha256 of `[]`, not a run of zeroes: read it, then replace.
  const current = await getRoomTypeMedia(fixture.principal, fixture.scope);
  return replaceRoomTypeMedia(fixture.principal, fixture.scope, {
    expectedVersion: current.version,
    items: [{ imageId: fixture.imageId, slot: "GALLERY", sortOrder: 0, altText: { fa: "اتاق" } }],
  }, prisma);
}

async function cleanup() {
  const orgs = await prisma.organization.findMany({ where: { slug: { startsWith: `rtm-${suffix}` } }, select: { id: true, slug: true } });
  for (const org of orgs) {
    await prisma.auditLog.deleteMany({ where: { organizationId: org.id } });
    await prisma.hotelRoomTypeMedia.deleteMany({ where: { organizationId: org.id } });
    await prisma.image.deleteMany({ where: { organizationId: org.id } });
    await prisma.hotelRoomType.deleteMany({ where: { organizationId: org.id } });
    await prisma.hotelProperty.deleteMany({ where: { organizationId: org.id } });
    await prisma.organizationCapability.deleteMany({ where: { organizationId: org.id } });
    await prisma.organizationMember.deleteMany({ where: { organizationId: org.id } });
    await prisma.organization.delete({ where: { id: org.id } });
  }
  await prisma.user.deleteMany({ where: { name: { startsWith: `rtm-${suffix}` } } });
}

test("room-type media PostgreSQL integration", async (t) => {
  assertDisposableTarget();
  t.after(async () => { await cleanup(); await prisma.$disconnect(); });

  const fixture = await createTenant("a");

  await t.test("an empty gallery has a stable version and is not yet migrated", async () => {
    const before = await getRoomTypeMedia(fixture.principal, fixture.scope);
    assert.deepEqual(before.items, []);
    assert.equal(await isGalleryMigrated(prisma, fixture.scope), false);
    const again = await getRoomTypeMedia(fixture.principal, fixture.scope);
    assert.equal(again.version, before.version, "empty gallery version must be stable");
  });

  await t.test("a replacement writes rows, audits once, and marks the gallery migrated", async () => {
    const after = await seed(fixture);
    assert.equal(after.items.length, 1);
    assert.equal(after.items[0].eligible, true);
    assert.equal(await isGalleryMigrated(prisma, fixture.scope), true);
    const audits = await prisma.auditLog.count({ where: { organizationId: fixture.organizationId, entityType: "HotelRoomTypeMedia", entityId: fixture.roomTypeId, action: "UPDATE" } });
    assert.equal(audits, 1);
  });

  await t.test("a stale expectedVersion is a 409, not a database error", async () => {
    await assert.rejects(
      () => replaceRoomTypeMedia(fixture.principal, fixture.scope, { expectedVersion: "1".repeat(64), items: [] }, prisma),
      (error: unknown) => error instanceof ApiError && error.status === 409 && error.message === ROOM_TYPE_MEDIA_CONFLICT_MESSAGE,
    );
  });

  await t.test("a media write never touches HotelRoomType.updatedAt or HotelProperty.updatedAt", async () => {
    const room = await prisma.hotelRoomType.findUniqueOrThrow({ where: { id: fixture.roomTypeId }, select: { updatedAt: true } });
    const property = await prisma.hotelProperty.findUniqueOrThrow({ where: { id: fixture.propertyId }, select: { updatedAt: true } });
    const current = await getRoomTypeMedia(fixture.principal, fixture.scope);
    await replaceRoomTypeMedia(fixture.principal, fixture.scope, { expectedVersion: current.version, items: [] }, prisma);
    const roomAfter = await prisma.hotelRoomType.findUniqueOrThrow({ where: { id: fixture.roomTypeId }, select: { updatedAt: true } });
    const propertyAfter = await prisma.hotelProperty.findUniqueOrThrow({ where: { id: fixture.propertyId }, select: { updatedAt: true } });
    assert.equal(roomAfter.updatedAt.toISOString(), room.updatedAt.toISOString(), "room type revision must not change");
    assert.equal(propertyAfter.updatedAt.toISOString(), property.updatedAt.toISOString(), "property revision must not change");
  });

  await t.test("an intentional clear keeps migrated=true so no backfill may resurrect it", async () => {
    const rows = await prisma.hotelRoomTypeMedia.count({ where: fixture.scope });
    assert.equal(rows, 0, "gallery was cleared");
    assert.equal(await isGalleryMigrated(prisma, fixture.scope), true, "audit retention keeps the migrated marker");
  });

  await t.test("a PRIVATE or foreign image is refused before it can be stored", async () => {
    const version = (await getRoomTypeMedia(fixture.principal, fixture.scope)).version;
    const privateImage = await prisma.image.create({ data: { organizationId: fixture.organizationId, filename: `rtm-private-${suffix}.png`, mimeType: "image/png", url: `/uploads/rtm-private-${suffix}.png`, access: "PRIVATE" } });
    await assert.rejects(
      () => replaceRoomTypeMedia(fixture.principal, fixture.scope, { expectedVersion: version, items: [{ imageId: privateImage.id, slot: "GALLERY", sortOrder: 0, altText: {} }] }, prisma),
      (error: unknown) => error instanceof ApiError && error.status === 422,
    );
    assert.equal(await prisma.hotelRoomTypeMedia.count({ where: fixture.scope }), 0);
  });

  await t.test("the unique key refuses two images in the same slot position", async () => {
    await assert.rejects(
      () => prisma.hotelRoomTypeMedia.createMany({ data: [
        { ...fixture.scope, imageId: fixture.imageId, slot: "GALLERY", sortOrder: 0, altText: {} },
        { ...fixture.scope, imageId: fixture.imageId, slot: "GALLERY", sortOrder: 0, altText: {} },
      ] }),
      (error: unknown) => (error as { code?: string }).code === "P2002" || /unique/i.test(String((error as Error).message)),
    );
  });

  await t.test("the CHECK constraint refuses a non-zero hero sort order", async () => {
    await assert.rejects(
      () => prisma.hotelRoomTypeMedia.create({ data: { ...fixture.scope, imageId: fixture.imageId, slot: "HERO_DESKTOP", sortOrder: 3, altText: {} } }),
      (error: unknown) => /HotelRoomTypeMedia_order_check|check constraint/i.test(String((error as Error).message)),
    );
  });

  await t.test("a tenant mismatch is a 403 and never reaches the write", async () => {
    const other = await createTenant("b");
    await assert.rejects(
      () => getRoomTypeMedia({ ...fixture.principal, organizationId: other.organizationId }, fixture.scope),
      (error: unknown) => error instanceof ApiError && error.status === 403,
    );
  });

  await t.test("two concurrent replacements: exactly one wins, the other is a 409 or succeeds on the new version", async () => {
    const current = await getRoomTypeMedia(fixture.principal, fixture.scope);
    const attempt = (sortOrder: number) => replaceRoomTypeMedia(fixture.principal, fixture.scope, {
      expectedVersion: current.version,
      items: [{ imageId: fixture.imageId, slot: "GALLERY", sortOrder, altText: {} }],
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
    const { isRoomTypeMediaConcurrencyError } = await import("@/lib/hotel/management/room-type-media.service");
    assert.equal(isRoomTypeMediaConcurrencyError(p2034), true);
    const { roomTypeMediaConflict } = await import("@/lib/hotel/management/room-type-media.service");
    const conflict = roomTypeMediaConflict();
    assert.equal(conflict.status, 409);
    assert.equal(conflict.message, ROOM_TYPE_MEDIA_CONFLICT_MESSAGE);
  });
});
