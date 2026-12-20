import { searchAvailability } from "@/lib/hotel/domain/availability";
import { recommendRooms, type RecommendationReasonCode } from "@/lib/hotel/domain/recommendation";
import type { PrismaClient } from "@prisma/client";
import { enumerateStayNights } from "@/lib/hotel/domain/stay-dates";
import type { AvailabilityQuery, RoomTypeAvailability } from "@/lib/hotel/domain/types";
import { PrismaHotelRepositories } from "@/lib/hotel/persistence/prisma-hotel-repositories";
import type { HotelAvailabilityRepository, HotelCatalogueRepository, TenantScope } from "@/lib/hotel/persistence/hotel-repositories";
import { isCurrentHotelPublicationApproved, resolveHotelTenantForHost } from "@/lib/hotel/services/hotel-publication.service";
import type { AvailabilitySearchInputDto } from "@/lib/hotel/validation/hotel-contracts";
import { HOTEL_AMENITY_KEY_PATTERN } from "@/lib/hotel/amenity-key";
import { prisma } from "@/lib/db-runtime";
import { physicalWindowCapacities } from "./automatic-inventory";
import { isPublicStayWindowAllowed } from "@/lib/hotel/domain/public-stay-window";
import { ApiError } from "@/lib/api-guards";

export type PublicHotelReadRepositories = HotelCatalogueRepository & HotelAvailabilityRepository;
export type PublicHotelSearchInput = { readonly scope: TenantScope; readonly propertySlug: string; readonly query: AvailabilityQuery };
export type PublicHotelSearchResult = {
  readonly property: { id: string; slug: string; name: string; currency: string };
  readonly nights: readonly string[];
  readonly nightCount: number;
  readonly inventoryReserved: false;
  readonly options: readonly RoomTypeAvailability[];
  readonly recommendations: readonly { roomTypeId: string; rank: number; reasonCodes: readonly RecommendationReasonCode[] }[];
  readonly rejected: ReadonlyArray<{ roomTypeId: string; reason: string }>;
};

function recommendOptions(options: readonly RoomTypeAvailability[], query: AvailabilityQuery, stayLengthNights: number) {
  const ranked = recommendRooms({
    options,
    query: {
      guests: query.occupancy.adults + query.occupancy.children,
      adults: query.occupancy.adults,
      children: query.occupancy.children,
      preferences: {
        ...(query.requiredAmenities ? { amenities: query.requiredAmenities } : {}),
        ...(query.maxNightlyRate !== undefined ? { budgetPerNight: query.maxNightlyRate } : {}),
      },
      stayLengthNights,
      now: new Date(0),
    },
  });
  return ranked.recommendations.map(({ roomTypeId, rank, reasons }) => ({
    roomTypeId,
    rank,
    reasonCodes: reasons.map(({ code }) => code),
  }));
}

/** Read-only search orchestration. It never claims inventory or creates booking records. */
export async function searchPublicHotelAvailability(input: PublicHotelSearchInput, repositories: PublicHotelReadRepositories = new PrismaHotelRepositories()): Promise<PublicHotelSearchResult | null> {
  const property = await repositories.findPropertyBySlug(input.scope, input.propertySlug);
  if (!property) return null;
  const roomTypes = await repositories.listRoomTypes(input.scope, property.id);
  const roomTypeIds = roomTypes.map((roomType) => roomType.id);
  const ratePlans = await repositories.listRatePlans(input.scope, property.id);
  const seasonalRates = await repositories.listSeasonalRates(input.scope, ratePlans.map((plan) => plan.id));
  const nights = enumerateStayNights(input.query.window.checkIn, input.query.window.checkOut);
  const [persistedInventory, physicalCapacity] = await Promise.all([
    repositories.getInventoryNights(input.scope, property.id, roomTypeIds, nights),
    repositories.getPhysicalRoomCapacities(input.scope, property.id, roomTypeIds),
  ]);
  const capacityByType = new Map(physicalCapacity.map((roomType) => [roomType.roomTypeId, roomType]));
  const result = searchAvailability({
    query: input.query,
    property,
    roomTypes,
    ratePlans,
    seasonalRates,
    inventoryByRoomType: roomTypeIds.map((roomTypeId) => ({
      roomTypeId,
      nights: persistedInventory.filter((night) => night.roomTypeId === roomTypeId).map((night) => ({
        scope: { kind: "ROOM_TYPE" as const, roomTypeId },
        date: night.date,
        allotment: night.allotment,
        booked: night.booked,
        held: night.held,
        outOfService: night.outOfService,
        ...(capacityByType.has(roomTypeId)
          ? { physicalRoomCapacity: night.physicalRoomCapacity ?? capacityByType.get(roomTypeId)!.availableRooms }
          : (roomTypes.find((roomType) => roomType.id === roomTypeId)?.totalAllotment ?? 0) <= 0
            ? { physicalRoomCapacity: 0 }
            : {}),
        closedToArrival: night.closedToArrival,
        closedToDeparture: night.closedToDeparture,
      })),
    })),
  });
  return {
    property: { id: property.id, slug: property.slug, name: property.name, currency: property.currency },
    nights: result.nights,
    nightCount: result.nightCount,
    inventoryReserved: false,
    options: result.options,
    recommendations: recommendOptions(result.options, input.query, result.nightCount),
    rejected: result.rejected,
  };
}

