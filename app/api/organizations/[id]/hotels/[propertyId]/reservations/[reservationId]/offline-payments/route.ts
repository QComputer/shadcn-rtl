import { managementPrincipal } from "@/lib/hotel/management/api-adapter";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { ApiError, jsonError, requireAuthSession, requireSameOriginMutation } from "@/lib/api-guards";
import { prisma } from "@/lib/db-runtime";
import { authorizeHotelBookingActor } from "@/lib/hotel/services/booking-context";
import { createHotelOfflinePaymentService } from "@/lib/hotel/offline-payments/service";
import { createPrismaHotelOfflinePaymentRepository } from "@/lib/hotel/offline-payments/prisma-repository";
import { readHotelTransferInstructions } from "@/lib/hotel/offline-payments/transfer-instructions.server";
import { readBoundedJson } from "@/lib/security/bounded-json";

const command = z.discriminatedUnion("action", [
  z.object({ action: z.literal("RECORD_CASH"), amountRial: z.string().regex(/^[1-9][0-9]{0,14}$/) }).strict(),
  z.object({ action: z.literal("RECORD_POS"), amountRial: z.string().regex(/^[1-9][0-9]{0,14}$/), terminalReference: z.string().trim().max(160).optional() }).strict(),
  z.object({ action: z.literal("VERIFY_BANK_TRANSFER"), ledgerEntryId: z.string().min(1).max(200) }).strict(),
  z.object({ action: z.literal("REJECT_BANK_TRANSFER"), ledgerEntryId: z.string().min(1).max(200), reason: z.string().trim().min(1).max(500) }).strict(),
  z.object({ action: z.literal("REVERSE_CASH"), ledgerEntryId: z.string().min(1).max(200), reason: z.string().trim().min(1).max(500) }).strict(),
  z.object({ action: z.literal("REVERSE_POS"), ledgerEntryId: z.string().min(1).max(200), reason: z.string().trim().min(1).max(500) }).strict(),
  z.object({ action: z.literal("SUBMIT_BANK_TRANSFER"), amountRial: z.string().regex(/^[1-9][0-9]{0,14}$/), bankReference: z.string().trim().max(160).nullable().optional(), receiptPending: z.boolean().optional() }).strict(),
]);
type Params = { params: Promise<{ id: string; propertyId: string; reservationId: string }> };

async function authorize(request: NextRequest, params: Params) {
  if (process.env.HOTEL_OPERATIONAL_RESERVATIONS_ENABLED !== "1" || process.env.HOTEL_OFFLINE_PAYMENT_OPERATIONAL_ENABLED !== "1") {
    throw new ApiError(503, "Offline hotel payments are not enabled");
  }
  const { id, propertyId, reservationId } = await params.params;
  const session = await requireAuthSession(request, { allowTeam: true });
  const actor = managementPrincipal(session);
  if (!["ADMIN", "MANAGER", "STAFF", "CUSTOMER"].includes(actor.role)) throw new ApiError(403, "Hotel access required");
  if (actor.role === "CUSTOMER" && !actor.customerContextVerified) throw new ApiError(403, "Customer context required");
  await authorizeHotelBookingActor(prisma, actor, id, propertyId);
  return { organizationId: id, propertyId, reservationId, userId: actor.userId, role: actor.role };
}

function isManagement(role: string) {
  return role === "ADMIN" || role === "MANAGER";
}

async function readPosCapabilities() {
  const [capability] = await prisma.$queryRaw<Array<{ canRecordPos: boolean; reversalEnums: boolean }>>(Prisma.sql`
    SELECT
      count(*) FILTER (WHERE
        (t.typname = 'HotelOfflinePaymentMethod' AND e.enumlabel = 'POS')
        OR (t.typname = 'HotelOfflinePaymentCommandType' AND e.enumlabel = 'RECORD_POS')
        OR (t.typname = 'HotelOfflinePaymentAuditEventType' AND e.enumlabel = 'POS_RECORDED')
      ) = 3 AS "canRecordPos",
      count(*) FILTER (WHERE
        (t.typname = 'HotelOfflinePaymentCommandType' AND e.enumlabel = 'REVERSE_POS')
        OR (t.typname = 'HotelOfflinePaymentAuditEventType' AND e.enumlabel = 'POS_REVERSED')
      ) = 2 AS "reversalEnums"
    FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = current_schema()
      AND t.typname IN ('HotelOfflinePaymentMethod', 'HotelOfflinePaymentCommandType', 'HotelOfflinePaymentAuditEventType')
  `);
  const canRecordPos = capability?.canRecordPos === true;
  return { canRecordPos, canReversePos: canRecordPos && capability?.reversalEnums === true };
}

