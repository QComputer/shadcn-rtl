import type { NextRequest } from "next/server";
import { HotelManagementService } from "@/lib/hotel/management/hotel-management.service";
import { accommodationManagementRequest } from "@/lib/hotel/management/accommodation-management-route-support";
import { archiveAccommodationVersionSchema } from "@/lib/hotel/management/unified-accommodation-contracts";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string; propertyId: string; unitId: string }> }) {
  const { id: organizationId, propertyId, unitId } = await params;
  return accommodationManagementRequest(request, organizationId, archiveAccommodationVersionSchema, async (principal, body) => ({
    item: await new HotelManagementService().deletePhysicalRoom(principal, { organizationId }, propertyId, unitId, body.expectedVersion),
  }));
}
