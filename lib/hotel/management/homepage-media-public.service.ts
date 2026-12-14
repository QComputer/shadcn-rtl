import "server-only";
import { Prisma, type PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db-runtime";
import { resolveHotelTenantForHost } from "@/lib/hotel/services/hotel-publication.service";
import { eligibleHomepageImage } from "./homepage-media.service";
import { HOMEPAGE_GALLERY_LIMIT, HOMEPAGE_INTERVAL_DEFAULT, sortHomepageMedia } from "./homepage-media-contract";

/** Item shape consumed by the Damoon frontend (src/slot/sortOrder/altText). */
export type PublicHomepageMediaItem = { src: string; slot: string; sortOrder: number; altText: Prisma.JsonValue };

/**
 * What the public homepage needs, and nothing else:
 *  - `configured: false` — this property has never saved homepage media, so the frontend keeps
 *    its bundled fallback imagery.
 *  - `configured: true` — the property saved it, including a save that emptied it. The frontend
 *    must then show exactly what is here: an explicit clear never re-fills with fallback assets.
 */
export type PublicHomepageMedia = {
  propertySlug: string;
  configured: boolean;
  items: PublicHomepageMediaItem[];
  heroTourUrls: string[];
  middleTourUrl: string | null;
  heroIntervalSeconds: number;
};

/** Capability that enables hotel presentation. Online booking is not required. */
const PRESENTATION_CAPABILITIES = ["HOTEL_WEBSITE", "HOTEL_BOOKING"] as const;

/**
 * Public homepage media read — operational presentation only.
 *
 * Gates that stay: verified custom-domain tenant (ACTIVE OrganizationDomain, active HOTEL
 * organization, active capability), active property, PUBLIC image eligibility and tenant
 * isolation (an image from another organization can never be served).
 *
 * Deliberately NOT consulted: Website Studio pages, revisions and publications,
 * `HotelPublicationApproval`, and `HOTEL_WEBSITE_PUBLIC_OPERATIONAL_ENABLED`. Those gate the
 * editorial CMS payload and booking availability; operational homepage media is neither, so a
 * CMS `UNPUBLISHED` response can never hide it.
 */
export async function getPublicHomepageMedia(host: string | null, propertySlug: string, db: PrismaClient = prisma): Promise<PublicHomepageMedia | null> {
  return db.$transaction(async (tx) => {
    const tenant = await resolveHotelTenantForHost(host, tx);
    if (!tenant) return null;
    if (!await hasPresentationCapability(tx, tenant.organizationId)) return null;
    const property = await tx.hotelProperty.findFirst({
      where: { organizationId: tenant.organizationId, slug: propertySlug, isActive: true, deletedAt: null },
      select: { id: true, slug: true },
    });
    if (!property) return null;
    const scope = { organizationId: tenant.organizationId, propertyId: property.id };
    const [rows, settingsRow] = await Promise.all([
      tx.hotelPropertyHomepageMedia.findMany({ where: scope, include: { image: { select: { organizationId: true, filename: true, mimeType: true, url: true, access: true } } } }),
      tx.hotelPropertyHomepageMediaSettings.findUnique({ where: { organizationId_propertyId: scope } }),
    ]);
    const items: PublicHomepageMediaItem[] = sortHomepageMedia(rows)
      .filter((row) => eligibleHomepageImage(row.image, scope.organizationId))
      // The middle section shows four gallery images; the hero holds at most one per slot.
      .filter((row) => row.slot !== "GALLERY" || row.sortOrder < HOMEPAGE_GALLERY_LIMIT)
      .map((row) => ({ src: row.image.url, slot: row.slot, sortOrder: row.sortOrder, altText: row.altText }));
    const heroTourUrls = Array.isArray(settingsRow?.heroTourUrls)
      ? settingsRow.heroTourUrls.filter((value): value is string => typeof value === "string")
      : [];
    return {
      propertySlug: property.slug,
      configured: items.length > 0 || settingsRow !== null,
      items,
      heroTourUrls,
      middleTourUrl: settingsRow?.middleTourUrl ?? null,
      heroIntervalSeconds: settingsRow?.heroIntervalSeconds ?? HOMEPAGE_INTERVAL_DEFAULT,
    };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

async function hasPresentationCapability(tx: Prisma.TransactionClient, organizationId: string) {
  const capability = await tx.organizationCapability.findFirst({
    where: { organizationId, key: { in: [...PRESENTATION_CAPABILITIES] }, status: "ACTIVE", enabledAt: { not: null }, disabledAt: null },
    select: { id: true },
  });
  return Boolean(capability);
}

/** Exposed for focused tests: whether this property's homepage media was ever configured. */
export async function isHomepageMediaConfigured(db: PrismaClient | Prisma.TransactionClient, scope: { organizationId: string; propertyId: string }) {
  const rows = await db.hotelPropertyHomepageMedia.count({ where: scope });
  if (rows > 0) return true;
  const settings = await db.hotelPropertyHomepageMediaSettings.findUnique({ where: { organizationId_propertyId: scope }, select: { propertyId: true } });
  return settings !== null;
}
