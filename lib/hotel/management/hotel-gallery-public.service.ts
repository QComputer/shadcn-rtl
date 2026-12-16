import "server-only";
import { Prisma, type PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db-runtime";
import { resolveHotelTenantForHost } from "@/lib/hotel/services/hotel-publication.service";
import { eligibleGalleryImage } from "./hotel-gallery.service";
import { sortGallery, landingPageGalleryItems } from "./hotel-gallery-contract";

export type PublicGalleryItem = {
  imageId: string;
  src: string;
  sortOrder: number;
  metadata?: {
    title?: { fa?: string; en?: string; ar?: string };
    description?: { fa?: string; en?: string; ar?: string };
    linkUrl?: string;
    linkLabel?: { fa?: string; en?: string; ar?: string };
    altText?: { fa?: string; en?: string; ar?: string };
  };
};

export type PublicGallery = {
  propertySlug: string;
  configured: boolean;
  items: PublicGalleryItem[];
};

const PRESENTATION_CAPABILITIES = ["HOTEL_WEBSITE", "HOTEL_BOOKING"] as const;

export async function getPublicHotelGallery(host: string | null, propertySlug: string, db: PrismaClient = prisma): Promise<PublicGallery | null> {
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
    const rows = await tx.hotelPropertyGallery.findMany({ where: scope, include: { image: { select: { organizationId: true, filename: true, mimeType: true, url: true, access: true } } } });
    const items = sortGallery(rows)
      .filter((row) => eligibleGalleryImage(row.image, scope.organizationId))
      .map((row) => ({
        imageId: row.imageId,
        src: row.image.url,
        sortOrder: row.sortOrder,
        metadata: {
          title: (row.title as { fa?: string; en?: string; ar?: string } | null) ?? undefined,
          description: (row.description as { fa?: string; en?: string; ar?: string } | null) ?? undefined,
          linkUrl: row.linkUrl ?? undefined,
          linkLabel: (row.linkLabel as { fa?: string; en?: string; ar?: string } | null) ?? undefined,
          altText: (row.altText as { fa?: string; en?: string; ar?: string } | null) ?? undefined,
        },
      }));
    return {
      propertySlug: property.slug,
      configured: items.length > 0,
      items,
    };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

export async function getPublicLandingPageGallery(host: string | null, propertySlug: string, db: PrismaClient = prisma): Promise<PublicGalleryItem[] | null> {
  const gallery = await getPublicHotelGallery(host, propertySlug, db);
  if (!gallery) return null;
  const landingItems = landingPageGalleryItems(gallery.items.map((item) => ({ ...item, eligible: true })));
  return landingItems.map((item) => ({
    imageId: item.imageId,
    src: item.src,
    sortOrder: item.sortOrder,
    metadata: item.metadata,
  }));
}

async function hasPresentationCapability(tx: Prisma.TransactionClient, organizationId: string) {
  const capability = await tx.organizationCapability.findFirst({
    where: { organizationId, key: { in: [...PRESENTATION_CAPABILITIES] }, status: "ACTIVE", enabledAt: { not: null }, disabledAt: null },
    select: { id: true },
  });
  return Boolean(capability);
}

export async function isHotelGalleryConfigured(db: PrismaClient | Prisma.TransactionClient, scope: { organizationId: string; propertyId: string }) {
  const rows = await db.hotelPropertyGallery.count({ where: scope });
  return rows > 0;
}
