import { NextRequest, NextResponse } from "next/server";
import { ApiError, requireAuthSession, jsonError } from "@/lib/api-guards";
import { managementPrincipal } from "@/lib/hotel/management/api-adapter";
import { hotelReceptionDailyQueues, HotelReceptionDailyQueueService } from "@/lib/hotel/management/hotel-reception-daily-queue.service";

function parseLimit(value: string | null): number {
  if (value === null) return 25;
  if (!/^(?:[1-9]|[1-4]\d|50)$/.test(value)) throw new ApiError(400, "Invalid queue limit");
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 50) throw new ApiError(400, "Invalid queue limit");
  return parsed;
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string; propertyId: string }> }) {
  try {
    const session = await requireAuthSession();
    const { id: organizationId, propertyId } = await params;
    if (!organizationId || !propertyId) throw new ApiError(400, "Organization and property are required");
    const query = request.nextUrl.searchParams;
    const queue = query.get("queue");
    if (!queue || !hotelReceptionDailyQueues.includes(queue as (typeof hotelReceptionDailyQueues)[number])) throw new ApiError(400, "Invalid reception queue");
    const cursor = query.get("cursor");
    if (cursor && cursor.length > 2048) throw new ApiError(400, "Invalid queue cursor");
    const result = await new HotelReceptionDailyQueueService().get({
      actor: managementPrincipal(session),
      organizationId,
      propertyId,
      queue: queue as (typeof hotelReceptionDailyQueues)[number],
      cursor,
      limit: parseLimit(query.get("limit")),
    });
    return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const response = jsonError(error);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
}
