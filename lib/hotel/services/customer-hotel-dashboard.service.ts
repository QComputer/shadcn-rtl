import "server-only";
import { Prisma, type PrismaClient } from "@prisma/client";
import { ApiError } from "@/lib/api-guards";
import { prisma } from "@/lib/db-runtime";
import type { CustomerHotelDashboardDTO, CustomerHotelRequestDTO, CustomerHotelStayDTO, HotelStayPhase } from "@/lib/hotel/domain/customer-hotel-dashboard";
import { propertyCalendarDate } from "@/lib/hotel/domain/property-calendar";

const PAGE_SIZE = 50;

export type { HotelStayPhase } from "@/lib/hotel/domain/customer-hotel-dashboard";

export function classifyOwnedHotelStay(input: {
  status: string;
  checkIn: string;
  checkOut: string;
  businessDate: string;
}): HotelStayPhase {
  if (["CANCELLED", "EXPIRED", "REFUNDED"].includes(input.status)) return "CANCELLED";
  if (input.status === "CHECKED_OUT") return "COMPLETED";
  if (input.status === "NO_SHOW") return "NO_SHOW";
  if (input.status === "CHECKED_IN") return "CURRENT";
  if (input.status !== "CONFIRMED") return "OTHER";
  if (input.checkIn > input.businessDate) return "UPCOMING";
  // Calendar dates only express the scheduled window. Reception status is
  // authoritative for whether the guest actually arrived or departed.
  return "AWAITING_CHECK_IN";
}

function dateOnly(value: Date) {
  return value.toISOString().slice(0, 10);
}

function quoteDates(snapshot: unknown): { checkIn: string | null; checkOut: string | null } {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return { checkIn: null, checkOut: null };
  const record = snapshot as Record<string, unknown>;
  return {
    checkIn: typeof record.checkIn === "string" && /^\d{4}-\d{2}-\d{2}$/.test(record.checkIn) ? record.checkIn : null,
    checkOut: typeof record.checkOut === "string" && /^\d{4}-\d{2}-\d{2}$/.test(record.checkOut) ? record.checkOut : null,
  };
}

/** Projects only rows whose permanent owner is the authenticated customer. */
export class CustomerHotelDashboardService {
  constructor(private readonly db: PrismaClient = prisma, private readonly now = () => new Date()) {}

  private async assertSchemaReady() {
    const rows = await this.db.$queryRaw<Array<{ ready: boolean }>>(Prisma.sql`
      SELECT (
        to_regclass(format('%I.%I', current_schema(), 'HotelStayRequest')) IS NOT NULL
        AND to_regclass(format('%I.%I', current_schema(), 'HotelReservationOwnership')) IS NOT NULL
      ) AS ready`);
    if (!rows[0]?.ready) throw new ApiError(503, "Customer Hotel history is not available until its schema is ready");
  }

  async get(organizationId: string, userId: string): Promise<CustomerHotelDashboardDTO> {
    await this.assertSchemaReady();
    const requestPropertiesQuery = process.env.HOTEL_GUEST_PORTAL_ENABLED === "1"
      ? this.db.hotelProperty.findMany({
        where: { organizationId, isActive: true, deletedAt: null, operationalMode: { not: "DISABLED" } },
        orderBy: [{ name: "asc" }, { id: "asc" }],
        take: PAGE_SIZE + 1,
        select: { id: true, slug: true, name: true, timezone: true },
      })
      : Promise.resolve([]);
    const [requestRows, stayRows, requestPropertyRows] = await Promise.all([
      this.db.hotelStayRequest.findMany({
        where: { organizationId, userId },
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        take: PAGE_SIZE + 1,
        select: {
          id: true, propertyId: true, status: true, guestName: true, message: true,
          snapshot: true, createdAt: true, updatedAt: true,
          property: { select: { id: true, slug: true, name: true, timezone: true, operationalMode: true, isActive: true, deletedAt: true } },
        },
      }),
      this.db.hotelReservationOwnership.findMany({
        where: { organizationId, userId },
        orderBy: [{ claimedAt: "desc" }, { reservationId: "desc" }],
        take: PAGE_SIZE + 1,
        select: {
          reservationId: true, claimedAt: true,
          propertyId: true,
          reservation: {
            select: {
              id: true, reference: true, status: true, checkIn: true, checkOut: true,
              checkedInAt: true, checkedOutAt: true,
              property: { select: { id: true, slug: true, name: true, timezone: true } },
              roomType: { select: { name: true } },
            },
          },
        },
      }),
      requestPropertiesQuery,
    ]);

    const observedAt = this.now();
    const requests = requestRows.slice(0, PAGE_SIZE).map((row) => {
      const property = row.property;
      const dates = quoteDates(row.snapshot);
      const permittedActions: CustomerHotelRequestDTO["permittedActions"] = ["VIEW"];
      if (process.env.HOTEL_GUEST_PORTAL_ENABLED === "1" && property.isActive && property.deletedAt === null && property.operationalMode !== "DISABLED" && ["NEW", "CONTACTED"].includes(row.status)) {
        permittedActions.push("CANCEL");
      }
      return {
        id: row.id,
        status: row.status,
        guestName: row.guestName,
        message: row.message,
        checkIn: dates.checkIn,
        checkOut: dates.checkOut,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        property: {
          id: property.id,
          slug: property.slug,
          name: property.name,
          timezone: property.timezone,
          businessDate: propertyCalendarDate(property.timezone, observedAt),
        },
        permittedActions,
      };
    });
    const stays = stayRows.slice(0, PAGE_SIZE).map(({ reservation }) => {
      const checkIn = dateOnly(reservation.checkIn);
      const checkOut = dateOnly(reservation.checkOut);
      const businessDate = propertyCalendarDate(reservation.property.timezone, observedAt);
      const permittedActions: CustomerHotelStayDTO["permittedActions"] = ["VIEW"];
      if (reservation.status === "CHECKED_IN" || (reservation.status === "CONFIRMED" && checkIn <= businessDate)) {
        permittedActions.push("CONTACT_RECEPTION");
      }
      return {
        id: reservation.id,
        reference: reservation.reference,
        status: reservation.status,
        phase: classifyOwnedHotelStay({ status: reservation.status, checkIn, checkOut, businessDate }),
        checkIn,
        checkOut,
        checkedInAt: reservation.checkedInAt?.toISOString() ?? null,
        checkedOutAt: reservation.checkedOutAt?.toISOString() ?? null,
        roomTypeName: reservation.roomType.name,
        property: {
          id: reservation.property.id,
          slug: reservation.property.slug,
          name: reservation.property.name,
          timezone: reservation.property.timezone,
          businessDate,
        },
        permittedActions,
      };
    });

    return {
      asOf: observedAt.toISOString(),
      organizationId,
      requests,
      stays,
      requestProperties: requestPropertyRows.slice(0, PAGE_SIZE),
      limited: {
        requests: requestRows.length > PAGE_SIZE,
        stays: stayRows.length > PAGE_SIZE,
        requestProperties: requestPropertyRows.length > PAGE_SIZE,
      },
    };
  }
}

export function assertCustomerHotelDashboardPrincipal(input: {
  role: string;
  isTeamMember?: boolean | null;
  sessionOrganizationId?: string | null;
  contextOrganizationId?: string | null;
  tenantOrganizationId: string;
}) {
  if (input.role !== "CUSTOMER" || input.isTeamMember || input.sessionOrganizationId !== input.tenantOrganizationId ||
      input.contextOrganizationId !== input.tenantOrganizationId) {
    throw new ApiError(403, "Customer access to this Hotel is unavailable");
  }
}
