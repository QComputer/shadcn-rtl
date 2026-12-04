import "server-only";

import type { PrismaClient } from "@prisma/client";
import prisma from "@/lib/db";
import { ApiError } from "@/lib/api-guards";
import { propertyCalendarDate } from "@/lib/hotel/domain/property-calendar";
import { authorizeHotelBookingActor, type HotelBookingActor } from "@/lib/hotel/services/booking-context";
import { isDamoonDemoOrganizationSlug } from "@/lib/hotel/services/damoon-demo-booking";

export type HotelDashboardSetupReadinessResponse = {
  contractVersion: 1;
  scope: {
    organization: { id: string; name: string; vertical: "HOTEL"; effectiveRole: "SUPER_ADMIN" | "ADMIN" | "MANAGER"; activeCapabilities: string[] };
    property: {
      id: string;
      name: string;
      timezone: string;
      environment: "OPERATIONS" | "TRAINING";
      environmentSource: "EXISTING_DEMO_MARKER" | "ACTIVE_PROPERTY_DEFAULT";
    };
  };
  businessDate: string;
  generatedAt: string;
  sourceAccommodation: {
    importedRows: number;
    matchedDrafts: number;
    draftsWithoutSourceMatch: number;
    matchedArchivedDrafts: number;
    matchedPromotedDrafts: number;
    sourceRowsWithoutOpenDraftOrPromotion: number;
  };
  operationalSetup: {
    inventory: {
      activeRoomTypes: number;
      activePhysicalRooms: number;
      outOfServicePhysicalRooms: number;
      roomTypesWithInventoryForBusinessDate: number;
      state: "NO_ACTIVE_ROOM_TYPES" | "NO_PHYSICAL_ROOMS" | "DAILY_INVENTORY_INCOMPLETE" | "CONFIGURED";
    };
    rates: {
      activeRatePlans: number;
      sourceTariffs: number;
      sourceTariffsWithoutConfirmedUnit: number;
      transactionEligibleSourceTariffs: number;
    };
    amenities: { activePropertyAmenities: number };
    website: { activePublishedPages: number };
  };
};

export class HotelDashboardSetupReadinessService {
  constructor(private readonly db: PrismaClient = prisma) {}

