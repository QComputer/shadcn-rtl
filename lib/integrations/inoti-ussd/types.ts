export type InotiIntegrationConfig = {
  orderStatusEnabled: boolean;
  paymentEnabled: boolean;
};

export type ResolvedInotiIntegration = {
  id: string;
  publicId: string;
  organizationId: string;
  organizationSlug: string;
  /** True when the integration belongs to the platform-owner organization shared by every tenant. */
  isPlatformOwner?: boolean;
  status: "DRAFT" | "ACTIVE" | "DISABLED" | "REVOKED";
  codeName: string;
  credentialProfileKey: string | null;
  callbackOrigin: string | null;
  config: InotiIntegrationConfig;
};

export type ParsedUssdRequest = {
  mobile: string;
  sessionId: string;
  call: string;
  segments: string[];
  rrn: string | null;
};

export type UssdOrderProjection = {
  id: string;
  orderNumber: string;
  publicTrackingToken: string;
  trackingCode: string | null;
  status: string;
  paymentStatus: string;
  paymentMethod: string | null;
  totalToman: string;
  paymentDeadlineAt?: string | null;
  customerId: string | null;
  guestCustomerId: string | null;
  guestPhone: string | null;
};

export type UssdPaymentIntentProjection = {
  id: string;
  organizationId: string;
  integrationId: string;
  orderId: string | null;
  paymentRequestId: string | null;
  providerAttemptId: string | null;
  merchantAccountKey: string;
  credentialProfileKeySnapshot: string | null;
  merchantCodeName: string;
  merchantFactorId: string;
  amountRial: bigint;
  sessionIdHash: string;
  mobileHash: string;
  mobileMasked: string;
  status: "REQUESTED" | "VERIFYING" | "VERIFIED" | "SETTLED" | "REJECTED";
  providerFactorId: string | null;
  rrn: string | null;
};

export type InotiPaymentVerificationQuery = {
  codeName: string;
  sessionId: string;
  mobile: string;
  amountRial: bigint;
  merchantFactorId: string;
  providerFactorId: string;
  rrn: string;
};

export type InotiPaymentRecord = {
  sessionId: string;
  mobile: string;
  amountRial: bigint;
  merchantFactorId: string;
  providerFactorId: string;
  rrn: string;
  result: string;
  successful: boolean;
};

export type InotiVerificationResult =
  | { ok: true; record: InotiPaymentRecord }
  | {
      ok: false;
      code: "NOT_READY" | "TIMEOUT" | "PROVIDER_ERROR" | "MALFORMED_RESPONSE" | "NOT_FOUND" | "CORRELATION_MISMATCH" | "AMBIGUOUS_MATCH";
    };

export type InotiProviderReadiness = {
  ready: boolean;
  transportSecure: boolean;
  code:
    | "READY"
    | "CONFIG_DISABLED"
    | "MISSING_CREDENTIALS"
    | "MISSING_HASH_PEPPER"
    | "BLOCKED_INSECURE_PROVIDER_TRANSPORT"
    | "UNSUPPORTED_CREDENTIAL_PROFILE"
    | "CREDENTIAL_PROFILE_NOT_CONFIGURED";
};

export type InotiCredentialProfile = {
  organizationId: string;
  profileKey: string;
  username: string;
  password: string;
  endpoint: string;
  smsToken?: string | null;
  ussdCodeName?: string | null;
  ussdDialString?: string | null;
};

export type InotiMerchantAccountKey = "PLATFORM_OWNER" | "CAFE_LEO";

export interface InotiCredentialProvider {
  resolveProfile(organizationId: string, profileKey: string | null): Promise<InotiCredentialProfile | null>;
  resolvePaymentAccount?(accountKey: InotiMerchantAccountKey): Promise<InotiCredentialProfile | null>;
}

export interface UssdProvider {
  getReadiness(credentialProfile: InotiCredentialProfile | null): InotiProviderReadiness;
  verifyPayment(
    credentialProfile: InotiCredentialProfile | null,
    query: InotiPaymentVerificationQuery,
  ): Promise<InotiVerificationResult>;
}

export type PaymentSettlementInput = {
  integration: ResolvedInotiIntegration;
  intent: UssdPaymentIntentProjection;
  idempotencyKey: string;
  sessionIdHash: string;
  mobileHash: string;
  callHash: string;
  rrnHash: string;
  rrn: string;
  providerFactorId: string;
  providerResult: string;
};

export type PaymentNotification = {
  intentId: string;
  organizationId: string;
  orderId: string;
  orderNumber: string;
  previousStatus: string;
  customerId: string | null;
  guestCustomerId: string | null;
  guestPhone: string | null;
};

export type PaymentSettlementResult =
  | { kind: "SETTLED"; notification: PaymentNotification | null }
  | { kind: "DUPLICATE"; notification: null }
  | { kind: "RECONCILIATION_REQUIRED"; notification: null; requestStatus: "EXPIRED" | "CANCELLED" | "PAID" };

export type { UssdIntegrationRepository } from "@/lib/integrations/inoti-ussd/repository";
