import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { Prisma, type PrismaClient } from "@prisma/client";
import { listPublicRoomTypeMedia } from "@/lib/hotel/management/room-type-media-public.service";
import { replaceRoomTypeMedia } from "@/lib/hotel/management/room-type-media.service";

/**
 * The actual Damoon production scenario, without a database:
 *
 *  - zero `HotelPublicationApproval` rows (no PROPERTY/ROOM_TYPE availability approval),
 *  - the Website Studio HOME publication revoked (Studio payload unpublished),
 *  - room-type galleries managed independently in Hotel Operations.
 *
 * A room-type gallery must still be served, and every real safeguard must still hold.
 */

const organizationId = "orgdamoon";
const propertyId = "propdamoon";
const imageUrl = `/api/media/${organizationId}/tenants/${organizationId}/uploads/single-room.webp`;
const foreignUrl = `/api/media/otherorg/tenants/otherorg/uploads/foreign.webp`;

type ApprovalQuery = { sql: string };

function damoonDatabase(options: {
  knownHosts?: string[];
  approvals?: Array<{ resourceType: string; resourceId: string }>;
  studiosPublished?: boolean;
  media?: Array<{ roomTypeId: string; slot: string; sortOrder: number; altText: unknown; image: { organizationId: string | null; filename: string | null; mimeType: string | null; url: string; access: string } }>;
  auditedClears?: string[];
} = {}) {
  const queries: ApprovalQuery[] = [];
  const approvals = options.approvals ?? [];
  const knownHosts = options.knownHosts ?? ["damoon-hotel.ir"];
  const tx = {
    organizationDomain: {
      findUnique: async ({ where }: { where: { normalizedDomain: string } }) => !knownHosts.includes(where.normalizedDomain) ? null : ({
        status: "ACTIVE",
        organization: { id: organizationId, isActive: true, deletedAt: null, vertical: "HOTEL", capabilities: [{ key: "HOTEL_BOOKING", status: "ACTIVE" }, { key: "HOTEL_WEBSITE", status: "ACTIVE" }] },
      }),
    },
    organizationCapability: { findFirst: async () => ({ id: "cap" }) },
    hotelProperty: { findFirst: async ({ where }: { where: { slug: string } }) => where.slug === "damoon-hotel" ? { id: propertyId } : null },
    hotelRoomType: {
      findMany: async () => [{
        id: "rt-single",
        slug: "single-room",
        media: options.media ?? [],
      }],
    },
    hotelRoomTypeMedia: { count: async () => 0 },
    auditLog: {
      findMany: async () => (options.auditedClears ?? []).map((entityId) => ({ entityId })),
      count: async () => (options.auditedClears ?? []).length,
    },
    // Website Studio tables are never read by the public media read; make that a hard failure.
    hotelWebsitePage: new Proxy({}, { get: () => { throw new Error("Website Studio must not be read"); } }),
    hotelWebsitePublication: new Proxy({}, { get: () => { throw new Error("Website Studio must not be read"); } }),
    $queryRaw: async (query: { sql?: string; strings?: string[] }) => {
      const sql = query?.sql ?? (query?.strings ?? []).join("?");
      queries.push({ sql });
      // The availability approval lookup is the only raw query the publication service makes.
      if (/HotelPublicationApproval/.test(sql)) {
        if (!(options.studiosPublished ?? false)) return [];
        const type = /PROPERTY/.test(sql) ? "PROPERTY" : "ROOM_TYPE";
        return approvals.some((row) => row.resourceType === type) ? [{ id: "approval" }] : [];
      }
      return [];
    },
  };
  const client = {
    $transaction: async (callback: (client: unknown) => Promise<unknown>) => callback(tx),
  } as unknown as PrismaClient;
  return { client, queries };
}

const mediaRow = (overrides: Partial<{ url: string; organizationId: string; access: string; slot: string; sortOrder: number }> = {}) => ({
  roomTypeId: "rt-single",
  slot: overrides.slot ?? "GALLERY",
  sortOrder: overrides.sortOrder ?? 0,
  altText: { fa: "اتاق یک نفره" },
  image: {
    organizationId: overrides.organizationId ?? organizationId,
    filename: "single-room.webp",
    mimeType: "image/webp",
    url: overrides.url ?? imageUrl,
    access: overrides.access ?? "PUBLIC",
  },
});

