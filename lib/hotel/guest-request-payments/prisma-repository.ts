import "server-only";

import { createHash } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import type {
  HotelGuestRequestPaymentCommand,
  HotelGuestRequestPaymentCommandResult,
  HotelGuestRequestPaymentEntry,
  HotelGuestRequestPaymentRepository,
  HotelGuestRequestPaymentStatus,
} from "@/lib/hotel/guest-request-payments/service";

type Db = PrismaClient;
type Tx = Prisma.TransactionClient;

type RawPayment = {
  id: string;
  organizationId: string;
  requestId: string;
  method: string;
  status: string;
  amountRial: bigint;
  idempotencyKey: string;
  requestFingerprint: string;
  bankReference: string | null;
  receiptKey: string | null;
  verifiedByUserId: string | null;
  verifiedAt: Date | null;
  rejectionReason: string | null;
  createdAt: Date;
};

function mapEntry(row: RawPayment): HotelGuestRequestPaymentEntry {
  return {
    id: row.id,
    organizationId: row.organizationId,
    requestId: row.requestId,
    method: row.method as HotelGuestRequestPaymentEntry["method"],
    status: row.status as HotelGuestRequestPaymentStatus,
    amountRial: row.amountRial,
    idempotencyKey: row.idempotencyKey,
    ...(row.bankReference ? { bankReference: row.bankReference } : {}),
    ...(row.receiptKey ? { receiptAttached: true } : {}),
    ...(row.status === "REJECTED" && row.rejectionReason ? { rejectionReason: row.rejectionReason } : {}),
    ...(row.verifiedByUserId ? { verifiedByUserId: row.verifiedByUserId } : {}),
    createdAt: row.createdAt,
    ...(row.verifiedAt ? { verifiedAt: row.verifiedAt } : {}),
  };
}

