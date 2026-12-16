import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { requireAuthSession, requireSameOriginMutation, jsonError, ApiError } from "@/lib/api-guards";
import { replaceGallerySchema } from "@/lib/hotel/management/hotel-gallery-contract";
import { getHotelGallery, replaceHotelGallery, isHotelGalleryConcurrencyError, hotelGalleryConflict } from "@/lib/hotel/management/hotel-gallery.service";

const headers = { "Cache-Control": "private, no-store" };
type Context = { params: Promise<{ id: string; propertyId: string }> };

async function handle(request: Request, context: Context, write: boolean) {
  try {
    if (write) requireSameOriginMutation(request);
    const session = await requireAuthSession();
    const { id, propertyId } = await context.params;
    const scope = { organizationId: id, propertyId };
    const principal = { userId: session.user.id, role: session.user.role, organizationId: session.user.organizationId };
    if (!write) return NextResponse.json(await getHotelGallery(principal, scope), { headers });
    let body: unknown;
    try { body = await request.json(); } catch { throw new ApiError(400, "Invalid JSON"); }
    const parsed = replaceGallerySchema.safeParse(body);
    if (!parsed.success) throw new ApiError(422, "Invalid gallery payload");
    return NextResponse.json(await replaceHotelGallery(principal, scope, parsed.data), { headers });
  } catch (error) {
    if (isHotelGalleryConcurrencyError(error) || (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) {
      return NextResponse.json({ error: hotelGalleryConflict().message }, { status: 409, headers });
    }
    const response = jsonError(error); response.headers.set("Cache-Control", headers["Cache-Control"]); return response;
  }
}

export function GET(request: Request, context: Context) { return handle(request, context, false); }
export function PUT(request: Request, context: Context) { return handle(request, context, true); }
