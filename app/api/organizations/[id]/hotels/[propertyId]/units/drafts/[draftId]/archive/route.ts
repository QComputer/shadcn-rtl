import type { NextRequest } from "next/server";
import { DraftAccommodationService } from "@/lib/hotel/management/draft-accommodation.service";
import { archiveAccommodationDraftSchema } from "@/lib/hotel/management/unified-accommodation-contracts";
import { managementRequest } from "@/lib/hotel/management/route-support";

type Context = { params: Promise<{ id: string; propertyId: string; draftId: string }> };

export async function POST(request: NextRequest, { params }: Context) {
  const { id: organizationId, propertyId, draftId } = await params;
  return managementRequest(request, organizationId, archiveAccommodationDraftSchema, async (principal, body) => ({
    item: await new DraftAccommodationService().archive(principal, { organizationId, propertyId }, draftId, body.version),
  }));
}
