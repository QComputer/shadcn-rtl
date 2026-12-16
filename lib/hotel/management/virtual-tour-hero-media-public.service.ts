import "server-only";
import { Prisma, type PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db-runtime";
import { resolveHotelTenantForHost } from "@/lib/hotel/services/hotel-publication.service";
import { eligibleVirtualTourHeroImage } from "./virtual-tour-hero-media.service";
import { sortVirtualTourHeroMedia } from "./virtual-tour-hero-media-contract";

export type PublicVirtualTourHeroMediaItem = { src: string; slot: string; sortOrder: number; altText: Prisma.JsonValue };

export type PublicVirtualTourHeroMedia = {
  propertySlug: string;
  configured: boolean;
  items: PublicVirtualTourHeroMediaItem[];
  virtualTourUrls: string[];
  intervalSeconds: number;
};

const PRESENTATION_CAPABILITIES = ["HOTEL_WEBSITE", "HOTEL_BOOKING"] as const;

export async function getPublicVirtualTourHeroMedia(host: string | null, propertySlug: string, db: PrismaClient = prisma): Promise<PublicVirtualTourHeroMedia | null> {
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
      tx.hotelVirtualTourHeroMedia.findMany({ where: scope, include: { image: { select: { organizationId: true, filename: true, mimeType: true, url: true, access: true } } } }),
      tx.hotelVirtualTourHeroMediaSettings.findUnique({ where: { propertyId_organizationId: scope } }),
    ]);
    const items: PublicVirtualTourHeroMediaItem[] = sortVirtualTourHeroMedia(rows)
      .filter((row) => eligibleVirtualTourHeroImage(row.image, scope.organizationId))
      .map((row) => ({ src: row.image.url, slot: row.slot, sortOrder: row.sortOrder, altText: row.altText }));
    const virtualTourUrls = Array.isArray(settingsRow?.virtualTourUrls)
      ? settingsRow.virtualTourUrls.filter((value): value is string => typeof value === "string")
      : [];
    return {
      propertySlug: property.slug,
      configured: items.length > 0 || settingsRow !== null,
      items,
      virtualTourUrls,
      intervalSeconds: settingsRow?.intervalSeconds ?? VIRTUAL_TOUR_INTERVAL_DEFAULT,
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

const VIRTUAL_TOUR_INTERVAL_DEFAULT = 10;

export async function isVirtualTourHeroMediaConfigured(db: PrismaClient | Prisma.TransactionClient, scope: { organizationId: string; propertyId: string }) {
  const rows = await db.hotelVirtualTourHeroMedia.count({ where: scope });
  if (rows > 0) return true;
  const settings = await db.hotelVirtualTourHeroMediaSettings.findUnique({ where: { propertyId_organizationId: scope }, select: { propertyId: true } });
  return settings !== null;
}
