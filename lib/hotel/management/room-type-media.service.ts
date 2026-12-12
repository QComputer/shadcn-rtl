import "server-only";
import { createHash } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db-runtime";
import { ApiError } from "@/lib/api-guards";
import { isEligiblePublicMediaUrl } from "@/lib/storage/media-url-validator";
import { replaceRoomTypeMediaSchema, type ReplaceRoomTypeMedia } from "./room-type-media-contract";

type Scope = { organizationId: string; propertyId: string; roomTypeId: string };
type Principal = { userId: string; role: string; organizationId?: string | null };
type Tx = Prisma.TransactionClient;
const imageSelect = { id: true, organizationId: true, filename: true, url: true, mimeType: true, access: true } as const;

export const ROOM_TYPE_MEDIA_CONFLICT_MESSAGE = "Room type media changed; reload before saving";
/** Content capability for accommodation presentation. Online booking is NOT required. */
const HOTEL_CONTENT_CAPABILITIES = ["HOTEL_BOOKING", "HOTEL_WEBSITE"] as const;

export function eligibleRoomTypeImage(image: { organizationId: string | null; filename: string | null; url: string; mimeType: string | null; access: string }, organizationId: string) {
  return image.organizationId === organizationId && image.access === "PUBLIC" && isEligiblePublicMediaUrl(image, organizationId);
}

/**
 * Serialization failures (Prisma P2034, PostgreSQL 40001/40P01) are an expected outcome of
 * two concurrent replacements, never an internal error. They are mapped to the same
 * controlled conflict response as a stale `expectedVersion`.
 */
export function isRoomTypeMediaConcurrencyError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return true;
  if (error instanceof ApiError) return false;
  const code = (error as { code?: unknown } | null)?.code;
  if (code === "40001" || code === "40P01") return true;
  const message = error instanceof Error ? error.message : "";
  return /could not serialize access|serialization failure|deadlock detected/i.test(message);
}

export function roomTypeMediaConflict() {
  return new ApiError(409, ROOM_TYPE_MEDIA_CONFLICT_MESSAGE);
}

async function authorize(tx: Tx, principal: Principal, scope: Scope) {
  if (!["SUPER_ADMIN", "ADMIN", "MANAGER"].includes(principal.role) || (principal.role !== "SUPER_ADMIN" && principal.organizationId !== scope.organizationId)) throw new ApiError(403, "Forbidden");
  const user = await tx.user.findFirst({ where: { id: principal.userId, isActive: true, deletedAt: null }, select: { role: true } });
  if (!user || user.role !== principal.role) throw new ApiError(403, "Forbidden");
  if (principal.role !== "SUPER_ADMIN" && !await tx.organizationMember.findFirst({ where: { organizationId: scope.organizationId, userId: principal.userId, isActive: true, role: { in: ["ADMIN", "MANAGER"] } }, select: { id: true } })) throw new ApiError(403, "Forbidden");
  // Operational room-type media is accommodation presentation, so either the hotel booking
  // capability or the hotel website capability enables it. Tenant, property and capability
  // state are still enforced; online booking is not a prerequisite for managing media.
  const room = await tx.hotelRoomType.findFirst({ where: { id: scope.roomTypeId, propertyId: scope.propertyId, organizationId: scope.organizationId, deletedAt: null, property: { isActive: true, deletedAt: null, organization: { isActive: true, deletedAt: null, vertical: "HOTEL", capabilities: { some: { key: { in: [...HOTEL_CONTENT_CAPABILITIES] }, status: "ACTIVE", enabledAt: { not: null }, disabledAt: null } } } } }, select: { id: true } });
  if (!room) throw new ApiError(404, "Room type not found");
}

async function read(tx: Tx, scope: Scope, options?: { includeLibrary?: boolean }) {
  const rows = await tx.hotelRoomTypeMedia.findMany({ where: scope, orderBy: [{ slot: "asc" }, { sortOrder: "asc" }, { id: "asc" }], include: { image: { select: imageSelect } } });
  const room = await tx.hotelRoomType.findFirst({ where: { id: scope.roomTypeId, propertyId: scope.propertyId, organizationId: scope.organizationId }, select: { virtualTourUrl: true } });
  const virtualTourUrl = room?.virtualTourUrl ?? null;
  // The tour URL is part of the gallery version, so a stale editor conflicts on a tour-only
  // change exactly as it does on a media change.
  const version = createVersion([...rows.map((row) => row.id), `tour:${virtualTourUrl ?? ""}`]);
  return {
    version,
    virtualTourUrl,
    // `migrated` mirrors the public read: rows, or a recorded replacement. An intentional clear
    // leaves rows empty but keeps its audit record, so the editor can tell "never configured"
    // from "deliberately emptied" without asking the public endpoint.
    migrated: rows.length > 0 || await isGalleryMigrated(tx, scope),
    items: rows.map(r => ({ imageId: r.imageId, slot: r.slot, sortOrder: r.sortOrder, altText: r.altText, eligible: eligibleRoomTypeImage(r.image, scope.organizationId) })),
    // A01: the URL the editor needs for its preview. Only an eligible image exposes one, so a
    // private or foreign image can never be rendered by the management UI.
    images: rows.filter(r => eligibleRoomTypeImage(r.image, scope.organizationId)).map(r => ({ imageId: r.imageId, src: r.image.url, filename: r.image.filename ?? "", mimeType: r.image.mimeType ?? "" })),
    // A02: previously uploaded PUBLIC images of this tenant, independent of Website Studio.
    library: options?.includeLibrary === false ? [] : await library(tx, scope.organizationId),
  };
}

