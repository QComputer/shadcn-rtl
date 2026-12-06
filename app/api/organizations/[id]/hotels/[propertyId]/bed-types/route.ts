import type { NextRequest } from "next/server";
import { HotelManagementService } from "@/lib/hotel/management/hotel-management.service";
import { createHotelBedTypeSchema } from "@/lib/hotel/management/bed-type-catalog";
import { accommodationManagementAction, accommodationManagementRequest } from "@/lib/hotel/management/accommodation-management-route-support";

type Context = { params: Promise<{ id: string; propertyId: string }> };
export async function GET(request: NextRequest, { params }: Context) {
  const { id: organizationId, propertyId } = await params;
  return accommodationManagementAction(request, organizationId, (principal) => new HotelManagementService().listBedTypes(principal, { organizationId }, propertyId));
}
export async function POST(request: NextRequest, { params }: Context) {
  const { id: organizationId, propertyId } = await params;
  return accommodationManagementRequest(request, organizationId, createHotelBedTypeSchema, async (principal, body) => ({ item: await new HotelManagementService().createBedType(principal, { organizationId }, propertyId, body) }), 201);
}
