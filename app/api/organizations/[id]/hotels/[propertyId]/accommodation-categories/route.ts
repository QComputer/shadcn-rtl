import type { NextRequest } from "next/server";
import { z } from "zod";
import { HotelManagementService } from "@/lib/hotel/management/hotel-management.service";
import { accommodationManagementAction, accommodationManagementRequest } from "@/lib/hotel/management/accommodation-management-route-support";
import { createHotelAccommodationCategorySchema } from "@/lib/hotel/validation/management-contracts";

type Context = { params: Promise<{ id: string; propertyId: string }> };
const querySchema = z.object({ includeArchived: z.enum(["true", "false"]).default("true") }).strict();

export async function GET(request: NextRequest, { params }: Context) {
  const { id: organizationId, propertyId } = await params;
  return accommodationManagementAction(request, organizationId, (principal) => {
    const query = querySchema.parse(Object.fromEntries(request.nextUrl.searchParams.entries()));
    return new HotelManagementService().listAccommodationCategories(principal, { organizationId }, propertyId, query.includeArchived === "true");
  }, 200, { categoryErrors: true });
}

export async function POST(request: NextRequest, { params }: Context) {
  const { id: organizationId, propertyId } = await params;
  return accommodationManagementRequest(request, organizationId, createHotelAccommodationCategorySchema, async (principal, body) => ({
    item: await new HotelManagementService().createAccommodationCategory(principal, { organizationId }, propertyId, body),
  }), 201, { categoryErrors: true });
}
