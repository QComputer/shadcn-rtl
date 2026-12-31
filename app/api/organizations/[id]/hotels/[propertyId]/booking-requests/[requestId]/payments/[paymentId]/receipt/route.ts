import { managementPrincipal } from "@/lib/hotel/management/api-adapter";
import { NextRequest, NextResponse } from "next/server";
import { ApiError, jsonError, requireAuthSession } from "@/lib/api-guards";
import { prisma } from "@/lib/db-runtime";
import { authorizeHotelBookingActor } from "@/lib/hotel/services/booking-context";
import { readHotelPaymentReceipt } from "@/lib/hotel/offline-payments/receipt-storage.server";

const receiptTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
type Params = { params: Promise<{ id: string; propertyId: string; requestId: string; paymentId: string }> };

async function authorizedScope(request: NextRequest, params: Params) {
  const { id, propertyId, requestId, paymentId } = await params.params;
  const session = await requireAuthSession(request, { allowTeam: true });
  const actor = managementPrincipal(session);
  if (!["ADMIN", "MANAGER", "STAFF", "CUSTOMER"].includes(actor.role)) throw new ApiError(403, "Hotel access required");
  if (actor.role === "CUSTOMER" && !actor.customerContextVerified) throw new ApiError(403, "Customer context required");
  await authorizeHotelBookingActor(prisma, actor, id, propertyId);
  return { organizationId: id, propertyId, requestId, paymentId, userId: actor.userId, role: actor.role };
}

async function findPayment(scope: Awaited<ReturnType<typeof authorizedScope>>) {
  return prisma.hotelGuestRequestPayment.findFirst({
    where: { id: scope.paymentId, organizationId: scope.organizationId, requestId: scope.requestId, method: "BANK_TRANSFER" },
    select: { id: true, status: true, receiptKey: true, request: { select: { propertyId: true } } },
  });
}

export async function GET(request: NextRequest, params: Params) {
  try {
    const scope = await authorizedScope(request, params);
    const payment = await findPayment(scope);
    if (!payment || payment.request.propertyId !== scope.propertyId || !payment.receiptKey) throw new ApiError(404, "Receipt not found");
    if (scope.role === "CUSTOMER") {
      throw new ApiError(403, "Management access required");
    }
    const receipt = await readHotelPaymentReceipt(scope.organizationId, payment.receiptKey);
    if (!receiptTypes.has(receipt.contentType)) throw new ApiError(404, "Receipt not found");
    return new NextResponse(new Uint8Array(receipt.buffer), { headers: {
      "Cache-Control": "private, no-store",
      "Content-Type": receipt.contentType,
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
    } });
  } catch (error) { return jsonError(error); }
}
