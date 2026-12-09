import "server-only";
import { Prisma, type PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db-runtime";
import { resolveHotelTenantForHost } from "@/lib/hotel/services/hotel-publication.service";
import { eligibleRoomTypeImage } from "./room-type-media.service";

/** Item shape consumed by the Damoon frontend (src/slot/sortOrder/altText). */
export type PublicRoomTypeMediaItem = { src: string; slot: string; sortOrder: number; altText: Prisma.JsonValue };
export type PublicRoomTypeGallery = { roomTypeSlug: string; items: PublicRoomTypeMediaItem[]; migrated: boolean; virtualTourUrl: string | null };

/** Capability that enables hotel accommodation presentation. Booking is not required. */
const PRESENTATION_CAPABILITIES = ["HOTEL_BOOKING", "HOTEL_WEBSITE"] as const;

/**
 * Public room-type media read — accommodation *presentation* only.
 *
 * Gates that stay: verified custom-domain tenant (ACTIVE domain, active HOTEL organization),
 * active organization capability, active property, active non-deleted room type, PUBLIC image
 * eligibility and tenant isolation (an image from another organization can never be served).
 *
 * Deliberately NOT gated: `HotelPublicationApproval` for PROPERTY/ROOM_TYPE. Those approvals
 * guard booking availability, quoting and reservation policies — they are keyed to the
 * `HotelProperty`/`HotelRoomType` revisions and a hotel may legitimately have none (Damoon has
 * zero). Requiring them here would withhold presentation media from a hotel whose galleries a
 * manager has configured, so presentation is decoupled from booking availability.
 *
 * Website Studio (pages, revisions, editorial publication) is not consulted either.
 */
export async function listPublicRoomTypeMedia(host: string | null, propertySlug: string, db: PrismaClient = prisma) {
  return db.$transaction(async tx => {
    const tenant = await resolveHotelTenantForHost(host, tx);
    if (!tenant) return null;
    if (!await hasPresentationCapability(tx, tenant.organizationId)) return null;
    const property = await tx.hotelProperty.findFirst({ where: { organizationId: tenant.organizationId, slug: propertySlug, isActive: true, deletedAt: null }, select: { id: true } });
    if (!property) return null;
    const scope = { organizationId: tenant.organizationId, propertyId: property.id };
    const rooms = await tx.hotelRoomType.findMany({
      where: { ...scope, isActive: true, deletedAt: null },
      orderBy: [{ sortOrder: "asc" }, { slug: "asc" }],
      select: {
        id: true,
        slug: true,
        virtualTourUrl: true,
        media: {
          orderBy: [{ slot: "asc" }, { sortOrder: "asc" }],
          include: { image: { select: { organizationId: true, filename: true, mimeType: true, url: true, access: true } } },
        },
      },
    });
    const roomGalleries: PublicRoomTypeGallery[] = rooms.map(room => {
      const items = room.media
        .filter(media => eligibleRoomTypeImage(media.image, scope.organizationId))
        .map(media => ({ src: media.image.url, slot: media.slot, sortOrder: media.sortOrder, altText: media.altText }));
      return { roomTypeSlug: room.slug, items, migrated: false, virtualTourUrl: room.virtualTourUrl ?? null };
    });
    // P05: a gallery with rows is migrated. A gallery without rows is migrated only when a
    // replacement was audited — an intentional clear keeps its audit record, so it must never
    // be re-filled by the legacy backfill, while an untouched gallery may still be.
    const cleared = await clearedRoomTypeIds(tx, scope, roomGalleries.filter(gallery => gallery.items.length === 0).map(gallery => gallery.roomTypeSlug), rooms);
    for (const gallery of roomGalleries) {
      gallery.migrated = gallery.items.length > 0 || cleared.has(gallery.roomTypeSlug);
    }
    return { propertySlug, roomGalleries };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

async function hasPresentationCapability(tx: Prisma.TransactionClient, organizationId: string) {
  const capability = await tx.organizationCapability.findFirst({
    where: { organizationId, key: { in: [...PRESENTATION_CAPABILITIES] }, status: "ACTIVE", enabledAt: { not: null }, disabledAt: null },
    select: { id: true },
  });
  return Boolean(capability);
}

/** Room types with at least one audited media replacement, resolved in one query. */
async function clearedRoomTypeIds(tx: Prisma.TransactionClient, scope: { organizationId: string; propertyId: string }, slugs: string[], rooms: Array<{ id: string; slug: string }>) {
  if (!slugs.length) return new Set<string>();
  const ids = rooms.filter(room => slugs.includes(room.slug)).map(room => room.id);
  const audited = await tx.auditLog.findMany({
    where: { organizationId: scope.organizationId, entityType: "HotelRoomTypeMedia", action: "UPDATE", entityId: { in: ids } },
    select: { entityId: true },
  });
  const auditedIds = new Set(audited.map(row => row.entityId));
  return new Set(rooms.filter(room => auditedIds.has(room.id)).map(room => room.slug));
}

/**
 * A gallery counts as migrated once it has rows, or once a replacement was recorded.
 * An intentional clear deletes the rows but keeps its audit record, so a cleared gallery
 * is `migrated: true` and must never be re-filled by the legacy backfill.
 */
export async function isGalleryMigrated(db: PrismaClient | Prisma.TransactionClient, scope: { organizationId: string; roomTypeId: string }) {
  const rows = await db.hotelRoomTypeMedia.count({ where: { organizationId: scope.organizationId, roomTypeId: scope.roomTypeId } });
  if (rows > 0) return true;
  const audited = await db.auditLog.count({ where: { organizationId: scope.organizationId, entityType: "HotelRoomTypeMedia", entityId: scope.roomTypeId, action: "UPDATE" } });
  return audited > 0;
}
