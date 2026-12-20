import { managementPrincipal } from "@/lib/hotel/management/api-adapter";
import { NextRequest, NextResponse } from "next/server";
import { ApiError, jsonError, requireAuthSession, requireSameOriginMutation } from "@/lib/api-guards";
import { HotelOperationalReservationService } from "@/lib/hotel/services/hotel-operational-reservation.service";
import { readBoundedJson } from "@/lib/security/bounded-json";

async function actor(request: NextRequest) {
  const session = await requireAuthSession(request, { allowTeam: true });
  return managementPrincipal(session);
}
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string; propertyId: string }> }) {
  try {
    const { id, propertyId } = await params;
    const receptionCenter = new URL(request.url).searchParams.get("view") === "center";
    const principal = await actor(request);
    if (principal.role === "STAFF" && !receptionCenter) throw new ApiError(403, "Reception view required");
    return NextResponse.json(await new HotelOperationalReservationService().get(principal, id, propertyId, receptionCenter), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return jsonError(error); }
}
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string; propertyId: string }> }) {
  try {
    requireSameOriginMutation(request);
    const { id, propertyId } = await params;
    return NextResponse.json(await new HotelOperationalReservationService().execute(await actor(request), id, propertyId, await readBoundedJson(request, { maxBytes: 64 * 1024 }), request.headers.get("idempotency-key") ?? ""), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return jsonError(error); }
}
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string; propertyId: string }> }) {
  try {
    requireSameOriginMutation(request);
    const { id, propertyId } = await params;
    const principal = await actor(request);
    const input = await readBoundedJson(request, { maxBytes: 64 * 1024 });
    const service = new HotelOperationalReservationService();
    const result = input && typeof input === "object" && "approveAvailability" in input
      ? await service.configureWithAvailabilityApproval(principal, id, propertyId, request.headers.get("host"), input)
      : await service.configure(principal, id, propertyId, input);
    return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return jsonError(error); }
}
