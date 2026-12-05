import { managementPrincipal } from "@/lib/hotel/management/api-adapter";
import { NextRequest, NextResponse } from "next/server";
import { jsonError, requireAuthSession, requireSameOriginMutation } from "@/lib/api-guards";
import { readBoundedJson } from "@/lib/security/bounded-json";
import { receptionWaitlist } from "@/lib/hotel/services/reception-waitlist.server";
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string; propertyId: string }> }) {
  try {
    requireSameOriginMutation(request);
    const session = await requireAuthSession(request, { allowTeam: true });
    const { id, propertyId } = await params;
    return NextResponse.json(await receptionWaitlist(managementPrincipal(session), id, propertyId, await readBoundedJson(request, { maxBytes: 8192 })), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const response = jsonError(error);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
}
