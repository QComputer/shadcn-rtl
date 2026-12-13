import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  createHotelOfflinePaymentService,
  type HotelOfflinePaymentRepository,
  type OfflinePaymentActor,
  type OfflinePaymentCommand,
  type OfflinePaymentCommandResult,
  type OfflinePaymentLedgerEntry,
} from "../../lib/hotel/offline-payments/service";

const ORG = "hotel-a";
const OTHER_ORG = "hotel-b";
const RESERVATION = "reservation-1";
const TOTAL = BigInt(1000000);
const CASH_ACTOR: OfflinePaymentActor = {
  organizationId: ORG, userId: "staff-cash", permissions: ["hotel:offline-payment:record-cash"],
};
const SUBMITTER: OfflinePaymentActor = {
  organizationId: ORG, userId: "guest-1", permissions: ["hotel:offline-payment:submit-transfer"],
};
const VERIFIER: OfflinePaymentActor = {
  organizationId: ORG, userId: "staff-reviewer", permissions: ["hotel:offline-payment:verify-transfer"],
};
const REJECTOR: OfflinePaymentActor = {
  organizationId: ORG, userId: "hotel-manager", permissions: ["hotel:offline-payment:reject-transfer"],
};
const REVERSER: OfflinePaymentActor = {
  organizationId: ORG, userId: "hotel-manager", permissions: ["hotel:offline-payment:reverse-cash"],
};

type MemoryAuditEvent = { eventType: string; ledgerEntryId: string; actorUserId: string; amountRial: bigint; reason?: string };

/**
 * In-memory contract double only. It serializes commands to approximate the
 * required atomic repository boundary; it is not evidence of PostgreSQL locks,
 * constraints, rollback, or production persistence.
 */
class MemoryOfflinePaymentRepository implements HotelOfflinePaymentRepository {
  private readonly reservations: Map<string, { total: bigint; paid: bigint; status: string }>;
  private readonly entries = new Map<string, OfflinePaymentLedgerEntry>();
  private readonly byIdempotency = new Map<string, string>();
  private readonly receiptPendingByIdempotency = new Map<string, boolean>();
  private readonly reasonByIdempotency = new Map<string, string>();
  private readonly auditEvents: MemoryAuditEvent[] = [];
  private nextId = 0;
  private queue: Promise<void> = Promise.resolve();

  constructor(total = TOTAL) {
    this.reservations = new Map([[`${ORG}:${RESERVATION}`, { total, paid: BigInt(0), status: "PENDING_PAYMENT" }]]);
  }

  async applyOfflinePaymentCommand(command: OfflinePaymentCommand): Promise<OfflinePaymentCommandResult> {
    let release!: () => void;
    const previous = this.queue;
    this.queue = new Promise<void>((resolve) => { release = resolve; });
    await previous;
    try {
      return this.apply(command);
    } finally {
      release();
    }
  }

