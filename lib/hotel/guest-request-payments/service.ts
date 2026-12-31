/**
 * Tenant-bound application contract for guest-request bank transfer reports.
 *
 * A report belongs to the guest request. It stays SUBMITTED (pending) until
 * management verifies or rejects it; it never changes reservation balances.
 */

export type HotelGuestRequestPaymentActor = {
  /** Must be derived from the authenticated session, never request fields. */
  readonly organizationId: string;
  readonly userId: string;
  readonly permissions: readonly ("hotel:offline-payment:submit-transfer" | "hotel:offline-payment:verify-transfer" | "hotel:offline-payment:reject-transfer")[];
};

export type HotelGuestRequestPaymentStatus = "SUBMITTED" | "VERIFIED" | "REJECTED";

export type HotelGuestRequestPaymentEntry = {
  readonly id: string;
  readonly organizationId: string;
  readonly requestId: string;
  readonly method: "BANK_TRANSFER";
  readonly status: HotelGuestRequestPaymentStatus;
  readonly amountRial: bigint;
  readonly idempotencyKey: string;
  readonly bankReference?: string;
  readonly receiptAttached?: boolean;
  readonly rejectionReason?: string;
  readonly verifiedByUserId?: string;
  readonly createdAt: Date;
  readonly verifiedAt?: Date;
};

export type HotelGuestRequestPaymentCommand =
  | {
      readonly type: "SUBMIT_BANK_TRANSFER";
      readonly organizationId: string;
      readonly requestId: string;
      readonly actorUserId: string;
      readonly idempotencyKey: string;
      readonly amountRial: bigint;
      readonly bankReference?: string | null;
      readonly receiptPending?: boolean;
      readonly now: Date;
    }
  | {
      readonly type: "VERIFY_BANK_TRANSFER";
      readonly organizationId: string;
      readonly requestId: string;
      readonly actorUserId: string;
      readonly idempotencyKey: string;
      readonly now: Date;
    }
  | {
      readonly type: "REJECT_BANK_TRANSFER";
      readonly organizationId: string;
      readonly requestId: string;
      readonly actorUserId: string;
      readonly idempotencyKey: string;
      readonly reason: string;
      readonly now: Date;
    };

export type HotelGuestRequestPaymentCommandResult =
  | { readonly outcome: "APPLIED" | "REPLAY"; readonly entry: HotelGuestRequestPaymentEntry }
  | { readonly outcome: "NOT_FOUND" | "TENANT_MISMATCH" | "UNAUTHORIZED" | "INVALID_INPUT" | "INVALID_AMOUNT" | "IDEMPOTENCY_CONFLICT" | "DUPLICATE_REFERENCE" | "PAYMENT_NOT_PENDING" | "INVALID_STATE" };

export interface HotelGuestRequestPaymentRepository {
  /**
   * Must run as one atomic operation. SUBMIT_BANK_TRANSFER creates a
   * SUBMITTED row only; VERIFY_BANK_TRANSFER and REJECT_BANK_TRANSFER
   * transition a pending row. Duplicate idempotency keys and duplicate
   * bank references are resolved inside the same transaction.
   */
  apply(command: HotelGuestRequestPaymentCommand): Promise<HotelGuestRequestPaymentCommandResult>;
}

const PERMISSION = {
  SUBMIT_BANK_TRANSFER: "hotel:offline-payment:submit-transfer",
  VERIFY_BANK_TRANSFER: "hotel:offline-payment:verify-transfer",
  REJECT_BANK_TRANSFER: "hotel:offline-payment:reject-transfer",
} as const;

const MAX_AUDIT_REASON_LENGTH = 500;

export function hasPermission(actor: HotelGuestRequestPaymentActor, permission: HotelGuestRequestPaymentActor["permissions"][number]) {
  return Boolean(actor.organizationId.trim() && actor.userId.trim() && actor.permissions.includes(permission));
}