test("Damoon scenario: zero availability approvals still serves an independently managed gallery", async () => {
  const { client, queries } = damoonDatabase({ approvals: [], media: [mediaRow()] });
  const result = await listPublicRoomTypeMedia("damoon-hotel.ir", "damoon-hotel", client);
  assert.ok(result, "the gallery must be served without any HotelPublicationApproval row");
  assert.equal(result.propertySlug, "damoon-hotel");
  const gallery = result.roomGalleries.find((entry) => entry.roomTypeSlug === "single-room");
  assert.ok(gallery);
  assert.equal(gallery.items.length, 1);
  assert.equal(gallery.items[0].src, imageUrl);
  assert.equal(gallery.migrated, true);
  assert.equal(queries.filter((query) => /HotelPublicationApproval/.test(query.sql)).length, 0, "presentation must not consult availability approvals");
});

test("Damoon scenario: the result is identical whether or not booking availability was approved", async () => {
  const without = await listPublicRoomTypeMedia("damoon-hotel.ir", "damoon-hotel", damoonDatabase({ approvals: [], media: [mediaRow()] }).client);
  const withApproval = await listPublicRoomTypeMedia("damoon-hotel.ir", "damoon-hotel", damoonDatabase({ approvals: [{ resourceType: "PROPERTY", resourceId: propertyId }, { resourceType: "ROOM_TYPE", resourceId: "rt-single" }], studiosPublished: true, media: [mediaRow()] }).client);
  assert.deepEqual(without, withApproval);
});

test("Damoon scenario: the Website Studio publication being revoked does not hide operational media", async () => {
  const { client } = damoonDatabase({ studiosPublished: false, media: [mediaRow()] });
  const result = await listPublicRoomTypeMedia("damoon-hotel.ir", "damoon-hotel", client);
  assert.equal(result?.roomGalleries[0]?.items.length, 1);
});

test("Damoon scenario: tenant resolution, active records and PUBLIC eligibility still gate the read", async () => {
  const unknownHost = await listPublicRoomTypeMedia("attacker.example", "damoon-hotel", damoonDatabase({ media: [mediaRow()] }).client);
  assert.equal(unknownHost, null, "an unverified host resolves no tenant");

  const wrongSlug = await listPublicRoomTypeMedia("damoon-hotel.ir", "other-property", damoonDatabase({ media: [mediaRow()] }).client);
  assert.equal(wrongSlug, null, "an unknown property slug is not served");

  const privateOnly = await listPublicRoomTypeMedia("damoon-hotel.ir", "damoon-hotel", damoonDatabase({ media: [mediaRow({ access: "PRIVATE" })] }).client);
  assert.deepEqual(privateOnly?.roomGalleries[0]?.items, [], "a PRIVATE image is never published");

  const foreignImage = await listPublicRoomTypeMedia("damoon-hotel.ir", "damoon-hotel", damoonDatabase({ media: [mediaRow({ organizationId: "otherorg", url: foreignUrl })] }).client);
  assert.deepEqual(foreignImage?.roomGalleries[0]?.items, [], "another tenant's image is never published");

  const mixed = await listPublicRoomTypeMedia("damoon-hotel.ir", "damoon-hotel", damoonDatabase({ media: [mediaRow(), mediaRow({ organizationId: "otherorg", url: foreignUrl, sortOrder: 1 })] }).client);
  assert.equal(mixed?.roomGalleries[0]?.items.length, 1, "only the tenant's own PUBLIC image survives");
  assert.equal(mixed?.roomGalleries[0]?.items[0].src, imageUrl);
});

test("Damoon scenario: an intentionally cleared gallery stays cleared and is never re-filled", async () => {
  const { client } = damoonDatabase({ media: [], auditedClears: ["rt-single"] });
  const result = await listPublicRoomTypeMedia("damoon-hotel.ir", "damoon-hotel", client);
  const gallery = result?.roomGalleries[0];
  assert.deepEqual(gallery?.items, []);
  assert.equal(gallery?.migrated, true, "a cleared gallery is migrated, so the backfill must skip it");
});

test("Damoon scenario: an unconfigured gallery keeps the site's static imagery", async () => {
  const { client } = damoonDatabase({ media: [], auditedClears: [] });
  const result = await listPublicRoomTypeMedia("damoon-hotel.ir", "damoon-hotel", client);
  const gallery = result?.roomGalleries[0];
  assert.deepEqual(gallery?.items, []);
  assert.equal(gallery?.migrated, false, "no rows and no history means the frontend keeps its static images");
});

