import type { NextRequest } from "next/server";
import { ApiError } from "@/lib/api-guards";
import { prisma } from "@/lib/db";
import { HotelManagementService } from "@/lib/hotel/management/hotel-management.service";
import { accommodationManagementRequest } from "@/lib/hotel/management/accommodation-management-route-support";
import { setAccommodationOperationalStatusSchema } from "@/lib/hotel/management/unified-accommodation-contracts";

type Context = { params: Promise<{ id: string; propertyId: string; unitId: string }> };

export async function PATCH(request: NextRequest, { params }: Context) {
  const { id: organizationId, propertyId, unitId } = await params;
  return accommodationManagementRequest(request, organizationId, setAccommodationOperationalStatusSchema, async (principal, body) => {
    const exists = await prisma.hotelRoom.findFirst({ where: { id: unitId, organizationId, propertyId }, select: { id: true } });
    if (!exists) throw new ApiError(404, "Accommodation unit not found");
    const room = await new HotelManagementService().updatePhysicalRoom(principal, { organizationId }, unitId, {
      expectedVersion: body.expectedVersion,
      isOutOfService: body.status === "OUT_OF_SERVICE",
      confirmedOperationalReview: body.confirmedOperationalReview,
    });
    return { item: room, confirmedOperationalReview: body.confirmedOperationalReview };
  });
}
