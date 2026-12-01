import { NextRequest } from "next/server";
import { HotelManagementService } from "@/lib/hotel/management/hotel-management.service";
import { managementAction, managementRequest } from "@/lib/hotel/management/route-support";
import { createAmenitySchema } from "@/lib/hotel/validation/management-contracts";
import { z } from "zod";

const amenityListQuerySchema = z.object({ active: z.enum(["ALL", "ACTIVE"]).default("ACTIVE") }).strict();

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string; propertyId: string }> }) {
  const { id: organizationId, propertyId } = await params;
  return managementAction(request, organizationId, async (principal) => {
    const query = amenityListQuerySchema.parse(Object.fromEntries(request.nextUrl.searchParams.entries()));
    return new HotelManagementService().listAccommodationAmenities(principal, { organizationId }, propertyId, query.active);
  });
}
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string; propertyId: string }> }) { const { id: organizationId, propertyId } = await params; return managementRequest(request, organizationId, createAmenitySchema, async (p, body) => ({ amenity: await new HotelManagementService().createAmenity(p, { organizationId }, { ...body, propertyId }) }), 201); }
