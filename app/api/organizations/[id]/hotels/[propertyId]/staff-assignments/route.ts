import { Prisma } from "@prisma/client";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { ApiError, requireAuthSession, requireSameOriginMutation } from "@/lib/api-guards";
import { prisma } from "@/lib/db-runtime";
import { managementError, managementPrincipal } from "@/lib/hotel/management/api-adapter";
import { authorizeHotelBookingActor } from "@/lib/hotel/services/booking-context";
import { readBoundedJson } from "@/lib/security/bounded-json";

type Params = { params: Promise<{ id: string; propertyId: string }> };
const change = z.object({ memberId: z.string().min(1).max(128), assigned: z.boolean() }).strict();
const privateHeaders = { "Cache-Control": "private, no-store" };

async function authorize({ params }: Params) {
  const { id: organizationId, propertyId } = await params;
  const actor = managementPrincipal(await requireAuthSession());
  if (!["ADMIN", "MANAGER", "SUPER_ADMIN"].includes(actor.role)) throw new ApiError(403, "Hotel management access required");
  await authorizeHotelBookingActor(prisma, actor, organizationId, propertyId);
  return { organizationId, propertyId, actor };
}

export async function GET(_request: NextRequest, params: Params) {
  try {
    const { organizationId, propertyId } = await authorize(params);
    const members = await prisma.organizationMember.findMany({
      where: {
        organizationId,
        OR: [
          { role: "STAFF", isActive: true, user: { isActive: true, deletedAt: null, isTeamMember: true } },
          { hotelPropertyAssignments: { some: { organizationId, propertyId } } },
        ],
      },
      orderBy: { id: "asc" },
      select: {
        id: true,
        user: { select: { name: true, firstName: true, lastName: true } },
        hotelPropertyAssignments: { where: { organizationId, propertyId }, select: { memberId: true } },
      },
    });
    return Response.json({ members: members.map(({ id, user, hotelPropertyAssignments }) => ({
      id, label: user.name || [user.firstName, user.lastName].filter(Boolean).join(" ") || id,
      assigned: hotelPropertyAssignments.length > 0,
    })) }, { headers: privateHeaders });
  } catch (error) {
    return managementError(error);
  }
}

export async function PATCH(request: NextRequest, params: Params) {
  try {
    requireSameOriginMutation(request);
    const { organizationId, propertyId, actor } = await authorize(params);
    const input = change.parse(await readBoundedJson(request, { maxBytes: 2048 }));
    const key = { organizationId, propertyId, memberId: input.memberId };
    await prisma.$transaction(async (tx) => {
      await authorizeHotelBookingActor(tx, actor, organizationId, propertyId);
      const member = await tx.organizationMember.findFirst({
        where: {
          id: input.memberId, organizationId,
          ...(input.assigned ? { isActive: true, role: "STAFF", user: { isActive: true, deletedAt: null, isTeamMember: true } } : {}),
        },
        select: { id: true },
      });
      if (!member) throw new ApiError(404, "Eligible staff membership not found");
      const result = input.assigned
        ? await tx.hotelStaffPropertyAssignment.createMany({ data: [key], skipDuplicates: true })
        : await tx.hotelStaffPropertyAssignment.deleteMany({ where: key });
      if (result.count) {
        await tx.auditLog.create({ data: {
          action: input.assigned ? "CREATE" : "DELETE",
          entityType: "HotelStaffPropertyAssignment",
          entityId: input.memberId,
          userId: actor.userId,
          organizationId,
          description: input.assigned ? "Assigned hotel property access" : "Revoked hotel property access",
          ...(input.assigned ? { newValue: { propertyId } } : { previousValue: { propertyId } }),
        } });
      }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return Response.json({ assigned: input.assigned }, { headers: privateHeaders });
  } catch (error) {
    if (error instanceof z.ZodError) return managementError(new ApiError(422, "Invalid property assignment"));
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return managementError(new ApiError(409, "Assignment changed concurrently. Refresh and retry."));
    }
    return managementError(error);
  }
}