export async function GET(request: NextRequest, params: Params) {
  try {
    const scope = await authorize(request, params);
    const reservation = await prisma.hotelReservation.findFirst({ where: { id: scope.reservationId, organizationId: scope.organizationId, propertyId: scope.propertyId }, select: { totalAmount: true, paidAmount: true, guestCustomerId: true, status: true, currency: true } });
    if (!reservation) throw new ApiError(404, "Reservation not found");
    if (reservation.currency !== "IRR") throw new ApiError(409, "Legacy currency reservation is not available for rial payments");
    if (scope.role === "CUSTOMER" && (!reservation.guestCustomerId || !await prisma.customerIdentity.findFirst({ where: { organizationId: scope.organizationId, userId: scope.userId, guestCustomerId: reservation.guestCustomerId, status: "ACTIVE" }, select: { id: true } }))) throw new ApiError(404, "Reservation not found");
    const canReviewEvidence = isManagement(scope.role) || scope.role === "CUSTOMER";
    const canShowInstructions = scope.role === "CUSTOMER" && reservation.paidAmount < reservation.totalAmount &&
      ["PENDING_PAYMENT", "CONFIRMED", "CHECKED_IN", "CHECKED_OUT"].includes(reservation.status);
    const entries = await prisma.$queryRaw<Array<{ id: string; method: string; status: string; amountToman: bigint; createdAt: Date; verifiedAt: Date | null; hasReceipt: boolean; reference: string | null; rejectionReason: string | null }>>(Prisma.sql`
      SELECT p."id", p."method"::text, p."status"::text, p."amountToman", p."createdAt", p."verifiedAt",
        (p."receiptKey" IS NOT NULL) AS "hasReceipt",
        CASE WHEN ${canReviewEvidence} THEN p."bankReference" END AS reference,
        CASE WHEN ${canReviewEvidence} AND p."status"::text = 'REJECTED' THEN (
          SELECT a."reason" FROM "HotelOfflinePaymentAuditEvent" a
          WHERE a."organizationId" = p."organizationId" AND a."ledgerEntryId" = p."id"
            AND a."eventType"::text = 'BANK_TRANSFER_REJECTED'
          ORDER BY a."createdAt" DESC, a."id" DESC LIMIT 1
        ) END AS "rejectionReason"
      FROM "HotelOfflinePayment" p WHERE p."organizationId" = ${scope.organizationId} AND p."reservationId" = ${scope.reservationId}
      ORDER BY p."createdAt" DESC LIMIT 100
    `);
    return NextResponse.json({
      totalRial: reservation.totalAmount.toString(),
      paidRial: reservation.paidAmount.toString(),
      outstandingRial: (reservation.totalAmount > reservation.paidAmount ? reservation.totalAmount - reservation.paidAmount : BigInt(0)).toString(),
      ...(isManagement(scope.role) ? await readPosCapabilities() : {}),
      ...(canShowInstructions ? { transferInstructions: await readHotelTransferInstructions(prisma, scope) } : {}),
      entries: entries.map(({ reference, rejectionReason, amountToman, ...entry }) => ({
        ...entry,
        amountRial: amountToman.toString(),
        ...(canReviewEvidence && entry.method === "BANK_TRANSFER" && reference ? { bankReference: reference } : {}),
        ...(isManagement(scope.role) && entry.method === "POS" && reference ? { terminalReference: reference } : {}),
        ...(canReviewEvidence && entry.status === "REJECTED" && rejectionReason ? { rejectionReason } : {}),
      })),
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return jsonError(error); }
}

export async function POST(request: NextRequest, params: Params) {
  try {
    requireSameOriginMutation(request);
    const scope = await authorize(request, params);
    if (!await prisma.hotelReservation.findFirst({ where: { id: scope.reservationId, organizationId: scope.organizationId, propertyId: scope.propertyId }, select: { id: true } })) throw new ApiError(404, "Reservation not found");
    const body = command.parse(await readBoundedJson(request, { maxBytes: 8 * 1024 }));
    const key = request.headers.get("idempotency-key") ?? "";
    const service = createHotelOfflinePaymentService({ repository: createPrismaHotelOfflinePaymentRepository(prisma), now: () => new Date() });
    if (body.action === "SUBMIT_BANK_TRANSFER" && scope.role !== "CUSTOMER") throw new ApiError(403, "Guest access required");
    if (body.action === "RECORD_CASH" && scope.role === "CUSTOMER") throw new ApiError(403, "Reception access required");
    if (!["RECORD_CASH", "SUBMIT_BANK_TRANSFER"].includes(body.action) && !isManagement(scope.role)) {
      throw new ApiError(403, "Management access required");
    }
    if (body.action === "RECORD_POS" || body.action === "REVERSE_POS") {
      const capability = await readPosCapabilities();
      if (!(body.action === "RECORD_POS" ? capability.canRecordPos : capability.canReversePos)) {
        throw new ApiError(503, "Hotel POS payment storage is not available");
      }
    }
    const permission = {
      RECORD_CASH: "hotel:offline-payment:record-cash",
      RECORD_POS: "hotel:offline-payment:record-pos",
      VERIFY_BANK_TRANSFER: "hotel:offline-payment:verify-transfer",
      REJECT_BANK_TRANSFER: "hotel:offline-payment:reject-transfer",
      REVERSE_CASH: "hotel:offline-payment:reverse-cash",
      REVERSE_POS: "hotel:offline-payment:reverse-pos",
      SUBMIT_BANK_TRANSFER: "hotel:offline-payment:submit-transfer",
    } as const;
    const input = {
      actor: { organizationId: scope.organizationId, userId: scope.userId, permissions: [permission[body.action]] },
      reservationId: scope.reservationId,
      idempotencyKey: key,
    };
    const result = await executePayment(service, input, body);
    if (result.outcome !== "APPLIED" && result.outcome !== "REPLAY") throw new ApiError(result.outcome === "NOT_FOUND" ? 404 : result.outcome === "UNAUTHORIZED" ? 403 : 409, result.outcome);
    const { amountRial, ...entry } = result.entry;
    return NextResponse.json({ outcome: result.outcome, entry: { ...entry, amountRial: amountRial.toString() } }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return jsonError(error); }
}

function executePayment(
  service: ReturnType<typeof createHotelOfflinePaymentService>,
  input: Omit<Parameters<typeof service.recordCash>[0], "amountRial">,
  body: z.infer<typeof command>,
) {
  switch (body.action) {
    case "RECORD_CASH": return service.recordCash({ ...input, amountRial: BigInt(body.amountRial) });
    case "RECORD_POS": return service.recordPos({ ...input, amountRial: BigInt(body.amountRial), terminalReference: body.terminalReference });
    case "VERIFY_BANK_TRANSFER": return service.verifyBankTransfer({ ...input, ledgerEntryId: body.ledgerEntryId });
    case "REJECT_BANK_TRANSFER": return service.rejectBankTransfer({ ...input, ledgerEntryId: body.ledgerEntryId, reason: body.reason });
    case "REVERSE_CASH": return service.reverseCash({ ...input, ledgerEntryId: body.ledgerEntryId, reason: body.reason });
    case "REVERSE_POS": return service.reversePos({ ...input, ledgerEntryId: body.ledgerEntryId, reason: body.reason });
    case "SUBMIT_BANK_TRANSFER": return service.submitBankTransfer({ ...input, amountRial: BigInt(body.amountRial), bankReference: body.bankReference, receiptPending: body.receiptPending });
  }
}
