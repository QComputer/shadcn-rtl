import "server-only";
import { createHash } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db-runtime";
import { ApiError } from "@/lib/api-guards";
import { isEligiblePublicMediaUrl } from "@/lib/storage/media-url-validator";
import { ZodError } from "zod";
import {
  HOMEPAGE_GALLERY_LIMIT,
  HOMEPAGE_INTERVAL_DEFAULT,
  replaceHomepageMediaSchema,
  sortHomepageMedia,
  type ReplaceHomepageMedia,
} from "./homepage-media-contract";

/**
 * Operational homepage media owned by a HotelProperty.
 *
 * Nothing here reads or writes Website Studio: no page, no revision, no publication, no CMS
 * content and no editorial approval. Saving is a single operational write, exactly like the
 * room-type galleries, and it takes effect on the public homepage without a publish step.
 */

type Scope = { organizationId: string; propertyId: string };
type Principal = { userId: string; role: string; organizationId?: string | null };
type Tx = Prisma.TransactionClient;
const imageSelect = { id: true, organizationId: true, filename: true, url: true, mimeType: true, access: true } as const;

export const HOMEPAGE_MEDIA_CONFLICT_MESSAGE = "Homepage media changed; reload before saving";
export const HOMEPAGE_MEDIA_ENTITY = "HotelPropertyHomepageMedia";
/** Presentation capability: the hotel website, or accommodation presentation. Booking is not required. */
const PRESENTATION_CAPABILITIES = ["HOTEL_WEBSITE", "HOTEL_BOOKING"] as const;

export function eligibleHomepageImage(
  image: { organizationId: string | null; filename: string | null; url: string; mimeType: string | null; access: string },
  organizationId: string,
) {
  return image.organizationId === organizationId && image.access === "PUBLIC" && isEligiblePublicMediaUrl(image, organizationId);
}

/** Same concurrency semantics as the room-type galleries: a lost race is a controlled conflict. */
export function isHomepageMediaConcurrencyError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return true;
  if (error instanceof ApiError) return false;
  const code = (error as { code?: unknown } | null)?.code;
  if (code === "40001" || code === "40P01") return true;
  const message = error instanceof Error ? error.message : "";
  return /could not serialize access|serialization failure|deadlock detected/i.test(message);
}

export function homepageMediaConflict() {
  return new ApiError(409, HOMEPAGE_MEDIA_CONFLICT_MESSAGE);
}

