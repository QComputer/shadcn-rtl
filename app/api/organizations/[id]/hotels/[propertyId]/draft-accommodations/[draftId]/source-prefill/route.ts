import type { NextRequest } from "next/server";
import { prefillDraftAccommodationSourceSchema } from "@/lib/hotel/management/draft-accommodation-contracts";
import { DraftAccommodationService } from "@/lib/hotel/management/draft-accommodation.service";
import { accommodationManagementRequest } from "@/lib/hotel/management/accommodation-management-route-support";

type Context = { params: Promise<{ id: string; propertyId: string; draftId: string }> };

export async function POST(request: NextRequest, { params }: Context) {
  const { id: organizationId, propertyId, draftId } = await params;
  return accommodationManagementRequest(request, organizationId, prefillDraftAccommodationSourceSchema, async (principal, body) => ({
    draft: await new DraftAccommodationService().prefillFromSource(principal, { organizationId, propertyId }, draftId, body),
  }));
}