export function serializePublicAvailability(result: PublicHotelSearchResult) {
  return { ...result, options: result.options.map((option) => ({
    roomType: { id: option.roomType.id, slug: option.roomType.slug, name: option.roomType.name,
      description: option.roomType.description, capacity: option.roomType.capacity, amenities: option.roomType.amenities,
      beds: option.roomType.beds, sizeSqm: option.roomType.sizeSqm },
    ratePlan: { id: option.ratePlan.id, code: option.ratePlan.code, name: option.ratePlan.name, currency: option.ratePlan.currency, mealPlan: option.ratePlan.mealPlan, cancellationPolicy: option.ratePlan.cancellationPolicy ?? null },
    nights: option.nights, nightlyRates: option.nightlyRates.map(String), totalRate: String(option.totalRate), averageNightlyRate: String(option.averageNightlyRate), availableRoomCount: option.availableRoomCount, isAvailable: option.isAvailable, unavailableNights: option.unavailableNights,
  })) };
}

/** Host-bound publication-aware read. It filters every returned resource through the current revision approval. */
export async function searchPublishedHotelAvailability(host: string | null | undefined, input: AvailabilitySearchInputDto, repositories?: PublicHotelReadRepositories, db?: PrismaClient) {
  const client = db;
  const tenant = await resolveHotelTenantForHost(host, client);
  if (!tenant) return null;
  const readRepositories = repositories ?? (client ? new PrismaHotelRepositories(client) : new PrismaHotelRepositories());
  const property = await readRepositories.findPropertyBySlug({ organizationId: tenant.organizationId }, input.property);
  if (!property || !(await isCurrentHotelPublicationApproved({ organizationId: tenant.organizationId, propertyId: property.id, resourceType: "PROPERTY", resourceId: property.id, scope: "availability" }, client))) return null;
  if (!isPublicStayWindowAllowed(property, input.checkIn, input.checkOut)) {
    throw new ApiError(422, "Stay outside property limits");
  }
  const result = await searchPublicHotelAvailability({ scope: { organizationId: tenant.organizationId }, propertySlug: input.property, query: { propertyId: property.id, window: { checkIn: input.checkIn, checkOut: input.checkOut }, occupancy: input.occupancy, roomTypeIds: input.roomTypes, ratePlanId: input.ratePlan, requiredAmenities: input.amenities, maxNightlyRate: input.maxNightlyRate } }, readRepositories);
  if (!result) return null;
  const scopedDb = client ?? prisma;
  const multi = process.env.HOTEL_MULTI_ROOM_REQUEST_ENABLED === "1" && process.env.HOTEL_GUEST_BOOKING_REQUEST_ENABLED === "1" &&
    (await scopedDb.hotelProperty.findFirst({ where: { id: property.id, organizationId: tenant.organizationId }, select: { operationalMode: true } }))?.operationalMode === "RESERVATION";
  const physical = multi ? await physicalWindowCapacities(scopedDb, tenant.organizationId, property.id, [...new Set(result.options.map(option => option.roomType.id))], input.checkIn, input.checkOut) : null;
  const approvedOptions = [];
  for (const option of result.options) {
    const availableRoomCount = physical ? Math.min(option.availableRoomCount, physical.get(option.roomType.id) ?? 0) : option.availableRoomCount;
    if (physical && availableRoomCount < 1) continue;
    const roomApproved = await isCurrentHotelPublicationApproved({ organizationId: tenant.organizationId, propertyId: property.id, resourceType: "ROOM_TYPE", resourceId: option.roomType.id, scope: "availability" }, client);
    const rateApproved = await isCurrentHotelPublicationApproved({ organizationId: tenant.organizationId, propertyId: property.id, resourceType: "RATE_PLAN", resourceId: option.ratePlan.id, scope: "availability" }, client);
    const policyId = option.ratePlan.cancellationPolicy && typeof (option.ratePlan.cancellationPolicy as { key?: unknown }).key === "string" ? (option.ratePlan.cancellationPolicy as { id?: string }).id : undefined;
    // A cancellation policy attached to a bookable rate must be currently approved for public display.
    // If no policy resource is attached, the option remains subject to hold-time policy acceptance rules.
    let policyApproved = true;
    if (policyId) {
      policyApproved = await isCurrentHotelPublicationApproved({ organizationId: tenant.organizationId, propertyId: property.id, resourceType: "CANCELLATION_POLICY", resourceId: policyId, scope: "policies" }, client);
    }
    if (roomApproved && rateApproved && policyApproved) approvedOptions.push({
      ...option,
      availableRoomCount,
      roomType: { ...option.roomType, amenities: option.roomType.amenities.filter(amenity => HOTEL_AMENITY_KEY_PATTERN.test(amenity.key)) },
    });
  }
  return {
    ...result,
    options: approvedOptions,
    // Rank only the current approved projection so unpublished room/rate data cannot leak through recommendation metadata.
    recommendations: recommendOptions(approvedOptions, {
      propertyId: property.id,
      window: { checkIn: input.checkIn, checkOut: input.checkOut },
      occupancy: input.occupancy,
      roomTypeIds: result.options.map((option) => option.roomType.id),
      ratePlanId: input.ratePlan,
      requiredAmenities: input.amenities,
      maxNightlyRate: input.maxNightlyRate,
    }, result.nightCount),
  };
}
