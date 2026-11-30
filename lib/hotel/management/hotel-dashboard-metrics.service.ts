import "server-only";

import type { PrismaClient } from "@prisma/client";
import prisma from "@/lib/db";
import { ApiError } from "@/lib/api-guards";
import { propertyCalendarDate } from "@/lib/hotel/domain/property-calendar";
import { authorizeHotelBookingActor, type HotelBookingActor } from "@/lib/hotel/services/booking-context";
import { isDamoonDemoOrganizationSlug } from "@/lib/hotel/services/damoon-demo-booking";

export type HotelDashboardMetricUnit = "RESERVATIONS" | "GUESTS" | "ROOMS";
export type HotelDashboardMetric =
  | { state: "AVAILABLE"; value: number; unit: HotelDashboardMetricUnit; asOf: string; source: "HOTEL_RESERVATION" | "HOTEL_INVENTORY" }
  | { state: "UNAVAILABLE"; reason: "NO_SOURCE" | "SCHEMA_NOT_READY" | "NOT_CONFIGURED" | "NOT_IMPLEMENTED" | "PERMISSION_REQUIRED"; unit: HotelDashboardMetricUnit };

export type HotelDashboardMetrics = {
  arrivals: HotelDashboardMetric;
  departures: HotelDashboardMetric;
  inHouse: HotelDashboardMetric;
  outOfService: HotelDashboardMetric;
};

export type HotelDashboardResponse = {
  contractVersion: 1;
  scope: {
    organization: { id: string; name: string; vertical: "HOTEL"; effectiveRole: "SUPER_ADMIN" | "ADMIN" | "MANAGER" | "STAFF"; activeCapabilities: string[] };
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
  metrics: HotelDashboardMetrics;
};

export type HotelDashboardReservationSummary = { adults: number | null; children: number | null };

export function summarizeHotelDashboardMetrics(input: {
  businessDate: string;
  arrivals: number;
  departures: number;
  checkedInOccupants: readonly HotelDashboardReservationSummary[];
  activeRoomTypeCount: number;
  inventoryRows: readonly { outOfService: number }[];
}): HotelDashboardMetrics {
  const incompleteParty = input.checkedInOccupants.some((stay) => stay.adults === null || stay.children === null);
  const completeInventory = input.activeRoomTypeCount > 0 && input.inventoryRows.length === input.activeRoomTypeCount;
  const available = (value: number, unit: HotelDashboardMetricUnit, source: "HOTEL_RESERVATION" | "HOTEL_INVENTORY"): HotelDashboardMetric => ({
    state: "AVAILABLE", value, unit, asOf: input.businessDate, source,
  });
  return {
    arrivals: available(input.arrivals, "RESERVATIONS", "HOTEL_RESERVATION"),
    departures: available(input.departures, "RESERVATIONS", "HOTEL_RESERVATION"),
    inHouse: incompleteParty
      ? { state: "UNAVAILABLE", reason: "NO_SOURCE", unit: "GUESTS" }
      : available(input.checkedInOccupants.reduce((total, stay) => total + (stay.adults ?? 0) + (stay.children ?? 0), 0), "GUESTS", "HOTEL_RESERVATION"),
    outOfService: input.activeRoomTypeCount === 0
      ? { state: "UNAVAILABLE", reason: "NOT_CONFIGURED", unit: "ROOMS" }
      : !completeInventory
        ? { state: "UNAVAILABLE", reason: "NOT_CONFIGURED", unit: "ROOMS" }
        : available(input.inventoryRows.reduce((total, row) => total + row.outOfService, 0), "ROOMS", "HOTEL_INVENTORY"),
  };
}

export class HotelDashboardMetricsService {
  constructor(private readonly db: PrismaClient = prisma) {}

  async get(input: {
    actor: HotelBookingActor;
    organizationId: string;
    propertyId: string;
    now?: Date;
  }): Promise<HotelDashboardResponse> {
    if (!["SUPER_ADMIN", "ADMIN", "MANAGER", "STAFF"].includes(input.actor.role)) throw new ApiError(403, "Forbidden");

    const property = await authorizeHotelBookingActor(this.db, input.actor, input.organizationId, input.propertyId);
    const observedAt = input.now ?? new Date();
    const businessDate = propertyCalendarDate(property.timezone, observedAt);
    const date = new Date(`${businessDate}T00:00:00.000Z`);

    const [organization, membership, roomTypes, inventoryRows, arrivals, departures, checkedInOccupants] = await Promise.all([
      this.db.organization.findFirst({
        where: { id: input.organizationId, vertical: "HOTEL", isActive: true, deletedAt: null },
        select: {
          id: true,
          name: true,
          vertical: true,
          slug: true,
          capabilities: { where: { status: "ACTIVE", enabledAt: { not: null } }, select: { key: true } },
        },
      }),
      input.actor.role === "SUPER_ADMIN"
        ? Promise.resolve(null)
        : this.db.organizationMember.findFirst({
            where: { userId: input.actor.userId, organizationId: input.organizationId, isActive: true, role: { in: ["ADMIN", "MANAGER", "STAFF"] } },
            select: { role: true },
          }),
      this.db.hotelRoomType.findMany({ where: { organizationId: input.organizationId, propertyId: input.propertyId, isActive: true, deletedAt: null }, select: { id: true } }),
      this.db.hotelInventory.findMany({
        where: { organizationId: input.organizationId, propertyId: input.propertyId, date, roomType: { isActive: true, deletedAt: null } },
        select: { outOfService: true },
      }),
      this.db.hotelReservation.count({
        where: { organizationId: input.organizationId, propertyId: input.propertyId, checkIn: date, status: "CONFIRMED" },
      }),
      this.db.hotelReservation.count({
        where: { organizationId: input.organizationId, propertyId: input.propertyId, checkOut: date, status: "CHECKED_IN" },
      }),
      this.db.hotelReservation.findMany({
        where: { organizationId: input.organizationId, propertyId: input.propertyId, status: "CHECKED_IN", checkIn: { lte: date }, checkOut: { gt: date } },
        select: { adults: true, children: true },
      }),
    ]);

    if (!organization || (input.actor.role !== "SUPER_ADMIN" && !membership)) throw new ApiError(403, "Forbidden");
    const effectiveRole = input.actor.role === "SUPER_ADMIN" ? "SUPER_ADMIN" : membership!.role;
    const isTrainingProperty = property.slug === "damoon-demo" && isDamoonDemoOrganizationSlug(organization.slug);

    return {
      contractVersion: 1 as const,
      scope: {
        organization: {
          id: organization.id,
          name: organization.name,
          vertical: "HOTEL" as const,
          effectiveRole,
          activeCapabilities: organization.capabilities.map((capability) => capability.key),
        },
        property: {
          id: property.id,
          name: property.name,
          timezone: property.timezone,
          environment: isTrainingProperty ? "TRAINING" as const : "OPERATIONS" as const,
          environmentSource: isTrainingProperty ? "EXISTING_DEMO_MARKER" as const : "ACTIVE_PROPERTY_DEFAULT" as const,
        },
      },
      businessDate,
      generatedAt: observedAt.toISOString(),
      metrics: summarizeHotelDashboardMetrics({
        businessDate,
        arrivals,
        departures,
        checkedInOccupants,
        activeRoomTypeCount: roomTypes.length,
        inventoryRows,
      }),
    };
  }
}