/** Existing eligible images of the tenant: PUBLIC, supported type, canonical tenant-disk URL. */
async function library(tx: Tx, organizationId: string, limit = 60) {
  const candidates = await tx.image.findMany({
    where: { organizationId, access: "PUBLIC", mimeType: { in: ["image/jpeg", "image/png", "image/webp", "image/gif"] } },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: { id: true, organizationId: true, filename: true, url: true, mimeType: true, access: true },
  });
  return candidates.filter(image => eligibleRoomTypeImage(image, organizationId)).map(image => ({ imageId: image.id, src: image.url, filename: image.filename ?? "", mimeType: image.mimeType ?? "" }));
}

/** Rows, or a recorded replacement — the same rule the public read uses. */
async function isGalleryMigrated(tx: Tx, scope: Scope) {
  const audited = await tx.auditLog.count({ where: { organizationId: scope.organizationId, entityType: "HotelRoomTypeMedia", entityId: scope.roomTypeId, action: "UPDATE" } });
  return audited > 0;
}

function createVersion(ids: readonly string[]) {
  return createHash("sha256").update(JSON.stringify(ids)).digest("hex");
}

export async function getRoomTypeMedia(principal: Principal, scope: Scope, db: PrismaClient = prisma) {
  return db.$transaction(async tx => { await authorize(tx, principal, scope); return read(tx, scope); }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

export async function replaceRoomTypeMedia(principal: Principal, scope: Scope, input: ReplaceRoomTypeMedia, db: PrismaClient = prisma) {
  const parsed = replaceRoomTypeMediaSchema.parse(input);
  try {
    return await db.$transaction(async tx => {
      await authorize(tx, principal, scope);
      // Serialize writes even when the current gallery is empty; never update RoomType.updatedAt.
      await tx.$queryRaw`SELECT "id" FROM "HotelRoomType" WHERE "id"=${scope.roomTypeId} AND "propertyId"=${scope.propertyId} AND "organizationId"=${scope.organizationId} FOR UPDATE`;
      // B02: the write path reads only the persisted gallery — never the tenant image library,
      // so the audit records the gallery state and nothing else.
      const before = await read(tx, scope, { includeLibrary: false });
      if (before.version !== parsed.expectedVersion) throw roomTypeMediaConflict();
      const ids = [...new Set(parsed.items.map(i => i.imageId))];
      const images = await tx.image.findMany({ where: { id: { in: ids }, organizationId: scope.organizationId, access: "PUBLIC" }, select: imageSelect });
      if (images.length !== ids.length || images.some(i => !eligibleRoomTypeImage(i, scope.organizationId))) throw new ApiError(422, "Invalid or unavailable image");
      // The tour URL is optional: absent keeps the stored value, empty or null clears it.
      const nextTour = parsed.virtualTourUrl === undefined ? before.virtualTourUrl : (parsed.virtualTourUrl || null);
      // Raw UPDATE so only the tour column changes: `updatedAt` is the room type's revision,
      // which booking/availability approvals are keyed to, so a presentation edit must not bump it.
      if (nextTour !== before.virtualTourUrl) {
        await tx.$executeRaw`UPDATE "HotelRoomType" SET "virtualTourUrl" = ${nextTour} WHERE "id" = ${scope.roomTypeId} AND "propertyId" = ${scope.propertyId} AND "organizationId" = ${scope.organizationId}`;
      }
      await tx.hotelRoomTypeMedia.deleteMany({ where: scope });
      if (parsed.items.length) await tx.hotelRoomTypeMedia.createMany({ data: parsed.items.map(i => ({ ...scope, ...i, altText: i.altText as Prisma.InputJsonObject })) });
      const after = await read(tx, scope, { includeLibrary: false });
      // B02: audit only what this gallery persists: version, migrated flag and its items.
      const galleryState = (gallery: typeof before) => ({ version: gallery.version, migrated: gallery.migrated, items: gallery.items, virtualTourUrl: gallery.virtualTourUrl });
      await tx.auditLog.create({ data: { action: "UPDATE", entityType: "HotelRoomTypeMedia", entityId: scope.roomTypeId, userId: principal.userId, organizationId: scope.organizationId, previousValue: JSON.parse(JSON.stringify(galleryState(before))), newValue: JSON.parse(JSON.stringify(galleryState(after))) } });
      // The response still carries the library the editor needs after a save.
      return { ...after, library: await library(tx, scope.organizationId) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 15000 });
  } catch (error) {
    if (isRoomTypeMediaConcurrencyError(error)) throw roomTypeMediaConflict();
    throw error;
  }
}

export { createVersion as roomTypeMediaVersion };
