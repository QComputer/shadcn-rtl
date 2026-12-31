import { managementPrincipal } from "@/lib/hotel/management/api-adapter";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, jsonError, requireAuthSession, requireSameOriginMutation } from "@/lib/api-guards";
import { prisma } from "@/lib/db-runtime";
import { authorizeHotelBookingActor } from "@/lib/hotel/services/booking-context";
import { createHotelGuestRequestPaymentService, hasPermission } from "@/lib/hotel/guest-request-payments/service";
import { createPrismaHotelGuestRequestPaymentRepository } from "@/lib/hotel/guest-request-payments/prisma-repository";
import { readBoundedJson } from "@/lib/security/bounded-json";

const command = z.discriminatedUnion("action", [
  z.object({ action: z.literal("SUBMIT_BANK_TRANSFER"), amountRial: z.string().regex(/^[1-9][0-9]{0,14}$/), bankReference: z.string().trim().max(160).nullable().optional(), receiptPending: z.boolean().optional() }).strict(),
  z.object({ action: z.literal("VERIFY_BANK_TRANSFER"), idempotencyKey: z.string().min(1).max(200) }).strict(),
  z.object({ action: z.literal("REJECT_BANK_TRANSFER"), idempotencyKey: z.string().min(1).max(200), reason: z.string().trim().min(1).max(500) }).strict(),
]);
type Params = { params: Promise<{ id: string; propertyId: string; requestId: string }> };

async function authorize(request: NextRequest, params: Params) {
  const { id, propertyId, requestId } = await params.params;
  const session = await requireAuthSession(request, { allowTeam: true });
  const actor = managementPrincipal(session);
  if (!["ADMIN", "MANAGER", "STAFF", "CUSTOMER"].includes(actor.role)) throw new ApiError(403, "Hotel access required");
  if (actor.role === "CUSTOMER" && !actor.customerContextVerified) throw new ApiError(403, "Customer context required");
  await authorizeHotelBookingActor(prisma, actor, id, propertyId);
  return { organizationId: id, propertyId, requestId, userId: actor.userId, role: actor.role };
}

function isManagement(role: string) {
  return role === "ADMIN" || role === "MANAGER";
}

async function findRequest(scope: { organizationId: string; propertyId: string; requestId: string }) {
  return prisma.hotelGuestBookingRequest.findFirst({ where: { id: scope.requestId, organizationId: scope.organizationId, propertyId: scope.propertyId }, select: { id: true } });
}

function mapReport(row: { id: string; organizationId: string; requestId: string; propertyId: string; method: string; status: string; amountRial: bigint; idempotencyKey: string; bankReference: string | null; receiptKey: string | null; rejectionReason: string | null; verifiedAt: Date | null; createdAt: Date }) {
  return {
    id: row.id,
    idempotencyKey: row.idempotencyKey,
    requestId: row.requestId,
    method: row.method,
    status: row.status,
    amountRial: row.amountRial.toString(),
    ...(row.bankReference ? { bankReference: row.bankReference } : {}),
    ...(row.receiptKey ? { receiptAttached: true } : {}),
    ...(row.status === "REJECTED" && row.rejectionReason ? { rejectionReason: row.rejectionReason } : {}),
    ...(row.verifiedAt ? { verifiedAt: row.verifiedAt.toISOString() } : {}),
  };
}

export async function GET(request: NextRequest, params: Params) {
  try {
    const scope = await authorize(request, params);
    if (!await findRequest(scope)) throw new ApiError(404, "Request not found");
    const rows = await prisma.hotelGuestRequestPayment.findMany({
      where: { organizationId: scope.organizationId, requestId: scope.requestId },
      orderBy: { createdAt: "asc" },
    });
    return NextResponse.json({ reports: rows.map(mapReport) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return jsonError(error); }
}

export async function POST(request: NextRequest, params: Params) {
  try {
    requireSameOriginMutation(request);
    const scope = await authorize(request, params);
    if (!await findRequest(scope)) throw new ApiError(404, "Request not found");
    const body = command.parse(await readBoundedJson(request, { maxBytes: 8 * 1024 }));
    const key = request.headers.get("idempotency-key") ?? "";
    if (body.action === "SUBMIT_BANK_TRANSFER" && scope.role !== "CUSTOMER") throw new ApiError(403, "Guest access required");
    if (body.action !== "SUBMIT_BANK_TRANSFER" && !isManagement(scope.role)) throw new ApiError(403, "Management access required");
    const service = createHotelGuestRequestPaymentService({ repository: createPrismaHotelGuestRequestPaymentRepository(prisma), now: () => new Date() });
    type Permission = "hotel:offline-payment:submit-transfer" | "hotel:offline-payment:verify-transfer" | "hotel:offline-payment:reject-transfer";
    const permission: Permission = body.action === "SUBMIT_BANK_TRANSFER" ? "hotel:offline-payment:submit-transfer"
      : body.action === "VERIFY_BANK_TRANSFER" ? "hotel:offline-payment:verify-transfer"
        : "hotel:offline-payment:reject-transfer";
    const actor = { organizationId: scope.organizationId, userId: scope.userId, permissions: [permission] };
    if (!hasPermission(actor, permission)) throw new ApiError(403, "Access denied");
    const idempotencyKey = body.action === "SUBMIT_BANK_TRANSFER" ? key : (key || body.idempotencyKey);
    let result;
    if (body.action === "SUBMIT_BANK_TRANSFER") {
      result = await service.submitBankTransfer({ actor, requestId: scope.requestId, idempotencyKey: key, amountRial: BigInt(body.amountRial), bankReference: body.bankReference ?? null, receiptPending: body.receiptPending });
    } else if (body.action === "VERIFY_BANK_TRANSFER") {
      result = await service.verifyBankTransfer({ actor, requestId: scope.requestId, idempotencyKey });
    } else {
      result = await service.rejectBankTransfer({ actor, requestId: scope.requestId, idempotencyKey, reason: body.reason });
    }
    if (result.outcome !== "APPLIED" && result.outcome !== "REPLAY") throw new ApiError(result.outcome === "NOT_FOUND" ? 404 : result.outcome === "UNAUTHORIZED" ? 403 : 409, result.outcome);
    return NextResponse.json({ outcome: result.outcome, entry: result.entry ? { ...result.entry, amountRial: result.entry.amountRial.toString() } : undefined }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return jsonError(error); }
}
