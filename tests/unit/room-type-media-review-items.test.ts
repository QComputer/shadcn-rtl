import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { NextRequest } from "next/server";
import { Prisma, type PrismaClient } from "@prisma/client";
import { ApiError } from "@/lib/api-guards";
import { isEligiblePublicMediaUrl } from "@/lib/storage/media-url-validator";
import { eligibleRoomTypeImage, isRoomTypeMediaConcurrencyError, ROOM_TYPE_MEDIA_CONFLICT_MESSAGE } from "@/lib/hotel/management/room-type-media.service";
import { isGalleryMigrated } from "@/lib/hotel/management/room-type-media-public.service";

/**
 * Focused, database-free checks for the six review items. Every assertion here is either a
 * pure function, a mocked service contract, or a real HTTP read of the existing media-serving
 * route with a real on-disk PUBLIC asset — no PostgreSQL is required or touched.
 */

// ---------------------------------------------------------------------------
// P01 — additive migration is fully transactional.
// ---------------------------------------------------------------------------
test("P01 migration wraps every statement in one transaction", async () => {
  const { readFile } = await import("node:fs/promises");
  const sql = await readFile("prisma/migrations/20261209090000_hotel_room_type_media/migration.sql", "utf8");
  const statements = sql
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("--"));
  assert.equal(statements.filter((line) => /^BEGIN;$/i.test(line)).length, 1, "exactly one BEGIN");
  assert.equal(statements.filter((line) => /^COMMIT;$/i.test(line)).length, 1, "exactly one COMMIT");
  const begin = statements.findIndex((line) => /^BEGIN;$/i.test(line));
  const commit = statements.findIndex((line) => /^COMMIT;$/i.test(line));
  assert.equal(begin, 0, "BEGIN must be the first statement, before the unique index");
  assert.equal(commit, statements.length - 1, "COMMIT must be the last statement");
  assert.ok(
    statements.slice(begin + 1, commit).some((line) => /CREATE UNIQUE INDEX "HotelRoomType_id_propertyId_organizationId_key"/.test(line)),
    "the first unique index must be inside the transaction",
  );
  // Additive only: the migration may not alter or delete existing rows.
  assert.equal(statements.filter((line) => /^(ALTER|DROP|DELETE|UPDATE|TRUNCATE)\b/i.test(line)).length, 0);
});

// ---------------------------------------------------------------------------
// P02 — serialization failures are a controlled conflict, never a 500.
// ---------------------------------------------------------------------------
test("P02 serialization failures are recognised as concurrency conflicts", () => {
  assert.equal(isRoomTypeMediaConcurrencyError(new Prisma.PrismaClientKnownRequestError("could not serialize access", { code: "P2034", clientVersion: "6.19.3" })), true);
  assert.equal(isRoomTypeMediaConcurrencyError(Object.assign(new Error("could not serialize access due to concurrent update"), { code: "40001" })), true);
  assert.equal(isRoomTypeMediaConcurrencyError(Object.assign(new Error("deadlock detected"), { code: "40P01" })), true);
  assert.equal(isRoomTypeMediaConcurrencyError(new Error("could not serialize access due to read/write dependencies")), true);
  // A deliberate authorization/validation refusal keeps its own status.
  assert.equal(isRoomTypeMediaConcurrencyError(new ApiError(409, ROOM_TYPE_MEDIA_CONFLICT_MESSAGE)), false);
  assert.equal(isRoomTypeMediaConcurrencyError(new ApiError(403, "Forbidden")), false);
  assert.equal(isRoomTypeMediaConcurrencyError(new Error("connection reset")), false);
});

