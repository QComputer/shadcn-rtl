import { ApiError, jsonError, requireSameOriginMutation } from "@/lib/api-guards";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/db-runtime";
import { checkHotelGuestRequestRateLimit } from "@/lib/hotel/guest-request-rate-limit.server";
import { normalizeTrackingDisplayCode } from "@/lib/hotel/tracking-display-code";
import { assertTrackingDisplayCode } from "@/lib/hotel/tracking-display-code";
import { storeHotelPaymentReceipt, readHotelPaymentReceipt, removeHotelPaymentReceipt, hotelPaymentReceiptLockId, hasPrivateHotelPaymentReceipt } from "@/lib/hotel/offline-payments/receipt-storage.server";

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_MULTIPART_BYTES = MAX_FILE_BYTES + 64 * 1024;
const receiptTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

type Params = { params: Promise<{ paymentId: string }> };

const credentialSchema = z.object({
  reference: z.string().min(40).max(64).regex(/^[A-Za-z0-9_-]+$/),
  trackingCode: z.string().trim().refine(value => normalizeTrackingDisplayCode(value) !== null, "Invalid tracking code"),
});

async function readBoundedForm(request: NextRequest) {
  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("multipart/form-data;")) {
    throw new ApiError(415, "A multipart receipt image is required");
  }
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_MULTIPART_BYTES) throw new ApiError(413, "Receipt upload is too large");
  if (!request.body) throw new ApiError(400, "Receipt image is required");

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > MAX_MULTIPART_BYTES) {
      await reader.cancel();
      throw new ApiError(413, "Receipt upload is too large");
    }
    chunks.push(value);
  }
  const boundedRequest = new Request(request.url, {
    method: "POST",
    headers: request.headers,
    body: Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))),
  });
  try { return await boundedRequest.formData(); }
  catch { throw new ApiError(400, "Invalid receipt upload"); }
}

async function resolveGuestScope(request: NextRequest, body: { reference: string; trackingCode: string }) {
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

  return { organizationId: tenant.organizationId, requestId: requestRow.id, propertyId: requestRow.propertyId };
}

export async function POST(request: NextRequest, params: Params) {
  let attachedKey: string | null = null;
  let cleanupOrganizationId: string | null = null;
  try {
    requireSameOriginMutation(request);
    const { paymentId } = await params.params;
    const form = await readBoundedForm(request);

    const reference = form.get("reference");
    const trackingCode = form.get("trackingCode");
    if (typeof reference !== "string" || typeof trackingCode !== "string") throw new ApiError(400, "Reference and tracking code are required");

    const scope = await resolveGuestScope(request, { reference, trackingCode });
    if (scope instanceof NextResponse) return scope;
    cleanupOrganizationId = scope.organizationId;

    const file = form.get("receipt");
    if (!(file instanceof File)) throw new ApiError(400, "Receipt image is required");
    if (!file.size || file.size > MAX_FILE_BYTES) throw new ApiError(413, "Receipt image must be 5 MB or smaller");
    if (!receiptTypes.has(file.type)) throw new ApiError(415, "Unsupported receipt image type");

    const payment = await prisma.hotelGuestRequestPayment.findFirst({
      where: { id: paymentId, organizationId: scope.organizationId, requestId: scope.requestId, method: "BANK_TRANSFER" },
      select: { id: true, status: true, receiptKey: true },
    });
    if (!payment) throw new ApiError(404, "Payment not found");
    if (payment.status !== "SUBMITTED") throw new ApiError(409, "Receipt can only be attached to a submitted transfer");
    if (payment.receiptKey) throw new ApiError(409, "A receipt is already attached");

    const key = await storeHotelPaymentReceipt(scope.organizationId, Buffer.from(await file.arrayBuffer()), file.type);
    attachedKey = key;
    try {
      const updated = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(${hotelPaymentReceiptLockId(scope.organizationId, key)}) IS NULL AS acquired`;
        if (!await hasPrivateHotelPaymentReceipt(scope.organizationId, key)) throw new ApiError(409, "Receipt is no longer available");
        return tx.hotelGuestRequestPayment.updateMany({
          where: { id: paymentId, organizationId: scope.organizationId, requestId: scope.requestId, method: "BANK_TRANSFER", status: "SUBMITTED", receiptKey: null },
          data: { receiptKey: key },
        });
      });
      if (updated.count !== 1) {
        await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(${hotelPaymentReceiptLockId(scope.organizationId, key)}) IS NULL AS acquired`;
          const references = await tx.hotelGuestRequestPayment.count({ where: { organizationId: scope.organizationId, receiptKey: key } });
          if (references === 0) await removeHotelPaymentReceipt(scope.organizationId, key);
        }).catch(() => undefined);
        throw new ApiError(409, "Receipt could not be attached");
      }
      return NextResponse.json({ attached: true }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
    } catch (error) {
      try {
        await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(${hotelPaymentReceiptLockId(scope.organizationId, key)}) IS NULL AS acquired`;
          const current = await tx.hotelGuestRequestPayment.findFirst({ where: { id: paymentId, organizationId: scope.organizationId, requestId: scope.requestId }, select: { receiptKey: true } });
          if (current?.receiptKey === key) return;
          const referenceCount = await tx.hotelGuestRequestPayment.count({ where: { organizationId: scope.organizationId, receiptKey: key } });
          if (referenceCount === 0) await removeHotelPaymentReceipt(scope.organizationId, key);
        }).catch(() => undefined);
      } catch {
        // Preserve an ambiguous private file for later bounded reconciliation.
      }
      throw error;
    }
  } catch (error) {
    if (attachedKey && cleanupOrganizationId) {
      try { await removeHotelPaymentReceipt(cleanupOrganizationId, attachedKey); } catch { /* best effort */ }
    }
    return jsonError(error);
  }
}

export async function GET(request: NextRequest, params: Params) {
  try {
    const { paymentId } = await params.params;
    const searchParams = new URL(request.url).searchParams;
    const reference = searchParams.get("reference");
    const trackingCode = searchParams.get("trackingCode");
    if (!reference || !trackingCode) throw new ApiError(400, "Reference and tracking code are required");
    const body = credentialSchema.parse({ reference, trackingCode }) as { reference: string; trackingCode: string };
    const scope = await resolveGuestScope(request, body);
    if (scope instanceof NextResponse) return scope;

    const payment = await prisma.hotelGuestRequestPayment.findFirst({
      where: { id: paymentId, organizationId: scope.organizationId, requestId: scope.requestId, method: "BANK_TRANSFER" },
      select: { id: true, status: true, receiptKey: true },
    });
    if (!payment || !payment.receiptKey) throw new ApiError(404, "Receipt not found");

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