  async get(input: {
    actor: HotelBookingActor;
    organizationId: string;
    propertyId: string;
    now?: Date;
  }): Promise<HotelDashboardSetupReadinessResponse> {
    if (!["SUPER_ADMIN", "ADMIN", "MANAGER"].includes(input.actor.role)) throw new ApiError(403, "Forbidden");

    const property = await authorizeHotelBookingActor(this.db, input.actor, input.organizationId, input.propertyId);
    const observedAt = input.now ?? new Date();
    const businessDate = propertyCalendarDate(property.timezone, observedAt);
    const date = new Date(`${businessDate}T00:00:00.000Z`);

    const [organization, membership, roomTypes, rooms, inventoryRows, ratePlans, sourceTariffs, amenities, publications, sourceRows, draftRows] = await Promise.all([
      this.db.organization.findFirst({
        where: { id: input.organizationId, vertical: "HOTEL", isActive: true, deletedAt: null },
        select: {
          id: true,
          name: true,
          slug: true,
          capabilities: { where: { status: "ACTIVE", enabledAt: { not: null } }, select: { key: true } },
        },
      }),
      input.actor.role === "SUPER_ADMIN"
        ? Promise.resolve(null)
        : this.db.organizationMember.findFirst({
            where: { userId: input.actor.userId, organizationId: input.organizationId, isActive: true, role: { in: ["ADMIN", "MANAGER"] } },
            select: { role: true },
          }),
      this.db.hotelRoomType.findMany({
        where: { organizationId: input.organizationId, propertyId: input.propertyId, isActive: true, deletedAt: null },
        select: { id: true },
      }),
      this.db.hotelRoom.findMany({
        where: { organizationId: input.organizationId, propertyId: input.propertyId, isActive: true, deletedAt: null },
        select: { isOutOfService: true },
      }),
      this.db.hotelInventory.findMany({
        where: { organizationId: input.organizationId, propertyId: input.propertyId, date, roomType: { isActive: true, deletedAt: null } },
        select: { roomTypeId: true },
      }),
      this.db.hotelRatePlan.count({
        where: { organizationId: input.organizationId, propertyId: input.propertyId, isActive: true },
      }),
      this.db.hotelDamoonTariffImport.findMany({
        where: { organizationId: input.organizationId, propertyId: input.propertyId },
        select: { pricingUnitState: true, transactionEligible: true },
      }),
      this.db.hotelAmenity.count({
        where: { organizationId: input.organizationId, propertyId: input.propertyId, isActive: true },
      }),
      this.db.hotelWebsitePublication.findMany({
        where: { organizationId: input.organizationId, propertyId: input.propertyId, revokedAt: null },
        select: { pageId: true },
      }),
      this.db.hotelDamoonPhysicalUnitImport.findMany({
        where: { organizationId: input.organizationId, propertyId: input.propertyId },
        select: { sourceCode: true },
      }),
      this.db.hotelDraftAccommodation.findMany({
        where: { organizationId: input.organizationId, propertyId: input.propertyId },
        select: { temporaryCode: true, archivedAt: true, promotedRoomId: true },
      }),
    ]);

    if (!organization || (input.actor.role !== "SUPER_ADMIN" && !membership)) throw new ApiError(403, "Forbidden");
    const sourceCodes = new Set(sourceRows.map((row) => row.sourceCode));
    const draftCodes = new Set(draftRows.map((row) => row.temporaryCode));
    const matchedDrafts = [...sourceCodes].filter((code) => draftCodes.has(code)).length;
    const matchedDraftRows = draftRows.filter((draft) => sourceCodes.has(draft.temporaryCode));
    const representedCodes = new Set(matchedDraftRows
      .filter((draft) => draft.archivedAt === null || draft.promotedRoomId !== null)
      .map((draft) => draft.temporaryCode));
    const roomTypeIdsWithInventory = new Set(inventoryRows.map((row) => row.roomTypeId));
    const inventoryState = roomTypes.length === 0
      ? "NO_ACTIVE_ROOM_TYPES" as const
      : rooms.length === 0
        ? "NO_PHYSICAL_ROOMS" as const
        : roomTypeIdsWithInventory.size !== roomTypes.length
          ? "DAILY_INVENTORY_INCOMPLETE" as const
          : "CONFIGURED" as const;
    const isTraining = property.slug === "damoon-demo" && isDamoonDemoOrganizationSlug(organization.slug);

    return {
      contractVersion: 1,
      scope: {
        organization: {
          id: organization.id,
          name: organization.name,
          vertical: "HOTEL",
          effectiveRole: input.actor.role === "SUPER_ADMIN" ? "SUPER_ADMIN" : membership!.role as "ADMIN" | "MANAGER",
          activeCapabilities: organization.capabilities.map(({ key }) => key).sort(),
        },
        property: {
          id: property.id,
          name: property.name,
          timezone: property.timezone,
          environment: isTraining ? "TRAINING" : "OPERATIONS",
          environmentSource: isTraining ? "EXISTING_DEMO_MARKER" : "ACTIVE_PROPERTY_DEFAULT",
        },
      },
      businessDate,
      generatedAt: observedAt.toISOString(),
      sourceAccommodation: {
        importedRows: sourceRows.length,
        matchedDrafts,
        draftsWithoutSourceMatch: draftRows.filter((draft) => !sourceCodes.has(draft.temporaryCode)).length,
          matchedArchivedDrafts: matchedDraftRows.filter((draft) => draft.archivedAt !== null).length,
          matchedPromotedDrafts: matchedDraftRows.filter((draft) => draft.promotedRoomId !== null).length,
          sourceRowsWithoutOpenDraftOrPromotion: sourceCodes.size - representedCodes.size,
      },
      operationalSetup: {
        inventory: {
          activeRoomTypes: roomTypes.length,
          activePhysicalRooms: rooms.length,
          outOfServicePhysicalRooms: rooms.filter((room) => room.isOutOfService).length,
          roomTypesWithInventoryForBusinessDate: roomTypeIdsWithInventory.size,
          state: inventoryState,
        },
        rates: {
          activeRatePlans: ratePlans,
          sourceTariffs: sourceTariffs.length,
          sourceTariffsWithoutConfirmedUnit: sourceTariffs.filter((tariff) => tariff.pricingUnitState !== "CONFIRMED").length,
          transactionEligibleSourceTariffs: sourceTariffs.filter((tariff) => tariff.transactionEligible).length,
        },
        amenities: { activePropertyAmenities: amenities },
        website: { activePublishedPages: new Set(publications.map((publication) => publication.pageId)).size },
      },
    };
  }
}