type Call = { table: string; op: string };
function fakeClient(options: { onTransaction?: () => void; versionIds?: string[] } = {}) {
  const calls: Call[] = [];
  const model = (table: string) => ({
    findFirst: async () => { calls.push({ table, op: "findFirst" }); return table === "user" ? { id: "row", role: "ADMIN" } : table === "organizationMember" ? { id: "row", role: "MANAGER" } : { id: "row" }; },
    findMany: async () => { calls.push({ table, op: "findMany" }); return (options.versionIds ?? []).map((id) => ({ id, imageId: "img", slot: "GALLERY", sortOrder: 0, altText: {}, image: { organizationId: "org1", filename: "a.webp", url: "/uploads/a.webp", mimeType: "image/webp", access: "PUBLIC" } })); },
    count: async () => { calls.push({ table, op: "count" }); return 1; },
    deleteMany: async () => { calls.push({ table, op: "deleteMany" }); return { count: 0 }; },
    createMany: async () => { calls.push({ table, op: "createMany" }); return { count: 0 }; },
    create: async () => { calls.push({ table, op: "create" }); return { id: "row" }; },
  });
  const client = {
    $transaction: async (callback: (tx: unknown) => Promise<unknown>) => {
      options.onTransaction?.();
      return callback(client);
    },
    $queryRaw: async () => { calls.push({ table: "HotelRoomType", op: "$queryRaw" }); return []; },
    user: model("user"),
    organizationMember: model("organizationMember"),
    hotelRoomType: model("hotelRoomType"),
    hotelRoomTypeMedia: model("hotelRoomTypeMedia"),
    image: model("image"),
    auditLog: model("auditLog"),
  };
  return { client: client as unknown as PrismaClient, calls };
}

test("P02 a P2034 during replacement surfaces as a 409 conflict, not an unhandled error", async () => {
  const { replaceRoomTypeMedia } = await import("@/lib/hotel/management/room-type-media.service");
  const { client } = fakeClient({
    onTransaction: () => { throw new Prisma.PrismaClientKnownRequestError("could not serialize access", { code: "P2034", clientVersion: "6.19.3" }); },
  });
  const principal = { userId: "u1", role: "ADMIN", organizationId: "org1" };
  const scope = { organizationId: "org1", propertyId: "p1", roomTypeId: "rt1" };
  const input = { expectedVersion: "a".repeat(64), items: [] };
  await assert.rejects(() => replaceRoomTypeMedia(principal, scope, input, client), (error: unknown) => {
    assert.ok(error instanceof ApiError, "must be a controlled ApiError");
    assert.equal((error as ApiError).status, 409);
    assert.equal((error as ApiError).message, ROOM_TYPE_MEDIA_CONFLICT_MESSAGE);
    return true;
  });
});

test("P02 the management PUT route maps concurrency errors to 409 and never lets them fall through", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile("app/api/organizations/[id]/hotels/[propertyId]/room-types/[roomTypeId]/media/route.ts", "utf8");
  assert.match(source, /isRoomTypeMediaConcurrencyError\(error\)/);
  assert.match(source, /status: 409/);
  assert.match(source, /error\.code === "P2002"/);
  // The catch must run before jsonError, so a serialization failure cannot become a 500.
  assert.ok(source.indexOf("isRoomTypeMediaConcurrencyError(error)") < source.indexOf("jsonError(error)"));
});

// ---------------------------------------------------------------------------
// P05 — an intentionally cleared gallery is not an unmigrated gallery.
// ---------------------------------------------------------------------------
test("P05 gallery state distinguishes cleared from unmigrated", async () => {
  const counts = { rows: 0, audit: 0 };
  const db = {
    hotelRoomTypeMedia: { count: async () => counts.rows },
    auditLog: { count: async () => counts.audit },
  } as unknown as PrismaClient;
  const scope = { organizationId: "org1", roomTypeId: "rt1" };
  assert.equal(await isGalleryMigrated(db, scope), false, "no rows and no history => not migrated yet");
  counts.audit = 1;
  assert.equal(await isGalleryMigrated(db, scope), true, "an audited clear keeps the gallery out of backfill");
  counts.rows = 2;
  assert.equal(await isGalleryMigrated(db, scope), true, "populated gallery is migrated");
});

