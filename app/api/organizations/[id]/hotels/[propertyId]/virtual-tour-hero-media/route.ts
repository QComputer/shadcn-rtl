import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { requireAuthSession, requireSameOriginMutation, jsonError, ApiError } from "@/lib/api-guards";
import { replaceVirtualTourHeroMediaSchema } from "@/lib/hotel/management/virtual-tour-hero-media-contract";
import { getVirtualTourHeroMedia, replaceVirtualTourHeroMedia, isVirtualTourHeroMediaConcurrencyError, virtualTourHeroMediaConflict } from "@/lib/hotel/management/virtual-tour-hero-media.service";

/**
 * Operational virtual-tour page hero media (Hotel Operations → virtual-tour hero images and tours).
 *
 * Independent of Website Studio: this endpoint never creates a revision, never needs editorial
 * approval and never needs a publication step.
 */
const headers = { "Cache-Control": "private, no-store" };
type Context = { params: Promise<{ id: string; propertyId: string }> };

async function handle(request: Request, context: Context, write: boolean) {
  try {
    if (write) requireSameOriginMutation(request);
    const session = await requireAuthSession();
    const { id, propertyId } = await context.params;
    const scope = { organizationId: id, propertyId };
    const principal = { userId: session.user.id, role: session.user.role, organizationId: session.user.organizationId };
    if (!write) return NextResponse.json(await getVirtualTourHeroMedia(principal, scope), { headers });
    let body: unknown;
    try { body = await request.json(); } catch { throw new ApiError(400, "Invalid JSON"); }
    const parsed = replaceVirtualTourHeroMediaSchema.safeParse(body);
    if (!parsed.success) throw new ApiError(422, "Invalid media payload");
    return NextResponse.json(await replaceVirtualTourHeroMedia(principal, scope, parsed.data), { headers });
  } catch (error) {
    if (isVirtualTourHeroMediaConcurrencyError(error) || (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) {
      return NextResponse.json({ error: virtualTourHeroMediaConflict().message }, { status: 409, headers });
    }
    const response = jsonError(error); response.headers.set("Cache-Control", headers["Cache-Control"]); return response;
  }
}

export function GET(request: Request, context: Context) { return handle(request, context, false); }
export function PUT(request: Request, context: Context) { return handle(request, context, true); }
