import "server-only";

import type { PrismaClient } from "@prisma/client";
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

export type HotelDashboardStaffPropertiesResponse = {
  contractVersion: 1;
  scope: {
    organization: {
      id: string;
      name: string;
      vertical: "HOTEL";
      effectiveRole: "STAFF";
      activeCapabilities: string[];
    };
    properties: HotelDashboardPropertyOption[];
  };
};

/** Read-only property choices for the staff dashboard; never grants management scope. */
export class HotelDashboardPropertiesService {
  constructor(private readonly db: PrismaClient = prisma) {}

  async listForStaff(input: {
    actor: HotelBookingActor;
    organizationId: string;
  }): Promise<HotelDashboardStaffPropertiesResponse> {
    const deny = (): never => { throw new ApiError(403, "Forbidden"); };
    if (input.actor.role !== "STAFF" || input.actor.organizationId !== input.organizationId) deny();

    const [user, membership, organization] = await Promise.all([
      this.db.user.findFirst({
        where: { id: input.actor.userId, role: "STAFF", isActive: true, deletedAt: null },
        select: { id: true },
      }),
      this.db.organizationMember.findFirst({
        where: {
          userId: input.actor.userId,
          organizationId: input.organizationId,
          isActive: true,
          role: "STAFF",
          organization: {
            vertical: "HOTEL",
            isActive: true,
            deletedAt: null,
            capabilities: { some: { key: "HOTEL_BOOKING", status: "ACTIVE", enabledAt: { not: null } } },
          },
        },
        select: { role: true },
      }),
      this.db.organization.findFirst({
        where: {
          id: input.organizationId,
          vertical: "HOTEL",
          isActive: true,
          deletedAt: null,
          capabilities: { some: { key: "HOTEL_BOOKING", status: "ACTIVE", enabledAt: { not: null } } },
        },
        select: {
          id: true,
          name: true,
          vertical: true,
          slug: true,
          capabilities: { where: { status: "ACTIVE", enabledAt: { not: null } }, select: { key: true } },
          hotelProperties: {
            where: { isActive: true, deletedAt: null },
            orderBy: { name: "asc" },
            select: { id: true, name: true, slug: true, timezone: true },
          },
        },
      }),
    ]);

    if (!user || !membership || !organization) deny();
    const isDamoonDemo = isDamoonDemoOrganizationSlug(organization.slug);

    return {
      contractVersion: 1,
      scope: {
        organization: {
          id: organization.id,
          name: organization.name,
          vertical: "HOTEL",
          effectiveRole: "STAFF",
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
}