  private apply(command: OfflinePaymentCommand): OfflinePaymentCommandResult {
    const reservation = this.reservations.get(`${command.organizationId}:${command.reservationId}`);
    if (!reservation) return { outcome: "NOT_FOUND" };

    const idemScope = `${command.organizationId}:${command.type}:${command.idempotencyKey}`;
    const existingId = this.byIdempotency.get(idemScope);
    if (existingId) {
      const existing = this.entries.get(existingId)!;
      const same = command.type === "VERIFY_BANK_TRANSFER"
        ? existing.id === command.ledgerEntryId && existing.status === "VERIFIED"
        : command.type === "REJECT_BANK_TRANSFER"
          ? existing.id === command.ledgerEntryId && existing.status === "REJECTED" && this.reasonByIdempotency.get(idemScope) === command.reason
          : command.type === "REVERSE_CASH" || command.type === "REVERSE_POS"
            ? existing.id === command.ledgerEntryId && existing.status === "REVERSED" && this.reasonByIdempotency.get(idemScope) === command.reason
        : existing.reservationId === command.reservationId && existing.method === (command.type === "RECORD_CASH" ? "CASH" : command.type === "RECORD_POS" ? "POS" : "BANK_TRANSFER")
          && existing.amountRial === command.amountRial && existing.bankReference === (command.type === "SUBMIT_BANK_TRANSFER" ? command.bankReference || undefined : undefined)
          && (command.type !== "RECORD_POS" || existing.terminalReference === command.terminalReference)
          && (command.type !== "SUBMIT_BANK_TRANSFER" || this.receiptPendingByIdempotency.get(idemScope) === command.receiptPending);
      return same ? { outcome: "REPLAY", entry: existing } : { outcome: "IDEMPOTENCY_CONFLICT" };
    }

    if (command.type === "VERIFY_BANK_TRANSFER") {
      const entry = this.entries.get(command.ledgerEntryId);
      if (!entry || entry.reservationId !== command.reservationId) return { outcome: "NOT_FOUND" };
      if (entry.organizationId !== command.organizationId) return { outcome: "TENANT_MISMATCH" };
      if (entry.method !== "BANK_TRANSFER" || entry.status !== "SUBMITTED") return { outcome: "PAYMENT_NOT_PENDING" };
      if (!entry.bankReference?.trim() && !entry.receiptAttached) return { outcome: "PAYMENT_NOT_PENDING" };
      if (reservation.paid + entry.amountRial > reservation.total) return { outcome: "OVERPAYMENT" };
      const verified = { ...entry, status: "VERIFIED" as const, verifiedByUserId: command.actorUserId, verifiedAt: command.now };
      this.entries.set(entry.id, verified);
      this.byIdempotency.set(idemScope, entry.id);
      reservation.paid += entry.amountRial;
      this.auditEvents.push({ eventType: "BANK_TRANSFER_VERIFIED", ledgerEntryId: entry.id, actorUserId: command.actorUserId, amountRial: entry.amountRial });
      return { outcome: "APPLIED", entry: verified };
    }

    if (command.type === "REJECT_BANK_TRANSFER") {
      const entry = this.entries.get(command.ledgerEntryId);
      if (!entry || entry.reservationId !== command.reservationId || entry.organizationId !== command.organizationId) return { outcome: "NOT_FOUND" };
      if (entry.method !== "BANK_TRANSFER" || entry.status !== "SUBMITTED") return { outcome: "PAYMENT_NOT_PENDING" };
      const rejected = { ...entry, status: "REJECTED" as const };
      this.entries.set(entry.id, rejected);
      this.byIdempotency.set(idemScope, entry.id);
      this.reasonByIdempotency.set(idemScope, command.reason);
      this.auditEvents.push({ eventType: "BANK_TRANSFER_REJECTED", ledgerEntryId: entry.id, actorUserId: command.actorUserId, amountRial: entry.amountRial, reason: command.reason });
      return { outcome: "APPLIED", entry: rejected };
    }

    if (command.type === "REVERSE_CASH" || command.type === "REVERSE_POS") {
      const entry = this.entries.get(command.ledgerEntryId);
      if (!entry || entry.reservationId !== command.reservationId || entry.organizationId !== command.organizationId) return { outcome: "NOT_FOUND" };
      if (entry.method !== (command.type === "REVERSE_CASH" ? "CASH" : "POS") || entry.status !== "VERIFIED") return { outcome: "PAYMENT_NOT_PENDING" };
      if (reservation.paid < entry.amountRial) return { outcome: "BALANCE_MISMATCH" };
      const reversed = { ...entry, status: "REVERSED" as const };
      this.entries.set(entry.id, reversed);
      this.byIdempotency.set(idemScope, entry.id);
      this.reasonByIdempotency.set(idemScope, command.reason);
      reservation.paid -= entry.amountRial;
      this.auditEvents.push({ eventType: command.type === "REVERSE_CASH" ? "CASH_REVERSED" : "POS_REVERSED", ledgerEntryId: entry.id, actorUserId: command.actorUserId, amountRial: entry.amountRial, reason: command.reason });
      return { outcome: "APPLIED", entry: reversed };
    }

    if (command.type === "SUBMIT_BANK_TRANSFER" && [...this.entries.values()].some((entry) =>
      entry.organizationId === command.organizationId && entry.reservationId === command.reservationId
      && entry.method === "BANK_TRANSFER" && entry.status === "SUBMITTED")) {
      return { outcome: "PAYMENT_NOT_PENDING" };
    }
    if (command.type !== "SUBMIT_BANK_TRANSFER" && reservation.paid + command.amountRial > reservation.total) return { outcome: "OVERPAYMENT" };
    const method = command.type === "RECORD_CASH" ? "CASH" : command.type === "RECORD_POS" ? "POS" : "BANK_TRANSFER";
    const entry: OfflinePaymentLedgerEntry = {
      id: `offline-${++this.nextId}`, organizationId: command.organizationId,
      reservationId: command.reservationId, method,
      status: command.type === "SUBMIT_BANK_TRANSFER" ? "SUBMITTED" : "VERIFIED",
      amountRial: command.amountRial, idempotencyKey: command.idempotencyKey,
      recordedByUserId: command.actorUserId,
      ...(command.type === "SUBMIT_BANK_TRANSFER" ? { bankReference: command.bankReference } : {}),
      ...(command.type === "RECORD_POS" ? { terminalReference: command.terminalReference } : {}),
      ...(command.type !== "SUBMIT_BANK_TRANSFER" ? { verifiedByUserId: command.actorUserId, verifiedAt: command.now } : {}),
      createdAt: command.now,
    };
    this.entries.set(entry.id, entry);
    this.byIdempotency.set(idemScope, entry.id);
    if (command.type === "SUBMIT_BANK_TRANSFER") this.receiptPendingByIdempotency.set(idemScope, command.receiptPending);
    if (entry.status === "VERIFIED") reservation.paid += entry.amountRial;
    this.auditEvents.push({ eventType: method === "BANK_TRANSFER" ? "BANK_TRANSFER_SUBMITTED" : `${method}_RECORDED`, ledgerEntryId: entry.id, actorUserId: command.actorUserId, amountRial: entry.amountRial });
    return { outcome: "APPLIED", entry };
  }

