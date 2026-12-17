import "server-only";
import { createHash } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db-runtime";
import { ApiError } from "@/lib/api-guards";
import { isEligiblePublicMediaUrl } from "@/lib/storage/media-url-validator";
import { ZodError } from "zod";
import {
  replaceGallerySchema,
  sortGallery,
  type ReplaceGallery,
} from "./hotel-gallery-contract";

type Scope = { organizationId: string; propertyId: string };
type Principal = { userId: string; role: string; organizationId?: string | null };
type Tx = Prisma.TransactionClient;
const imageSelect = { id: true, organizationId: true, filename: true, url: true, mimeType: true, access: true } as const;

export const HOTEL_GALLERY_CONFLICT_MESSAGE = "Gallery changed; reload before saving";
const PRESENTATION_CAPABILITIES = ["HOTEL_WEBSITE", "HOTEL_BOOKING"] as const;

export function eligibleGalleryImage(
  image: { organizationId: string | null; filename: string | null; url: string; mimeType: string | null; access: string },
  organizationId: string,
) {
  return image.organizationId === organizationId && image.access === "PUBLIC" && isEligiblePublicMediaUrl(image, organizationId);
}

export function isHotelGalleryConcurrencyError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return true;
  if (error instanceof ApiError) return false;
  const code = (error as { code?: unknown } | null)?.code;
  if (code === "40001" || code === "40P01") return true;
  const message = error instanceof Error ? error.message : "";
  return /could not serialize access|serialization failure|deadlock detected/i.test(message);
}

export function hotelGalleryConflict() {
  return new ApiError(409, HOTEL_GALLERY_CONFLICT_MESSAGE);
}

async function authorize(tx: Tx, principal: Principal, scope: Scope) {
  if (!["SUPER_ADMIN", "ADMIN", "MANAGER"].includes(principal.role) || (principal.role !== "SUPER_ADMIN" && principal.organizationId !== scope.organizationId)) throw new ApiError(403, "Forbidden");
  const user = await tx.user.findFirst({ where: { id: principal.userId, isActive: true, deletedAt: null }, select: { role: true } });
  if (!user || user.role !== principal.role) throw new ApiError(403, "Forbidden");
  if (principal.role !== "SUPER_ADMIN" && !await tx.organizationMember.findFirst({ where: { organizationId: scope.organizationId, userId: principal.userId, isActive: true, role: { in: ["ADMIN", "MANAGER"] } }, select: { id: true } })) throw new ApiError(403, "Forbidden");
  const property = await tx.hotelProperty.findFirst({
    where: {
      id: scope.propertyId,
      organizationId: scope.organizationId,
      isActive: true,
      deletedAt: null,
      organization: { isActive: true, deletedAt: null, vertical: "HOTEL", capabilities: { some: { key: { in: [...PRESENTATION_CAPABILITIES] }, status: "ACTIVE", enabledAt: { not: null }, disabledAt: null } } },
    },
    select: { id: true },
  });
  if (!property) throw new ApiError(404, "Property not found");
}

async function read(tx: Tx, scope: Scope, options?: { includeLibrary?: boolean }) {
  const rows = await tx.hotelPropertyGallery.findMany({ where: scope, include: { image: { select: imageSelect } } });
  const items = sortGallery(rows).map((row) => ({
    imageId: row.imageId,
    sortOrder: row.sortOrder,
    metadata: {
      title: (row.title as { fa?: string; en?: string; ar?: string } | null) ?? undefined,
      description: (row.description as { fa?: string; en?: string; ar?: string } | null) ?? undefined,
      linkUrl: row.linkUrl ?? undefined,
      linkLabel: (row.linkLabel as { fa?: string; en?: string; ar?: string } | null) ?? undefined,
      altText: (row.altText as { fa?: string; en?: string; ar?: string } | null) ?? undefined,
    },
    eligible: eligibleGalleryImage(row.image, scope.organizationId),
  }));
  const version = createVersion(items.map((item) => `${item.sortOrder}:${item.imageId}`));
  return {
    version,
    configured: items.length > 0,
    items,
    images: items
      .map((item, index) => ({ item, row: sortGallery(rows)[index] }))
      .filter(({ row }) => eligibleGalleryImage(row.image, scope.organizationId))
      .map(({ item, row }) => ({ imageId: item.imageId, src: row.image.url, filename: row.image.filename ?? "", mimeType: row.image.mimeType ?? "" })),
    library: options?.includeLibrary === false ? [] : await library(tx, scope.organizationId),
  };
}

async function library(tx: Tx, organizationId: string, limit = 60) {
  const candidates = await tx.image.findMany({
    where: { organizationId, access: "PUBLIC", mimeType: { in: ["image/jpeg", "image/png", "image/webp", "image/gif"] } },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: imageSelect,
  });
  return candidates
    .filter((image) => eligibleGalleryImage(image, organizationId))
    .map((image) => ({ imageId: image.id, src: image.url, filename: image.filename ?? "", mimeType: image.mimeType ?? "" }));
}

function createVersion(parts: readonly string[]) {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

export async function getHotelGallery(principal: Principal, scope: Scope, db: PrismaClient = prisma) {
  return db.$transaction(async (tx) => { await authorize(tx, principal, scope); return read(tx, scope); }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

export async function replaceHotelGallery(principal: Principal, scope: Scope, input: ReplaceGallery, db: PrismaClient = prisma) {
  let parsed: ReplaceGallery;
  try {
    parsed = replaceGallerySchema.parse(input);
  } catch (error) {
    if (error instanceof ZodError) {
      throw new ApiError(422, "Invalid hotel management input");
    }
    throw error;
  }
  try {
    return await db.$transaction(async (tx) => {
      await authorize(tx, principal, scope);
      const before = await read(tx, scope, { includeLibrary: false });
      if (before.version !== parsed.expectedVersion) throw hotelGalleryConflict();
      const ids = [...new Set(parsed.items.map((item) => item.imageId))];
      const images = await tx.image.findMany({ where: { id: { in: ids }, organizationId: scope.organizationId, access: "PUBLIC" }, select: imageSelect });
      if (images.length !== ids.length || images.some((image) => !eligibleGalleryImage(image, scope.organizationId))) throw new ApiError(422, "Invalid or unavailable image");
      await tx.hotelPropertyGallery.deleteMany({ where: scope });
      if (parsed.items.length) {
        await tx.hotelPropertyGallery.createMany({
          data: parsed.items.map((item) => ({
            ...scope,
            imageId: item.imageId,
            sortOrder: item.sortOrder,
            title: item.metadata?.title ?? null,
            description: item.metadata?.description ?? null,
            linkUrl: item.metadata?.linkUrl ?? null,
            linkLabel: item.metadata?.linkLabel ?? null,
            altText: item.metadata?.altText ?? null,
          })),
        });
      }
      const after = await read(tx, scope, { includeLibrary: false });
      const state = (media: typeof before) => ({ version: media.version, configured: media.configured, items: media.items });
      await tx.auditLog.create({ data: { action: "UPDATE", entityType: "HotelPropertyGallery", entityId: scope.propertyId, userId: principal.userId, organizationId: scope.organizationId, previousValue: JSON.parse(JSON.stringify(state(before))), newValue: JSON.parse(JSON.stringify(state(after))) } });
      return { ...after, library: await library(tx, scope.organizationId) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 15000 });
  } catch (error) {
    if (isHotelGalleryConcurrencyError(error)) throw hotelGalleryConflict();
    throw error;
  }
}
