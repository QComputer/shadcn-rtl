import "server-only";
import { createHash } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db-runtime";
import { ApiError } from "@/lib/api-guards";
import { isEligiblePublicMediaUrl } from "@/lib/storage/media-url-validator";
import { ZodError } from "zod";
import {
  VIRTUAL_TOUR_INTERVAL_DEFAULT,
  replaceVirtualTourHeroMediaSchema,
  sortVirtualTourHeroMedia,
  type ReplaceVirtualTourHeroMedia,
} from "./virtual-tour-hero-media-contract";

type Scope = { organizationId: string; propertyId: string };
type Principal = { userId: string; role: string; organizationId?: string | null };
type Tx = Prisma.TransactionClient;
const imageSelect = { id: true, organizationId: true, filename: true, url: true, mimeType: true, access: true } as const;

export const VIRTUAL_TOUR_HERO_MEDIA_CONFLICT_MESSAGE = "Virtual-tour hero media changed; reload before saving";
/** Content capability for accommodation presentation. Online booking is NOT required. */
const PRESENTATION_CAPABILITIES = ["HOTEL_WEBSITE", "HOTEL_BOOKING"] as const;

export function eligibleVirtualTourHeroImage(
  image: { organizationId: string | null; filename: string | null; url: string; mimeType: string | null; access: string },
  organizationId: string,
) {
  return image.organizationId === organizationId && image.access === "PUBLIC" && isEligiblePublicMediaUrl(image, organizationId);
}

export function isVirtualTourHeroMediaConcurrencyError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return true;
  if (error instanceof ApiError) return false;
  const code = (error as { code?: unknown } | null)?.code;
  if (code === "40001" || code === "40P01") return true;
  const message = error instanceof Error ? error.message : "";
  return /could not serialize access|serialization failure|deadlock detected/i.test(message);
}

export function virtualTourHeroMediaConflict() {
  return new ApiError(409, VIRTUAL_TOUR_HERO_MEDIA_CONFLICT_MESSAGE);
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

type StoredSettings = { virtualTourUrls: string[]; intervalSeconds: number };

function readSettings(row: { virtualTourUrls: Prisma.JsonValue; intervalSeconds: number } | null): StoredSettings {
  const urls = Array.isArray(row?.virtualTourUrls) ? row.virtualTourUrls.filter((value): value is string => typeof value === "string") : [];
  return {
    virtualTourUrls: urls,
    intervalSeconds: row?.intervalSeconds ?? VIRTUAL_TOUR_INTERVAL_DEFAULT,
  };
}

async function read(tx: Tx, scope: Scope, options?: { includeLibrary?: boolean }) {
  const rows = await tx.hotelVirtualTourHeroMedia.findMany({ where: scope, include: { image: { select: imageSelect } } });
  const settingsRow = await tx.hotelVirtualTourHeroMediaSettings.findUnique({ where: { propertyId_organizationId: scope } });
  const items = sortVirtualTourHeroMedia(rows).map((row) => ({
    imageId: row.imageId,
    slot: row.slot,
    sortOrder: row.sortOrder,
    altText: row.altText,
    eligible: eligibleVirtualTourHeroImage(row.image, scope.organizationId),
  }));
  const settings = readSettings(settingsRow);
  const version = createVersion([
    ...items.map((item) => `${item.slot}:${item.sortOrder}:${item.imageId}`),
    `tours:${settings.virtualTourUrls.join(" ")}`,
    `interval:${settings.intervalSeconds}`,
  ]);
  return {
    version,
    ...settings,
    configured: items.length > 0 || settingsRow !== null,
    items,
    images: items
      .map((item, index) => ({ item, row: sortVirtualTourHeroMedia(rows)[index] }))
      .filter(({ row }) => eligibleVirtualTourHeroImage(row.image, scope.organizationId))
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
    .filter((image) => eligibleVirtualTourHeroImage(image, organizationId))
    .map((image) => ({ imageId: image.id, src: image.url, filename: image.filename ?? "", mimeType: image.mimeType ?? "" }));
}

function createVersion(parts: readonly string[]) {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

export async function getVirtualTourHeroMedia(principal: Principal, scope: Scope, db: PrismaClient = prisma) {
  return db.$transaction(async (tx) => { await authorize(tx, principal, scope); return read(tx, scope); }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

export async function replaceVirtualTourHeroMedia(principal: Principal, scope: Scope, input: ReplaceVirtualTourHeroMedia, db: PrismaClient = prisma) {
  let parsed: ReplaceVirtualTourHeroMedia;
  try {
    parsed = replaceVirtualTourHeroMediaSchema.parse(input);
  } catch (error) {
    if (error instanceof ZodError) {
      throw new ApiError(422, "Invalid hotel management input");
    }
    throw error;
  }
  try {
    return await db.$transaction(async (tx) => {
      await authorize(tx, principal, scope);
      await tx.hotelVirtualTourHeroMediaSettings.upsert({
        where: { propertyId_organizationId: scope },
        create: { ...scope, virtualTourUrls: [] },
        update: {},
      });
      await tx.$queryRaw`SELECT "propertyId" FROM "HotelVirtualTourHeroMediaSettings" WHERE "propertyId"=${scope.propertyId} AND "organizationId"=${scope.organizationId} FOR UPDATE`;
      const before = await read(tx, scope, { includeLibrary: false });
      if (before.version !== parsed.expectedVersion) throw virtualTourHeroMediaConflict();
      const ids = [...new Set(parsed.items.map((item) => item.imageId))];
      const images = await tx.image.findMany({ where: { id: { in: ids }, organizationId: scope.organizationId, access: "PUBLIC" }, select: imageSelect });
      if (images.length !== ids.length || images.some((image) => !eligibleVirtualTourHeroImage(image, scope.organizationId))) throw new ApiError(422, "Invalid or unavailable image");
      const virtualTourUrls = parsed.virtualTourUrls === undefined ? before.virtualTourUrls : (parsed.virtualTourUrls ?? []);
      const intervalSeconds = parsed.intervalSeconds === undefined || parsed.intervalSeconds === null ? before.intervalSeconds : parsed.intervalSeconds;
      await tx.hotelVirtualTourHeroMedia.deleteMany({ where: scope });
      if (parsed.items.length) {
        await tx.hotelVirtualTourHeroMedia.createMany({ data: parsed.items.map((item) => ({ ...scope, ...item, altText: item.altText as Prisma.InputJsonObject })) });
      }
      await tx.hotelVirtualTourHeroMediaSettings.update({
        where: { propertyId_organizationId: scope },
        data: { virtualTourUrls: virtualTourUrls as Prisma.InputJsonValue, intervalSeconds },
      });
      const after = await read(tx, scope, { includeLibrary: false });
      const state = (media: typeof before) => ({ version: media.version, configured: media.configured, items: media.items, virtualTourUrls: media.virtualTourUrls, intervalSeconds: media.intervalSeconds });
      await tx.auditLog.create({ data: { action: "UPDATE", entityType: "HotelVirtualTourHeroMedia", entityId: scope.propertyId, userId: principal.userId, organizationId: scope.organizationId, previousValue: JSON.parse(JSON.stringify(state(before))), newValue: JSON.parse(JSON.stringify(state(after))) } });
      return { ...after, library: await library(tx, scope.organizationId) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 15000 });
  } catch (error) {
    if (isVirtualTourHeroMediaConcurrencyError(error)) throw virtualTourHeroMediaConflict();
    throw error;
  }
}

export { createVersion as virtualTourHeroMediaVersion };