  paidAmount(organizationId = ORG, reservationId = RESERVATION) {
    return this.reservations.get(`${organizationId}:${reservationId}`)?.paid ?? null;
  }

  setPaidAmountForTest(amount: bigint) {
    this.reservations.get(`${ORG}:${RESERVATION}`)!.paid = amount;
  }

  reservationStatus() {
    return this.reservations.get(`${ORG}:${RESERVATION}`)?.status;
  }

  attachReceipt(entryId: string) {
    const entry = this.entries.get(entryId);
    assert.ok(entry);
    this.entries.set(entryId, { ...entry, receiptAttached: true });
  }

  events() {
    return this.auditEvents.map(event => ({ ...event }));
  }
}

function setup(total = TOTAL) {
  const repository = new MemoryOfflinePaymentRepository(total);
  const service = createHotelOfflinePaymentService({ repository, now: () => new Date("2026-11-14T10:00:00Z") });
  return { repository, service };
}

describe("Hotel offline payment service contract", () => {
  it("preserves an exact bigint payment through recording, replay and overpayment checks", async () => {
    const amount = BigInt(9_000_001);
    const { repository, service } = setup(amount);
    const payment = { actor: CASH_ACTOR, reservationId: RESERVATION, amountRial: amount, idempotencyKey: "exact-amount" };

    const recorded = await service.recordCash(payment);
    assert.ok(recorded.outcome === "APPLIED");
    assert.equal(recorded.entry.amountRial, amount);
    const replay = await service.recordCash(payment);
    assert.ok(replay.outcome === "REPLAY");
    assert.equal(replay.entry.amountRial, amount);
    const overpayment = await service.recordCash({ ...payment, amountRial: BigInt(1), idempotencyKey: "one-unit-over" });
    assert.equal(overpayment.outcome, "OVERPAYMENT");
    assert.equal(repository.paidAmount(), amount);
  });

  it("records cash as verified and updates paid total without confirming reservation", async () => {
    const { repository, service } = setup();
    const result = await service.recordCash({ actor: CASH_ACTOR, reservationId: RESERVATION, amountRial: BigInt(300000), idempotencyKey: "cash-1" });
    assert.equal(result.outcome, "APPLIED");
    assert.equal(result.outcome === "APPLIED" && result.entry.status, "VERIFIED");
    assert.equal(repository.paidAmount(), BigInt(300000));
    assert.equal(repository.reservationStatus(), "PENDING_PAYMENT");
    assert.equal(repository.events()[0]?.eventType, "CASH_RECORDED");
  });

  it("keeps a submitted transfer unverified and out of paidAmount", async () => {
    const { repository, service } = setup();
    const result = await service.submitBankTransfer({ actor: SUBMITTER, reservationId: RESERVATION, amountRial: BigInt(400000), idempotencyKey: "transfer-1", bankReference: "trace-123" });
    assert.equal(result.outcome, "APPLIED");
    assert.equal(result.outcome === "APPLIED" && result.entry.status, "SUBMITTED");
    assert.equal(repository.paidAmount(), BigInt(0));
    assert.equal(repository.reservationStatus(), "PENDING_PAYMENT");
    assert.equal(repository.events()[0]?.eventType, "BANK_TRANSFER_SUBMITTED");
  });

  it("accepts a reference-free transfer only when receiptPending is explicit, then requires an attached receipt to verify", async () => {
    const { repository, service } = setup();
    const missingFlag = await service.submitBankTransfer({ actor: SUBMITTER, reservationId: RESERVATION, amountRial: BigInt(250000), idempotencyKey: "receipt-missing-flag", bankReference: "" });
    assert.equal(missingFlag.outcome, "INVALID_INPUT");
    const submitted = await service.submitBankTransfer({ actor: SUBMITTER, reservationId: RESERVATION, amountRial: BigInt(250000), idempotencyKey: "receipt-pending", bankReference: null, receiptPending: true });
    assert.equal(submitted.outcome, "APPLIED");
    assert.equal(repository.paidAmount(), BigInt(0));
    if (submitted.outcome !== "APPLIED") return;
    const beforeReceipt = await service.verifyBankTransfer({ actor: VERIFIER, reservationId: RESERVATION, ledgerEntryId: submitted.entry.id, idempotencyKey: "receipt-verify" });
    assert.equal(beforeReceipt.outcome, "PAYMENT_NOT_PENDING");
    repository.attachReceipt(submitted.entry.id);
    const withReceipt = await service.verifyBankTransfer({ actor: VERIFIER, reservationId: RESERVATION, ledgerEntryId: submitted.entry.id, idempotencyKey: "receipt-verify" });
    assert.equal(withReceipt.outcome, "APPLIED");
    assert.equal(repository.paidAmount(), BigInt(250000));
  });

  it("includes receiptPending in transfer idempotency fingerprints", async () => {
    const { service } = setup();
    const first = await service.submitBankTransfer({ actor: SUBMITTER, reservationId: RESERVATION, amountRial: BigInt(200000), idempotencyKey: "receipt-flag-fingerprint", bankReference: "trace-fingerprint", receiptPending: false });
    const conflict = await service.submitBankTransfer({ actor: SUBMITTER, reservationId: RESERVATION, amountRial: BigInt(200000), idempotencyKey: "receipt-flag-fingerprint", bankReference: "trace-fingerprint", receiptPending: true });
    assert.equal(first.outcome, "APPLIED");
    assert.equal(conflict.outcome, "IDEMPOTENCY_CONFLICT");
  });

  it("adds transfer amount only when a staff actor verifies it", async () => {
    const { repository, service } = setup();
    const submitted = await service.submitBankTransfer({ actor: SUBMITTER, reservationId: RESERVATION, amountRial: BigInt(400000), idempotencyKey: "transfer-1", bankReference: "trace-123" });
    assert.equal(submitted.outcome, "APPLIED");
    if (submitted.outcome !== "APPLIED") return;
    const verified = await service.verifyBankTransfer({ actor: VERIFIER, reservationId: RESERVATION, ledgerEntryId: submitted.entry.id, idempotencyKey: "verify-1" });
    assert.equal(verified.outcome, "APPLIED");
    assert.equal(verified.outcome === "APPLIED" && verified.entry.verifiedByUserId, VERIFIER.userId);
    assert.equal(repository.paidAmount(), BigInt(400000));
    assert.equal(repository.reservationStatus(), "PENDING_PAYMENT");
    assert.ok(repository.events().some(event => event.eventType === "BANK_TRANSFER_VERIFIED" && event.actorUserId === VERIFIER.userId));
  });

  it("rejects a submitted transfer without counting it as paid and keeps an immutable rejection audit event", async () => {
    const { repository, service } = setup();
    const submitted = await service.submitBankTransfer({ actor: SUBMITTER, reservationId: RESERVATION, amountRial: BigInt(200000), idempotencyKey: "reject-submit", bankReference: "reject-ref" });
    assert.equal(submitted.outcome, "APPLIED");
    if (submitted.outcome !== "APPLIED") return;
    const unauthorized = await service.rejectBankTransfer({ actor: SUBMITTER, reservationId: RESERVATION, ledgerEntryId: submitted.entry.id, idempotencyKey: "reject-unauthorized", reason: "not allowed" });
    assert.equal(unauthorized.outcome, "UNAUTHORIZED");
    assert.equal((await service.rejectBankTransfer({ actor: REJECTOR, reservationId: RESERVATION, ledgerEntryId: submitted.entry.id, idempotencyKey: "reject-empty-reason", reason: "   " })).outcome, "INVALID_INPUT");
    const rejected = await service.rejectBankTransfer({ actor: REJECTOR, reservationId: RESERVATION, ledgerEntryId: submitted.entry.id, idempotencyKey: "reject-1", reason: "Receipt does not match" });
    assert.equal(rejected.outcome, "APPLIED");
    assert.equal(rejected.outcome === "APPLIED" && rejected.entry.status, "REJECTED");
    assert.equal(repository.paidAmount(), BigInt(0));
    assert.equal((await service.verifyBankTransfer({ actor: VERIFIER, reservationId: RESERVATION, ledgerEntryId: submitted.entry.id, idempotencyKey: "reject-then-verify" })).outcome, "PAYMENT_NOT_PENDING");
    const replay = await service.rejectBankTransfer({ actor: REJECTOR, reservationId: RESERVATION, ledgerEntryId: submitted.entry.id, idempotencyKey: "reject-1", reason: "Receipt does not match" });
    const conflict = await service.rejectBankTransfer({ actor: REJECTOR, reservationId: RESERVATION, ledgerEntryId: submitted.entry.id, idempotencyKey: "reject-1", reason: "Different reason" });
    assert.equal(replay.outcome, "REPLAY");
    assert.equal(conflict.outcome, "IDEMPOTENCY_CONFLICT");
    assert.deepEqual(repository.events().filter(event => event.eventType === "BANK_TRANSFER_REJECTED"), [
      { eventType: "BANK_TRANSFER_REJECTED", ledgerEntryId: submitted.entry.id, actorUserId: REJECTOR.userId, amountRial: BigInt(200000), reason: "Receipt does not match" },
    ]);
  });

  it("reverses a verified cash collection once without a refund and never makes paidAmount negative", async () => {
    const { repository, service } = setup();
    const recorded = await service.recordCash({ actor: CASH_ACTOR, reservationId: RESERVATION, amountRial: BigInt(300000), idempotencyKey: "cash-to-reverse" });
    assert.equal(recorded.outcome, "APPLIED");
    if (recorded.outcome !== "APPLIED") return;
    const unauthorized = await service.reverseCash({ actor: SUBMITTER, reservationId: RESERVATION, ledgerEntryId: recorded.entry.id, idempotencyKey: "reverse-unauthorized", reason: "not allowed" });
    assert.equal(unauthorized.outcome, "UNAUTHORIZED");
    assert.equal((await service.reverseCash({ actor: REVERSER, reservationId: RESERVATION, ledgerEntryId: recorded.entry.id, idempotencyKey: "reverse-empty-reason", reason: "   " })).outcome, "INVALID_INPUT");
    const reversed = await service.reverseCash({ actor: REVERSER, reservationId: RESERVATION, ledgerEntryId: recorded.entry.id, idempotencyKey: "reverse-1", reason: "Cash was entered twice" });
    assert.equal(reversed.outcome, "APPLIED");
    assert.equal(reversed.outcome === "APPLIED" && reversed.entry.status, "REVERSED");
    assert.equal(repository.paidAmount(), BigInt(0));
    const replay = await service.reverseCash({ actor: REVERSER, reservationId: RESERVATION, ledgerEntryId: recorded.entry.id, idempotencyKey: "reverse-1", reason: "Cash was entered twice" });
    const conflict = await service.reverseCash({ actor: REVERSER, reservationId: RESERVATION, ledgerEntryId: recorded.entry.id, idempotencyKey: "reverse-1", reason: "Different reason" });
    const repeated = await service.reverseCash({ actor: REVERSER, reservationId: RESERVATION, ledgerEntryId: recorded.entry.id, idempotencyKey: "reverse-again", reason: "Second reversal attempt" });
    assert.equal(replay.outcome, "REPLAY");
    assert.equal(conflict.outcome, "IDEMPOTENCY_CONFLICT");
    assert.equal(repeated.outcome, "PAYMENT_NOT_PENDING");
    assert.ok(repository.paidAmount()! >= BigInt(0));
    assert.deepEqual(repository.events().filter(event => event.eventType === "CASH_REVERSED"), [
      { eventType: "CASH_REVERSED", ledgerEntryId: recorded.entry.id, actorUserId: REVERSER.userId, amountRial: BigInt(300000), reason: "Cash was entered twice" },
    ]);
    assert.equal(repository.events().some(event => event.eventType.includes("REFUND")), false);
  });

  it("leaves verified cash evidence unchanged if the reservation balance cannot cover its reversal", async () => {
    const { repository, service } = setup();
    const recorded = await service.recordCash({ actor: CASH_ACTOR, reservationId: RESERVATION, amountRial: BigInt(300000), idempotencyKey: "cash-mismatch-source" });
    assert.equal(recorded.outcome, "APPLIED");
    if (recorded.outcome !== "APPLIED") return;
    repository.setPaidAmountForTest(BigInt(100000));
    const result = await service.reverseCash({ actor: REVERSER, reservationId: RESERVATION, ledgerEntryId: recorded.entry.id, idempotencyKey: "cash-mismatch-reverse", reason: "Balance reconciliation required" });
    assert.equal(result.outcome, "BALANCE_MISMATCH");
    assert.equal(repository.paidAmount(), BigInt(100000));
    assert.equal(repository.events().filter(event => event.eventType === "CASH_REVERSED").length, 0);
  });

  it("returns the same entry on replay and conflicts when the key is reused for a different amount", async () => {
    const { service } = setup();
    const first = await service.recordCash({ actor: CASH_ACTOR, reservationId: RESERVATION, amountRial: BigInt(300000), idempotencyKey: "cash-1" });
    const replay = await service.recordCash({ actor: CASH_ACTOR, reservationId: RESERVATION, amountRial: BigInt(300000), idempotencyKey: "cash-1" });
    const conflict = await service.recordCash({ actor: CASH_ACTOR, reservationId: RESERVATION, amountRial: BigInt(200000), idempotencyKey: "cash-1" });
    assert.equal(first.outcome, "APPLIED");
    assert.equal(replay.outcome, "REPLAY");
    assert.equal(conflict.outcome, "IDEMPOTENCY_CONFLICT");
  });

  it("rejects calls without a trusted permission and rejects invalid amounts", async () => {
    const { service } = setup();
    const unauthorized = await service.recordCash({ actor: SUBMITTER, reservationId: RESERVATION, amountRial: BigInt(1), idempotencyKey: "x" });
    const invalid = await service.recordCash({ actor: CASH_ACTOR, reservationId: RESERVATION, amountRial: BigInt(0), idempotencyKey: "x" });
    assert.equal(unauthorized.outcome, "UNAUTHORIZED");
    assert.equal(invalid.outcome, "INVALID_AMOUNT");
  });

  it("does not accept an actor from a different tenant as a repository scope", async () => {
    const { service, repository } = setup();
    const result = await service.recordCash({ actor: { ...CASH_ACTOR, organizationId: OTHER_ORG }, reservationId: RESERVATION, amountRial: BigInt(1), idempotencyKey: "cross-tenant" });
    assert.equal(result.outcome, "NOT_FOUND");
    assert.equal(repository.paidAmount(), BigInt(0));
    assert.equal(repository.paidAmount(OTHER_ORG), null);
  });

  it("serializes simultaneous commands so verified totals cannot exceed the reservation", async () => {
    const { service, repository } = setup();
    const results = await Promise.all([
      service.recordCash({ actor: CASH_ACTOR, reservationId: RESERVATION, amountRial: BigInt(700000), idempotencyKey: "cash-a" }),
      service.recordCash({ actor: CASH_ACTOR, reservationId: RESERVATION, amountRial: BigInt(500000), idempotencyKey: "cash-b" }),
    ]);
    assert.equal(results.filter((result) => result.outcome === "APPLIED").length, 1);
    assert.equal(results.filter((result) => result.outcome === "OVERPAYMENT").length, 1);
    assert.ok(repository.paidAmount()! <= TOTAL);
  });
});
