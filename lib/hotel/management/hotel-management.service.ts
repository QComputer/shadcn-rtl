import { physicalNightCapacities } from "@/lib/hotel/services/automatic-inventory";
import { hotelRequestStatusMessage, recordHotelRequestActivity } from "@/lib/hotel/guest-request-notifications.server";
import { Prisma, type PrismaClient, type UserRole } from "@prisma/client";
import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { prisma as defaultPrisma } from "@/lib/db-runtime";
import { canTransitionHotelGuestBookingRequest, HOTEL_GUEST_REQUEST_STATUSES, type HotelGuestBookingRequestStatus } from "@/lib/hotel/domain/guest-booking-request";
import { PrismaHotelRepositories } from "@/lib/hotel/persistence/prisma-hotel-repositories";
import { searchPublicHotelAvailability, serializePublicAvailability } from "@/lib/hotel/services/public-availability.service";
import { BED_CAPACITY, type AvailabilityQuery } from "@/lib/hotel/domain/types";
import { enumerateStayNights } from "@/lib/hotel/domain/stay-dates";
import { buildHotelRoomBoard } from "@/lib/hotel/management/room-board";
import { authorizeHotelBookingActor } from "@/lib/hotel/services/booking-context";
import { isDamoonDemoOrganizationSlug } from "@/lib/hotel/services/damoon-demo-booking";
import { ApiError } from "@/lib/api-guards";
import { readHotelTransferInstructions } from "@/lib/hotel/offline-payments/transfer-instructions.server";
import { HOTEL_MAINTENANCE_SCHEMA_NOT_READY, isMissingHotelMaintenanceTableError } from "@/lib/hotel/services/hotel-maintenance-schema";
import { operationalRoomBedsSchema } from "@/lib/hotel/validation/management-contracts";
import { deriveAccommodationReviewState } from "./accommodation-review";
import { HOTEL_BED_TYPES_SETTINGS_KEY, readHotelBedTypes, type HotelBedType } from "./bed-type-catalog";

export type HotelManagementPrincipal = {
  readonly userId: string;
  readonly globalRole?: UserRole;
  readonly role: "SUPER_ADMIN" | "ADMIN" | "MANAGER" | "STAFF" | "CUSTOMER" | "GUEST";
  readonly organizationId?: string | null;
};

export type HotelManagementScope = { readonly organizationId: string };
export type PhysicalRoomCreationInput = { propertyId: string; roomTypeId: string; code: string; floor?: string; description?: string; sizeSqmOverride?: number | null; isOutOfService?: boolean };
type Db = PrismaClient;
export type HotelInventoryInitializationResult = {
  from: string; to: string; requestedNights: number; createdNights: string[];
  createdCount: number; skippedExistingCount: number; allotment: number;
};

export class HotelManagementAuthorizationError extends Error {}
export class HotelManagementValidationError extends Error {
  constructor(message: string, readonly code: "HOTEL_MANAGEMENT_VALIDATION_FAILED" | "HOTEL_ACCOMMODATION_CATEGORY_ARCHIVED" | "HOTEL_ACCOMMODATION_STANDARD_CATEGORY_LABELS_FIXED" = "HOTEL_MANAGEMENT_VALIDATION_FAILED") {
    super(message);
  }
}
export class HotelManagementConflictError extends Error {}

const STANDARD_ACCOMMODATION_CATEGORIES = [
  { id: "hotel-standard-room", key: "ROOM", labels: { fa: "اتاق", en: "Room", ar: "غرفة" }, sortOrder: 10 },
  { id: "hotel-standard-suite", key: "SUITE", labels: { fa: "سوئیت", en: "Suite", ar: "جناح" }, sortOrder: 20 },
  { id: "hotel-standard-apartment", key: "APARTMENT", labels: { fa: "آپارتمان", en: "Apartment", ar: "شقة" }, sortOrder: 30 },
  { id: "hotel-standard-villa", key: "VILLA", labels: { fa: "ویلا", en: "Villa", ar: "فيلا" }, sortOrder: 40 },
  { id: "hotel-standard-cottage", key: "COTTAGE", labels: { fa: "کلبه", en: "Cottage", ar: "كوخ" }, sortOrder: 50 },
  { id: "hotel-standard-dormitory", key: "DORMITORY", labels: { fa: "خوابگاه", en: "Dormitory", ar: "سكن مشترك" }, sortOrder: 60 },
  { id: "hotel-standard-other", key: "OTHER", labels: { fa: "سایر", en: "Other", ar: "أخرى" }, sortOrder: 70 },
] as const;

type AccommodationCategoryLabels = { fa: string; en: string; ar: string };

const MANAGEMENT_LOCALES = ["fa", "en", "ar"] as const;
type ManagementLocale = (typeof MANAGEMENT_LOCALES)[number];
type LocalizedContent = Partial<Record<ManagementLocale, string>>;
type CancellationTier = {
  cutoffHours: number;
  retentionBasisPoints: number;
  penaltyBasis: "RESERVATION_TOTAL" | "FIRST_NIGHT";
};

function assertText(value: string, name: string, max = 200) {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > max) {
    throw new HotelManagementValidationError(`${name} is required`);
  }
}

function assertClock(value: string, name: string) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new HotelManagementValidationError(`${name} must be HH:mm`);
}

function assertTimezone(value: string) {
  try { new Intl.DateTimeFormat("en-US", { timeZone: value }).format(); }
  catch { throw new HotelManagementValidationError("Invalid IANA timezone"); }
}

function assertLocalizedContent(value: LocalizedContent | undefined) {
  if (value === undefined) return;
  for (const [locale, text] of Object.entries(value)) {
    if (!(MANAGEMENT_LOCALES as readonly string[]).includes(locale) || typeof text !== "string" || text.length > 4000) {
      throw new HotelManagementValidationError("Localized content must use fa, en, or ar and contain bounded text");
    }
  }
}

function assertTiers(tiers: readonly CancellationTier[] | undefined, freeCutoff?: number) {
  if (tiers === undefined) return;
  let previous = Number.POSITIVE_INFINITY;
  for (const tier of tiers) {
    if (!tier || typeof tier !== "object") throw new HotelManagementValidationError("Invalid cancellation tier");
    if (!Number.isSafeInteger(tier.cutoffHours) || tier.cutoffHours < 0 || tier.cutoffHours >= previous || (freeCutoff !== undefined && tier.cutoffHours > freeCutoff)) throw new HotelManagementValidationError("Cancellation tiers must be ordered by descending cutoff and not exceed the free cancellation cutoff");
    if (!Number.isSafeInteger(tier.retentionBasisPoints) || tier.retentionBasisPoints < 0 || tier.retentionBasisPoints > 10000) throw new HotelManagementValidationError("Invalid cancellation retention");
    if (tier.penaltyBasis !== "RESERVATION_TOTAL" && tier.penaltyBasis !== "FIRST_NIGHT") throw new HotelManagementValidationError("Invalid cancellation penalty basis");
    previous = tier.cutoffHours;
  }
}

function assertInteger(value: number, name: string, minimum = 0) {
  if (!Number.isSafeInteger(value) || value < minimum) throw new HotelManagementValidationError(`${name} must be a safe integer >= ${minimum}`);
}

type AccommodationPosition = { createdAt: string; id: string };
type AccommodationCursor = {
  createdAt: string; id: string; kind: "DRAFT" | "UNIT";
  scan?: { review: "REQUIRED" | "NOT_REQUIRED"; draft?: AccommodationPosition; unit?: AccommodationPosition };
};
function jsonObject(value: unknown): Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function encodeAccommodationCursor(value: AccommodationCursor) { return Buffer.from(JSON.stringify(value), "utf8").toString("base64url"); }
function decodeAccommodationCursor(value?: string): AccommodationCursor | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as Partial<AccommodationCursor>;
    const date = typeof parsed.createdAt === "string" ? new Date(parsed.createdAt) : null;
    if (!date || !Number.isFinite(date.getTime()) || typeof parsed.id !== "string" || !parsed.id || (parsed.kind !== "DRAFT" && parsed.kind !== "UNIT")) throw new Error("invalid");
    const scan = parsed.scan;
    if (scan !== undefined) {
      if ((scan.review !== "REQUIRED" && scan.review !== "NOT_REQUIRED") ||
        (scan.draft && (typeof scan.draft.id !== "string" || !Number.isFinite(new Date(scan.draft.createdAt).getTime()))) ||
        (scan.unit && (typeof scan.unit.id !== "string" || !Number.isFinite(new Date(scan.unit.createdAt).getTime())))) throw new Error("invalid");
    }
    return { createdAt: date.toISOString(), id: parsed.id, kind: parsed.kind, ...(scan ? { scan } : {}) };
  } catch { throw new HotelManagementValidationError("Invalid accommodation listing cursor"); }
}

export class HotelManagementService {
  constructor(private readonly db: Db = defaultPrisma) {}

  async listBedTypes(principal: HotelManagementPrincipal, scope: HotelManagementScope, propertyId: string) {
    await this.authorizeOperations(principal, scope);
    const property = await this.db.hotelProperty.findFirst({ where: { id: propertyId, organizationId: scope.organizationId, isActive: true, deletedAt: null }, select: { organization: { select: { slug: true } } } });
    if (!property) throw new HotelManagementAuthorizationError("Property is outside the active organization scope");
    const row = await this.db.organizationSettings.findUnique({ where: { organizationSlug: property.organization.slug }, select: { settings: true } });
    return { contractVersion: 1, scope: { organizationId: scope.organizationId, propertyId }, items: readHotelBedTypes(row?.settings, propertyId) };
  }

