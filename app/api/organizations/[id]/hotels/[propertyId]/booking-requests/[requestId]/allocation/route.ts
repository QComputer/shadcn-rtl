import { NextRequest, NextResponse } from "next/server";
import { jsonError, requireAuthSession, requireSameOriginMutation } from "@/lib/api-guards";
import { managementPrincipal } from "@/lib/hotel/management/api-adapter";
import { HotelOperationalReservationService } from "@/lib/hotel/services/hotel-operational-reservation.service";
import { readBoundedJson } from "@/lib/security/bounded-json";

type Context = { params: Promise<{ id: string; propertyId: string; requestId: string }> };
const service = new HotelOperationalReservationService();
const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: NextRequest, { params }: Context) {
  try {
    const { id, propertyId, requestId } = await params;
    const actor = managementPrincipal(await requireAuthSession(request, { allowTeam: true }));
    return NextResponse.json(await service.listGuestRequestAllocation(actor, id, propertyId, requestId), { headers });
  } catch (error) { return jsonError(error); }
}

export async function POST(request: NextRequest, { params }: Context) {
  try {
    requireSameOriginMutation(request);
    const { id, propertyId, requestId } = await params;
    const actor = managementPrincipal(await requireAuthSession(request, { allowTeam: true }));
    return NextResponse.json(await service.allocateGuestRequest(actor, id, propertyId, requestId, await readBoundedJson(request, { maxBytes: 64 * 1024 })), { headers });
  } catch (error) { return jsonError(error); }
}
