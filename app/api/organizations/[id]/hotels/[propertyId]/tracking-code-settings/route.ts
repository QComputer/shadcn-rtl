import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, jsonError, requireAuthSession, requireSameOriginMutation } from "@/lib/api-guards";
import { managementPrincipal } from "@/lib/hotel/management/api-adapter";
import { authorizeHotelBookingActor } from "@/lib/hotel/services/booking-context";
import { trackingCodeLengthSchema } from "@/lib/hotel/tracking-display-code";
import { prisma } from "@/lib/db-runtime";
import { readBoundedJson } from "@/lib/security/bounded-json";

const headers = { "Cache-Control": "private, no-store" };
type Context = { params: Promise<{ id: string; propertyId: string }> };
async function authorize(request: NextRequest, id: string, propertyId: string, db: Prisma.TransactionClient | typeof prisma = prisma) {
  const actor = managementPrincipal(await requireAuthSession(request, { allowTeam: true }));
  await authorizeHotelBookingActor(db, actor, id, propertyId);
  if (!["ADMIN", "SUPER_ADMIN"].includes(actor.role)) throw new ApiError(403, "Organization administrator required");
  if (actor.role !== "SUPER_ADMIN" && !await db.organizationMember.findFirst({
    where: { organizationId: id, userId: actor.userId, isActive: true, role: "ADMIN" }, select: { id: true },
  })) throw new ApiError(403, "Organization administrator required");
}
export async function GET(request: NextRequest, { params }: Context) {
  try {
    const { id, propertyId } = await params;
    await authorize(request, id, propertyId);
    const property = await prisma.hotelProperty.findFirst({ where: { id: propertyId, organizationId: id, isActive: true, deletedAt: null }, select: { trackingCodeLength: true } });
    if (!property) throw new ApiError(404, "Property not found");
    return NextResponse.json(property, { headers });
  } catch (error) { return jsonError(error); }
}
export async function PATCH(request: NextRequest, { params }: Context) {
  try {
    requireSameOriginMutation(request);
    const { id, propertyId } = await params;
    const input = z.object({ trackingCodeLength: trackingCodeLengthSchema }).strict().parse(await readBoundedJson(request, { maxBytes: 1024 }));
    const property = await prisma.$transaction(async tx => {
      await authorize(request, id, propertyId, tx);
      // This private preference is independent of the public property revision.
      // Prisma's @updatedAt would invalidate the current publication approval.
      const rows = await tx.$queryRaw<Array<{ trackingCodeLength: number }>>(Prisma.sql`
        UPDATE "HotelProperty" SET "trackingCodeLength" = ${input.trackingCodeLength}
        WHERE "id" = ${propertyId} AND "organizationId" = ${id} AND "isActive" AND "deletedAt" IS NULL
        RETURNING "trackingCodeLength"
      `);
      if (!rows[0]) throw new ApiError(404, "Property not found");
      return rows[0];
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return NextResponse.json(property, { headers });
  } catch (error) { return jsonError(error); }
}
