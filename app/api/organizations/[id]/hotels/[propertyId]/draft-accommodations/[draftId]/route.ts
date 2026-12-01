import type { NextRequest } from "next/server";
import { updateDraftAccommodationSchema } from "@/lib/hotel/management/draft-accommodation-contracts";
import { DraftAccommodationService } from "@/lib/hotel/management/draft-accommodation.service";
import { accommodationManagementRequest } from "@/lib/hotel/management/accommodation-management-route-support";

type Context = { params: Promise<{ id: string; propertyId: string; draftId: string }> };

export async function PATCH(request: NextRequest, { params }: Context) {
  const { id: organizationId, propertyId, draftId } = await params;
  return accommodationManagementRequest(request, organizationId, updateDraftAccommodationSchema, async (principal, body) => ({
    draft: await new DraftAccommodationService().update(principal, { organizationId, propertyId }, draftId, body),
  }));
}