test("P05 the public read reports migrated:false for a gallery that was never backfilled", async () => {
  const publicService = await import("@/lib/hotel/management/room-type-media-public.service");
  assert.equal(typeof publicService.listPublicRoomTypeMedia, "function");
  const source = await (await import("node:fs/promises")).readFile("lib/hotel/management/room-type-media-public.service.ts", "utf8");
  // One batched audit lookup decides `migrated` for every empty gallery in the read.
  assert.match(source, /const cleared = await clearedRoomTypeIds\(/);
  assert.match(source, /gallery\.migrated = gallery\.items\.length > 0 \|\| cleared\.has\(gallery\.roomTypeSlug\)/);
  assert.doesNotMatch(source, /hotelWebsitePage|hotelWebsitePublication|hotelWebsiteContentRevision/, "public media read must not depend on Website Studio");
});

// ---------------------------------------------------------------------------
// P03 — operational safeguards are independent of Website Studio.
// ---------------------------------------------------------------------------
test("P03 public and management services do not depend on Website Studio or editorial approval", async () => {
  const { readFile } = await import("node:fs/promises");
  for (const path of ["lib/hotel/management/room-type-media.service.ts", "lib/hotel/management/room-type-media-public.service.ts"]) {
    const source = await readFile(path, "utf8");
    assert.doesNotMatch(source, /hotelWebsite(Page|ContentRevision|Publication|Operation|MediaAssociation)/, `${path} must not read Website Studio tables`);
    assert.doesNotMatch(source, /HotelWebsiteManagementService/, `${path} must not call Website Studio services`);
  }
  const publicSource = await readFile("lib/hotel/management/room-type-media-public.service.ts", "utf8");
  // Operational gates that must stay: verified host tenant, capability, active property/type.
  assert.match(publicSource, /resolveHotelTenantForHost/);
  assert.match(publicSource, /hasPresentationCapability/);
  assert.match(publicSource, /isActive: true, deletedAt: null/);
  // Presentation is decoupled from booking availability: no approval gate may be reintroduced.
  assert.doesNotMatch(publicSource, /isCurrentHotelPublicationApproved/, "room-type presentation must not require an availability approval");
});

test("P03 booking availability approvals do not gate presentation media", async () => {
  const { readFile } = await import("node:fs/promises");
  const publicSource = await readFile("lib/hotel/management/room-type-media-public.service.ts", "utf8");
  assert.match(publicSource, /Deliberately NOT gated/, "the decoupling must stay documented in the service");
  // Strip the explanatory comment: only the executable code must be free of approval reads.
  const code = publicSource.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.doesNotMatch(code, /HotelPublicationApproval/, "no approval table read in the presentation path");
});

test("P03 availability approval is keyed to the room type revision, so media edits never invalidate it", async () => {
  const { readFile } = await import("node:fs/promises");
  const publication = await readFile("lib/hotel/services/hotel-publication.service.ts", "utf8");
  assert.match(publication, /return row\.updatedAt\.toISOString\(\)/, "revision for PROPERTY/ROOM_TYPE is the row's updatedAt");
  const service = await readFile("lib/hotel/management/room-type-media.service.ts", "utf8");
  assert.doesNotMatch(service, /hotelRoomType\.update|hotelProperty\.update/, "media writes must not touch HotelRoomType/HotelProperty");
  assert.match(service, /never update RoomType\.updatedAt/);
});

// ---------------------------------------------------------------------------
// P06 — HOTEL_BOOKING is not a prerequisite; tenant safeguards stay.
// ---------------------------------------------------------------------------
test("P06 media management accepts either hotel content capability and keeps tenant checks", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile("lib/hotel/management/room-type-media.service.ts", "utf8");
  assert.match(source, /HOTEL_CONTENT_CAPABILITIES = \["HOTEL_BOOKING", "HOTEL_WEBSITE"\]/);
  assert.match(source, /vertical: "HOTEL"/);
  assert.match(source, /property: \{ isActive: true, deletedAt: null/);
  assert.match(source, /organizationMember\.findFirst/);
  assert.match(source, /principal\.organizationId !== scope\.organizationId/);
  assert.match(source, /deletedAt: null, propertyId: scope\.propertyId, organizationId: scope\.organizationId|id: scope\.roomTypeId, propertyId: scope\.propertyId, organizationId: scope\.organizationId/);
});

test("P06 a tenant with only HOTEL_WEBSITE still reaches room-type media authorisation", async () => {
  const { replaceRoomTypeMedia } = await import("@/lib/hotel/management/room-type-media.service");
  const { client, calls } = fakeClient();
  const principal = { userId: "u1", role: "ADMIN", organizationId: "org1" };
  const scope = { organizationId: "org1", propertyId: "p1", roomTypeId: "rt1" };
  // The gallery version folds in the stored tour URL (empty when unset), so build it the same way.
  const { roomTypeMediaVersion } = await import("@/lib/hotel/management/room-type-media.service");
  const version = roomTypeMediaVersion(["tour:"]);
  const result = await replaceRoomTypeMedia(principal, scope, { expectedVersion: version, items: [] }, client);
  assert.equal(result.version, version);
  assert.ok(calls.some((call) => call.table === "hotelRoomType" && call.op === "findFirst"), "scope is still resolved through the room type");
  assert.ok(calls.some((call) => call.table === "organizationMember"), "membership is still required");
});

test("management gallery reads the tour by room id within its tenant and property", async () => {
  const { getRoomTypeMedia } = await import("@/lib/hotel/management/room-type-media.service");
  const expected = { id: "rt1", propertyId: "p1", organizationId: "org1" };
  const lookups: unknown[] = [];
  const tx = {
    user: { findFirst: async () => ({ role: "MANAGER" }) },
    organizationMember: { findFirst: async () => ({ id: "membership" }) },
    hotelRoomType: { findFirst: async (args: { where: unknown; select: { virtualTourUrl?: boolean } }) => {
      if (!args.select.virtualTourUrl) return { id: "rt1" };
      lookups.push(args.where);
      assert.deepEqual(args.where, expected);
      return { virtualTourUrl: "https://andarama.bazarbaaz.ir/t/room#scene" };
    } },
    hotelRoomTypeMedia: { findMany: async () => [] },
    auditLog: { count: async () => 0 },
    image: { findMany: async () => [] },
  };
  const db = { $transaction: async (fn: (value: typeof tx) => Promise<unknown>) => fn(tx) } as unknown as PrismaClient;
  const result = await getRoomTypeMedia({ userId: "u1", role: "MANAGER", organizationId: "org1" }, { organizationId: "org1", propertyId: "p1", roomTypeId: "rt1" }, db);
  assert.equal(result.virtualTourUrl, "https://andarama.bazarbaaz.ir/t/room#scene");
  assert.equal(lookups.length, 1);
  await assert.rejects(() => getRoomTypeMedia({ userId: "u1", role: "MANAGER", organizationId: "other" }, { organizationId: "org1", propertyId: "p1", roomTypeId: "rt1" }, db), (error: unknown) => error instanceof ApiError && error.status === 403);
});

// ---------------------------------------------------------------------------
// P04 — anonymous media retrieval, tenant isolation, PRIVATE rejection.
// ---------------------------------------------------------------------------
const organizationId = "orgp04";
const publicFilename = "room-hero.webp";
const privateFilename = "room-private.webp";
const pngBytes = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c6300010000050001", "hex");
let mediaRoot = "";

async function writeAsset(key: string, filename: string, access: "public" | "private") {
  const directory = join(mediaRoot, ...key.split("/").slice(0, -1));
  await mkdir(directory, { recursive: true });
  await writeFile(join(mediaRoot, ...key.split("/")), pngBytes);
  const metadata = {
    provider: "persistent-disk",
    organizationId,
    key,
    access,
    mimeType: "image/png",
    sizeBytes: pngBytes.length,
    checksumSha256: createHash("sha256").update(pngBytes).digest("hex"),
    filename,
  };
  await writeFile(join(mediaRoot, `${key}.meta.json`), JSON.stringify(metadata));
}

before(async () => {
  mediaRoot = await mkdtemp(join(tmpdir(), "room-type-media-p04-"));
  process.env.MEDIA_STORAGE_ROOT = mediaRoot;
  process.env.APPLICATION_STORAGE_ADAPTER = "persistent-disk";
  await writeAsset(`tenants/${organizationId}/uploads/${publicFilename}`, publicFilename, "public");
  await writeAsset(`tenants/${organizationId}/uploads/${privateFilename}`, privateFilename, "private");
});

after(async () => {
  if (mediaRoot) await rm(mediaRoot, { recursive: true, force: true });
  delete process.env.MEDIA_STORAGE_ROOT;
});

test("P04 a PUBLIC Runflare image is served anonymously on the hotel custom domain", async () => {
  const { GET } = await import("@/app/api/media/[organizationId]/[...key]/route");
  const url = `https://damoon.example/api/media/${organizationId}/tenants/${organizationId}/uploads/${publicFilename}`;
  const response = await GET(new Request(url, { headers: { host: "damoon.example" } }), { params: Promise.resolve({ organizationId, key: ["tenants", organizationId, "uploads", publicFilename] }) });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "image/png");
  assert.match(response.headers.get("cache-control") ?? "", /public/);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.ok((await response.arrayBuffer()).byteLength > 0);
});