async function authorize(tx: Tx, principal: Principal, scope: Scope) {
  if (!["SUPER_ADMIN", "ADMIN", "MANAGER"].includes(principal.role) || (principal.role !== "SUPER_ADMIN" && principal.organizationId !== scope.organizationId)) throw new ApiError(403, "Forbidden");
  const user = await tx.user.findFirst({ where: { id: principal.userId, isActive: true, deletedAt: null }, select: { role: true } });
  if (!user || user.role !== principal.role) throw new ApiError(403, "Forbidden");
  if (principal.role !== "SUPER_ADMIN" && !await tx.organizationMember.findFirst({ where: { organizationId: scope.organizationId, userId: principal.userId, isActive: true, role: { in: ["ADMIN", "MANAGER"] } }, select: { id: true } })) throw new ApiError(403, "Forbidden");
  // The property must belong to this tenant, be active, and its organization must carry a
  // presentation capability. Tenant, property and capability are all enforced here.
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

type StoredSettings = { heroTourUrls: string[]; middleTourUrl: string | null; heroIntervalSeconds: number };

function readSettings(row: { heroTourUrls: Prisma.JsonValue; middleTourUrl: string | null; heroIntervalSeconds: number } | null): StoredSettings {
  const urls = Array.isArray(row?.heroTourUrls) ? row.heroTourUrls.filter((value): value is string => typeof value === "string") : [];
  return {
    heroTourUrls: urls,
    middleTourUrl: row?.middleTourUrl ?? null,
    heroIntervalSeconds: row?.heroIntervalSeconds ?? HOMEPAGE_INTERVAL_DEFAULT,
  };
}

/**
 * `configured` is the property's own record: rows exist, or a settings row exists because the
 * media was saved — including a save that deliberately emptied it. That is what keeps "never
 * configured" (bundled fallback imagery) apart from "explicitly cleared" (no imagery at all).
 */
async function read(tx: Tx, scope: Scope, options?: { includeLibrary?: boolean }) {
  const rows = await tx.hotelPropertyHomepageMedia.findMany({ where: scope, include: { image: { select: imageSelect } } });
  const settingsRow = await tx.hotelPropertyHomepageMediaSettings.findUnique({ where: { propertyId_organizationId: scope } });
  const items = sortHomepageMedia(rows).map((row) => ({
    imageId: row.imageId,
    slot: row.slot,
    sortOrder: row.sortOrder,
    altText: row.altText,
    eligible: eligibleHomepageImage(row.image, scope.organizationId),
  }));
  const settings = readSettings(settingsRow);
  // The version folds in the media, the tours and the interval, so a stale editor conflicts on
  // any of them — a tour-only or interval-only change included.
  const version = createVersion([
    ...items.map((item) => `${item.slot}:${item.sortOrder}:${item.imageId}`),
    `tours:${settings.heroTourUrls.join(" ")}`,
    `middle:${settings.middleTourUrl ?? ""}`,
    `interval:${settings.heroIntervalSeconds}`,
  ]);
  return {
    version,
    ...settings,
    configured: items.length > 0 || settingsRow !== null,
    items,
    // Only an eligible image exposes its URL, so a private or foreign image can never be
    // rendered by the management UI.
    images: items
      .map((item, index) => ({ item, row: sortHomepageMedia(rows)[index] }))
      .filter(({ row }) => eligibleHomepageImage(row.image, scope.organizationId))
      .map(({ item, row }) => ({ imageId: item.imageId, src: row.image.url, filename: row.image.filename ?? "", mimeType: row.image.mimeType ?? "" })),
    library: options?.includeLibrary === false ? [] : await library(tx, scope.organizationId),
  };
}

/** Existing eligible images of the tenant: PUBLIC, supported type, canonical tenant-disk URL. */
async function library(tx: Tx, organizationId: string, limit = 60) {
  const candidates = await tx.image.findMany({
    where: { organizationId, access: "PUBLIC", mimeType: { in: ["image/jpeg", "image/png", "image/webp", "image/gif"] } },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: imageSelect,
  });
  return candidates
    .filter((image) => eligibleHomepageImage(image, organizationId))
    .map((image) => ({ imageId: image.id, src: image.url, filename: image.filename ?? "", mimeType: image.mimeType ?? "" }));
}

function createVersion(parts: readonly string[]) {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

export async function getHomepageMedia(principal: Principal, scope: Scope, db: PrismaClient = prisma) {
  return db.$transaction(async (tx) => { await authorize(tx, principal, scope); return read(tx, scope); }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

export async function replaceHomepageMedia(principal: Principal, scope: Scope, input: ReplaceHomepageMedia, db: PrismaClient = prisma) {
  let parsed: ReplaceHomepageMedia;
  try {
    parsed = replaceHomepageMediaSchema.parse(input);
  } catch (error) {
    if (error instanceof ZodError) {
      throw new ApiError(422, "Invalid hotel management input");
    }
    throw error;
  }
  try {
    return await db.$transaction(async (tx) => {
      await authorize(tx, principal, scope);
      // Serialize writes even when the property has no media yet. The settings row is the
      // lock target: it is created here if missing, so two first-time saves cannot interleave.
      await tx.hotelPropertyHomepageMediaSettings.upsert({
        where: { propertyId_organizationId: scope },
        create: { ...scope, heroTourUrls: [] },
        update: {},
      });
      await tx.$queryRaw`SELECT "propertyId" FROM "HotelPropertyHomepageMediaSettings" WHERE "propertyId"=${scope.propertyId} AND "organizationId"=${scope.organizationId} FOR UPDATE`;
      // The write path reads only what this feature persists — never the tenant image library.
      const before = await read(tx, scope, { includeLibrary: false });
      if (before.version !== parsed.expectedVersion) throw homepageMediaConflict();
      const ids = [...new Set(parsed.items.map((item) => item.imageId))];
      const images = await tx.image.findMany({ where: { id: { in: ids }, organizationId: scope.organizationId, access: "PUBLIC" }, select: imageSelect });
      if (images.length !== ids.length || images.some((image) => !eligibleHomepageImage(image, scope.organizationId))) throw new ApiError(422, "Invalid or unavailable image");
      // Absent keeps the stored value; null (or an empty list) is an explicit clear.
      const heroTourUrls = parsed.heroTourUrls === undefined ? before.heroTourUrls : (parsed.heroTourUrls ?? []);
      const middleTourUrl = parsed.middleTourUrl === undefined ? before.middleTourUrl : (parsed.middleTourUrl || null);
      const heroIntervalSeconds = parsed.heroIntervalSeconds === undefined || parsed.heroIntervalSeconds === null ? before.heroIntervalSeconds : parsed.heroIntervalSeconds;
      await tx.hotelPropertyHomepageMedia.deleteMany({ where: scope });
      if (parsed.items.length) {
        await tx.hotelPropertyHomepageMedia.createMany({ data: parsed.items.map((item) => ({ ...scope, ...item, altText: item.altText as Prisma.InputJsonObject })) });
      }
      await tx.hotelPropertyHomepageMediaSettings.update({
        where: { propertyId_organizationId: scope },
        data: { heroTourUrls: heroTourUrls as Prisma.InputJsonValue, middleTourUrl, heroIntervalSeconds },
      });
      const after = await read(tx, scope, { includeLibrary: false });
      const state = (media: typeof before) => ({ version: media.version, configured: media.configured, items: media.items, heroTourUrls: media.heroTourUrls, middleTourUrl: media.middleTourUrl, heroIntervalSeconds: media.heroIntervalSeconds });
      await tx.auditLog.create({ data: { action: "UPDATE", entityType: HOMEPAGE_MEDIA_ENTITY, entityId: scope.propertyId, userId: principal.userId, organizationId: scope.organizationId, previousValue: JSON.parse(JSON.stringify(state(before))), newValue: JSON.parse(JSON.stringify(state(after))) } });
      // The response still carries the library the editor needs after a save.
      return { ...after, library: await library(tx, scope.organizationId) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 15000 });
  } catch (error) {
    if (isHomepageMediaConcurrencyError(error)) throw homepageMediaConflict();
    throw error;
  }
}

export { createVersion as homepageMediaVersion, HOMEPAGE_GALLERY_LIMIT };
