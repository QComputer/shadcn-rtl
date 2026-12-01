import type { NextRequest } from "next/server";
import { DraftAccommodationService } from "@/lib/hotel/management/draft-accommodation.service";
import { accommodationManagementAction } from "@/lib/hotel/management/accommodation-management-route-support";

type Context = { params: Promise<{ id: string; propertyId: string }> };

export async function GET(request: NextRequest, { params }: Context) {
  const { id: organizationId, propertyId } = await params;
  const response = await accommodationManagementAction(request, organizationId, async (principal) => ({
    review: await new DraftAccommodationService().sourceReview(principal, { organizationId, propertyId }),
  }));
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
