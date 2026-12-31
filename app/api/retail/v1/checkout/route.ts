import { NextRequest, NextResponse } from "next/server";
import { ApiError, jsonError, requireSameOriginMutation } from "@/lib/api-guards";
import { createRetailCheckout, findRetailCheckoutRecovery } from "@/lib/retail/checkout.server";
import { retailCheckoutInput } from "@/lib/retail/checkout.contract";
import { prisma } from "@/lib/db";
import { requireCheckoutOwner } from "@/lib/retail/checkout-owner.server";
import { readBoundedJson } from "@/lib/security/bounded-json";

export async function GET(request: NextRequest) {
  try {
    const organization = request.nextUrl.searchParams.get("organization")?.trim() ?? "";
    const idempotencyKey = request.nextUrl.searchParams.get("idempotencyKey")?.trim() ?? "";
    if (!organization || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idempotencyKey)) throw new ApiError(400, "Checkout recovery details are invalid.");
    const { owner } = await requireCheckoutOwner(request, organization);
    const order = await findRetailCheckoutRecovery(owner, organization, idempotencyKey);
    if (!order) throw new ApiError(404, "Checkout order not found.");
    return NextResponse.json({ orderNumber: order.orderNumber, total: order.total.toString(), paymentStatus: order.paymentStatus,
      orderStatus: order.status, paymentMethod: order.paymentMethod, trackingCode: order.trackingCode ?? null,
      paymentDeadlineAt: order.retailPaymentDeadlineAt?.toISOString() ?? null,
      ...(order.paymentMethod === "INOTI_USSD" ? { trackingToken: order.publicTrackingToken } : {}) },
      { headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } });
  } catch (error) { return jsonError(error, "Could not recover checkout."); }
}

export async function POST(request: NextRequest) {
  try {
    requireSameOriginMutation(request);
    const parsed = retailCheckoutInput.safeParse(await readBoundedJson(request, { maxBytes: 8 * 1024 }));
    if (!parsed.success) throw new ApiError(400, "Checkout details are invalid.");
    const { owner } = await requireCheckoutOwner(request, parsed.data.organization, true);
    const order = await createRetailCheckout(owner, parsed.data);
    const payment = order.paymentMethod === "BANK_TRANSFER"
      ? await prisma.payment.findUnique({ where: { orderId: order.id }, select: { metadata: true } }) : null;
    const rawMetadata = payment?.metadata;
    const rawRetail = rawMetadata && typeof rawMetadata === "object" && !Array.isArray(rawMetadata) ? rawMetadata.retailR4 : null;
    const bankSnapshot = rawRetail && typeof rawRetail === "object" && !Array.isArray(rawRetail) ? rawRetail : null;
    return NextResponse.json({
      orderNumber: order.orderNumber, total: order.total.toString(),
      paymentStatus: order.paymentStatus, orderStatus: order.status, paymentMethod: order.paymentMethod,
      trackingCode: order.trackingCode ?? null,
      paymentDeadlineAt: order.retailPaymentDeadlineAt?.toISOString() ?? null,
      ...(order.paymentMethod === "BANK_TRANSFER" ? {
        bankCardNumber: typeof bankSnapshot?.bankCardNumber === "string" ? bankSnapshot.bankCardNumber : null,
        bankAccountOwner: typeof bankSnapshot?.bankAccountOwner === "string" ? bankSnapshot.bankAccountOwner : null,
      } : {}),
      ...(order.paymentMethod === "INOTI_USSD" ? { trackingToken: order.publicTrackingToken } : {}),
    }, { status: 201, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } });
  } catch (error) { return jsonError(error, "Retail checkout could not be completed."); }
}