test("Damoon scenario: twin-window is not part of the public mapping and gains no gallery", async () => {
  const { client } = damoonDatabase({ media: [mediaRow()] });
  const result = await listPublicRoomTypeMedia("damoon-hotel.ir", "damoon-hotel", client);
  assert.equal(result?.roomGalleries.some((gallery) => gallery.roomTypeSlug === "twin-window"), false);
});

test("audit rollback (SIMULATED transaction): a failed audit write aborts the media write", async () => {
  const calls: string[] = [];
  const client = {
    $transaction: async (callback: (tx: unknown) => Promise<unknown>) => {
      const state: { media: unknown[]; audits: unknown[] } = { media: [], audits: [] };
      const tx = {
        user: { findFirst: async () => ({ id: "u1", role: "ADMIN" }) },
        organizationMember: { findFirst: async () => ({ id: "m1" }) },
        hotelRoomType: { findFirst: async () => ({ id: "rt1", virtualTourUrl: null }) },
        $executeRaw: async () => 1,
        hotelRoomTypeMedia: {
          findMany: async () => state.media.map((row) => ({ ...(row as object), image: { organizationId: "org1", filename: "a.webp", url: "/api/media/org1/tenants/org1/uploads/a.webp", mimeType: "image/webp", access: "PUBLIC" } })),
          deleteMany: async () => { calls.push("deleteMany"); state.media = []; return { count: 0 }; },
          createMany: async ({ data }: { data: unknown[] }) => { calls.push("createMany"); state.media = data; return { count: data.length }; },
        },
        image: { findMany: async () => [{ id: "img1", organizationId: "org1", filename: "a.webp", url: `/api/media/org1/tenants/org1/uploads/a.webp`, mimeType: "image/webp", access: "PUBLIC" }] },
        auditLog: {
          count: async () => 0,
          create: async () => { calls.push("audit"); throw new Prisma.PrismaClientKnownRequestError("audit write failed", { code: "P2002", clientVersion: "6.19.3" }); },
        },
        $queryRaw: async () => [],
      };
      // SIMULATION ONLY: this stub discards its own state when the callback throws. It proves the
  // service issues the audit insert last and lets its failure propagate; it is NOT evidence that
  // PostgreSQL actually rolled back. Real rollback evidence lives in the disposable-database
  // integration test (`tests/integration/room-type-media.postgres.local.test.ts`).
      try {
        return await callback(tx);
      } catch (error) {
        state.media = [];
        state.audits = [];
        throw error;
      }
    },
  } as unknown as PrismaClient;
  const principal = { userId: "u1", role: "ADMIN", organizationId: "org1" };
  const scope = { organizationId: "org1", propertyId: "p1", roomTypeId: "rt1" };
  // The gallery version folds in the stored tour URL (empty when unset), so build it the same way.
  const { roomTypeMediaVersion } = await import("@/lib/hotel/management/room-type-media.service");
  const emptyVersion = roomTypeMediaVersion(["tour:"]);
  // The audit insert throws a P2002, which the service reports as a controlled conflict; the
  // point of this test is that the audit is issued last and its failure aborts the write.
  await assert.rejects(
    () => replaceRoomTypeMedia(principal, scope, { expectedVersion: emptyVersion, items: [{ imageId: "img1", slot: "GALLERY", sortOrder: 0, altText: {} }] }, client),
    /audit write failed/,
  );
  assert.deepEqual(calls, ["deleteMany", "createMany", "audit"], "the audit insert is the last step, and its failure is what rolls the write back");
});

test("the public route needs no Website Studio flag and only trusts the Host header", async () => {
  const { readFile } = await import("node:fs/promises");
  const route = await readFile("app/api/hotel/v1/room-type-media/route.ts", "utf8");
  assert.doesNotMatch(route, /isHotelWebsitePublicReadAvailable|public-website-gate/, "operational media must not be gated by the Website Studio rollout flag");
  assert.match(route, /request\.headers\.get\("host"\)/, "the tenant comes from the verified Host only");
  assert.doesNotMatch(route, /searchParams\.getAll\("organizationId"\)|organizationId=/, "no caller-supplied tenant selector");

  const { GET } = await import("@/app/api/hotel/v1/room-type-media/route");
  const invalid = await GET(new NextRequest("https://damoon-hotel.ir/api/hotel/v1/room-type-media?propertySlug=../etc"));
  assert.equal(invalid.status, 400, "an invalid property slug is refused before any database read");
  const missing = await GET(new NextRequest("https://damoon-hotel.ir/api/hotel/v1/room-type-media"));
  assert.equal(missing.status, 400, "a missing property slug is refused");
});
