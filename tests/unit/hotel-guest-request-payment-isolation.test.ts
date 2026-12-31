import assert from "node:assert/strict";
import test from "node:test";
import { PrismaHotelGuestRequestPaymentRepository } from "../../lib/hotel/guest-request-payments/prisma-repository";

const now = new Date("2026-01-01T00:00:00Z");
const command = {
  type: "VERIFY_BANK_TRANSFER" as const,
  organizationId: "org-1",
  requestId: "request-1",
  actorUserId: "manager-1",
  idempotencyKey: "verify-key-0001",
  now,
};

function harness(entry: unknown) {
  const calls: string[] = [];
  const tx = {
    hotelGuestRequestPayment: {
      findUnique: async () => null,
      findFirst: async () => entry,
      updateMany: async (args: unknown) => { calls.push("payment.updateMany"); return { count: 1, args }; },
      create: async () => { calls.push("payment.create"); throw new Error("unexpected create"); },
    },
    hotelGuestBookingRequest: {
      findFirst: async () => { calls.push("request.findFirst"); throw new Error("unexpected request read"); },
    },
    hotelReservation: {
      updateMany: async () => { calls.push("reservation.updateMany"); throw new Error("reservation mutation"); },
      update: async () => { calls.push("reservation.update"); throw new Error("reservation mutation"); },
    },
    hotelPaymentAllocation: {
      create: async () => { calls.push("allocation.create"); throw new Error("allocation mutation"); },
    },
    $queryRaw: async () => { calls.push("raw.query"); throw new Error("unexpected raw query"); },
  };
  const client = { $transaction: async (transaction: (txArg: typeof tx) => Promise<unknown>) => transaction(tx) };
  return { repo: new PrismaHotelGuestRequestPaymentRepository(client as never), calls };
}

test("verifying a guest bank-transfer report does not touch reservation balances or status", async () => {
  const entry = {
    id: "payment-1",
    organizationId: "org-1",
    requestId: "request-1",
    propertyId: "property-1",
    method: "BANK_TRANSFER",
    status: "SUBMITTED",
    amountRial: BigInt(1000000),
    idempotencyKey: "verify-key-0001",
    requestFingerprint: "fingerprint",
    bankReference: "trace-1",
    receiptKey: null,
    verifiedByUserId: null,
    verifiedAt: null,
    rejectionReason: null,
    createdAt: now,
  };
  const { repo, calls } = harness(entry);
  const result = await repo.apply(command);
  assert.equal(result.outcome, "APPLIED");
  assert.equal(result.entry?.status, "VERIFIED");
  assert.equal(result.entry?.verifiedByUserId, "manager-1");
  assert.deepEqual(calls, ["payment.updateMany"]);
});

test("rejecting a guest bank-transfer report does not touch reservation balances or status", async () => {
  const entry = {
    id: "payment-1",
    organizationId: "org-1",
    requestId: "request-1",
    propertyId: "property-1",
    method: "BANK_TRANSFER",
    status: "SUBMITTED",
    amountRial: BigInt(1000000),
    idempotencyKey: "reject-key-0001",
    requestFingerprint: "fingerprint",
    bankReference: "trace-1",
    receiptKey: null,
    verifiedByUserId: null,
    verifiedAt: null,
    rejectionReason: null,
    createdAt: now,
  };
  const { repo, calls } = harness(entry);
  const result = await repo.apply({ ...command, type: "REJECT_BANK_TRANSFER", reason: "Receipt does not match" });
  assert.equal(result.outcome, "APPLIED");
  assert.equal(result.entry?.status, "REJECTED");
  assert.deepEqual(calls, ["payment.updateMany"]);
});