function validateCommon(input: { actor: HotelGuestRequestPaymentActor; requestId: string; idempotencyKey: string }) {
  if (!input.actor.organizationId.trim() || !input.actor.userId.trim()) return "INVALID_ACTOR" as const;
  if (!input.requestId.trim() || !input.idempotencyKey.trim() || input.idempotencyKey.length > 200) return "INVALID_INPUT" as const;
  return null;
}

export function createHotelGuestRequestPaymentService(deps: {
  readonly repository: HotelGuestRequestPaymentRepository;
  readonly now: () => Date;
}): HotelGuestRequestPaymentService {
  async function submitBankTransfer(input: { actor: HotelGuestRequestPaymentActor; requestId: string; idempotencyKey: string; amountRial: bigint; bankReference?: string | null; receiptPending?: boolean }): Promise<HotelGuestRequestPaymentCommandResult> {
    if (validateCommon(input)) return { outcome: "INVALID_INPUT" };
    if (!hasPermission(input.actor, PERMISSION.SUBMIT_BANK_TRANSFER)) return { outcome: "UNAUTHORIZED" };
    if (input.amountRial <= BigInt(0)) return { outcome: "INVALID_AMOUNT" };
    const bankReference = input.bankReference?.trim() ?? "";
    if ((!bankReference && !input.receiptPending) || bankReference.length > 160) return { outcome: "INVALID_INPUT" };
    return deps.repository.apply({
      type: "SUBMIT_BANK_TRANSFER", organizationId: input.actor.organizationId, requestId: input.requestId,
      actorUserId: input.actor.userId, idempotencyKey: input.idempotencyKey,
      amountRial: input.amountRial, bankReference: bankReference || null, receiptPending: input.receiptPending === true, now: deps.now(),
    });
  }

  async function verifyBankTransfer(input: { actor: HotelGuestRequestPaymentActor; requestId: string; idempotencyKey: string }): Promise<HotelGuestRequestPaymentCommandResult> {
    if (validateCommon(input)) return { outcome: "INVALID_INPUT" };
    if (!hasPermission(input.actor, PERMISSION.VERIFY_BANK_TRANSFER)) return { outcome: "UNAUTHORIZED" };
    return deps.repository.apply({ type: "VERIFY_BANK_TRANSFER", organizationId: input.actor.organizationId, requestId: input.requestId, actorUserId: input.actor.userId, idempotencyKey: input.idempotencyKey, now: deps.now() });
  }

  async function rejectBankTransfer(input: { actor: HotelGuestRequestPaymentActor; requestId: string; idempotencyKey: string; reason: string }): Promise<HotelGuestRequestPaymentCommandResult> {
    if (validateCommon(input)) return { outcome: "INVALID_INPUT" };
    if (!hasPermission(input.actor, PERMISSION.REJECT_BANK_TRANSFER)) return { outcome: "UNAUTHORIZED" };
    const reason = input.reason.trim();
    if (!reason || reason.length > MAX_AUDIT_REASON_LENGTH) return { outcome: "INVALID_INPUT" };
    return deps.repository.apply({ type: "REJECT_BANK_TRANSFER", organizationId: input.actor.organizationId, requestId: input.requestId, actorUserId: input.actor.userId, idempotencyKey: input.idempotencyKey, reason, now: deps.now() });
  }

  return {
    submitBankTransfer,
    verifyBankTransfer,
    rejectBankTransfer,
  };
}

export interface HotelGuestRequestPaymentService {
  submitBankTransfer(input: { actor: HotelGuestRequestPaymentActor; requestId: string; idempotencyKey: string; amountRial: bigint; bankReference?: string | null; receiptPending?: boolean }): Promise<HotelGuestRequestPaymentCommandResult>;
  verifyBankTransfer(input: { actor: HotelGuestRequestPaymentActor; requestId: string; idempotencyKey: string }): Promise<HotelGuestRequestPaymentCommandResult>;
  rejectBankTransfer(input: { actor: HotelGuestRequestPaymentActor; requestId: string; idempotencyKey: string; reason: string }): Promise<HotelGuestRequestPaymentCommandResult>;
}
