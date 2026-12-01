import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { ApiError } from "@/lib/api-guards";
import { prisma } from "@/lib/db";
import { HotelManagementService } from "@/lib/hotel/management/hotel-management.service";
import { accommodationManagementRequest } from "@/lib/hotel/management/accommodation-management-route-support";
import { updateRoomTypeSchema } from "@/lib/hotel/validation/management-contracts";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string; propertyId: string; roomTypeId: string }> }) {
  const { id: organizationId, propertyId, roomTypeId } = await params;
  return accommodationManagementRequest(request, organizationId, updateRoomTypeSchema, async (principal, body) => {
    const scopedRoomType = await prisma.hotelRoomType.findFirst({ where: { id: roomTypeId, propertyId, organizationId }, select: { id: true } });
    if (!scopedRoomType) throw new ApiError(404, "Room type not found");
    const roomType = await new HotelManagementService().updateRoomType(principal, { organizationId }, roomTypeId, { ...body, beds: body.beds as Prisma.InputJsonValue | undefined });
    return { roomType };
  });
}