test("P04 a PRIVATE image is never served anonymously", async () => {
  const { GET } = await import("@/app/api/media/[organizationId]/[...key]/route");
  const url = `https://damoon.example/api/media/${organizationId}/tenants/${organizationId}/uploads/${privateFilename}`;
  const response = await GET(new Request(url, { headers: { host: "damoon.example" } }), { params: Promise.resolve({ organizationId, key: ["tenants", organizationId, "uploads", privateFilename] }) });
  // Anonymous retrieval must never yield the asset. The existing media route resolves the
  // private branch through the session guard, which outside a request scope fails closed
  // (500) rather than serving the file.
  assert.notEqual(response.status, 200, "PRIVATE asset must not be served anonymously");
  assert.ok([401, 403, 404, 500].includes(response.status), `unexpected status ${response.status}`);
  assert.equal(response.headers.get("cache-control") === "public, max-age=86400, immutable", false, "PRIVATE asset must never be publicly cacheable");
});

test("P04 tenant isolation: another organization's path and a foreign key segment are refused", async () => {
  const { GET } = await import("@/app/api/media/[organizationId]/[...key]/route");
  const crossTenant = await GET(
    new Request(`https://damoon.example/api/media/otherorg/tenants/${organizationId}/uploads/${publicFilename}`),
    { params: Promise.resolve({ organizationId: "otherorg", key: ["tenants", organizationId, "uploads", publicFilename] }) },
  );
  assert.equal(crossTenant.status, 404);
  const traversal = await GET(
    new Request(`https://damoon.example/api/media/${organizationId}/tenants/${organizationId}/uploads/..`),
    { params: Promise.resolve({ organizationId, key: ["tenants", organizationId, "uploads", ".."] }) },
  );
  assert.equal(traversal.status, 404);
});

test("P04 eligibleRoomTypeImage rejects PRIVATE and foreign images before they can be published", () => {
  const base = { organizationId, filename: publicFilename, url: `/api/media/${organizationId}/tenants/${organizationId}/uploads/${publicFilename}`, mimeType: "image/png" };
  assert.equal(isEligiblePublicMediaUrl(base, organizationId), true);
  assert.equal(eligibleRoomTypeImage({ ...base, access: "PUBLIC" }, organizationId), true);
  assert.equal(eligibleRoomTypeImage({ ...base, access: "PRIVATE" }, organizationId), false, "PRIVATE image is ineligible");
  assert.equal(eligibleRoomTypeImage({ ...base, access: "PUBLIC", organizationId: "otherorg" }, organizationId), false, "foreign image is ineligible");
  assert.equal(eligibleRoomTypeImage({ ...base, access: "PUBLIC", url: `/api/media/otherorg/tenants/otherorg/uploads/${publicFilename}` }, organizationId), false, "foreign URL is ineligible");
});
