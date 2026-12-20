import { z } from "zod";
import { NextResponse, type NextRequest } from "next/server";
import { ApiError, jsonError, requireAuthSession, requireSameOriginMutation } from "@/lib/api-guards";
import { managementPrincipal } from "@/lib/hotel/management/api-adapter";
import { HotelTestResetService } from "@/lib/hotel/services/hotel-test-reset.service";
import { readBoundedJson } from "@/lib/security/bounded-json";

const input = z.object({ confirmation: z.string().max(220), key: z.string().uuid(), review: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const headers = { "Cache-Control": "private, no-store" };
type Context = { params: Promise<{ id: string; propertyId: string }> };

export async function GET(request: NextRequest, { params }: Context) {
  try {
    const actor = managementPrincipal(await requireAuthSession(request, { allowTeam: true }));
    const { id, propertyId } = await params;
    return NextResponse.json(await new HotelTestResetService().preview(actor, id, propertyId), { headers });
  } catch (error) { return jsonError(error); }
}

export async function POST(request: NextRequest, { params }: Context) {
  try {
    requireSameOriginMutation(request);
    const actor = managementPrincipal(await requireAuthSession(request, { allowTeam: true }));
    const { id, propertyId } = await params;
    const body = input.safeParse(await readBoundedJson(request, { maxBytes: 1024 }));
    if (!body.success) throw new ApiError(400, "Invalid reset confirmation");
    if (body.data.confirmation !== `RESET ${propertyId}`) throw new ApiError(400, "Invalid reset confirmation");
    return NextResponse.json(await new HotelTestResetService().reset(actor, id, propertyId, body.data.key, body.data.review), { headers });
  } catch (error) { return jsonError(error); }
}
