import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { requireAuthSession, requireSameOriginMutation, jsonError, ApiError } from "@/lib/api-guards";
import { replaceRoomTypeMediaSchema } from "@/lib/hotel/management/room-type-media-contract";
import { getRoomTypeMedia, replaceRoomTypeMedia, isRoomTypeMediaConcurrencyError, roomTypeMediaConflict } from "@/lib/hotel/management/room-type-media.service";
const headers = { "Cache-Control": "private, no-store" };
type Context = { params: Promise<{ id: string; propertyId: string; roomTypeId: string }> };
async function handle(request: Request, context: Context, write: boolean) {
  try {
    if (write) requireSameOriginMutation(request);
    const session = await requireAuthSession();
    const { id, propertyId, roomTypeId } = await context.params;
    const scope = { organizationId: id, propertyId, roomTypeId };
    const principal = { userId: session.user.id, role: session.user.role, organizationId: session.user.organizationId };
    if (!write) return NextResponse.json(await getRoomTypeMedia(principal, scope), { headers });
    let body: unknown;
    try { body = await request.json(); } catch { throw new ApiError(400, "Invalid JSON"); }
    const parsed = replaceRoomTypeMediaSchema.safeParse(body);
    if (!parsed.success) throw new ApiError(422, "Invalid media payload");
    return NextResponse.json(await replaceRoomTypeMedia(principal, scope, parsed.data), { headers });
  } catch (error) {
    // A concurrent replacement (stale version, Prisma P2034, PostgreSQL 40001/40P01, or a
    // unique-slot collision) is a controlled conflict: 409 with reload guidance, never a 500.
    if (isRoomTypeMediaConcurrencyError(error) || (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) {
      return NextResponse.json({ error: roomTypeMediaConflict().message }, { status: 409, headers });
    }
    const response = jsonError(error); response.headers.set("Cache-Control", headers["Cache-Control"]); return response;
  }
}
export function GET(request: Request, context: Context) { return handle(request, context, false); }
export function PUT(request: Request, context: Context) { return handle(request, context, true); }