  async createBedType(principal: HotelManagementPrincipal, scope: HotelManagementScope, propertyId: string, input: { name: string; kind: HotelBedType["kind"] }) {
    await this.authorizeOperations(principal, scope);
    assertText(input.name, "Bed type name", 80);
    if (!Object.hasOwn(BED_CAPACITY, input.kind)) throw new HotelManagementValidationError("Invalid base bed type");
    const property = await this.db.hotelProperty.findFirst({ where: { id: propertyId, organizationId: scope.organizationId, isActive: true, deletedAt: null }, select: { organization: { select: { slug: true } } } });
    if (!property) throw new HotelManagementAuthorizationError("Property is outside the active organization scope");
    return this.db.$transaction(async (tx) => {
      await tx.organizationSettings.upsert({ where: { organizationSlug: property.organization.slug }, create: { organizationSlug: property.organization.slug }, update: {} });
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "OrganizationSettings" WHERE "organizationSlug"=${property.organization.slug} FOR UPDATE`);
      const row = await tx.organizationSettings.findUniqueOrThrow({ where: { organizationSlug: property.organization.slug }, select: { settings: true } });
      const items = readHotelBedTypes(row.settings, propertyId);
      if (items.length >= 100 || items.some((item) => item.name.toLocaleLowerCase() === input.name.trim().toLocaleLowerCase())) throw new HotelManagementConflictError("Bed type name is already in use or the catalog is full");
      const item: HotelBedType = { id: randomUUID(), name: input.name.trim(), kind: input.kind };
      const root = row.settings == null ? {} : row.settings as Record<string, Prisma.JsonValue>;
      const catalog = (root[HOTEL_BED_TYPES_SETTINGS_KEY] ?? {}) as Record<string, Prisma.JsonValue>;
      await tx.organizationSettings.update({ where: { organizationSlug: property.organization.slug }, data: { settings: { ...root, [HOTEL_BED_TYPES_SETTINGS_KEY]: { ...catalog, [propertyId]: [...items, item] } } as Prisma.InputJsonValue } });
      await tx.auditLog.create({ data: { action: "CREATE", entityType: "HotelBedType", entityId: item.id, userId: principal.userId, organizationId: scope.organizationId, description: "Created hotel bed type", newValue: { propertyId, name: item.name, kind: item.kind } } });
      return item;
    });
  }

  private async assertManagedBeds(db: Prisma.TransactionClient, organizationId: string, propertyId: string, beds: Prisma.InputJsonValue) {
    if (!Array.isArray(beds)) return;
    const managed = beds.filter((bed) => bed && typeof bed === "object" && !Array.isArray(bed) && (Object.hasOwn(bed, "bedTypeId") || Object.hasOwn(bed, "bedTypeName")));
    if (!managed.length) return;
    const property = await db.hotelProperty.findFirst({ where: { id: propertyId, organizationId, isActive: true, deletedAt: null }, select: { organization: { select: { slug: true } } } });
    if (!property) throw new HotelManagementAuthorizationError("Property is outside the active organization scope");
    const row = await db.organizationSettings.findUnique({ where: { organizationSlug: property.organization.slug }, select: { settings: true } });
    const catalog = readHotelBedTypes(row?.settings, propertyId);
    for (const value of managed) {
      const bed = value as Record<string, unknown>;
      if (!catalog.some((item) => item.id === bed.bedTypeId && item.name === bed.bedTypeName && item.kind === bed.kind)) throw new HotelManagementValidationError("Bed type is outside the property catalog");
    }
  }

  private async ensureStandardAccommodationCategories(db: Db | Prisma.TransactionClient, organizationId: string, propertyId: string) {
    await db.hotelAccommodationCategory.createMany({
      data: STANDARD_ACCOMMODATION_CATEGORIES.map((category) => ({
        id: category.id,
        organizationId,
        propertyId,
        key: category.key,
        kind: "STANDARD",
        labels: category.labels,
        sortOrder: category.sortOrder,
      })),
      skipDuplicates: true,
    });
  }

  private async assertAssignableAccommodationCategory(tx: Prisma.TransactionClient, organizationId: string, propertyId: string, categoryId: string) {
    await this.ensureStandardAccommodationCategories(tx, organizationId, propertyId);
    const [category] = await tx.$queryRaw<Array<{ id: string; isActive: boolean; archivedAt: Date | null }>>(Prisma.sql`
      SELECT "id", "isActive", "archivedAt" FROM "HotelAccommodationCategory"
      WHERE "id" = ${categoryId} AND "organizationId" = ${organizationId} AND "propertyId" = ${propertyId}
      FOR SHARE
    `);
    if (!category) throw new HotelManagementAuthorizationError("Category is outside the property scope");
    if (!category.isActive || category.archivedAt) throw new HotelManagementValidationError("Archived categories cannot be assigned", "HOTEL_ACCOMMODATION_CATEGORY_ARCHIVED");
    return category;
  }

  private async authorize(principal: HotelManagementPrincipal, scope: HotelManagementScope) {
    if (!principal.userId || !scope.organizationId) throw new HotelManagementAuthorizationError("Organization management requires an authenticated organization scope");
    if (principal.role !== "SUPER_ADMIN" && principal.organizationId !== scope.organizationId) throw new HotelManagementAuthorizationError("Tenant context mismatch");
    if (principal.role === "SUPER_ADMIN") {
      const admin = await this.db.user.findFirst({
        where: { id: principal.userId, role: "SUPER_ADMIN", isActive: true, deletedAt: null },
        select: { id: true },
      });
      if (!admin) throw new HotelManagementAuthorizationError("Active platform administrator required");
    } else {
      if (principal.role !== "ADMIN" && principal.role !== "MANAGER") {
        throw new HotelManagementAuthorizationError("Hotel management requires organization owner or manager authority");
      }
      const membership = await this.db.organizationMember.findFirst({
        where: {
          userId: principal.userId, organizationId: scope.organizationId, isActive: true, role: { in: ["ADMIN", "MANAGER"] },
          user: { role: principal.globalRole ?? principal.role, isActive: true, deletedAt: null },
          organization: { isActive: true, deletedAt: null },
        },
        select: { id: true },
      });
      if (!membership) throw new HotelManagementAuthorizationError("Hotel management requires an active organization owner or manager membership");
    }
    const capability = await this.db.organizationCapability.findFirst({ where: { organizationId: scope.organizationId, key: "HOTEL_BOOKING", status: "ACTIVE" }, select: { id: true } });
    if (!capability) throw new HotelManagementAuthorizationError("HOTEL_BOOKING capability is not enabled");
  }

  protected async authorizeOperations(principal: HotelManagementPrincipal, scope: HotelManagementScope) {
    await this.authorize(principal, scope);
    const organization = await this.db.organization.findFirst({ where: { id: scope.organizationId, isActive: true, deletedAt: null, capabilities: { some: { key: "HOTEL_BOOKING", status: "ACTIVE", enabledAt: { not: null } } } }, select: { id: true } });
    if (!organization) throw new HotelManagementAuthorizationError("Active hotel management authority required");
  }

  private async authorizeOwnerPreview(principal: HotelManagementPrincipal, scope: HotelManagementScope) {
    if (!principal.userId || !scope.organizationId) throw new HotelManagementAuthorizationError("Hotel owner preview requires an authenticated organization scope");
    if (principal.role !== "SUPER_ADMIN" && principal.organizationId !== scope.organizationId) throw new HotelManagementAuthorizationError("Tenant context mismatch");
    const [user, organization] = await Promise.all([
      this.db.user.findFirst({ where: { id: principal.userId, role: principal.globalRole ?? principal.role, isActive: true, deletedAt: null }, select: { role: true } }),
      this.db.organization.findFirst({ where: { id: scope.organizationId, isActive: true, deletedAt: null, capabilities: { some: { key: "HOTEL_BOOKING", status: "ACTIVE", enabledAt: { not: null } } } }, select: { id: true } }),
    ]);
    if (!user || !organization) throw new HotelManagementAuthorizationError("Active hotel owner authority required");
    if (principal.role === "SUPER_ADMIN" && user.role === "SUPER_ADMIN") return;
    if (principal.role !== "ADMIN") throw new HotelManagementAuthorizationError("Hotel availability preview requires organization owner authority");
    const membership = await this.db.organizationMember.findFirst({ where: { userId: principal.userId, organizationId: scope.organizationId, isActive: true, role: "ADMIN" }, select: { id: true } });
    if (!membership) throw new HotelManagementAuthorizationError("An active owner membership is required for Hotel availability preview");
  }

  async getOperations(principal: HotelManagementPrincipal, scope: HotelManagementScope, propertyId: string, range: { from: Date; to: Date }) {
    await this.authorizeOperations(principal, scope);
    const fromTime = range.from.getTime();
    const toTime = range.to.getTime();
    const dayMs = 86_400_000;
    const isUtcDate = (date: Date) => Number.isFinite(date.getTime()) && date.getUTCHours() === 0 && date.getUTCMinutes() === 0 && date.getUTCSeconds() === 0 && date.getUTCMilliseconds() === 0;
    const nightCount = (toTime - fromTime) / dayMs;
    if (!isUtcDate(range.from) || !isUtcDate(range.to) || !Number.isInteger(nightCount) || nightCount < 1 || nightCount > 31) throw new HotelManagementValidationError("Operations range must be 1 to 31 whole property nights");
    const property = await this.db.hotelProperty.findFirst({ where: { id: propertyId, organizationId: scope.organizationId, isActive: true, deletedAt: null }, select: { id: true, slug: true, name: true, timezone: true, currency: true, checkInTime: true, checkOutTime: true, minStayNights: true, maxStayNights: true } });
    if (!property) throw new HotelManagementAuthorizationError("Property is outside the active organization scope");
    const [roomTypes, ratePlans, inventory, cancellationPolicies, physicalCapacities, reservations, amenities] = await Promise.all([
      this.db.hotelRoomType.findMany({
        where: { organizationId: scope.organizationId, propertyId, isActive: true, deletedAt: null },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        select: {
          id: true, slug: true, name: true, description: true, maxAdults: true, maxChildren: true, maxOccupancy: true, beds: true, totalAllotment: true,
          amenities: {
            where: { organizationId: scope.organizationId, amenity: { is: { organizationId: scope.organizationId, propertyId } } },
            select: { amenity: { select: { id: true, key: true, label: true, isActive: true } } },
          },
          rooms: {
            where: { organizationId: scope.organizationId, propertyId, isActive: true, deletedAt: null },
            orderBy: { code: "asc" },
            select: { id: true, code: true, floor: true, isOutOfService: true, isActive: true },
          },
        },
      }),
      this.db.hotelRatePlan.findMany({ where: { organizationId: scope.organizationId, propertyId, isActive: true }, orderBy: [{ roomTypeId: "asc" }, { code: "asc" }], select: { id: true, roomTypeId: true, code: true, name: true, currency: true, baseNightlyRate: true, minNights: true, maxNights: true, isRefundable: true, validFrom: true, validTo: true, cancellationPolicyId: true, nightlyRates: { where: { from: { lt: range.to }, to: { gt: range.from } }, orderBy: [{ from: "asc" }, { to: "asc" }], select: { id: true, from: true, to: true, nightlyRate: true, minNights: true, maxNights: true } } } }),
      this.db.hotelInventory.findMany({ where: { organizationId: scope.organizationId, propertyId, roomType: { isActive: true, deletedAt: null }, date: { gte: range.from, lt: range.to } }, orderBy: [{ date: "asc" }, { roomTypeId: "asc" }], select: { id: true, roomTypeId: true, date: true, allotment: true, automatic: true, booked: true, held: true, outOfService: true, closedToArrival: true, closedToDeparture: true } }),
      this.db.hotelCancellationPolicy.findMany({ where: { organizationId: scope.organizationId, propertyId }, orderBy: [{ isActive: "desc" }, { name: "asc" }], select: { id: true, key: true, name: true, freeCancellationCutoffHours: true, fullCancellationRetention: true, cancellationTiers: true, isActive: true, version: true } }),
      this.db.$queryRaw<Array<{ roomTypeId: string; configuredRooms: number; availableRooms: number }>>(Prisma.sql`SELECT "roomTypeId", COUNT(*)::int AS "configuredRooms", COUNT(*) FILTER (WHERE "isActive"=true AND "deletedAt" IS NULL AND "isOutOfService"=false)::int AS "availableRooms" FROM "HotelRoom" WHERE "organizationId"=${scope.organizationId} AND "propertyId"=${propertyId} GROUP BY "roomTypeId"`),
      this.db.hotelReservation.findMany({ where: { organizationId: scope.organizationId, propertyId, status: { in: ["CONFIRMED", "CHECKED_IN"] }, checkIn: { lt: range.to }, checkOut: { gt: range.from } }, orderBy: [{ checkIn: "asc" }, { reference: "asc" }], select: { reference: true, status: true, nights: { where: { date: { gte: range.from, lt: range.to } }, select: { date: true, roomId: true } } } }),
      this.db.hotelAmenity.findMany({ where: { organizationId: scope.organizationId, propertyId, isActive: true }, orderBy: [{ label: "asc" }, { key: "asc" }], select: { id: true, key: true, label: true } }),
    ]);
    let maintenanceBlocks: Array<{ id: string; roomId: string; from: Date; to: Date; reason: string; room: { code: string } }> | null;
    try {
      maintenanceBlocks = await this.db.hotelRoomMaintenanceBlock.findMany({ where: { organizationId: scope.organizationId, propertyId, releasedAt: null, from: { lt: range.to }, to: { gt: range.from } }, orderBy: [{ from: "asc" }, { roomId: "asc" }], select: { id: true, roomId: true, from: true, to: true, reason: true, room: { select: { code: true } } } });
    } catch (error) {
      if (!isMissingHotelMaintenanceTableError(error)) throw error;
      maintenanceBlocks = null;
    }
    const maintenanceReady = maintenanceBlocks !== null;
    const roomBoard = maintenanceBlocks ? buildHotelRoomBoard({
      from: range.from.toISOString().slice(0, 10),
      to: range.to.toISOString().slice(0, 10),
      rooms: roomTypes.flatMap((roomType) => roomType.rooms.map((room) => ({ id: room.id, code: room.code, roomTypeId: roomType.id, isOutOfService: room.isOutOfService }))),
      reservations: reservations.map((reservation) => ({
        reference: reservation.reference,
        status: reservation.status as "CONFIRMED" | "CHECKED_IN",
        nights: reservation.nights.map((night) => ({ date: night.date.toISOString().slice(0, 10), roomId: night.roomId })),
      })),
      maintenanceBlocks: maintenanceBlocks.map((block) => ({ roomId: block.roomId, from: block.from.toISOString().slice(0, 10), to: block.to.toISOString().slice(0, 10) })),
    }) : null;
    return {
      property,
      range: { from: range.from.toISOString().slice(0, 10), to: range.to.toISOString().slice(0, 10), nights: nightCount },
      roomTypes: roomTypes.map((roomType) => {
        const physical = physicalCapacities.find((capacity) => capacity.roomTypeId === roomType.id);
        return { ...roomType, amenities: roomType.amenities.map((link) => link.amenity), physicalCapacity: { configuredRooms: physical?.configuredRooms ?? 0, sellableRooms: maintenanceReady ? physical?.availableRooms ?? 0 : null } };
      }),
      amenities,
      maintenanceStatus: maintenanceReady ? { state: "AVAILABLE" as const } : { state: "UNAVAILABLE" as const, code: HOTEL_MAINTENANCE_SCHEMA_NOT_READY },
      roomBoard,
      manualRoomManagementEnabled: process.env.HOTEL_MANUAL_ROOM_MANAGEMENT_ENABLED === "1",
      maintenanceBlocks: maintenanceBlocks?.map((block) => ({ id: block.id, roomId: block.roomId, roomCode: block.room.code, from: block.from.toISOString().slice(0, 10), to: block.to.toISOString().slice(0, 10), reason: block.reason })) ?? null,
      ratePlans: ratePlans.map((plan) => ({ ...plan, baseNightlyRate: plan.baseNightlyRate.toString(), validFrom: plan.validFrom?.toISOString().slice(0, 10) ?? null, validTo: plan.validTo?.toISOString().slice(0, 10) ?? null, nightlyRates: plan.nightlyRates.map((rate) => ({ ...rate, from: rate.from.toISOString().slice(0, 10), to: rate.to.toISOString().slice(0, 10), nightlyRate: rate.nightlyRate?.toString() ?? null })) })),
      inventory: roomTypes.flatMap((roomType) => Array.from({ length: nightCount }, (_, index) => {
        const dateValue = new Date(range.from.getTime() + index * 86_400_000); const date = dateValue.toISOString().slice(0, 10);
        const night = inventory.find(row => row.roomTypeId === roomType.id && row.date.getTime() === dateValue.getTime());
        const physical = physicalCapacities.find(capacity => capacity.roomTypeId === roomType.id);
        const blockedRoomIds = new Set((maintenanceBlocks ?? []).filter(block => block.from <= dateValue && block.to > dateValue && roomType.rooms.some(room => room.id === block.roomId && !room.isOutOfService)).map(block => block.roomId));
        const roomCapacity = physical ? Math.max(0, physical.availableRooms - blockedRoomIds.size) : 0;
        const isAutomatic = !night || night.automatic;
        const allotment = isAutomatic && physical ? roomCapacity : night?.allotment ?? 0;
        const booked = night?.booked ?? 0, held = night?.held ?? 0, outOfService = night?.outOfService ?? 0;
        const stockRemaining = allotment - booked - held - outOfService;
        const roomRemaining = physical ? roomCapacity - booked - held : roomType.totalAllotment > 0 ? Number.POSITIVE_INFINITY : 0;
        return { id: night?.id ?? `auto:${roomType.id}:${date}`, roomTypeId: roomType.id, date, allotment, automatic: isAutomatic, booked, held, outOfService, closedToArrival: night?.closedToArrival ?? false, closedToDeparture: night?.closedToDeparture ?? false, available: maintenanceReady ? Math.max(0, Math.min(stockRemaining, roomRemaining)) : null };
      })),
      cancellationPolicies: cancellationPolicies.map((policy) => ({ ...policy, fullCancellationRetention: policy.fullCancellationRetention / 10000 })),
    };
  }

  /** Reservation-center read model. Staff can read occupancy, but not the wider management configuration payload. */
  async getOccupancyBoard(principal: HotelManagementPrincipal, scope: HotelManagementScope, propertyId: string, range: { from: Date; to: Date }) {
    const property = await authorizeHotelBookingActor(this.db, principal, scope.organizationId, propertyId);
    const fromTime = range.from.getTime();
    const toTime = range.to.getTime();
    const dayMs = 86_400_000;
    const nightCount = (toTime - fromTime) / dayMs;
    const isUtcDate = (date: Date) => Number.isFinite(date.getTime()) && date.getUTCHours() === 0 && date.getUTCMinutes() === 0 && date.getUTCSeconds() === 0 && date.getUTCMilliseconds() === 0;
    if (!isUtcDate(range.from) || !isUtcDate(range.to) || !Number.isInteger(nightCount) || nightCount < 1 || nightCount > 31) throw new HotelManagementValidationError("Occupancy range must be 1 to 31 whole property nights");

    const [organization, rooms, reservations, maintenanceBlocks] = await Promise.all([
      this.db.organization.findFirst({ where: { id: scope.organizationId, vertical: "HOTEL", isActive: true, deletedAt: null }, select: { slug: true } }),
      this.db.hotelRoom.findMany({ where: { organizationId: scope.organizationId, propertyId, isActive: true, deletedAt: null }, orderBy: [{ roomTypeId: "asc" }, { code: "asc" }], select: { id: true, code: true, roomTypeId: true, isOutOfService: true } }),
      this.db.hotelReservation.findMany({ where: { organizationId: scope.organizationId, propertyId, status: { in: ["CONFIRMED", "CHECKED_IN"] }, checkIn: { lt: range.to }, checkOut: { gt: range.from } }, orderBy: [{ checkIn: "asc" }, { reference: "asc" }], select: { reference: true, status: true, nights: { where: { date: { gte: range.from, lt: range.to } }, select: { date: true, roomId: true } } } }),
      // Failure to read maintenance must fail the whole board; an unknown block state is never shown as vacant.
      this.db.hotelRoomMaintenanceBlock.findMany({ where: { organizationId: scope.organizationId, propertyId, releasedAt: null, from: { lt: range.to }, to: { gt: range.from } }, select: { roomId: true, from: true, to: true } }),
    ]);
    const roomBoard = buildHotelRoomBoard({
      from: range.from.toISOString().slice(0, 10),
      to: range.to.toISOString().slice(0, 10),
      rooms,
      reservations: reservations.map((reservation) => ({
        reference: reservation.reference,
        status: reservation.status as "CONFIRMED" | "CHECKED_IN",
        nights: reservation.nights.map((night) => ({ date: night.date.toISOString().slice(0, 10), roomId: night.roomId })),
      })),
      maintenanceBlocks: maintenanceBlocks.map((block) => ({ roomId: block.roomId, from: block.from.toISOString().slice(0, 10), to: block.to.toISOString().slice(0, 10) })),
    });
    return {
      property: { id: property.id, name: property.name, timezone: property.timezone },
      range: { from: range.from.toISOString().slice(0, 10), to: range.to.toISOString().slice(0, 10), nights: nightCount },
      roomBoard,
      demoProperty: property.slug === "damoon-demo" && isDamoonDemoOrganizationSlug(organization?.slug),
    };
  }

  async createRoomMaintenanceBlock(principal: HotelManagementPrincipal, scope: HotelManagementScope, input: { propertyId: string; roomId: string; from: string; to: string; reason: string; idempotencyKey: string }) {
    await this.authorizeOperations(principal, scope);
    if (process.env.HOTEL_MANUAL_ROOM_MANAGEMENT_ENABLED !== "1") throw new HotelManagementAuthorizationError("Manual room management is disabled");
    const parseDate = (value: string) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new HotelManagementValidationError("Maintenance dates must be YYYY-MM-DD");
      const parsed = new Date(`${value}T00:00:00.000Z`);
      if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) throw new HotelManagementValidationError("Maintenance dates must be valid calendar dates");
      return parsed;
    };
    const from = parseDate(input.from), to = parseDate(input.to);
    const nights = (to.getTime() - from.getTime()) / 86_400_000;
    if (!Number.isInteger(nights) || nights < 1 || nights > 366) throw new HotelManagementValidationError("Maintenance range must be 1 to 366 nights");
    const reason = input.reason.trim();
    if (!reason || reason.length > 500) throw new HotelManagementValidationError("A maintenance reason of up to 500 characters is required");
    const idempotencyKey = input.idempotencyKey.trim();
    if (idempotencyKey.length < 8 || idempotencyKey.length > 200) throw new HotelManagementValidationError("A valid idempotency key is required");
    const fingerprint = createHash("sha256").update(JSON.stringify([principal.userId, input.propertyId, input.roomId, input.from, input.to, reason])).digest("hex");
    return this.db.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${JSON.stringify([scope.organizationId, "HOTEL_ROOM_MAINTENANCE", idempotencyKey])},0))`);
      const replay = await tx.hotelRoomMaintenanceBlock.findFirst({ where: { organizationId: scope.organizationId, idempotencyKey } });
      if (replay) {
        if (replay.requestFingerprint !== fingerprint) throw new HotelManagementConflictError("Idempotency key was reused with different maintenance details");
        return replay;
      }
      const initialRoom = await tx.hotelRoom.findFirst({ where: { id: input.roomId, organizationId: scope.organizationId, propertyId: input.propertyId, isActive: true, deletedAt: null }, select: { roomTypeId: true } });
      if (!initialRoom) throw new HotelManagementAuthorizationError("Room is outside the active property scope");
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "HotelRoomType" WHERE "id"=${initialRoom.roomTypeId} AND "organizationId"=${scope.organizationId} AND "propertyId"=${input.propertyId} FOR UPDATE`);
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "HotelRoom" WHERE "id"=${input.roomId} AND "organizationId"=${scope.organizationId} AND "propertyId"=${input.propertyId} FOR UPDATE`);
      const room = await tx.hotelRoom.findFirst({ where: { id: input.roomId, organizationId: scope.organizationId, propertyId: input.propertyId, roomTypeId: initialRoom.roomTypeId, isActive: true, deletedAt: null }, select: { id: true, isOutOfService: true } });
      if (!room) throw new HotelManagementAuthorizationError("Room is outside the active property scope");
      const [allocation, overlap] = await Promise.all([
        tx.hotelReservationRoom.findFirst({ where: { organizationId: scope.organizationId, roomId: input.roomId, date: { gte: from, lt: to }, reservation: { status: { in: ["HELD", "PENDING_PAYMENT", "CONFIRMED", "CHECKED_IN"] } } }, select: { date: true } }),
        tx.hotelRoomMaintenanceBlock.findFirst({ where: { organizationId: scope.organizationId, roomId: input.roomId, releasedAt: null, from: { lt: to }, to: { gt: from } }, select: { id: true } }),
      ]);
      if (allocation || overlap) throw new HotelManagementConflictError("ROOM_MAINTENANCE_CONFLICT");
      if (!room.isOutOfService) {
        const dates = Array.from({ length: nights }, (_, index) => new Date(from.getTime() + index * 86_400_000).toISOString().slice(0, 10));
        const capacities = await physicalNightCapacities(tx, scope.organizationId, input.propertyId, initialRoom.roomTypeId, dates);
        const inventory = await tx.hotelInventory.findMany({ where: { organizationId: scope.organizationId, propertyId: input.propertyId, roomTypeId: initialRoom.roomTypeId, date: { gte: from, lt: to } }, select: { date: true, booked: true, held: true } });
        if (inventory.some(row => row.booked + row.held > (capacities.capacity.get(row.date.toISOString().slice(0, 10)) ?? 0) - 1)) throw new HotelManagementConflictError("ROOM_MAINTENANCE_CONFLICT");
      }
      return tx.hotelRoomMaintenanceBlock.create({ data: { organizationId: scope.organizationId, propertyId: input.propertyId, roomId: input.roomId, from, to, reason, createdBy: principal.userId, idempotencyKey, requestFingerprint: fingerprint } });
    }, { maxWait: 10_000, timeout: 20_000 });
  }

  async releaseRoomMaintenanceBlock(principal: HotelManagementPrincipal, scope: HotelManagementScope, propertyId: string, blockId: string) {
    await this.authorizeOperations(principal, scope);
    if (process.env.HOTEL_MANUAL_ROOM_MANAGEMENT_ENABLED !== "1") throw new HotelManagementAuthorizationError("Manual room management is disabled");
    return this.db.$transaction(async (tx) => {
      const block = await tx.hotelRoomMaintenanceBlock.findFirst({ where: { id: blockId, organizationId: scope.organizationId, propertyId } });
      if (!block) throw new HotelManagementAuthorizationError("Maintenance block is outside the active property scope");
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "HotelRoom" WHERE "id"=${block.roomId} AND "organizationId"=${scope.organizationId} AND "propertyId"=${propertyId} FOR UPDATE`);
      if (block.releasedAt) return block;
      return tx.hotelRoomMaintenanceBlock.update({ where: { id: block.id }, data: { releasedBy: principal.userId, releasedAt: new Date() } });
    }, { maxWait: 10_000, timeout: 20_000 });
  }

  /** Owner-only, read-only preview using the same availability contract as guest search. */
  async previewAvailability(principal: HotelManagementPrincipal, scope: HotelManagementScope, propertyId: string, query: AvailabilityQuery) {
    await this.authorizeOwnerPreview(principal, scope);
    if (query.propertyId !== propertyId) throw new HotelManagementAuthorizationError("Property is outside the active organization scope");
    let nights: string[];
    try { nights = enumerateStayNights(query.window.checkIn, query.window.checkOut); }
    catch { throw new HotelManagementValidationError("Availability preview requires a valid stay date range"); }
    if (nights.length < 1 || nights.length > 31) throw new HotelManagementValidationError("Availability preview range must be 1 to 31 nights");
    const property = await this.db.hotelProperty.findFirst({ where: { id: propertyId, organizationId: scope.organizationId, isActive: true, deletedAt: null }, select: { slug: true } });
    if (!property) throw new HotelManagementAuthorizationError("Property is outside the active organization scope");
    try {
      await this.db.hotelRoomMaintenanceBlock.findFirst({ where: { organizationId: scope.organizationId, propertyId, releasedAt: null, from: { lt: new Date(`${query.window.checkOut}T00:00:00.000Z`) }, to: { gt: new Date(`${query.window.checkIn}T00:00:00.000Z`) } }, select: { id: true } });
    } catch (error) {
      if (isMissingHotelMaintenanceTableError(error)) throw new ApiError(503, HOTEL_MAINTENANCE_SCHEMA_NOT_READY);
      throw error;
    }
    const result = await searchPublicHotelAvailability({ scope, propertySlug: property.slug, query }, new PrismaHotelRepositories(this.db));
    if (!result) throw new HotelManagementAuthorizationError("Property is outside the active organization scope");
    return serializePublicAvailability(result);
  }

  async initializeInventoryIdempotent(principal: HotelManagementPrincipal, scope: HotelManagementScope, input: { propertyId: string; roomTypeId: string; from: Date; to: Date; allotment: number; reason: string; idempotencyKey: string; requestFingerprint: string }): Promise<HotelInventoryInitializationResult> {
    await this.authorizeOperations(principal, scope);
    if (!input.idempotencyKey || input.idempotencyKey.length < 8 || input.idempotencyKey.length > 200) throw new HotelManagementValidationError("Invalid Idempotency-Key");
    assertInteger(input.allotment, "allotment"); assertText(input.reason, "reason", 500);
    if (input.allotment > 2_147_483_647) throw new HotelManagementValidationError("Allotment exceeds supported capacity");
    const fromTime = input.from.getTime(); const toTime = input.to.getTime(); const dayMs = 86_400_000;
    const isUtcDate = (date: Date) => Number.isFinite(date.getTime()) && date.getUTCHours() === 0 && date.getUTCMinutes() === 0 && date.getUTCSeconds() === 0 && date.getUTCMilliseconds() === 0;
    const nightCount = (toTime - fromTime) / dayMs;
    if (!isUtcDate(input.from) || !isUtcDate(input.to) || !Number.isInteger(nightCount) || nightCount < 1 || nightCount > 31) throw new HotelManagementValidationError("Inventory range must be 1 to 31 whole property nights");
    return this.db.$transaction(async (tx) => {
      const property = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT "id" FROM "HotelProperty" WHERE "id"=${input.propertyId} AND "organizationId"=${scope.organizationId} AND "isActive"=true AND "deletedAt" IS NULL FOR SHARE`);
      const roomType = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT "id" FROM "HotelRoomType" WHERE "id"=${input.roomTypeId} AND "propertyId"=${input.propertyId} AND "organizationId"=${scope.organizationId} AND "isActive"=true AND "deletedAt" IS NULL FOR UPDATE`);
      if (!property.length || !roomType.length) throw new HotelManagementAuthorizationError("Room type is outside the active property scope");
      const inserted = await tx.$queryRaw<Array<{ id: string; status: string; requestFingerprint: string; resultJson: unknown }>>(Prisma.sql`INSERT INTO "HotelInventoryIdempotency" ("id","organizationId","operationScope","idempotencyKey","requestFingerprint") VALUES (${randomUUID()},${scope.organizationId},${"HOTEL_INVENTORY_INITIALIZE"},${input.idempotencyKey},${input.requestFingerprint}) ON CONFLICT ("organizationId","operationScope","idempotencyKey") DO NOTHING RETURNING "id","status","requestFingerprint","resultJson"`);
      const record = inserted[0] ?? (await tx.$queryRaw<Array<{ id: string; status: string; requestFingerprint: string; resultJson: unknown }>>(Prisma.sql`SELECT "id","status","requestFingerprint","resultJson" FROM "HotelInventoryIdempotency" WHERE "organizationId"=${scope.organizationId} AND "operationScope"=${"HOTEL_INVENTORY_INITIALIZE"} AND "idempotencyKey"=${input.idempotencyKey} FOR UPDATE`))[0];
      if (!record) throw new HotelManagementConflictError("Idempotency record could not be established");
      if (record.requestFingerprint !== input.requestFingerprint) throw new HotelManagementConflictError("Idempotency-Key was already used for a different request");
      if (record.status === "COMPLETED" && record.resultJson) return record.resultJson as HotelInventoryInitializationResult;
      if (!inserted[0]) throw new HotelManagementConflictError("Idempotency request is already processing");
      const dates = Array.from({ length: nightCount }, (_, index) => new Date(fromTime + index * dayMs));
      const created = await tx.$queryRaw<Array<{ id: string; date: Date }>>(Prisma.sql`INSERT INTO "HotelInventory" ("id","organizationId","propertyId","roomTypeId","date","allotment","booked","held","outOfService","closedToArrival","closedToDeparture","createdAt","updatedAt") VALUES ${Prisma.join(dates.map((date) => Prisma.sql`(${randomUUID()},${scope.organizationId},${input.propertyId},${input.roomTypeId},${date},${input.allotment},0,0,0,false,false,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`))} ON CONFLICT ("roomTypeId","date") DO NOTHING RETURNING "id","date"`);
      if (created.length) await tx.hotelInventoryAdjustment.createMany({ data: created.map((night) => ({ organizationId: scope.organizationId, propertyId: input.propertyId, roomTypeId: input.roomTypeId, date: night.date, allotmentDelta: input.allotment, outOfServiceDelta: 0, reason: input.reason.trim(), createdByUserId: principal.userId })) });
      const result = { from: input.from.toISOString().slice(0, 10), to: input.to.toISOString().slice(0, 10), requestedNights: nightCount, createdNights: created.map((night) => night.date.toISOString().slice(0, 10)), createdCount: created.length, skippedExistingCount: nightCount - created.length, allotment: input.allotment };
      await tx.$executeRaw(Prisma.sql`UPDATE "HotelInventoryIdempotency" SET "status"='COMPLETED',"resultJson"=${JSON.stringify(result)}::jsonb,"completedAt"=CURRENT_TIMESTAMP WHERE "id"=${record.id}`);
      return result;
    });
  }
  async createProperty(principal: HotelManagementPrincipal, input: { organizationId: string; slug: string; name: string; timezone?: string; organizationSlug: string }) {
    const scope = { organizationId: input.organizationId };
    await this.authorize(principal, scope);
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(input.slug)) throw new HotelManagementValidationError("Invalid property slug");
    assertText(input.name, "Property name");
    const timezone = input.timezone ?? "Asia/Tehran";
    assertTimezone(timezone);
    return this.db.hotelProperty.create({ data: { organizationId: scope.organizationId, organizationSlug: input.organizationSlug, slug: input.slug, name: input.name.trim(), timezone } });
  }

  async updateProperty(principal: HotelManagementPrincipal, scope: HotelManagementScope, propertyId: string, patch: { name?: string; description?: string | null; localizedContent?: LocalizedContent; timezone?: string; checkInTime?: string; checkOutTime?: string; minStayNights?: number; maxStayNights?: number; isActive?: boolean }) {
    await this.authorize(principal, scope);
    if (patch.name !== undefined) assertText(patch.name, "Property name");
    if (patch.timezone !== undefined) assertTimezone(patch.timezone);
    if (patch.checkInTime !== undefined) assertClock(patch.checkInTime, "checkInTime");
    if (patch.checkOutTime !== undefined) assertClock(patch.checkOutTime, "checkOutTime");
    if (patch.minStayNights !== undefined) assertInteger(patch.minStayNights, "minStayNights", 1);
    if (patch.maxStayNights !== undefined) assertInteger(patch.maxStayNights, "maxStayNights", 1);
    const currentProperty = await this.db.hotelProperty.findFirst({ where: { id: propertyId, organizationId: scope.organizationId }, select: { minStayNights: true, maxStayNights: true } });
    if (!currentProperty) throw new HotelManagementAuthorizationError("Property is outside the organization scope");
    if ((patch.minStayNights ?? currentProperty.minStayNights) > (patch.maxStayNights ?? currentProperty.maxStayNights)) throw new HotelManagementValidationError("Invalid stay range");
    assertLocalizedContent(patch.localizedContent);
    if (patch.isActive === false) await this.assertNoActiveCommitments(scope, propertyId);
    return this.db.hotelProperty.update({ where: { id: propertyId, organizationId: scope.organizationId }, data: patch as never });
  }

  async archiveProperty(principal: HotelManagementPrincipal, scope: HotelManagementScope, propertyId: string) {
    await this.authorize(principal, scope); await this.assertNoActiveCommitments(scope, propertyId);
    return this.db.hotelProperty.update({ where: { id: propertyId, organizationId: scope.organizationId }, data: { isActive: false, deletedAt: new Date() } });
  }

  async createRoomType(principal: HotelManagementPrincipal, scope: HotelManagementScope, input: { propertyId: string; slug: string; name: string; category?: string | null; categoryId?: string | null; description?: string; localizedContent?: LocalizedContent; maxAdults: number; maxChildren?: number; maxOccupancy: number; beds: Prisma.InputJsonValue; sizeSqm?: number | null }) {
    await this.authorizeOperations(principal, scope);
    assertInteger(input.maxAdults, "maxAdults", 1); assertInteger(input.maxChildren ?? 0, "maxChildren"); assertInteger(input.maxOccupancy, "maxOccupancy", 1);
    if (input.maxOccupancy < input.maxAdults || input.maxOccupancy < (input.maxChildren ?? 0)) throw new HotelManagementValidationError("Occupancy is below configured limits");
    if (!operationalRoomBedsSchema.safeParse(input.beds).success) throw new HotelManagementValidationError("Invalid room bed configuration");
    assertText(input.name, "Room type name"); assertLocalizedContent(input.localizedContent);
    if (input.category != null) assertText(input.category, "Accommodation category", 100);
    if (input.sizeSqm != null) assertInteger(input.sizeSqm, "sizeSqm", 1);
    const property = await this.db.hotelProperty.findFirst({ where: { id: input.propertyId, organizationId: scope.organizationId } });
    if (!property) throw new HotelManagementAuthorizationError("Property is outside the organization scope");
    return this.db.$transaction(async (tx) => {
      await this.assertManagedBeds(tx, scope.organizationId, input.propertyId, input.beds);
      const assignedCategory = input.categoryId ? await this.assertAssignableAccommodationCategory(tx, scope.organizationId, input.propertyId, input.categoryId) : null;
      // The normalized assignment is additive. Do not derive or rewrite the
      // legacy free-text value from the selected category.
      const legacyCategoryValue = input.category?.trim() || null;
      const created = await tx.hotelRoomType.create({ data: { organizationId: scope.organizationId, propertyId: input.propertyId, slug: input.slug, name: input.name.trim(), category: legacyCategoryValue, categoryId: assignedCategory?.id ?? null, description: input.description, localizedContent: input.localizedContent, maxAdults: input.maxAdults, maxChildren: input.maxChildren ?? 0, maxOccupancy: input.maxOccupancy, beds: input.beds, sizeSqm: input.sizeSqm ?? null } });
      await tx.auditLog.create({ data: { action: "CREATE", entityType: "HotelRoomType", entityId: created.id, userId: principal.userId, organizationId: scope.organizationId, description: "Created accommodation unit type", newValue: { propertyId: input.propertyId, version: created.version, category: created.category, categoryId: created.categoryId, slug: created.slug } } });
      return created;
    });
  }

  async updateRoomType(principal: HotelManagementPrincipal, scope: HotelManagementScope, roomTypeId: string, patch: { expectedVersion?: number; category?: string | null; categoryId?: string | null; name?: string; description?: string | null; localizedContent?: LocalizedContent; maxAdults?: number; maxChildren?: number; maxOccupancy?: number; beds?: Prisma.InputJsonValue; sizeSqm?: number | null; isActive?: boolean }) {
    await this.authorizeOperations(principal, scope); if (patch.name !== undefined) assertText(patch.name, "Room type name"); assertLocalizedContent(patch.localizedContent);
    if (patch.category !== undefined && patch.category !== null) assertText(patch.category, "Accommodation category", 100);
    if (patch.sizeSqm !== undefined && patch.sizeSqm !== null) assertInteger(patch.sizeSqm, "sizeSqm", 1);
    if (patch.beds !== undefined && !operationalRoomBedsSchema.safeParse(patch.beds).success) throw new HotelManagementValidationError("Invalid room bed configuration");
    for (const [key, value] of Object.entries({ maxAdults: patch.maxAdults, maxChildren: patch.maxChildren, maxOccupancy: patch.maxOccupancy })) if (value !== undefined) assertInteger(value, key, key === "maxChildren" ? 0 : 1);
    return this.db.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT "id" FROM "HotelRoomType" WHERE "id"=${roomTypeId} AND "organizationId"=${scope.organizationId} FOR UPDATE`);
      const row = locked.length ? await tx.hotelRoomType.findFirst({ where: { id: roomTypeId, organizationId: scope.organizationId } }) : null;
      if (!row) throw new HotelManagementAuthorizationError("Room type is outside the organization scope");
      if (patch.beds !== undefined) await this.assertManagedBeds(tx, scope.organizationId, row.propertyId, patch.beds);
      if (patch.expectedVersion !== undefined && patch.expectedVersion !== row.version) throw new HotelManagementConflictError("Room type version changed; reload and retry");
      const adults = patch.maxAdults ?? row.maxAdults, children = patch.maxChildren ?? row.maxChildren, occupancy = patch.maxOccupancy ?? row.maxOccupancy;
      if (occupancy < adults || occupancy < children) throw new HotelManagementValidationError("Occupancy is below configured limits");
      const changes: Record<string, unknown> = {};
      const addIfChanged = (key: string, requested: unknown, current: unknown) => {
        if (!isDeepStrictEqual(requested, current)) changes[key] = requested;
      };
      if (patch.name !== undefined) addIfChanged("name", patch.name.trim(), row.name);
      if (patch.category !== undefined) addIfChanged("category", patch.category?.trim() || null, row.category);
      if (patch.categoryId !== undefined && patch.categoryId !== row.categoryId) {
        if (patch.categoryId !== null) await this.assertAssignableAccommodationCategory(tx, scope.organizationId, row.propertyId, patch.categoryId);
        changes.categoryId = patch.categoryId;
      }
      if (patch.description !== undefined) addIfChanged("description", patch.description, row.description);
      if (patch.localizedContent !== undefined) addIfChanged("localizedContent", patch.localizedContent, row.localizedContent);
      if (patch.maxAdults !== undefined) addIfChanged("maxAdults", patch.maxAdults, row.maxAdults);
      if (patch.maxChildren !== undefined) addIfChanged("maxChildren", patch.maxChildren, row.maxChildren);
      if (patch.maxOccupancy !== undefined) addIfChanged("maxOccupancy", patch.maxOccupancy, row.maxOccupancy);
      if (patch.beds !== undefined) addIfChanged("beds", patch.beds, row.beds);
      if (patch.sizeSqm !== undefined) addIfChanged("sizeSqm", patch.sizeSqm, row.sizeSqm);
      if (patch.isActive !== undefined) addIfChanged("isActive", patch.isActive, row.isActive);
      const changesReviewedFacts = ["category", "maxAdults", "maxChildren", "maxOccupancy", "beds", "sizeSqm"].some((key) => Object.hasOwn(changes, key)) || changes.isActive === false;
      if (changesReviewedFacts) await this.assertNoReviewedAccommodationDrafts(tx, scope, row.propertyId, roomTypeId);
      if (["maxAdults", "maxChildren", "maxOccupancy", "beds"].some((key) => Object.hasOwn(changes, key))) {
        const where = { organizationId: scope.organizationId, propertyId: row.propertyId, roomTypeId };
        const [hold, reservation] = await Promise.all([
          tx.hotelBookingHold.findFirst({ where: { ...where, status: { in: ["ACTIVE", "CONSUMED"] } }, select: { id: true } }),
          tx.hotelReservation.findFirst({ where: { ...where, status: { in: ["HELD", "PENDING_PAYMENT", "CONFIRMED", "CHECKED_IN"] } }, select: { id: true } }),
        ]);
        if (hold || reservation) throw new HotelManagementValidationError("Active hotel commitments prevent changing type capacity or beds");
      }
      if (changes.isActive === false) {
        const where = { organizationId: scope.organizationId, propertyId: row.propertyId, roomTypeId };
        const [hold, reservation] = await Promise.all([
          tx.hotelBookingHold.findFirst({ where: { ...where, status: { in: ["ACTIVE", "CONSUMED"] } } }),
          tx.hotelReservation.findFirst({ where: { ...where, status: { in: ["HELD", "PENDING_PAYMENT", "CONFIRMED", "CHECKED_IN"] } } }),
        ]);
        if (hold || reservation) throw new HotelManagementValidationError("Active hotel commitments prevent deactivation");
      }
      if (!Object.keys(changes).length) return row;
      const updated = await tx.hotelRoomType.update({ where: { id: roomTypeId }, data: { ...changes, version: { increment: 1 } } as never });
      await tx.auditLog.create({ data: { action: "UPDATE", entityType: "HotelRoomType", entityId: roomTypeId, userId: principal.userId, organizationId: scope.organizationId, description: "Updated accommodation unit type", previousValue: { propertyId: row.propertyId, version: row.version }, newValue: { propertyId: row.propertyId, version: updated.version, changedFields: Object.keys(changes) } } });
      return updated;
    }, { maxWait: 5000, timeout: 10000 });
  }

  async archiveRoomType(principal: HotelManagementPrincipal, scope: HotelManagementScope, roomTypeId: string, expectedVersion?: number) {
    await this.authorizeOperations(principal, scope);
    return this.db.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string; propertyId: string }>>(Prisma.sql`SELECT "id","propertyId" FROM "HotelRoomType" WHERE "id"=${roomTypeId} AND "organizationId"=${scope.organizationId} FOR UPDATE`);
      const row = locked[0];
      if (!row) throw new HotelManagementAuthorizationError("Room type is outside the organization scope");
      const current = await tx.hotelRoomType.findFirst({ where: { id: roomTypeId, organizationId: scope.organizationId }, select: { version: true, isActive: true, deletedAt: true } });
      if (!current) throw new HotelManagementAuthorizationError("Room type is outside the organization scope");
      if (expectedVersion !== undefined && current.version !== expectedVersion) throw new HotelManagementConflictError("Room type version changed; reload and retry");
      await this.assertNoReviewedAccommodationDrafts(tx, scope, row.propertyId, roomTypeId);
      const where = { organizationId: scope.organizationId, propertyId: row.propertyId, roomTypeId };
      const [hold, reservation] = await Promise.all([
        tx.hotelBookingHold.findFirst({ where: { ...where, status: { in: ["ACTIVE", "CONSUMED"] } } }),
        tx.hotelReservation.findFirst({ where: { ...where, status: { in: ["HELD", "PENDING_PAYMENT", "CONFIRMED", "CHECKED_IN"] } } }),
      ]);
      if (hold || reservation) throw new HotelManagementValidationError("Active hotel commitments prevent deactivation");
      const archived = await tx.hotelRoomType.update({ where: { id: roomTypeId }, data: { isActive: false, deletedAt: new Date(), version: { increment: 1 } } });
      await tx.auditLog.create({ data: { action: "UPDATE", entityType: "HotelRoomType", entityId: roomTypeId, userId: principal.userId, organizationId: scope.organizationId, description: "Archived accommodation unit type", previousValue: { propertyId: row.propertyId, version: current.version }, newValue: { propertyId: row.propertyId, version: archived.version, isActive: false, archived: true } } });
      return archived;
    }, { maxWait: 5000, timeout: 10000 });
  }

  async createPhysicalRoom(principal: HotelManagementPrincipal, scope: HotelManagementScope, input: PhysicalRoomCreationInput, options: { legacySchemaCompatible?: boolean } = {}) {
    await this.authorizeOperations(principal, scope);
    const roomType = await this.db.hotelRoomType.findFirst({ where: { id: input.roomTypeId, propertyId: input.propertyId, organizationId: scope.organizationId }, select: { id: true } });
    if (!roomType) throw new HotelManagementAuthorizationError("Room type does not belong to this property");
    assertText(input.code, "Room code", 64);
    return this.db.$transaction(async (tx) => {
      const room = await this.createPhysicalRoomInTransaction(tx, scope, input, options.legacySchemaCompatible === true);
      await tx.auditLog.create({ data: { action: "CREATE", entityType: "HotelRoom", entityId: room.id, userId: principal.userId, organizationId: scope.organizationId, description: "Created accommodation unit in out-of-service state", newValue: { propertyId: input.propertyId, roomTypeId: room.roomTypeId, code: room.code, ...(options.legacySchemaCompatible ? {} : { version: room.version }), operationalStatus: "OUT_OF_SERVICE" } } });
      return room;
    }, { maxWait: 5000, timeout: 10000 });
  }

  /** Creates a room using the caller's transaction, for atomic workflows that also mutate related records. */
  protected async createPhysicalRoomInTransaction(tx: Prisma.TransactionClient, scope: HotelManagementScope, input: PhysicalRoomCreationInput, legacySchemaCompatible = false) {
    assertText(input.code, "Room code", 64);
    const locked = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT "id" FROM "HotelRoomType" WHERE "id"=${input.roomTypeId} AND "organizationId"=${scope.organizationId} AND "propertyId"=${input.propertyId} AND "isActive"=true AND "deletedAt" IS NULL FOR UPDATE`);
    if (!locked.length) throw new HotelManagementAuthorizationError("Room type is outside the active property scope");
    // Both direct creation and draft finalization produce a non-sellable physical
    // unit. A separate versioned manager action is required to put it in service.
    const baseData = { organizationId: scope.organizationId, propertyId: input.propertyId, roomTypeId: input.roomTypeId, code: input.code.trim(), floor: input.floor, description: input.description, isOutOfService: true };
    const created = legacySchemaCompatible
      ? (await tx.$queryRaw<Array<Prisma.HotelRoomGetPayload<Record<string, never>>>>(Prisma.sql`
        INSERT INTO "HotelRoom" ("id", "organizationId", "propertyId", "roomTypeId", "code", "floor", "description", "isOutOfService", "isActive", "createdAt", "updatedAt")
        VALUES (${randomUUID()}, ${baseData.organizationId}, ${baseData.propertyId}, ${baseData.roomTypeId}, ${baseData.code}, ${baseData.floor ?? null}, ${baseData.description ?? null}, TRUE, TRUE, NOW(), NOW())
        RETURNING "id", "organizationId", "propertyId", "roomTypeId", "code", "floor", "description", "isOutOfService", "isActive", "createdAt", "updatedAt", "deletedAt"
      `))[0]
      : await tx.hotelRoom.create({ data: { ...baseData, sizeSqmOverride: input.sizeSqmOverride ?? null } });
    const counts = await tx.$queryRaw<Array<{ configuredRooms: number; availableRooms: number }>>(Prisma.sql`SELECT COUNT(*)::int AS "configuredRooms", COUNT(*) FILTER (WHERE "isActive"=true AND "deletedAt" IS NULL AND "isOutOfService"=false)::int AS "availableRooms" FROM "HotelRoom" WHERE "organizationId"=${scope.organizationId} AND "propertyId"=${input.propertyId} AND "roomTypeId"=${input.roomTypeId}`);
    const today = new Date(); today.setUTCHours(0, 0, 0, 0);
    const commitments = await tx.$queryRaw<Array<{ maxCommitted: number | null }>>(Prisma.sql`SELECT MAX("booked" + "held")::int AS "maxCommitted" FROM "HotelInventory" WHERE "organizationId"=${scope.organizationId} AND "propertyId"=${input.propertyId} AND "roomTypeId"=${input.roomTypeId} AND "date">=${today}`);
    if ((commitments[0]?.maxCommitted ?? 0) > (counts[0]?.availableRooms ?? 0)) throw new HotelManagementValidationError("Physical room configuration would be below existing bookings and holds");
    return created;
  }

  async updatePhysicalRoom(principal: HotelManagementPrincipal, scope: HotelManagementScope, roomId: string, patch: { expectedVersion?: number; code?: string; roomTypeId?: string; floor?: string | null; description?: string | null; sizeSqmOverride?: number | null; isOutOfService?: boolean; isActive?: boolean; confirmedOperationalReview?: boolean }) {
    await this.authorizeOperations(principal, scope); const room = await this.db.hotelRoom.findFirst({ where: { id: roomId, organizationId: scope.organizationId } }); if (!room) throw new HotelManagementAuthorizationError("Room is outside the organization scope");
    if ((patch.isOutOfService !== undefined || patch.isActive !== undefined) && (patch.confirmedOperationalReview !== true || patch.expectedVersion === undefined)) throw new HotelManagementValidationError("Operational status changes require an explicit review confirmation and expected version");
    if (patch.code !== undefined) assertText(patch.code, "Room code", 64);
    if (patch.sizeSqmOverride !== undefined && patch.sizeSqmOverride !== null) assertInteger(patch.sizeSqmOverride, "sizeSqmOverride", 1);
    if (patch.roomTypeId && patch.roomTypeId !== room.roomTypeId) { const target = await this.db.hotelRoomType.findFirst({ where: { id: patch.roomTypeId, propertyId: room.propertyId, organizationId: scope.organizationId, isActive: true } }); if (!target) throw new HotelManagementAuthorizationError("Target room type is outside the property scope"); await this.assertNoRoomAllocations(roomId); await this.assertNoActiveCommitments(scope, room.propertyId, room.roomTypeId); }
    if (patch.isActive === false || patch.isOutOfService === true) await this.assertNoRoomAllocations(roomId);
    const affectedTypes = [...new Set([room.roomTypeId, patch.roomTypeId ?? room.roomTypeId])].sort();
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT "id" FROM "HotelRoomType" WHERE "organizationId"=${scope.organizationId} AND "propertyId"=${room.propertyId} AND "id" IN (${Prisma.join(affectedTypes)}) ORDER BY "id" FOR UPDATE`);
      await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT "id" FROM "HotelRoom" WHERE "id"=${roomId} AND "organizationId"=${scope.organizationId} AND "propertyId"=${room.propertyId} FOR UPDATE`);
      const reducesPhysicalCapacity = patch.isActive === false || patch.isOutOfService === true || Boolean(patch.roomTypeId && patch.roomTypeId !== room.roomTypeId);
      if (reducesPhysicalCapacity) {
        const assignment = await tx.hotelReservationRoom.findFirst({ where: { organizationId: scope.organizationId, roomId, reservation: { status: { in: ["HELD", "PENDING_PAYMENT", "CONFIRMED", "CHECKED_IN"] } } }, select: { id: true } });
        if (assignment) throw new HotelManagementValidationError("Room has an active reservation allocation");
      }
      const current = await tx.hotelRoom.findFirst({ where: { id: roomId, organizationId: scope.organizationId, propertyId: room.propertyId } });
      if (!current) throw new HotelManagementAuthorizationError("Room is outside the organization scope");
      if (patch.expectedVersion !== undefined && patch.expectedVersion !== current.version) throw new HotelManagementConflictError("Physical unit version changed; reload and retry");
      // A concurrent move changes the source type whose commitments must be protected.
      // Reject the stale operation; a retry will lock the correct types in order.
      if (current.roomTypeId !== room.roomTypeId) throw new HotelManagementValidationError("Room changed concurrently; reload and retry");
      if (patch.roomTypeId && patch.roomTypeId !== current.roomTypeId) {
        const target = await tx.hotelRoomType.findFirst({ where: { id: patch.roomTypeId, propertyId: room.propertyId, organizationId: scope.organizationId, isActive: true, deletedAt: null }, select: { id: true } });
        if (!target) throw new HotelManagementAuthorizationError("Target room type is outside the active property scope");
      }
      const changes = Object.fromEntries(Object.entries(patch).filter(([key]) => key !== "expectedVersion" && key !== "confirmedOperationalReview"));
      const updated = await tx.hotelRoom.update({ where: { id: roomId }, data: { ...changes, code: patch.code?.trim(), version: { increment: 1 } } as never });
      await tx.auditLog.create({ data: { action: "UPDATE", entityType: "HotelRoom", entityId: roomId, userId: principal.userId, organizationId: scope.organizationId, description: "Updated accommodation unit", previousValue: { propertyId: room.propertyId, roomTypeId: current.roomTypeId, code: current.code, isActive: current.isActive, isOutOfService: current.isOutOfService, version: current.version }, newValue: { propertyId: room.propertyId, roomTypeId: updated.roomTypeId, code: updated.code, isActive: updated.isActive, isOutOfService: updated.isOutOfService, version: updated.version, changedFields: Object.keys(changes), ...(patch.confirmedOperationalReview === true ? { confirmedOperationalReview: true } : {}) } } });
      const today = new Date(); today.setUTCHours(0, 0, 0, 0);
      for (const typeId of affectedTypes) {
        const counts = await tx.$queryRaw<Array<{ configuredRooms: number; availableRooms: number }>>(Prisma.sql`SELECT COUNT(*)::int AS "configuredRooms", COUNT(*) FILTER (WHERE "isActive"=true AND "deletedAt" IS NULL AND "isOutOfService"=false)::int AS "availableRooms" FROM "HotelRoom" WHERE "organizationId"=${scope.organizationId} AND "propertyId"=${room.propertyId} AND "roomTypeId"=${typeId}`);
        if (!counts[0]?.configuredRooms) continue;
        const commitments = await tx.$queryRaw<Array<{ maxCommitted: number | null }>>(Prisma.sql`SELECT MAX("booked" + "held")::int AS "maxCommitted" FROM "HotelInventory" WHERE "organizationId"=${scope.organizationId} AND "propertyId"=${room.propertyId} AND "roomTypeId"=${typeId} AND "date">=${today}`);
        if ((commitments[0]?.maxCommitted ?? 0) > counts[0].availableRooms) throw new HotelManagementValidationError("Cannot reduce in-service rooms below existing bookings and holds");
      }
      return updated;
    }, { maxWait: 5000, timeout: 10000 });
  }

  async deletePhysicalRoom(principal: HotelManagementPrincipal, scope: HotelManagementScope, propertyId: string, roomId: string, expectedVersion: number) {
    await this.authorizeOperations(principal, scope);
    return this.db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT "id" FROM "HotelRoom" WHERE "id"=${roomId} AND "organizationId"=${scope.organizationId} AND "propertyId"=${propertyId} FOR UPDATE`);
      if (!rows.length) throw new HotelManagementAuthorizationError("Room is outside the property scope");
      const room = await tx.hotelRoom.findFirstOrThrow({ where: { id: roomId, organizationId: scope.organizationId, propertyId } });
      if (room.version !== expectedVersion) throw new HotelManagementConflictError("Physical unit version changed; reload and retry");
      if (room.isActive || !room.isOutOfService) throw new HotelManagementValidationError("Only inactive, out-of-service units can be deleted");
      const [assignment, maintenance, draft] = await Promise.all([
        tx.hotelReservationRoom.findFirst({ where: { organizationId: scope.organizationId, roomId }, select: { id: true } }),
        tx.hotelRoomMaintenanceBlock.findFirst({ where: { organizationId: scope.organizationId, propertyId, roomId }, select: { id: true } }),
        tx.hotelDraftAccommodation.findFirst({ where: { organizationId: scope.organizationId, propertyId, promotedRoomId: roomId }, select: { id: true } }),
      ]);
      if (assignment || maintenance || draft) throw new HotelManagementConflictError("Unit has linked reservations, maintenance or source drafts");
      await tx.hotelRoom.delete({ where: { id: roomId } });
      await tx.auditLog.create({ data: { action: "DELETE", entityType: "HotelRoom", entityId: roomId, userId: principal.userId, organizationId: scope.organizationId, description: "Deleted inactive accommodation unit", previousValue: { propertyId, roomTypeId: room.roomTypeId, code: room.code, version: room.version } } });
      return { count: 1 };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 5000, timeout: 10000 });
  }

  async archivePhysicalRoom(principal: HotelManagementPrincipal, scope: HotelManagementScope, roomId: string, expectedVersion?: number) {
    await this.authorizeOperations(principal, scope);
    return this.db.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string; propertyId: string; roomTypeId: string }>>(Prisma.sql`SELECT "id","propertyId","roomTypeId" FROM "HotelRoom" WHERE "id"=${roomId} AND "organizationId"=${scope.organizationId} FOR UPDATE`);
      const row = locked[0];
      if (!row) throw new HotelManagementAuthorizationError("Room is outside the organization scope");
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "HotelRoomType" WHERE "id"=${row.roomTypeId} AND "organizationId"=${scope.organizationId} AND "propertyId"=${row.propertyId} FOR UPDATE`);
      const current = await tx.hotelRoom.findFirst({ where: { id: roomId, organizationId: scope.organizationId, propertyId: row.propertyId } });
      if (!current) throw new HotelManagementAuthorizationError("Room is outside the organization scope");
      if (expectedVersion !== undefined && current.version !== expectedVersion) throw new HotelManagementConflictError("Physical unit version changed; reload and retry");
      const assignment = await tx.hotelReservationRoom.findFirst({ where: { organizationId: scope.organizationId, roomId, reservation: { status: { in: ["HELD", "PENDING_PAYMENT", "CONFIRMED", "CHECKED_IN"] } } }, select: { id: true } });
      if (assignment) throw new HotelManagementValidationError("Room has an active reservation allocation");
      const archived = await tx.hotelRoom.update({ where: { id: roomId }, data: { isActive: false, deletedAt: new Date(), version: { increment: 1 } } });
      const today = new Date(); today.setUTCHours(0, 0, 0, 0);
      const [capacity, commitments] = await Promise.all([
        tx.$queryRaw<Array<{ availableRooms: number }>>(Prisma.sql`SELECT COUNT(*) FILTER (WHERE "isActive"=true AND "deletedAt" IS NULL AND "isOutOfService"=false)::int AS "availableRooms" FROM "HotelRoom" WHERE "organizationId"=${scope.organizationId} AND "propertyId"=${row.propertyId} AND "roomTypeId"=${row.roomTypeId}`),
        tx.$queryRaw<Array<{ maxCommitted: number | null }>>(Prisma.sql`SELECT MAX("booked" + "held")::int AS "maxCommitted" FROM "HotelInventory" WHERE "organizationId"=${scope.organizationId} AND "propertyId"=${row.propertyId} AND "roomTypeId"=${row.roomTypeId} AND "date">=${today}`),
      ]);
      if ((commitments[0]?.maxCommitted ?? 0) > (capacity[0]?.availableRooms ?? 0)) throw new HotelManagementValidationError("Cannot archive physical capacity below existing bookings and holds");
      await tx.auditLog.create({ data: { action: "UPDATE", entityType: "HotelRoom", entityId: roomId, userId: principal.userId, organizationId: scope.organizationId, description: "Archived accommodation unit", previousValue: { propertyId: row.propertyId, roomTypeId: current.roomTypeId, version: current.version }, newValue: { propertyId: row.propertyId, roomTypeId: current.roomTypeId, version: archived.version, isActive: false, archived: true } } });
      return { count: 1, room: archived };
    }, { maxWait: 5000, timeout: 10000 });
  }

  /** Date-independent management listing; operations previews remain a separate date-range read model. */
  async listAccommodationUnits(principal: HotelManagementPrincipal, scope: HotelManagementScope, propertyId: string, options: {
    kind: "ALL" | "DRAFT" | "UNIT"; includeArchived: boolean; active: "ALL" | "ACTIVE" | "INACTIVE";
    operationalStatus: "ALL" | "IN_SERVICE" | "OUT_OF_SERVICE"; review: "ALL" | "REQUIRED" | "NOT_REQUIRED"; unitTypeId?: string; floor?: string;
    search?: string; cursor?: string; limit: number;
  }) {
    await this.authorizeOperations(principal, scope);
    await this.assertProperty(scope, propertyId);
    const cursor = decodeAccommodationCursor(options.cursor);
    if (cursor?.scan && (options.review === "ALL" || cursor.scan.review !== options.review)) throw new HotelManagementValidationError("Review-filter cursor does not match the current listing filter");
    const cursorDate = cursor ? new Date(cursor.createdAt) : null;
    const makeAfterCursor = (kind: "DRAFT" | "UNIT") => {
      const position = cursor?.scan ? cursor.scan[kind === "DRAFT" ? "draft" : "unit"] : null;
      if (position) {
        const date = new Date(position.createdAt);
        return { OR: [{ createdAt: { gt: date } }, { createdAt: date, id: { gt: position.id } }] };
      }
      if (cursor?.scan) return { id: { in: [] } };
      return cursorDate ? { OR: [
      { createdAt: { gt: cursorDate } },
      { createdAt: cursorDate, id: { gt: cursor!.id } },
      ...(kind === "UNIT" && cursor!.kind === "DRAFT" ? [{ createdAt: cursorDate, id: cursor!.id }] : []),
      ] } : {};
    };
    const search = options.search?.trim();
    const draftWhere: Prisma.HotelDraftAccommodationWhereInput = {
      organizationId: scope.organizationId,
      propertyId,
      promotedRoomId: null,
      ...(options.includeArchived ? {} : { archivedAt: null }),
      ...(options.unitTypeId ? { roomTypeId: options.unitTypeId } : {}),
      ...(options.floor ? { floor: { contains: options.floor, mode: "insensitive" } } : {}),
      ...(search ? { AND: [{ OR: [
        { temporaryCode: { contains: search, mode: "insensitive" } },
        { category: { contains: search, mode: "insensitive" } },
        { description: { contains: search, mode: "insensitive" } },
      ] }] } : {}),
      ...makeAfterCursor("DRAFT"),
    };
    const roomWhere: Prisma.HotelRoomWhereInput = {
      organizationId: scope.organizationId,
      propertyId,
      ...(options.includeArchived ? {} : { deletedAt: null }),
      ...(options.active === "ACTIVE" ? { isActive: true, deletedAt: null } : options.active === "INACTIVE" ? { isActive: false, ...(options.includeArchived ? {} : { deletedAt: null }) } : {}),
      ...(options.operationalStatus === "IN_SERVICE" ? { isOutOfService: false } : options.operationalStatus === "OUT_OF_SERVICE" ? { isOutOfService: true } : {}),
      ...(options.unitTypeId ? { roomTypeId: options.unitTypeId } : {}),
      ...(options.floor ? { floor: { contains: options.floor, mode: "insensitive" } } : {}),
      ...(search ? { AND: [{ OR: [
        { code: { contains: search, mode: "insensitive" } },
        { description: { contains: search, mode: "insensitive" } },
        { roomType: { name: { contains: search, mode: "insensitive" } } },
        { roomType: { category: { contains: search, mode: "insensitive" } } },
      ] }] } : {}),
      ...makeAfterCursor("UNIT"),
    };
    const [drafts, rooms] = await Promise.all([
      options.kind === "UNIT" ? [] : this.db.hotelDraftAccommodation.findMany({
        where: draftWhere, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: options.limit + 1,
        select: { id: true, temporaryCode: true, category: true, floor: true, layout: true, description: true, estimatedMinGuests: true, estimatedMaxGuests: true, maxAdults: true, maxChildren: true, maxOccupancy: true, beds: true, roomTypeId: true, sourceFieldReview: true, promotedRoomId: true, promotedAt: true, archivedAt: true, version: true, createdAt: true, updatedAt: true },
      }),
      options.kind === "DRAFT" ? [] : this.db.hotelRoom.findMany({
        where: roomWhere, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: options.limit + 1,
        select: { id: true, roomTypeId: true, code: true, floor: true, description: true, sizeSqmOverride: true, isActive: true, isOutOfService: true, deletedAt: true, version: true, createdAt: true, updatedAt: true, roomType: { select: { id: true, version: true, category: true, categoryId: true, slug: true, name: true, description: true, localizedContent: true, maxAdults: true, maxChildren: true, maxOccupancy: true, beds: true, sizeSqm: true, isActive: true, deletedAt: true, amenities: { where: { organizationId: scope.organizationId }, select: { amenity: { select: { id: true, key: true, label: true, description: true, isActive: true } } } } } } },
      }),
    ]);
    const sourceDraftRows = rooms.length ? await this.db.hotelDraftAccommodation.findMany({
      where: { organizationId: scope.organizationId, propertyId, promotedRoomId: { in: rooms.map((room) => room.id) } },
      select: { id: true, temporaryCode: true, sourceFieldReview: true, promotedRoomId: true, category: true, floor: true, description: true, maxAdults: true, maxChildren: true, maxOccupancy: true, roomTypeId: true },
    }) : [];
    const sourceDraftByRoom = new Map(sourceDraftRows.map((draft) => [draft.promotedRoomId!, draft]));
    const sourceCandidates = [...drafts, ...sourceDraftRows].flatMap((draft) => {
      const state = jsonObject(draft.sourceFieldReview);
      return [{ id: typeof state.sourceImportId === "string" ? state.sourceImportId : null, digest: state.sourceDigest, code: draft.temporaryCode, review: draft.sourceFieldReview }];
    });
    const sourceImports = sourceCandidates.length ? await this.db.hotelDamoonPhysicalUnitImport.findMany({
      where: { organizationId: scope.organizationId, propertyId, OR: [
        { id: { in: [...new Set(sourceCandidates.flatMap((candidate) => candidate.id ? [candidate.id] : []))] } },
        { sourceCode: { in: [...new Set(sourceCandidates.map((candidate) => candidate.code))] } },
      ] },
      select: { id: true, sourceCode: true, sourceDigest: true, verificationState: true, sourceSnapshot: true },
    }) : [];
    const sourceImportById = new Map(sourceImports.map((source) => [source.id, source]));
    const sourceImportByCode = new Map(sourceImports.map((source) => [source.sourceCode, source]));
    const draftTypeIds = [...new Set(drafts.flatMap((draft) => draft.roomTypeId ? [draft.roomTypeId] : []))];
    const draftTypes = draftTypeIds.length ? await this.db.hotelRoomType.findMany({ where: { id: { in: draftTypeIds }, organizationId: scope.organizationId, propertyId }, select: { id: true, maxAdults: true, maxChildren: true, maxOccupancy: true } }) : [];
    const draftTypeById = new Map(draftTypes.map((type) => [type.id, type]));
    const sourceSummary = (code: string, value: unknown, draft: {
      category: string; floor: string | null; description: string | null; maxAdults: number | null;
      maxChildren: number | null; maxOccupancy: number | null; roomTypeId: string | null;
    }, roomType?: { id: string; maxAdults: number; maxChildren: number; maxOccupancy: number } | null) => {
      const review = jsonObject(value);
      const imported = typeof review.sourceImportId === "string" ? sourceImportById.get(review.sourceImportId) ?? sourceImportByCode.get(code) : sourceImportByCode.get(code);
      const digestMatches = Boolean(imported && review.sourceImportId === imported.id && imported.sourceDigest === review.sourceDigest && imported.sourceCode === code);
      const verificationState: "SOURCE_REVIEWED" | "SOURCE_IDENTIFIERS_VERIFIED" | "UNKNOWN" =
        digestMatches && imported?.verificationState === "SOURCE_REVIEWED" ? "SOURCE_REVIEWED"
          : digestMatches && imported?.verificationState === "SOURCE_IDENTIFIERS_VERIFIED" ? "SOURCE_IDENTIFIERS_VERIFIED" : "UNKNOWN";
      const importForState = imported ?? sourceImportByCode.get(code);
      const reviewState = deriveAccommodationReviewState({
        sourceRecordExists: Boolean(importForState) || typeof review.sourceImportId === "string",
        sourceDigestMatches: digestMatches,
        sourceDigest: importForState?.sourceDigest ?? null,
        sourceVerificationState: importForState?.verificationState ?? null,
        sourceSnapshot: importForState?.sourceSnapshot,
        sourceFieldReview: value,
        roomTypeId: draft.roomTypeId,
        draft,
        roomType: roomType ?? (draft.roomTypeId ? draftTypeById.get(draft.roomTypeId) ?? null : null),
      });
      return { sourceCode: importForState?.sourceCode ?? code, verificationState, ...reviewState };
    };
    const draftItems = drafts.flatMap((draft) => draft.promotedRoomId ? [] : [{
      kind: "DRAFT" as const, id: draft.id, version: draft.version, temporaryCode: draft.temporaryCode, category: draft.category,
      floor: draft.floor, layout: draft.layout, description: draft.description, estimatedMinGuests: draft.estimatedMinGuests,
      estimatedMaxGuests: draft.estimatedMaxGuests, maxAdults: draft.maxAdults, maxChildren: draft.maxChildren, maxOccupancy: draft.maxOccupancy,
      beds: draft.beds, roomTypeId: draft.roomTypeId,
      source: sourceImportByCode.has(draft.temporaryCode) || draft.sourceFieldReview ? sourceSummary(draft.temporaryCode, draft.sourceFieldReview, draft) : null,
      archivedAt: draft.archivedAt?.toISOString() ?? null, createdAt: draft.createdAt.toISOString(), updatedAt: draft.updatedAt.toISOString(),
    }]);
    const unitItems = rooms.map((room) => ({
      kind: "UNIT" as const, id: room.id, version: room.version, roomTypeId: room.roomTypeId, code: room.code, floor: room.floor,
      description: room.description, sizeSqmOverride: room.sizeSqmOverride,
      effectiveSizeSqm: room.sizeSqmOverride ?? room.roomType.sizeSqm,
      sizeSqmState: room.sizeSqmOverride !== null ? "OVERRIDDEN" as const : room.roomType.sizeSqm === null ? "UNKNOWN" as const : "INHERITED" as const,
      effectiveDescription: { type: room.roomType.description, unit: room.description },
      isActive: room.isActive, isOutOfService: room.isOutOfService, deletedAt: room.deletedAt?.toISOString() ?? null,
      createdAt: room.createdAt.toISOString(), updatedAt: room.updatedAt.toISOString(),
      unitType: { ...room.roomType, legacyCategoryValue: room.roomType.category, amenities: room.roomType.amenities.map((link) => link.amenity) },
      sourceDraft: (() => {
        const draft = sourceDraftByRoom.get(room.id);
        if (!draft) return null;
        const source = sourceSummary(draft.temporaryCode, draft.sourceFieldReview, { ...draft, roomTypeId: room.roomTypeId }, room.roomType);
        return { id: draft.id, temporaryCode: draft.temporaryCode, ...source };
      })(),
    }));
    const sortedItems = [...draftItems, ...unitItems].sort((a, b) => {
      const byCreatedAt = a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0;
      if (byCreatedAt) return byCreatedAt;
      const byId = a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
      if (byId) return byId;
      return a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0;
    });
    const filteredItems = options.review === "ALL" ? sortedItems : sortedItems.filter((item) => {
      const reviewState = item.kind === "DRAFT" ? item.source?.reviewState ?? "NOT_APPLICABLE" : item.sourceDraft?.reviewState ?? "NOT_APPLICABLE";
      return options.review === "REQUIRED" ? reviewState === "REQUIRED" : reviewState !== "REQUIRED";
    });
    const page = filteredItems.slice(0, options.limit);
    const hasMoreMatchesInBuffer = filteredItems.length > options.limit;
    const hasMoreRowsInStorage = drafts.length > options.limit || rooms.length > options.limit;
    if (options.review === "ALL") {
      const nextPosition = page.at(-1);
      return { contractVersion: 1 as const, scope: { organizationId: scope.organizationId, propertyId }, items: page, nextCursor: hasMoreMatchesInBuffer && nextPosition ? encodeAccommodationCursor({ createdAt: nextPosition.createdAt, id: nextPosition.id, kind: nextPosition.kind }) : null };
    }
    let nextScan: AccommodationCursor["scan"] | undefined;
    if (hasMoreRowsInStorage || hasMoreMatchesInBuffer) {
      const lastReturned = hasMoreMatchesInBuffer ? page.at(-1) : undefined;
      const isAtOrBeforeBoundary = (createdAt: Date, id: string, kind: "DRAFT" | "UNIT") => !lastReturned ||
        createdAt < new Date(lastReturned.createdAt) || (createdAt.getTime() === new Date(lastReturned.createdAt).getTime() &&
          (id < lastReturned.id || (id === lastReturned.id && kind <= lastReturned.kind)));
      const draftConsumed = drafts.filter((row) => isAtOrBeforeBoundary(row.createdAt, row.id, "DRAFT")).at(-1);
      const unitConsumed = rooms.filter((row) => isAtOrBeforeBoundary(row.createdAt, row.id, "UNIT")).at(-1);
      const draftPrior = cursor?.scan?.draft;
      const unitPrior = cursor?.scan?.unit;
      nextScan = {
        review: options.review,
        ...(draftConsumed ? { draft: { createdAt: draftConsumed.createdAt.toISOString(), id: draftConsumed.id } } : draftPrior ? { draft: draftPrior } : {}),
        ...(unitConsumed ? { unit: { createdAt: unitConsumed.createdAt.toISOString(), id: unitConsumed.id } } : unitPrior ? { unit: unitPrior } : {}),
      };
    }
    const nextCursor = nextScan ? encodeAccommodationCursor({ createdAt: "1970-01-01T00:00:00.000Z", id: "review-scan", kind: "DRAFT", scan: nextScan }) : null;
    return { contractVersion: 1 as const, scope: { organizationId: scope.organizationId, propertyId }, items: page, nextCursor };
  }

  async listAccommodationUnitTypes(principal: HotelManagementPrincipal, scope: HotelManagementScope, propertyId: string, options: { includeArchived?: boolean; active?: "ALL" | "ACTIVE" | "INACTIVE" } = {}) {
    await this.authorizeOperations(principal, scope);
    await this.assertProperty(scope, propertyId);
    const active = options.active ?? "ALL";
    const rows = await this.db.hotelRoomType.findMany({
      where: {
        organizationId: scope.organizationId, propertyId,
        ...(options.includeArchived ? {} : { deletedAt: null }),
        ...(active === "ACTIVE" ? { isActive: true, deletedAt: null } : active === "INACTIVE" ? { isActive: false, ...(options.includeArchived ? {} : { deletedAt: null }) } : {}),
      },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }, { id: "asc" }],
      select: {
        id: true, version: true, category: true, categoryId: true, slug: true, name: true, description: true, localizedContent: true,
        maxAdults: true, maxChildren: true, maxOccupancy: true, beds: true, sizeSqm: true, totalAllotment: true,
        isActive: true, deletedAt: true, createdAt: true, updatedAt: true,
        amenities: { where: { organizationId: scope.organizationId }, select: { amenity: { select: { id: true, key: true, label: true, description: true, isActive: true } } } },
      },
    });
    return { contractVersion: 1 as const, scope: { organizationId: scope.organizationId, propertyId }, items: rows.map((row) => ({ ...row, legacyCategoryValue: row.category, amenities: row.amenities.map((link) => link.amenity) })) };
  }

  async listAccommodationCategories(principal: HotelManagementPrincipal, scope: HotelManagementScope, propertyId: string, includeArchived = true) {
    await this.authorizeOperations(principal, scope);
    await this.assertProperty(scope, propertyId);
    await this.ensureStandardAccommodationCategories(this.db, scope.organizationId, propertyId);
    const items = await this.db.hotelAccommodationCategory.findMany({
      where: { organizationId: scope.organizationId, propertyId, ...(includeArchived ? {} : { isActive: true, archivedAt: null }) },
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
      include: { _count: { select: { unitTypes: true } } },
    });
    return {
      contractVersion: 1 as const,
      scope: { organizationId: scope.organizationId, propertyId },
      items: items.map(({ _count, ...item }) => ({
        ...item,
        assignedUnitTypeCount: _count.unitTypes,
        permittedActions: {
          rename: item.kind === "CUSTOM" && item.isActive && item.archivedAt === null,
          reorder: item.isActive && item.archivedAt === null,
          archive: item.isActive && item.archivedAt === null,
          assign: item.isActive && item.archivedAt === null,
        },
      })),
    };
  }

  async createAccommodationCategory(principal: HotelManagementPrincipal, scope: HotelManagementScope, propertyId: string, input: { labels: AccommodationCategoryLabels; sortOrder?: number }) {
    await this.authorizeOperations(principal, scope);
    await this.assertProperty(scope, propertyId);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT "id" FROM "HotelProperty" WHERE "id"=${propertyId} AND "organizationId"=${scope.organizationId} FOR NO KEY UPDATE`);
      await this.ensureStandardAccommodationCategories(tx, scope.organizationId, propertyId);
      const last = await tx.hotelAccommodationCategory.findFirst({ where: { organizationId: scope.organizationId, propertyId }, orderBy: { sortOrder: "desc" }, select: { sortOrder: true } });
      const created = await tx.hotelAccommodationCategory.create({
        data: { id: randomUUID(), organizationId: scope.organizationId, propertyId, key: null, kind: "CUSTOM", labels: input.labels as Prisma.InputJsonValue, sortOrder: input.sortOrder ?? Math.min((last?.sortOrder ?? 0) + 10, 1_000_000) },
      });
      await tx.auditLog.create({ data: { action: "CREATE", entityType: "HotelAccommodationCategory", entityId: created.id, userId: principal.userId, organizationId: scope.organizationId, description: "Created custom accommodation category", newValue: { propertyId, kind: created.kind, labels: created.labels, sortOrder: created.sortOrder, version: created.version } } });
      return created;
    }, { maxWait: 5000, timeout: 10000 });
  }

  async updateAccommodationCategory(principal: HotelManagementPrincipal, scope: HotelManagementScope, propertyId: string, categoryId: string, input: { expectedVersion: number; labels?: AccommodationCategoryLabels; sortOrder?: number }) {
    await this.authorizeOperations(principal, scope);
    await this.assertProperty(scope, propertyId);
    return this.db.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT "id" FROM "HotelAccommodationCategory" WHERE "id"=${categoryId} AND "organizationId"=${scope.organizationId} AND "propertyId"=${propertyId} FOR UPDATE`);
      const current = locked.length ? await tx.hotelAccommodationCategory.findFirst({ where: { id: categoryId, organizationId: scope.organizationId, propertyId } }) : null;
      if (!current) throw new HotelManagementAuthorizationError("Category is outside the property scope");
      if (current.version !== input.expectedVersion) throw new HotelManagementConflictError("Accommodation category version changed; reload and retry");
      if (current.archivedAt || !current.isActive) throw new HotelManagementValidationError("Archived categories cannot be edited", "HOTEL_ACCOMMODATION_CATEGORY_ARCHIVED");
      if (input.labels !== undefined && current.kind !== "CUSTOM") throw new HotelManagementValidationError("Standard category labels cannot be renamed", "HOTEL_ACCOMMODATION_STANDARD_CATEGORY_LABELS_FIXED");
      const changes: Record<string, unknown> = {};
      if (input.labels !== undefined && !isDeepStrictEqual(input.labels, current.labels)) changes.labels = input.labels;
      if (input.sortOrder !== undefined && input.sortOrder !== current.sortOrder) changes.sortOrder = input.sortOrder;
      if (!Object.keys(changes).length) return current;
      const updated = await tx.hotelAccommodationCategory.update({ where: { id_organizationId_propertyId: { id: categoryId, organizationId: scope.organizationId, propertyId } }, data: { ...changes, version: { increment: 1 } } });
      await tx.auditLog.create({ data: { action: "UPDATE", entityType: "HotelAccommodationCategory", entityId: categoryId, userId: principal.userId, organizationId: scope.organizationId, description: "Updated accommodation category", previousValue: { version: current.version }, newValue: { propertyId, version: updated.version, changedFields: Object.keys(changes), sortOrder: updated.sortOrder } } });
      return updated;
    }, { maxWait: 5000, timeout: 10000 });
  }

  async archiveAccommodationCategory(principal: HotelManagementPrincipal, scope: HotelManagementScope, propertyId: string, categoryId: string, expectedVersion: number) {
    await this.authorizeOperations(principal, scope);
    await this.assertProperty(scope, propertyId);
    return this.db.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT "id" FROM "HotelAccommodationCategory" WHERE "id"=${categoryId} AND "organizationId"=${scope.organizationId} AND "propertyId"=${propertyId} FOR UPDATE`);
      const current = locked.length ? await tx.hotelAccommodationCategory.findFirst({ where: { id: categoryId, organizationId: scope.organizationId, propertyId } }) : null;
      if (!current) throw new HotelManagementAuthorizationError("Category is outside the property scope");
      if (current.version !== expectedVersion) throw new HotelManagementConflictError("Accommodation category version changed; reload and retry");
      if (current.archivedAt || !current.isActive) return current;
      const archivedAt = new Date();
      const archived = await tx.hotelAccommodationCategory.update({ where: { id_organizationId_propertyId: { id: categoryId, organizationId: scope.organizationId, propertyId } }, data: { isActive: false, archivedAt, version: { increment: 1 } } });
      await tx.auditLog.create({ data: { action: "UPDATE", entityType: "HotelAccommodationCategory", entityId: categoryId, userId: principal.userId, organizationId: scope.organizationId, description: "Archived accommodation category", previousValue: { version: current.version, isActive: current.isActive }, newValue: { propertyId, version: archived.version, isActive: false, archivedAt: archived.archivedAt } } });
      return archived;
    }, { maxWait: 5000, timeout: 10000 });
  }

  async listAccommodationAmenities(principal: HotelManagementPrincipal, scope: HotelManagementScope, propertyId: string, active: "ALL" | "ACTIVE" = "ACTIVE") {
    await this.authorizeOperations(principal, scope);
    await this.assertProperty(scope, propertyId);
    const items = await this.db.hotelAmenity.findMany({
      where: { organizationId: scope.organizationId, propertyId, ...(active === "ACTIVE" ? { isActive: true } : {}) },
      orderBy: [{ label: "asc" }, { key: "asc" }, { id: "asc" }],
      select: { id: true, key: true, label: true, description: true, isActive: true },
    });
    return { contractVersion: 1 as const, scope: { organizationId: scope.organizationId, propertyId }, items };
  }

  async listGuestBookingRequests(principal: HotelManagementPrincipal, scope: HotelManagementScope, propertyId: string, options: { cursor?: string; status?: string; search?: string; sort?: string } = {}) {
    await this.authorize(principal, scope);
    await this.assertProperty(scope, propertyId);
    if (options.sort && options.sort !== "oldest") throw new HotelManagementValidationError("Invalid request sort order");
    const status = options.status?.trim() || undefined;
    if (status && status !== "NEEDS_ACTION" && !(HOTEL_GUEST_REQUEST_STATUSES as readonly string[]).includes(status)) {
      throw new HotelManagementValidationError("Invalid booking request status filter");
    }
    const search = options.search?.trim() || undefined;
    if (search && (search.length < 2 || search.length > 80)) {
      throw new HotelManagementValidationError("Booking request search must contain between 2 and 80 characters");
    }
    const rows = await this.db.hotelGuestBookingRequest.findMany({
      where: {
        organizationId: scope.organizationId,
        propertyId,
        ...(status ? { status: status === "NEEDS_ACTION" ? { in: ["RECEIVED", "IN_REVIEW"] } : status } : {}),
        ...(search ? { OR: [
          { guestName: { contains: search, mode: "insensitive" } },
          { guestPhone: { contains: search } },
          { trackingCode: { contains: search.toUpperCase() } },
        ] } : {}),
      },
      orderBy: [{ createdAt: options.sort === "oldest" ? "asc" : "desc" }, { id: options.sort === "oldest" ? "asc" : "desc" }],
      ...(options.cursor ? { cursor: { id: options.cursor }, skip: 1 } : {}),
      take: 50,
      select: { id: true, trackingCode: true, status: true, checkIn: true, checkOut: true, adults: true, children: true, childAges: true, roomTypeSlug: true, ratePlanCode: true, preferredCategory: true, paymentMethod: true, availabilityHint: true, managerMessage: true, internalNote: true, guestName: true, guestNames: true, guestPhone: true, guestEmail: true, guestNote: true, version: true, createdAt: true, updatedAt: true, lines: { orderBy: { position: "asc" }, select: { id: true, roomTypeId: true, ratePlanId: true, roomSnapshot: true, adults: true, childAges: true, guestNames: true, totalAmount: true, currency: true, reservationId: true } } },
    });
    return { requests: rows, nextCursor: rows.length === 50 ? rows[rows.length - 1]?.id ?? null : null };
  }

  async listGuestBookingRequestActivity(principal: HotelManagementPrincipal, scope: HotelManagementScope, propertyId: string, requestId: string) {
    await this.authorize(principal, scope);
    const property = await this.assertProperty(scope, propertyId);
    const request = await this.db.hotelGuestBookingRequest.findFirst({ where: { id: requestId, organizationId: scope.organizationId, propertyId }, select: { id: true } });
    if (!request) throw new HotelManagementAuthorizationError("Booking request is outside the property scope");
    const rows = await this.db.auditLog.findMany({
      where: { organizationId: scope.organizationId, entityType: "HotelGuestBookingRequest", entityId: request.id, action: { in: ["UPDATE", "CHANGE_STATUS"] } },
      select: { id: true, action: true, createdAt: true, previousValue: true, newValue: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 50,
    });
    const parseStatus = (value: unknown) => {
      if (!value || typeof value !== "object" || Array.isArray(value) || !("status" in value)) return null;
      const status = value.status;
      return typeof status === "string" && (HOTEL_GUEST_REQUEST_STATUSES as readonly string[]).includes(status) ? status : null;
    };
    const events = rows.flatMap<{ id: string; type: "status" | "note"; createdAt: Date; from: string | null; to: string | null }>((row) => {
      const before = parseStatus(row.previousValue);
      const after = parseStatus(row.newValue);
      if (row.action === "CHANGE_STATUS" && before && after && before !== after) return [{ id: row.id, type: "status" as const, createdAt: row.createdAt, from: before, to: after }];
      if (row.action === "UPDATE" && before && after && before === after && row.newValue && typeof row.newValue === "object" && !Array.isArray(row.newValue) && "hasManagerMessage" in row.newValue) return [{ id: row.id, type: "note" as const, createdAt: row.createdAt, from: null, to: null }];
      return [];
    });
    return { timezone: property.timezone, events: events.reverse(), limited: rows.length === 50 };
  }

  async updateGuestBookingRequestStatus(principal: HotelManagementPrincipal, scope: HotelManagementScope, propertyId: string, requestId: string, input: { status?: HotelGuestBookingRequestStatus; expectedVersion: number; managerMessage?: string; internalNote?: string; paymentMethod?: "PAY_AT_HOTEL" | "BANK_TRANSFER" }) {
    await this.authorize(principal, scope);
    await this.assertProperty(scope, propertyId);
    return this.db.$transaction(async (tx) => {
      const current = await tx.hotelGuestBookingRequest.findFirst({ where: { id: requestId, organizationId: scope.organizationId, propertyId } });
      if (!current) throw new HotelManagementAuthorizationError("Booking request is outside the property scope");
      const lineCount = await tx.hotelGuestBookingRequestLine.count({ where: { requestId, organizationId: scope.organizationId, propertyId } });
      if (current.version !== input.expectedVersion) throw new HotelManagementConflictError("Booking request changed; reload before updating");
      if (input.status !== undefined && !canTransitionHotelGuestBookingRequest(current.status as HotelGuestBookingRequestStatus, input.status)) {
        throw new HotelManagementValidationError("Invalid booking request status transition");
      }
      const nextPaymentMethod = input.paymentMethod ?? current.paymentMethod;
      if (input.paymentMethod === "BANK_TRANSFER" && !await readHotelTransferInstructions(this.db, { organizationId: scope.organizationId, propertyId })) {
        throw new HotelManagementValidationError("Bank transfer is not available for this property");
      }
      if (lineCount && input.status === "CLOSED") throw new HotelManagementValidationError("Allocate all rooms to confirm this request");
      if (!lineCount && current.roomTypeSlug === null && current.ratePlanCode === null &&
          (input.status === "OPTION_OFFERED" || input.status === "UNAVAILABLE")) {
        throw new HotelManagementValidationError("Coordination requests support review, decline and closure");
      }
      const managerMessage = input.managerMessage === undefined ? current.managerMessage : input.managerMessage.trim() || null;
      const nextStatus = input.status ?? current.status;
      if (nextStatus === "OPTION_OFFERED" && !managerMessage) throw new HotelManagementValidationError("Add a message explaining the option or requested changes");
      const changed = await tx.hotelGuestBookingRequest.updateMany({
        where: { id: requestId, organizationId: scope.organizationId, propertyId, version: input.expectedVersion, status: current.status },
        data: { status: nextStatus, managerMessage, ...(nextPaymentMethod !== current.paymentMethod ? { paymentMethod: nextPaymentMethod } : {}), ...(["DECLINED", "UNAVAILABLE"].includes(nextStatus) && nextStatus !== current.status ? { decisionAt: new Date() } : {}), ...(input.internalNote === undefined ? {} : { internalNote: input.internalNote.trim() || null }), version: { increment: 1 } },
      });
      if (changed.count !== 1) throw new HotelManagementConflictError("Booking request changed concurrently");
      await tx.auditLog.create({ data: {
        action: input.status === undefined ? "UPDATE" : "CHANGE_STATUS",
        entityType: "HotelGuestBookingRequest",
        entityId: current.id,
        organizationId: scope.organizationId,
        userId: principal.userId,
        previousValue: { status: current.status, version: current.version, hasManagerMessage: Boolean(current.managerMessage) },
        newValue: { status: nextStatus, version: current.version + 1, hasManagerMessage: Boolean(managerMessage) },
      } });
      if (input.status !== undefined && input.status !== current.status) {
        await recordHotelRequestActivity(tx, scope.organizationId, "HOTEL_GUEST_REQUEST_STATUS", hotelRequestStatusMessage(input.status));
      }
      return tx.hotelGuestBookingRequest.findFirstOrThrow({
        where: { id: requestId, organizationId: scope.organizationId, propertyId },
        select: { id: true, status: true, managerMessage: true, version: true, updatedAt: true },
      });
    });
  }

  async recheckGuestBookingRequestAvailability(principal: HotelManagementPrincipal, scope: HotelManagementScope, propertyId: string, requestId: string) {
    await this.authorize(principal, scope);
    const property = await this.assertProperty(scope, propertyId);
    const request = await this.db.hotelGuestBookingRequest.findFirst({ where: { id: requestId, organizationId: scope.organizationId, propertyId } });
    if (!request) throw new HotelManagementAuthorizationError("Booking request is outside the property scope");
    if (request.roomTypeSlug === null && request.ratePlanCode === null) {
      throw new HotelManagementValidationError("Coordination requests have no room or rate to check");
    }

    const availability = await searchPublicHotelAvailability({
      scope: { organizationId: scope.organizationId },
      propertySlug: property.slug,
      query: {
        propertyId,
        window: { checkIn: request.checkIn.toISOString().slice(0, 10), checkOut: request.checkOut.toISOString().slice(0, 10) },
        occupancy: { adults: request.adults, children: request.children, childAges: request.childAges },
      },
    }, new PrismaHotelRepositories(this.db));
    if (!availability) throw new HotelManagementAuthorizationError("Property is outside the organization scope");
    const available = availability.options.some((option) => option.isAvailable && option.roomType.slug === request.roomTypeSlug && option.ratePlan.code === request.ratePlanCode);
    const availabilityHint = available ? "AVAILABLE" : "UNAVAILABLE";

    return this.db.$transaction(async (tx) => {
      const changed = await tx.hotelGuestBookingRequest.updateMany({
        where: { id: request.id, organizationId: scope.organizationId, propertyId, version: request.version },
        data: { availabilityHint, version: { increment: 1 } },
      });
      if (changed.count !== 1) throw new HotelManagementConflictError("Booking request changed while availability was being checked");
      await tx.auditLog.create({ data: {
        action: "UPDATE",
        entityType: "HotelGuestBookingRequest",
        entityId: request.id,
        organizationId: scope.organizationId,
        userId: principal.userId,
        previousValue: { availabilityHint: request.availabilityHint, version: request.version },
        newValue: { availabilityHint, version: request.version + 1 },
      } });
      return { id: request.id, availabilityHint, version: request.version + 1 };
    });
  }

  async createAmenity(principal: HotelManagementPrincipal, scope: HotelManagementScope, input: { propertyId: string; key: string; label: string; description?: string; localizedContent?: LocalizedContent }) { await this.authorize(principal, scope); assertText(input.key, "Amenity key", 64); assertText(input.label, "Amenity label"); assertLocalizedContent(input.localizedContent); await this.assertProperty(scope, input.propertyId); return this.db.hotelAmenity.create({ data: { organizationId: scope.organizationId, propertyId: input.propertyId, key: input.key.trim(), label: input.label.trim(), description: input.description, localizedContent: input.localizedContent } }); }
  async updateAmenity(principal: HotelManagementPrincipal, scope: HotelManagementScope, amenityId: string, patch: { label?: string; description?: string | null; localizedContent?: LocalizedContent; isActive?: boolean }) { await this.authorize(principal, scope); if (patch.label !== undefined) assertText(patch.label, "Amenity label"); assertLocalizedContent(patch.localizedContent); return this.db.hotelAmenity.updateMany({ where: { id: amenityId, organizationId: scope.organizationId }, data: patch as never }); }
  async setRoomTypeAmenities(principal: HotelManagementPrincipal, scope: HotelManagementScope, roomTypeId: string, amenityIds: readonly string[]) { await this.authorize(principal, scope); const room = await this.db.hotelRoomType.findFirst({ where: { id: roomTypeId, organizationId: scope.organizationId }, select: { propertyId: true } }); if (!room) throw new HotelManagementAuthorizationError("Room type is outside the organization scope"); const amenities = await this.db.hotelAmenity.findMany({ where: { id: { in: [...new Set(amenityIds)] }, propertyId: room.propertyId, organizationId: scope.organizationId, isActive: true }, select: { id: true } }); if (amenities.length !== new Set(amenityIds).size) throw new HotelManagementAuthorizationError("Amenity is outside the property scope"); return this.db.$transaction(async (tx) => { await tx.hotelRoomTypeAmenity.deleteMany({ where: { roomTypeId, organizationId: scope.organizationId } }); if (amenities.length) await tx.hotelRoomTypeAmenity.createMany({ data: amenities.map((a) => ({ organizationId: scope.organizationId, roomTypeId, amenityId: a.id })) }); return amenities; }); }

  async createRatePlan(principal: HotelManagementPrincipal, scope: HotelManagementScope, input: { propertyId: string; roomTypeId: string; code: string; name: string; description?: string; localizedContent?: LocalizedContent; baseNightlyRate: bigint; minNights?: number; maxNights?: number; isRefundable?: boolean; validFrom?: Date; validTo?: Date; cancellationPolicyId?: string | null }) {
    await this.authorize(principal, scope);
    if (input.baseNightlyRate < BigInt(0)) throw new HotelManagementValidationError("baseNightlyRate cannot be negative"); assertText(input.code, "Rate code", 64); assertText(input.name, "Rate name"); assertLocalizedContent(input.localizedContent);
    const roomType = await this.db.hotelRoomType.findFirst({ where: { id: input.roomTypeId, propertyId: input.propertyId, organizationId: scope.organizationId }, select: { id: true } });
    if (!roomType) throw new HotelManagementAuthorizationError("Room type does not belong to this property");
    if (input.cancellationPolicyId) await this.assertActivePolicy(scope, input.propertyId, input.cancellationPolicyId);
    if ((input.maxNights ?? 0) > 0 && (input.minNights ?? 1) > input.maxNights!) throw new HotelManagementValidationError("Invalid stay range");
    if (input.minNights !== undefined) assertInteger(input.minNights, "minNights", 1); if (input.maxNights !== undefined) assertInteger(input.maxNights, "maxNights");
    return this.db.hotelRatePlan.create({ data: { organizationId: scope.organizationId, propertyId: input.propertyId, roomTypeId: input.roomTypeId, code: input.code.trim(), name: input.name.trim(), description: input.description, localizedContent: input.localizedContent, baseNightlyRate: input.baseNightlyRate, minNights: input.minNights ?? 1, maxNights: input.maxNights ?? 0, isRefundable: input.isRefundable ?? true, validFrom: input.validFrom, validTo: input.validTo, cancellationPolicyId: input.cancellationPolicyId ?? null } });
  }

  async updateRatePlan(principal: HotelManagementPrincipal, scope: HotelManagementScope, ratePlanId: string, patch: { code?: string; name?: string; description?: string | null; localizedContent?: LocalizedContent; baseNightlyRate?: bigint; minNights?: number; maxNights?: number; isRefundable?: boolean; validFrom?: Date | null; validTo?: Date | null; cancellationPolicyId?: string | null; isActive?: boolean }) { await this.authorize(principal, scope); if (patch.baseNightlyRate !== undefined && patch.baseNightlyRate < BigInt(0)) throw new HotelManagementValidationError("baseNightlyRate cannot be negative"); if (patch.code !== undefined) assertText(patch.code, "Rate code", 64); if (patch.name !== undefined) assertText(patch.name, "Rate name"); assertLocalizedContent(patch.localizedContent); if (patch.minNights !== undefined) assertInteger(patch.minNights, "minNights", 1); if (patch.maxNights !== undefined) assertInteger(patch.maxNights, "maxNights"); if (patch.minNights !== undefined && patch.maxNights !== undefined && patch.maxNights > 0 && patch.minNights > patch.maxNights) throw new HotelManagementValidationError("Invalid stay range"); const plan=await this.db.hotelRatePlan.findFirst({where:{id:ratePlanId,organizationId:scope.organizationId}}); if(!plan) throw new HotelManagementAuthorizationError("Rate plan is outside the organization scope"); if(patch.cancellationPolicyId) await this.assertActivePolicy(scope, plan.propertyId, patch.cancellationPolicyId); return this.db.hotelRatePlan.update({ where: { id: ratePlanId }, data: { ...patch, code: patch.code?.trim(), name: patch.name?.trim() } as never }); }
  async upsertNightlyRate(principal: HotelManagementPrincipal, scope: HotelManagementScope, input: { ratePlanId: string; from: Date; to: Date; nightlyRate?: bigint; minNights?: number; maxNights?: number }) { await this.authorize(principal, scope); if (input.to <= input.from) throw new HotelManagementValidationError("Rate window must be non-empty"); if (input.nightlyRate !== undefined && input.nightlyRate < BigInt(0)) throw new HotelManagementValidationError("nightlyRate cannot be negative"); const plan=await this.db.hotelRatePlan.findFirst({where:{id:input.ratePlanId,organizationId:scope.organizationId}}); if(!plan) throw new HotelManagementAuthorizationError("Rate plan is outside the organization scope"); const conflict=await this.db.hotelNightlyRate.findFirst({where:{organizationId:scope.organizationId,ratePlanId:input.ratePlanId,from:{lt:input.to},to:{gt:input.from},NOT:{from:input.from,to:input.to}}}); if(conflict) throw new HotelManagementValidationError("Rate windows overlap"); return this.db.hotelNightlyRate.upsert({where:{ratePlanId_from_to:{ratePlanId:input.ratePlanId,from:input.from,to:input.to}},create:{organizationId:scope.organizationId,propertyId:plan.propertyId,ratePlanId:input.ratePlanId,from:input.from,to:input.to,nightlyRate:input.nightlyRate,minNights:input.minNights,maxNights:input.maxNights},update:{nightlyRate:input.nightlyRate,minNights:input.minNights,maxNights:input.maxNights}}); }

  async adjustInventory(principal: HotelManagementPrincipal, scope: HotelManagementScope, input: { propertyId: string; roomTypeId: string; date: Date; allotmentDelta?: number; outOfServiceDelta?: number; reason: string; createdByUserId?: string }) {
    await this.authorize(principal, scope);
    const delta = input.allotmentDelta ?? 0; const outDelta = input.outOfServiceDelta ?? 0;
    if (!Number.isSafeInteger(delta) || !Number.isSafeInteger(outDelta)) throw new HotelManagementValidationError("Inventory adjustments must be safe integers");
    return this.db.$transaction(async (tx) => {
      const roomType = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT "id" FROM "HotelRoomType" WHERE "id"=${input.roomTypeId} AND "organizationId"=${scope.organizationId} AND "propertyId"=${input.propertyId} AND "isActive"=true AND "deletedAt" IS NULL FOR UPDATE`);
      if (!roomType.length) throw new HotelManagementAuthorizationError("Room type is outside the active property scope");
      const locked = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT "id" FROM "HotelInventory" WHERE "organizationId" = ${scope.organizationId} AND "propertyId" = ${input.propertyId} AND "roomTypeId" = ${input.roomTypeId} AND "date" = ${input.date} FOR UPDATE`);
      const row = locked[0] ? await tx.hotelInventory.findUnique({ where: { id: locked[0].id } }) : null;
      if (!row) throw new HotelManagementValidationError("Inventory night does not exist");
      const nextAllotment = row.allotment + delta, nextOutOfService = row.outOfService + outDelta;
      if (nextAllotment < 0 || nextOutOfService < 0 || nextAllotment < row.booked + row.held + nextOutOfService) throw new HotelManagementValidationError("Adjustment would invalidate committed inventory");
      const updated = await tx.hotelInventory.update({ where: { id: row.id }, data: { allotment: { increment: delta }, outOfService: { increment: outDelta }, automatic: false } });
      await tx.hotelInventoryAdjustment.create({ data: { organizationId: scope.organizationId, propertyId: input.propertyId, roomTypeId: input.roomTypeId, date: input.date, allotmentDelta: delta, outOfServiceDelta: outDelta, reason: input.reason, createdByUserId: input.createdByUserId } });
      return updated;
    });
  }

  async adjustInventoryIdempotent(principal: HotelManagementPrincipal, scope: HotelManagementScope, input: { propertyId: string; roomTypeId: string; date: Date; allotmentDelta?: number; outOfServiceDelta?: number; reason: string; idempotencyKey: string; requestFingerprint: string }) {
    await this.authorize(principal, scope);
    if (!input.idempotencyKey || input.idempotencyKey.length < 8 || input.idempotencyKey.length > 200) throw new HotelManagementValidationError("Invalid Idempotency-Key");
    const delta = input.allotmentDelta ?? 0; const outDelta = input.outOfServiceDelta ?? 0;
    if (!Number.isSafeInteger(delta) || !Number.isSafeInteger(outDelta)) throw new HotelManagementValidationError("Inventory adjustments must be safe integers");
    return this.db.$transaction(async (tx) => {
      const inserted = await tx.$queryRaw<Array<{ id: string; status: string; requestFingerprint: string; resultJson: unknown }>>(Prisma.sql`INSERT INTO "HotelInventoryIdempotency" ("id","organizationId","operationScope","idempotencyKey","requestFingerprint") VALUES (${randomUUID()},${scope.organizationId},${"HOTEL_INVENTORY_ADJUSTMENT"},${input.idempotencyKey},${input.requestFingerprint}) ON CONFLICT ("organizationId","operationScope","idempotencyKey") DO NOTHING RETURNING "id","status","requestFingerprint","resultJson"`);
      const record = inserted[0] ?? (await tx.$queryRaw<Array<{ id: string; status: string; requestFingerprint: string; resultJson: unknown }>>(Prisma.sql`SELECT "id","status","requestFingerprint","resultJson" FROM "HotelInventoryIdempotency" WHERE "organizationId"=${scope.organizationId} AND "operationScope"=${"HOTEL_INVENTORY_ADJUSTMENT"} AND "idempotencyKey"=${input.idempotencyKey} FOR UPDATE`))[0];
      if (!record) throw new HotelManagementConflictError("Idempotency record could not be established");
      if (record.requestFingerprint !== input.requestFingerprint) throw new HotelManagementConflictError("Idempotency-Key was already used for a different request");
      if (record.status === "COMPLETED" && record.resultJson) return record.resultJson;
      if (!inserted[0]) throw new HotelManagementConflictError("Idempotency request is already processing");

      const roomType = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT "id" FROM "HotelRoomType" WHERE "id"=${input.roomTypeId} AND "organizationId"=${scope.organizationId} AND "propertyId"=${input.propertyId} AND "isActive"=true AND "deletedAt" IS NULL FOR UPDATE`);
      if (!roomType.length) throw new HotelManagementAuthorizationError("Room type is outside the active property scope");
      const locked = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT "id" FROM "HotelInventory" WHERE "organizationId"=${scope.organizationId} AND "propertyId"=${input.propertyId} AND "roomTypeId"=${input.roomTypeId} AND "date"=${input.date} FOR UPDATE`);
      const row = locked[0] ? await tx.hotelInventory.findUnique({ where: { id: locked[0].id } }) : null;
      if (!row) throw new HotelManagementValidationError("Inventory night does not exist");
      const nextAllotment = row.allotment + delta, nextOutOfService = row.outOfService + outDelta;
      if (nextAllotment < 0 || nextOutOfService < 0 || nextAllotment < row.booked + row.held + nextOutOfService) throw new HotelManagementValidationError("Adjustment would invalidate committed inventory");
      const updated = await tx.hotelInventory.update({ where: { id: row.id }, data: { allotment: { increment: delta }, outOfService: { increment: outDelta }, automatic: false } });
      await tx.hotelInventoryAdjustment.create({ data: { organizationId: scope.organizationId, propertyId: input.propertyId, roomTypeId: input.roomTypeId, date: input.date, allotmentDelta: delta, outOfServiceDelta: outDelta, reason: input.reason, createdByUserId: principal.userId } });
      await tx.$executeRaw(Prisma.sql`UPDATE "HotelInventoryIdempotency" SET "status"='COMPLETED',"resultJson"=${JSON.stringify(updated)}::jsonb,"completedAt"=CURRENT_TIMESTAMP WHERE "id"=${record.id}`);
      return updated;
    });
  }

  async createCancellationPolicy(principal: HotelManagementPrincipal, scope: HotelManagementScope, input: { propertyId: string; key: string; name: string; description?: string; localizedContent?: LocalizedContent; freeCancellationCutoffHours: number; fullCancellationRetention?: number; cancellationTiers?: readonly CancellationTier[] }) { await this.authorize(principal, scope); assertText(input.key, "Policy key", 64); assertText(input.name, "Policy name"); assertLocalizedContent(input.localizedContent); assertInteger(input.freeCancellationCutoffHours, "freeCancellationCutoffHours"); const retention=input.fullCancellationRetention ?? 0; if(retention<0||retention>1) throw new HotelManagementValidationError("Invalid cancellation retention"); assertTiers(input.cancellationTiers, input.freeCancellationCutoffHours); await this.assertProperty(scope,input.propertyId); return this.db.hotelCancellationPolicy.create({data:{organizationId:scope.organizationId,propertyId:input.propertyId,key:input.key.trim(),name:input.name.trim(),description:input.description,localizedContent:input.localizedContent,freeCancellationCutoffHours:input.freeCancellationCutoffHours,fullCancellationRetention:Math.round(retention*10000),cancellationTiers:input.cancellationTiers}}); }
  async updateCancellationPolicy(principal: HotelManagementPrincipal, scope: HotelManagementScope, policyId: string, patch: { name?: string; description?: string | null; localizedContent?: LocalizedContent; freeCancellationCutoffHours?: number; fullCancellationRetention?: number; cancellationTiers?: readonly CancellationTier[]; isActive?: boolean }) { await this.authorize(principal,scope); if(patch.name!==undefined) assertText(patch.name,"Policy name"); assertLocalizedContent(patch.localizedContent); if(patch.freeCancellationCutoffHours!==undefined) assertInteger(patch.freeCancellationCutoffHours,"freeCancellationCutoffHours"); if(patch.fullCancellationRetention!==undefined&&(patch.fullCancellationRetention<0||patch.fullCancellationRetention>1)) throw new HotelManagementValidationError("Invalid cancellation retention"); assertTiers(patch.cancellationTiers); const old=await this.db.hotelCancellationPolicy.findFirst({where:{id:policyId,organizationId:scope.organizationId}}); if(!old) throw new HotelManagementAuthorizationError("Policy is outside the organization scope"); if (patch.cancellationTiers !== undefined || patch.freeCancellationCutoffHours !== undefined) { if (patch.cancellationTiers === undefined && old.cancellationTiers !== null && !Array.isArray(old.cancellationTiers)) throw new HotelManagementValidationError("Invalid stored cancellation tiers"); const tiers = patch.cancellationTiers ?? (Array.isArray(old.cancellationTiers) ? old.cancellationTiers as CancellationTier[] : undefined); assertTiers(tiers, patch.freeCancellationCutoffHours ?? old.freeCancellationCutoffHours); } return this.db.hotelCancellationPolicy.update({where:{id:policyId},data:{...patch,name:patch.name?.trim(),fullCancellationRetention:patch.fullCancellationRetention===undefined?undefined:Math.round(patch.fullCancellationRetention*10000),version:{increment:1}} as never}); }
  async setCancellationPolicyActive(principal: HotelManagementPrincipal, scope: HotelManagementScope, policyId: string, isActive: boolean) { await this.authorize(principal,scope); return this.db.hotelCancellationPolicy.updateMany({where:{id:policyId,organizationId:scope.organizationId},data:{isActive,version:{increment:1}}}); }

  private async assertProperty(scope: HotelManagementScope, propertyId: string) { const property=await this.db.hotelProperty.findFirst({where:{id:propertyId,organizationId:scope.organizationId}}); if(!property) throw new HotelManagementAuthorizationError("Property is outside the organization scope"); return property; }
  private async assertNoReviewedAccommodationDrafts(tx: Prisma.TransactionClient, scope: HotelManagementScope, propertyId: string, roomTypeId: string) {
    // Keep promoted records in the guard: they retain the source-review link and
    // represent finalized physical units whose reviewed facts must remain true.
    const reviewed = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT "id" FROM "HotelDraftAccommodation" WHERE "organizationId"=${scope.organizationId} AND "propertyId"=${propertyId} AND "roomTypeId"=${roomTypeId} AND "archivedAt" IS NULL AND "sourceFieldReview"->'accommodationReview'->>'roomTypeId'=${roomTypeId} AND jsonb_typeof("sourceFieldReview"->'accommodationReview'->'confirmedFields')='array' AND jsonb_array_length("sourceFieldReview"->'accommodationReview'->'confirmedFields')>0 LIMIT 1`);
    if (reviewed.length) throw new HotelManagementValidationError("A source-reviewed accommodation record references this type; create a new type to preserve its reviewed facts");
  }
  private async assertActivePolicy(scope: HotelManagementScope, propertyId: string, policyId: string) { const policy=await this.db.hotelCancellationPolicy.findFirst({where:{id:policyId,propertyId,organizationId:scope.organizationId,isActive:true}}); if(!policy) throw new HotelManagementAuthorizationError("Cancellation policy is outside the active property scope"); return policy; }
  private async assertNoRoomAllocations(roomId: string) { const active=await this.db.hotelReservationRoom.findFirst({where:{roomId,reservation:{status:{in:["HELD","PENDING_PAYMENT","CONFIRMED","CHECKED_IN"]}}}}); if(active) throw new HotelManagementValidationError("Room has an active reservation allocation"); }
  private async assertNoActiveCommitments(scope: HotelManagementScope, propertyId: string, roomTypeId?: string) { const where={organizationId:scope.organizationId,propertyId,...(roomTypeId?{roomTypeId}:{})}; const [hold,reservation]=await Promise.all([this.db.hotelBookingHold.findFirst({where:{...where,status:{in:["ACTIVE","CONSUMED"]}}}),this.db.hotelReservation.findFirst({where:{...where,status:{in:["HELD","PENDING_PAYMENT","CONFIRMED","CHECKED_IN"]}}})]); if(hold||reservation) throw new HotelManagementValidationError("Active hotel commitments prevent deactivation"); }
}

export function createHotelManagementService(db: Db = defaultPrisma) { return new HotelManagementService(db); }
