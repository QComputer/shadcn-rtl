import type { NextRequest } from "next/server";
import { DraftAccommodationService } from "@/lib/hotel/management/draft-accommodation.service";
import { reviewAccommodationDraftSchema } from "@/lib/hotel/management/unified-accommodation-contracts";
import { managementRequest } from "@/lib/hotel/management/route-support";

type Context = { params: Promise<{ id: string; propertyId: string; draftId: string }> };

export async function POST(request: NextRequest, { params }: Context) {
  const { id: organizationId, propertyId, draftId } = await params;
  return managementRequest(request, organizationId, reviewAccommodationDraftSchema, async (principal, body) => ({
    item: await new DraftAccommodationService().review(principal, { organizationId, propertyId }, draftId, body),
  }));
}