function fingerprint(command: HotelGuestRequestPaymentCommand) {
  const payload = command.type === "REJECT_BANK_TRANSFER"
    ? { type: command.type, organizationId: command.organizationId, requestId: command.requestId, actorUserId: command.actorUserId, reason: command.reason }
    : command.type === "VERIFY_BANK_TRANSFER"
      ? { type: command.type, organizationId: command.organizationId, requestId: command.requestId, actorUserId: command.actorUserId }
      : { type: command.type, organizationId: command.organizationId, requestId: command.requestId, actorUserId: command.actorUserId, amountRial: command.amountRial.toString(), bankReference: command.bankReference ?? null, receiptPending: command.receiptPending === true };
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

export class PrismaHotelGuestRequestPaymentRepository implements HotelGuestRequestPaymentRepository {
  constructor(private readonly client: Db) {}

  async apply(command: HotelGuestRequestPaymentCommand): Promise<HotelGuestRequestPaymentCommandResult> {
    if (!command.organizationId.trim() || !command.requestId.trim() || !command.idempotencyKey.trim() || command.idempotencyKey.length > 200) return { outcome: "INVALID_INPUT" };
    if (command.idempotencyKey.length > 200) return { outcome: "INVALID_INPUT" };
    if (command.type === "SUBMIT_BANK_TRANSFER" && command.amountRial <= BigInt(0)) return { outcome: "INVALID_AMOUNT" };
    if (command.type === "SUBMIT_BANK_TRANSFER" && ((!command.bankReference?.trim() && !command.receiptPending) || (command.bankReference?.trim() ?? "").length > 160)) return { outcome: "INVALID_INPUT" };
    if (command.type === "REJECT_BANK_TRANSFER" && (!command.reason.trim() || command.reason.trim().length > 500)) return { outcome: "INVALID_INPUT" };
    if ((command.type === "VERIFY_BANK_TRANSFER" || command.type === "REJECT_BANK_TRANSFER") && !command.idempotencyKey.trim()) return { outcome: "INVALID_INPUT" };
    return this.client.$transaction((tx) => this.applyInTransaction(tx, command), { maxWait: 5_000, timeout: 10_000 });
  }

  private async applyInTransaction(tx: Tx, command: HotelGuestRequestPaymentCommand): Promise<HotelGuestRequestPaymentCommandResult> {
    const requestFingerprint = fingerprint(command);
    const idempotency = await tx.hotelGuestRequestPayment.findUnique({
      where: { organizationId_idempotencyKey: { organizationId: command.organizationId, idempotencyKey: command.idempotencyKey } },
    });
    if (idempotency) {
      if (idempotency.requestFingerprint !== requestFingerprint) return { outcome: "IDEMPOTENCY_CONFLICT" };
      return { outcome: "REPLAY", entry: mapEntry(idempotency) };
    }

    if (command.type === "SUBMIT_BANK_TRANSFER") {
      const request = await tx.hotelGuestBookingRequest.findFirst({
        where: { id: command.requestId, organizationId: command.organizationId },
        select: { id: true, propertyId: true, status: true, paymentMethod: true },
      });
      if (!request || !["RECEIVED", "IN_REVIEW", "OPTION_OFFERED"].includes(request.status)) return { outcome: "INVALID_INPUT" };
      if (request.paymentMethod !== "BANK_TRANSFER") return { outcome: "INVALID_INPUT" };
      if (command.bankReference?.trim()) {
        const normalizedReference = command.bankReference.trim().toLocaleLowerCase("en-US");
        const duplicates = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          SELECT "id" FROM "HotelGuestRequestPayment"
          WHERE "organizationId" = ${command.organizationId}
            AND "method" = 'BANK_TRANSFER'::"HotelOfflinePaymentMethod"
            AND lower(btrim("bankReference")) = ${normalizedReference}
            AND ("status" <> 'REJECTED'::"HotelOfflinePaymentStatus" OR "requestId" <> ${command.requestId})
          LIMIT 1
        `);
        if (duplicates.length > 0) return { outcome: "DUPLICATE_REFERENCE" };
      }
      const entry = await tx.hotelGuestRequestPayment.create({
        data: {
          organizationId: command.organizationId,
          requestId: command.requestId,
          propertyId: request.propertyId,
          method: "BANK_TRANSFER",
          status: "SUBMITTED",
          amountRial: command.amountRial,
          bankReference: command.bankReference?.trim() || null,
          receiptKey: null,
          verifiedByUserId: null,
          verifiedAt: null,
          rejectionReason: null,
          idempotencyKey: command.idempotencyKey,
          requestFingerprint,
          createdAt: command.now,
        },
      });
      return { outcome: "APPLIED", entry: mapEntry(entry) };
    }

    const entry = await tx.hotelGuestRequestPayment.findFirst({
      where: { organizationId: command.organizationId, idempotencyKey: command.idempotencyKey },
    });
    if (!entry) return { outcome: "NOT_FOUND" };
    if (entry.requestId !== command.requestId) return { outcome: "TENANT_MISMATCH" };
    if (entry.status !== "SUBMITTED") return { outcome: "PAYMENT_NOT_PENDING" };
    if (command.type === "VERIFY_BANK_TRANSFER") {
      if (!entry.bankReference?.trim() && !entry.receiptKey?.trim()) return { outcome: "PAYMENT_NOT_PENDING" };
      const changed = await tx.hotelGuestRequestPayment.updateMany({
        where: { id: entry.id, organizationId: entry.organizationId, status: "SUBMITTED" },
        data: { status: "VERIFIED", verifiedByUserId: command.actorUserId, verifiedAt: command.now },
      });
      if (changed.count !== 1) return { outcome: "PAYMENT_NOT_PENDING" };
      return { outcome: "APPLIED", entry: { ...mapEntry(entry), status: "VERIFIED", verifiedByUserId: command.actorUserId, verifiedAt: command.now } };
    }
    if (!command.reason.trim()) return { outcome: "INVALID_INPUT" };
    const changed = await tx.hotelGuestRequestPayment.updateMany({
      where: { id: entry.id, organizationId: entry.organizationId, status: "SUBMITTED" },
      data: { status: "REJECTED", rejectionReason: command.reason.trim() },
    });
    if (changed.count !== 1) return { outcome: "PAYMENT_NOT_PENDING" };
    return { outcome: "APPLIED", entry: { ...mapEntry(entry), status: "REJECTED", rejectionReason: command.reason.trim() } };
  }
}

export function createPrismaHotelGuestRequestPaymentRepository(client: Db) {
  return new PrismaHotelGuestRequestPaymentRepository(client);
}
