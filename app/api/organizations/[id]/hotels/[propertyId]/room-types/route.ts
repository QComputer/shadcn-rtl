import { NextRequest } from "next/server";
import { HotelManagementService } from "@/lib/hotel/management/hotel-management.service";
import { accommodationManagementRequest } from "@/lib/hotel/management/accommodation-management-route-support";
import { createRoomTypeSchema } from "@/lib/hotel/validation/management-contracts";
import { Prisma } from "@prisma/client";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string; propertyId: string }> }) {
  const { id: organizationId, propertyId } = await params;
  return accommodationManagementRequest(request, organizationId, createRoomTypeSchema, async (principal, body) => ({
    roomType: await new HotelManagementService().createRoomType(principal, { organizationId }, { ...body, propertyId, beds: body.beds as Prisma.InputJsonValue }),
  }), 201);
}
