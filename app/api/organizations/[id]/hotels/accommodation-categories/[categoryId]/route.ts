import type { NextRequest } from "next/server";
import { HotelManagementService } from "@/lib/hotel/management/hotel-management.service";
import { accommodationManagementRequest } from "@/lib/hotel/management/accommodation-management-route-support";
import { archiveHotelAccommodationCategorySchema, updateHotelAccommodationCategorySchema } from "@/lib/hotel/validation/management-contracts";

type Context = { params: Promise<{ id: string; categoryId: string }> };

export async function PATCH(request: NextRequest, { params }: Context) {
  const { id: organizationId, categoryId } = await params;
  return accommodationManagementRequest(request, organizationId, updateHotelAccommodationCategorySchema, async (principal, body) => ({
    item: await new HotelManagementService().updateAccommodationCategory(principal, { organizationId }, categoryId, body),
  }));
}

export async function DELETE(request: NextRequest, { params }: Context) {
  const { id: organizationId, categoryId } = await params;
  return accommodationManagementRequest(request, organizationId, archiveHotelAccommodationCategorySchema, async (principal, body) => ({
    item: await new HotelManagementService().archiveAccommodationCategory(principal, { organizationId }, categoryId, body.expectedVersion),
  }));
}
