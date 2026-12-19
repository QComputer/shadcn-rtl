import { z } from "zod";
import { ApiError, jsonError, requireSameOriginMutation } from "@/lib/api-guards";
import { readBoundedJson } from "@/lib/security/bounded-json";
import { resolveHotelTenantForHost } from "@/lib/hotel/services/hotel-publication.service";
import { checkHotelGuestRequestRateLimit } from "@/lib/hotel/guest-request-rate-limit.server";
import { quoteMultiRoomRequest, submitMultiRoomRequest, readMultiRoomProjection } from "@/lib/hotel/multi-room-request.server";

export async function POST(request: Request) {
  try {
    requireSameOriginMutation(request);
    const host = request.headers.get("host");
    const tenant = await resolveHotelTenantForHost(host);
    if (!tenant) throw new ApiError(404, "Hotel not found");
    const body = z.object({ action: z.enum(["quote", "submit", "track"]), data: z.unknown() }).strict().parse(await readBoundedJson(request, { maxBytes: 64 * 1024 }));
    const limit = await checkHotelGuestRequestRateLimit({ organizationId: tenant.organizationId, endpoint: body.action === "track" ? "status" : "create" });
    if (limit.storeUnavailable) throw new ApiError(503, "Booking requests temporarily unavailable");
    if (!limit.allowed) throw new ApiError(429, "Please try again later");
    const result = body.action === "quote" ? await quoteMultiRoomRequest(body.data, host)
      : body.action === "track" ? await readMultiRoomProjection(body.data, host)
      : await submitMultiRoomRequest(body.data, host, request.headers.get("idempotency-key")?.trim() || "");
    return Response.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return jsonError(error); }
}
