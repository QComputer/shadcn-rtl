import type { NextRequest } from "next/server";
import { ApiError } from "@/lib/api-guards";
import { prisma } from "@/lib/db";
import { HotelManagementService } from "@/lib/hotel/management/hotel-management.service";
import { accommodationManagementRequest } from "@/lib/hotel/management/accommodation-management-route-support";
import { archiveAccommodationVersionSchema, updateAccommodationUnitTypeSchema } from "@/lib/hotel/management/unified-accommodation-contracts";
import { Prisma } from "@prisma/client";

type Context = { params: Promise<{ id: string; propertyId: string; unitTypeId: string }> };

export async function PATCH(request: NextRequest, { params }: Context) {
  const { id: organizationId, propertyId, unitTypeId } = await params;
  return accommodationManagementRequest(request, organizationId, updateAccommodationUnitTypeSchema, async (principal, body) => {
    if (!await prisma.hotelRoomType.findFirst({ where: { id: unitTypeId, organizationId, propertyId }, select: { id: true } })) throw new ApiError(404, "Accommodation unit type not found");
    const item = await new HotelManagementService().updateRoomType(principal, { organizationId }, unitTypeId, { ...body, beds: body.beds as Prisma.InputJsonValue | undefined });
    return { item: { ...item, legacyCategoryValue: item.category } };
  }, 200, { categoryErrors: true });
}

export async function DELETE(request: NextRequest, { params }: Context) {
  const { id: organizationId, propertyId, unitTypeId } = await params;
  return accommodationManagementRequest(request, organizationId, archiveAccommodationVersionSchema, async (principal, body) => {
    if (!await prisma.hotelRoomType.findFirst({ where: { id: unitTypeId, organizationId, propertyId }, select: { id: true } })) throw new ApiError(404, "Accommodation unit type not found");
    return { item: await new HotelManagementService().archiveRoomType(principal, { organizationId }, unitTypeId, body.expectedVersion) };
  }, 200, { categoryErrors: true });
}
