import "server-only";

import type { OrganizationCapabilityKey, PrismaClient } from "@prisma/client";
import prisma from "@/lib/db";
import { ApiError } from "@/lib/api-guards";
import { DAMOON_DEMO_BOOKING, isDamoonDemoOrganizationSlug } from "@/lib/hotel/services/damoon-demo-booking";
import type { HotelBookingActor } from "@/lib/hotel/services/booking-context";

export type HotelDashboardPropertyOption = {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  environment: "OPERATIONS" | "TRAINING";
  environmentSource: "EXISTING_DEMO_MARKER" | "ACTIVE_PROPERTY_DEFAULT";
};

export type HotelDashboardPropertiesResponse = {
  contractVersion: 1;
  scope: {
    organization: {
      id: string;
      name: string;
      vertical: "HOTEL";
      effectiveRole: "ADMIN" | "MANAGER" | "STAFF" | "SUPER_ADMIN";
      activeCapabilities: string[];
    };
    properties: HotelDashboardPropertyOption[];
  };
};
/** @deprecated Use HotelDashboardPropertiesResponse. */
export type HotelDashboardStaffPropertiesResponse = HotelDashboardPropertiesResponse;

/** Read-only property choices for authorized Hotel dashboard sections; never grants write scope. */
export class HotelDashboardPropertiesService {
  constructor(private readonly db: PrismaClient = prisma) {}

  /** Shared read-only selector for authorized Hotel dashboard sections. */
  async listForDashboard(input: {
    actor: HotelBookingActor;
    organizationId: string;
  }): Promise<HotelDashboardPropertiesResponse> {
    const deny = (): never => { throw new ApiError(403, "Forbidden"); };
    const role = input.actor.role;
    if (!["ADMIN", "MANAGER", "STAFF", "SUPER_ADMIN"].includes(role)) deny();
    if (role !== "SUPER_ADMIN" && input.actor.organizationId !== input.organizationId) deny();
    const allowedCapabilities: OrganizationCapabilityKey[] = role === "STAFF"
      ? ["HOTEL_BOOKING"]
      : ["HOTEL_BOOKING", "HOTEL_WEBSITE"];

    const user = await this.db.user.findFirst({
      where: { id: input.actor.userId, role: input.actor.globalRole ?? role as "ADMIN" | "MANAGER" | "STAFF" | "SUPER_ADMIN", isActive: true, deletedAt: null },
      select: { id: true, role: true },
    });
    if (!user || (role === "SUPER_ADMIN" && user.role !== "SUPER_ADMIN")) deny();

    let effectiveRole: "ADMIN" | "MANAGER" | "STAFF" | "SUPER_ADMIN";
    if (role === "SUPER_ADMIN") {
      // The URL must explicitly select an organization; it never broadens to all tenants.
      effectiveRole = "SUPER_ADMIN";
    } else {
      const membership = await this.db.organizationMember.findFirst({
        where: {
          userId: input.actor.userId,
          organizationId: input.organizationId,
          isActive: true,
          role: role === "STAFF" ? "STAFF" : { in: ["ADMIN", "MANAGER"] },
          organization: {
            vertical: "HOTEL",
            isActive: true,
            deletedAt: null,
            capabilities: { some: { key: { in: allowedCapabilities }, status: "ACTIVE", enabledAt: { not: null } } },
          },
        },
        select: { role: true },
      });
      if (!membership) deny();
      effectiveRole = membership.role as "ADMIN" | "MANAGER" | "STAFF";
    }

    const organization = await this.db.organization.findFirst({
      where: {
        id: input.organizationId,
        vertical: "HOTEL",
        isActive: true,
        deletedAt: null,
        capabilities: { some: { key: { in: allowedCapabilities }, status: "ACTIVE", enabledAt: { not: null } } },
      },
      select: {
        id: true,
        name: true,
        slug: true,
        capabilities: { where: { status: "ACTIVE", enabledAt: { not: null } }, select: { key: true } },
        hotelProperties: {
          where: {
            isActive: true, deletedAt: null,
            ...(effectiveRole === "STAFF" ? { staffAssignments: { some: {
              organizationId: input.organizationId,
              member: { userId: input.actor.userId, isActive: true, role: "STAFF" },
            } } } : {}),
          },
          orderBy: { name: "asc" },
          select: { id: true, name: true, slug: true, timezone: true },
        },
      },
    });
    if (!organization) deny();
    const isDamoonDemo = isDamoonDemoOrganizationSlug(organization.slug);

    return {
      contractVersion: 1,
      scope: {
        organization: {
          id: organization.id,
          name: organization.name,
          vertical: "HOTEL",
          effectiveRole,
          activeCapabilities: organization.capabilities.map(({ key }) => key).sort(),
        },
        properties: organization.hotelProperties.map((property) => {
          const isTraining = isDamoonDemo && property.slug === DAMOON_DEMO_BOOKING.propertySlug;
          return {
            id: property.id,
            name: property.name,
            slug: property.slug,
            timezone: property.timezone,
            environment: isTraining ? "TRAINING" : "OPERATIONS",
            environmentSource: isTraining ? "EXISTING_DEMO_MARKER" : "ACTIVE_PROPERTY_DEFAULT",
          };
        }),
      },
    };
  }

  async listForStaff(input: {
    actor: HotelBookingActor;
    organizationId: string;
  }): Promise<HotelDashboardStaffPropertiesResponse> {
    if (input.actor.role !== "STAFF") throw new ApiError(403, "Forbidden");
    const result = await this.listForDashboard(input);
    if (result.scope.organization.effectiveRole !== "STAFF") throw new ApiError(403, "Forbidden");
    return result;
  }
}
