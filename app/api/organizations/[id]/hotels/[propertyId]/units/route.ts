import type { NextRequest } from "next/server";
import { HotelManagementService } from "@/lib/hotel/management/hotel-management.service";
import { DraftAccommodationService } from "@/lib/hotel/management/draft-accommodation.service";
import { createDraftAccommodationSchema } from "@/lib/hotel/management/draft-accommodation-contracts";
import { accommodationUnitListQuerySchema, createAccommodationSchema } from "@/lib/hotel/management/unified-accommodation-contracts";
import { accommodationManagementAction, accommodationManagementRequest } from "@/lib/hotel/management/accommodation-management-route-support";

type Context = { params: Promise<{ id: string; propertyId: string }> };

export async function GET(request: NextRequest, { params }: Context) {
  const { id: organizationId, propertyId } = await params;
  return accommodationManagementAction(request, organizationId, (principal) => {
    const query = accommodationUnitListQuerySchema.parse(Object.fromEntries(request.nextUrl.searchParams.entries()));
    return new HotelManagementService().listAccommodationUnits(principal, { organizationId }, propertyId, { ...query, includeArchived: query.includeArchived ?? false });
  });
}

export async function POST(request: NextRequest, { params }: Context) {
  const { id: organizationId, propertyId } = await params;
  return accommodationManagementRequest(request, organizationId, createAccommodationSchema, async (principal, body) => {
    if (body.kind === "DRAFT") {
      const draft = createDraftAccommodationSchema.parse(body.draft);
      return { item: await new DraftAccommodationService().create(principal, { organizationId, propertyId }, draft) };
    }
    return { item: await new HotelManagementService().createPhysicalRoom(principal, { organizationId }, { ...body.unit, propertyId }) };
  }, 201);
}
