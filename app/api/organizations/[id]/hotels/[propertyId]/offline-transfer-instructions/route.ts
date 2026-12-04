import type { NextRequest } from "next/server";
import { z } from "zod";
import { ApiError, jsonError, requireAuthSession, requireSameOriginMutation } from "@/lib/api-guards";
import { prisma } from "@/lib/db-runtime";
import { readHotelTransferInstructions, saveHotelTransferInstructions } from "@/lib/hotel/offline-payments/transfer-instructions.server";
import { authorizeHotelBookingActor } from "@/lib/hotel/services/booking-context";
import { readBoundedJson } from "@/lib/security/bounded-json";

type Params = { params: Promise<{ id: string; propertyId: string }> };
const input = z.object({ transferInstructions: z.string().trim().max(1500).nullable() }).strict();
const privateHeaders = { "Cache-Control": "private, no-store" };

async function authorize(request: NextRequest, { params }: Params) {
  const { id: organizationId, propertyId } = await params;
  const { user } = await requireAuthSession(request);
  if (user.role !== "ADMIN" && user.role !== "MANAGER") throw new ApiError(403, "Hotel management access required");
  const property = await authorizeHotelBookingActor(prisma, { userId: user.id, role: user.role, organizationId: user.organizationId }, organizationId, propertyId);
  return { organizationId, propertyId, organizationSlug: property.organizationSlug, userId: user.id, role: user.role };
}

export async function GET(request: NextRequest, params: Params) {
  try {
    const scope = await authorize(request, params);
    return Response.json({ transferInstructions: await readHotelTransferInstructions(prisma, scope) }, { headers: privateHeaders });
  } catch (error) { return jsonError(error); }
}

export async function PATCH(request: NextRequest, params: Params) {
  try {
    requireSameOriginMutation(request);
    const scope = await authorize(request, params);
    const parsed = input.safeParse(await readBoundedJson(request, { maxBytes: 16 * 1024 }));
    if (!parsed.success) throw new ApiError(400, "Invalid Hotel transfer instructions");
    const transferInstructions = parsed.data.transferInstructions || null;
    await saveHotelTransferInstructions(prisma, scope, transferInstructions);
    return Response.json({ transferInstructions }, { headers: privateHeaders });
  } catch (error) { return jsonError(error); }
}
