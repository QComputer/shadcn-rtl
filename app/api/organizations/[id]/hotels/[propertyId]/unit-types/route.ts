import type { NextRequest } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { HotelManagementService } from "@/lib/hotel/management/hotel-management.service";
import { accommodationManagementAction, accommodationManagementRequest } from "@/lib/hotel/management/accommodation-management-route-support";
import { createRoomTypeSchema } from "@/lib/hotel/validation/management-contracts";

type Context = { params: Promise<{ id: string; propertyId: string }> };
const querySchema = z.object({ includeArchived: z.enum(["true", "false"]).default("false"), active: z.enum(["ALL", "ACTIVE", "INACTIVE"]).default("ALL") }).strict();

export async function GET(request: NextRequest, { params }: Context) {
  const { id: organizationId, propertyId } = await params;
  return accommodationManagementAction(request, organizationId, (principal) => {
    const query = querySchema.parse(Object.fromEntries(request.nextUrl.searchParams.entries()));
    return new HotelManagementService().listAccommodationUnitTypes(principal, { organizationId }, propertyId, { includeArchived: query.includeArchived === "true", active: query.active });
  }, 200, { categoryErrors: true });
}

export async function POST(request: NextRequest, { params }: Context) {
  const { id: organizationId, propertyId } = await params;
  return accommodationManagementRequest(request, organizationId, createRoomTypeSchema, async (principal, body) => {
    const item = await new HotelManagementService().createRoomType(principal, { organizationId }, { ...body, propertyId, beds: body.beds as Prisma.InputJsonValue });
    return { item: { ...item, legacyCategoryValue: item.category } };
  }, 201, { categoryErrors: true });
}
