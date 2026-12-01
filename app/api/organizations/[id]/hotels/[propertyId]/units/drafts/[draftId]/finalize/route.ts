import type { NextRequest } from "next/server";
import { DraftAccommodationService } from "@/lib/hotel/management/draft-accommodation.service";
import { finalizeAccommodationDraftSchema } from "@/lib/hotel/management/unified-accommodation-contracts";
import { accommodationManagementRequest } from "@/lib/hotel/management/accommodation-management-route-support";

type Context = { params: Promise<{ id: string; propertyId: string; draftId: string }> };

export async function POST(request: NextRequest, { params }: Context) {
  const { id: organizationId, propertyId, draftId } = await params;
  return accommodationManagementRequest(request, organizationId, finalizeAccommodationDraftSchema, async (principal, body) => {
    const result = await new DraftAccommodationService().promote(principal, { organizationId, propertyId }, {
      draftId,
      expectedVersion: body.expectedVersion,
      roomTypeId: body.roomTypeId,
      physicalRoomCode: body.physicalRoomCode,
      confirmPhysicalRoomCode: body.confirmPhysicalRoomCode,
      confirmFields: body.confirmFields,
    });
    return { draft: result.draft, unit: result.room };
  });
}
