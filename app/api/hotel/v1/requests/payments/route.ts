import { ApiError, jsonError, requireSameOriginMutation } from "@/lib/api-guards";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/db-runtime";
import { checkHotelGuestRequestRateLimit } from "@/lib/hotel/guest-request-rate-limit.server";
import { readBoundedJson } from "@/lib/security/bounded-json";
import { createHotelGuestRequestPaymentService, hasPermission } from "@/lib/hotel/guest-request-payments/service";
import { createPrismaHotelGuestRequestPaymentRepository } from "@/lib/hotel/guest-request-payments/prisma-repository";
import { normalizeTrackingDisplayCode } from "@/lib/hotel/tracking-display-code";
import { assertTrackingDisplayCode } from "@/lib/hotel/tracking-display-code";

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

const submitSchema = z.object({
  reference: z.string().min(40).max(64).regex(/^[A-Za-z0-9_-]+$/),
  trackingCode: z.string().trim().refine(value => normalizeTrackingDisplayCode(value) !== null, "Invalid tracking code"),
  amountRial: z.string().regex(/^[1-9][0-9]{0,14}$/),
  bankReference: z.string().trim().max(160).nullable().optional(),
  receiptPending: z.boolean().optional(),
  idempotencyKey: z.string().min(8).max(200),
});

export async function POST(request: NextRequest, _params: unknown) {
  try {
    requireSameOriginMutation(request);
    const body = submitSchema.parse(await readBoundedJson(request, { maxBytes: 8 * 1024 }));

    const { resolveHotelTenantForHost } = await import("@/lib/hotel/services/hotel-publication.service");
    const tenant = await resolveHotelTenantForHost(request.headers.get("host"));
    if (!tenant) throw new ApiError(404, "Hotel is not available");

    const rate = await checkHotelGuestRequestRateLimit({ organizationId: tenant.organizationId, endpoint: "payment" });
    if (rate.storeUnavailable) throw new ApiError(503, "Guest request protection is temporarily unavailable");
    if (!rate.allowed) return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds), "Cache-Control": "no-store" } });

    const trackingReferenceHash = sha256(body.reference);
    const trackingCode = normalizeTrackingDisplayCode(body.trackingCode);

    const requestRow = await prisma.hotelGuestBookingRequest.findFirst({
      where: { organizationId: tenant.organizationId, trackingReferenceHash },
      select: { id: true, trackingCode: true, status: true, paymentMethod: true, propertyId: true },
    });

    if (!requestRow || !assertTrackingDisplayCode(requestRow.trackingCode, trackingCode)) {
      throw new ApiError(404, "Request not found");
    }

    if (requestRow.paymentMethod !== "BANK_TRANSFER") {
      throw new ApiError(400, "Bank transfer is not available for this request");
    }
    if (!["RECEIVED", "IN_REVIEW", "OPTION_OFFERED"].includes(requestRow.status)) {
      throw new ApiError(400, "Request is not open for payment");
    }

    const { auth } = await import("@/lib/auth");
    const session = await auth();
    const userId = session?.user?.id ?? "guest";

    const service = createHotelGuestRequestPaymentService({
      repository: createPrismaHotelGuestRequestPaymentRepository(prisma),
      now: () => new Date(),
    });

    const actor = {
      organizationId: tenant.organizationId,
      userId,
      permissions: ["hotel:offline-payment:submit-transfer"] as const,
    };

    if (!hasPermission(actor, "hotel:offline-payment:submit-transfer")) {
      throw new ApiError(403, "Access denied");
    }

    const result = await service.submitBankTransfer({
      actor,
      requestId: requestRow.id,
      idempotencyKey: body.idempotencyKey,
      amountRial: BigInt(body.amountRial),
      bankReference: body.bankReference ?? null,
      receiptPending: body.receiptPending === true,
    });

    if (result.outcome !== "APPLIED" && result.outcome !== "REPLAY") {
      throw new ApiError(result.outcome === "NOT_FOUND" ? 404 : result.outcome === "UNAUTHORIZED" ? 403 : 409, result.outcome);
    }

    return NextResponse.json({
      outcome: result.outcome,
      entry: result.entry ? {
        id: result.entry.id,
        status: result.entry.status,
        amountRial: result.entry.amountRial.toString(),
        ...(result.entry.bankReference ? { bankReference: result.entry.bankReference } : {}),
        ...(result.entry.receiptAttached ? { receiptAttached: true } : {}),
      } : undefined,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return jsonError(error);
  }
}
