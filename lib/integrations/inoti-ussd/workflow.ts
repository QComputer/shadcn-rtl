import "server-only";

import { timingSafeEqual } from "node:crypto";
import { checkRateLimit } from "@/lib/rate-limit";
import { customerOrderLifecycleRouter } from "@/lib/notifications/customer-order-lifecycle-router";
import { parsePositiveToman, tomanToInotiRial } from "@/lib/integrations/inoti-ussd/currency";
import { normalizeIranianMobile, parseUssdQuery, UssdParseError } from "@/lib/integrations/inoti-ussd/parser";
import { normalizeTrackingDisplayCode } from "@/lib/hotel/tracking-display-code";
import { inotiUssdOtpLoginResponse } from "@/lib/integrations/inoti-ussd/response";
import { inotiUssdProvider } from "@/lib/integrations/inoti-ussd/inoti-provider";
import {
  prismaUssdIntegrationRepository,
  type UssdIntegrationRepository,
} from "@/lib/integrations/inoti-ussd/repository";
import { isValidInotiUssdPublicIntegrationId } from "@/lib/integrations/inoti-ussd/callback-url";
import type {
  ParsedUssdRequest,
  ResolvedInotiIntegration,
  UssdProvider,
  InotiCredentialProfile,
} from "@/lib/integrations/inoti-ussd/types";
import { environmentInotiCredentialProvider } from "@/lib/integrations/inoti-ussd/credentials";
import { inotiLivePaymentsAllowed } from "@/lib/integrations/inoti-runtime-safety";
import { resolveBoundInotiPaymentAccount, resolveInotiPaymentAccount } from "@/lib/integrations/inoti-ussd/account-routing.server";
import { describeSessionIdSyntax, sessionIdParseFailureReason } from "@/lib/integrations/inoti-ussd/session-syntax";
import { hashInotiEvidence, maskInotiMobile } from "@/lib/integrations/inoti-ussd/evidence";
import { correlationKeyReadiness } from "@/lib/integrations/inoti-ussd/correlation-envelope";
import {
  diagnosticCall,
  safeCallSegmentDiagnostics,
  safeParameterNames,
} from "@/lib/integrations/inoti-ussd/request-diagnostics";

const INVALID_RESPONSE = "درخواست نامعتبر است";
const UNAVAILABLE_RESPONSE = "سرویس در دسترس نیست";
const PAYMENT_FAILED_RESPONSE = "تایید پرداخت ناموفق بود";
const EXPIRED_SESSION_RESPONSE = "جلسه منقضی شده است";
const ORDER_TRACKING_PROMPT = "کد پیگیری سفارش را وارد کنید";
const HOTEL_TRACKING_PROMPT = "کد پیگیری درخواست هتل را وارد کنید";
const ORDER_NOT_FOUND = "سفارش یافت نشد";
const HOTEL_NOT_FOUND = "درخواست یافت نشد";
const USSD_SESSION_TTL_MS = 30 * 60 * 1000;
const TRACKING_LOOKUP_LIMIT = 10;
const TRACKING_INTEGRATION_LOOKUP_LIMIT = 120;
const TRACKING_LOOKUP_WINDOW_MS = 60 * 1000;

type UssdRequestContext = {
  method?: string;
  startedAtMs?: number;
};

function sameText(left: string, right: string) {
  const a = Buffer.from(left, "utf8");
  const b = Buffer.from(right, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

function paymentCallbackIdentity(integrationId: string, request: ParsedUssdRequest) {
  return hashInotiEvidence([integrationId, request.sessionId, request.mobile, request.call, request.rrn ?? ""].join("|"));
}

export function statusLabel(status: string) {
  const labels: Record<string, string> = {
    PENDING: "در انتظار بررسی",
    PLACED: "ثبت شده",
    ACCEPTED: "پذیرفته شده",
    PREPARING: "در حال آماده‌سازی",
    READY: "آماده",
    PICKED_UP: "تحویل پیک",
    DELIVERED: "ارسال شده",
    RECEIVED: "تحویل شده",
    CANCELLED: "لغو شده",
    REFUNDED: "بازپرداخت شده",
  };
  return labels[status] ?? "در حال بررسی";
}

export function hotelRequestStatusLabel(status: string) {
  const labels: Record<string, string> = {
    RECEIVED: "ثبت شده",
    IN_REVIEW: "در حال بررسی",
    OPTION_OFFERED: "پیشنهاد گزینه",
    UNAVAILABLE: "ناموجود",
    DECLINED: "رد شده",
    CLOSED: "بسته شده",
    CONFIRMED: "تأیید شده",
  };
  return labels[status] ?? "در حال بررسی";
}

/** Bound 6-digit tracking enumeration per caller phone and per integration. */
export function allowUssdTrackingLookup(integrationId: string, rawMobile: string) {
  const mobile = normalizeIranianMobile(rawMobile);
  if (!mobile) return false;
  const callerHash = hashInotiEvidence(mobile);
  if (!checkRateLimit({ key: `inoti:tracking-caller:${integrationId}:${callerHash}`, limit: TRACKING_LOOKUP_LIMIT, windowMs: TRACKING_LOOKUP_WINDOW_MS }).allowed) return false;
  return checkRateLimit({ key: `inoti:tracking-integration:${integrationId}`, limit: TRACKING_INTEGRATION_LOOKUP_LIMIT, windowMs: TRACKING_LOOKUP_WINDOW_MS }).allowed;
}

function limitsAllow(integrationId?: string, sessionHash?: string) {
  if (!integrationId && !sessionHash && !checkRateLimit({ key: "inoti:global", limit: 600, windowMs: 60_000 }).allowed) return false;
  if (integrationId && !checkRateLimit({ key: `inoti:integration:${integrationId}`, limit: 120, windowMs: 60_000 }).allowed) return false;
  if (sessionHash && !checkRateLimit({ key: `inoti:session:${sessionHash}`, limit: 30, windowMs: 60_000 }).allowed) return false;
  return true;
}

function normalizeHost(host: string) {
  return host.toLowerCase().replace(/^www\./, "");
}

function hostsMatch(requestHost: string, callbackOrigin: string): boolean {
  const normalizedRequestHost = normalizeHost(requestHost);
  const normalizedCallbackHost = normalizeHost(new URL(callbackOrigin).host);
  return normalizedRequestHost === normalizedCallbackHost;
}

function parseFailureSessionHash(searchParams: URLSearchParams, integrationId: string) {
  const values = searchParams.getAll("sessionid");
  const rawSessionId = values.length === 1 ? values[0] ?? "" : "";
  return hashInotiEvidence(rawSessionId && rawSessionId.length <= 512 ? rawSessionId : `invalid-session:${integrationId}`);
}

function parseFailureMetadata(searchParams: URLSearchParams, error: UssdParseError, context?: UssdRequestContext) {
  const parameterNames = safeParameterNames(searchParams);
  const callDiagnostic = diagnosticCall(searchParams);
  const sessionSyntax = describeSessionIdSyntax(searchParams);
  return {
    reason: "REQUEST_PARSE_REJECTED",
    parseErrorCode: error.code,
    requestMethod: context?.method ?? "UNKNOWN",
    parameterNames,
    parameterNameCount: parameterNames.length,
    ...callDiagnostic,
    callValueCount: searchParams.getAll("call").length,
    mobilePresent: searchParams.has("mobile"),
    mobileValueCount: searchParams.getAll("mobile").length,
    ...sessionSyntax,
    sessionidValidationReason: sessionIdParseFailureReason(error.code, sessionSyntax),
    rrnPresent: searchParams.has("RRN") || searchParams.has("rrn"),
    rrnValueCount: searchParams.getAll("RRN").length + searchParams.getAll("rrn").length,
    responseStatus: 200,
    responseContentType: "text/plain; charset=utf-8",
    responseBody: INVALID_RESPONSE,
    responseLatencyMs: Math.max(0, Date.now() - (context?.startedAtMs ?? Date.now())),
  };
}

export class InotiUssdWorkflow {
  constructor(
    private readonly repository: UssdIntegrationRepository,
    private readonly provider: UssdProvider,
    private readonly credentialProvider: {
      resolveProfile(organizationId: string, profileKey: string | null): Promise<InotiCredentialProfile | null>;
      resolvePaymentAccount?(accountKey: "PLATFORM_OWNER" | "CAFE_LEO"): Promise<InotiCredentialProfile | null>;
    },
    private readonly notifyPayment: typeof customerOrderLifecycleRouter.notifyPaymentStatusChangedSafe =
      customerOrderLifecycleRouter.notifyPaymentStatusChangedSafe.bind(customerOrderLifecycleRouter),
    private readonly settlementAllowed: () => boolean = inotiLivePaymentsAllowed,
    private readonly initiationAllowed?: () => boolean,
  ) {}

  async handle(
    publicIntegrationId: string,
    requestHost: string | null,
    searchParams: URLSearchParams,
    context?: UssdRequestContext,
  ): Promise<string> {
    if (!limitsAllow()) return UNAVAILABLE_RESPONSE;
    if (!isValidInotiUssdPublicIntegrationId(publicIntegrationId)) {
      return INVALID_RESPONSE;
    }

    const integration = await this.repository.resolveIntegration(publicIntegrationId);
    if (!integration || integration.status !== "ACTIVE") return UNAVAILABLE_RESPONSE;

    if (integration.callbackOrigin && requestHost && !hostsMatch(requestHost, integration.callbackOrigin)) {
      return INVALID_RESPONSE;
    }

    let request: ParsedUssdRequest;
    const callbackCandidate = searchParams.has("RRN") || searchParams.has("rrn");
    const activePaymentAccount = callbackCandidate
      ? null
      : await resolveInotiPaymentAccount(integration.organizationId, this.credentialProvider, integration);
    const expectedCodeName = callbackCandidate ? null : activePaymentAccount?.codeName ?? integration.codeName;
    try {
      request = parseUssdQuery(searchParams, expectedCodeName);
    } catch (error) {
      if (error instanceof UssdParseError) {
        await this.recordEvent(
          integration,
          parseFailureSessionHash(searchParams, integration.id),
          "USSD_ERROR",
          parseFailureMetadata(searchParams, error, context),
        );
        return INVALID_RESPONSE;
      }
      return UNAVAILABLE_RESPONSE;
    }

    const sessionIdHash = hashInotiEvidence(request.sessionId);
    if (!limitsAllow(integration.id, sessionIdHash)) return UNAVAILABLE_RESPONSE;

    const existingSession = await this.repository.findUssdSession(integration.id, sessionIdHash);
    const isNewSession = !existingSession;
    if (existingSession && existingSession.lastSeenAt.getTime() < Date.now() - USSD_SESSION_TTL_MS) {
      await this.repository.touchUssdSession({
        integrationId: integration.id,
        organizationId: integration.organizationId,
        sessionIdHash,
        lastAction: "EXPIRED",
        status: "EXPIRED",
      });
      await this.recordEvent(integration, sessionIdHash, "USSD_ERROR", { reason: "SESSION_EXPIRED" });
      return EXPIRED_SESSION_RESPONSE;
    }

    const command = request.segments[2];
    const action = request.rrn
      ? "CALLBACK"
      : request.segments.length === 2
        ? "MENU"
        : request.segments.length === 3 && command === "1"
          ? "ORDER_STATUS_PROMPT"
          : request.segments.length === 3 && command === "4"
            ? "HOTEL_REQUEST_STATUS_PROMPT"
            : request.segments.length === 4 && command === "1"
              ? "ORDER_STATUS_LOOKUP"
              : request.segments.length === 4 && command === "4"
                ? "HOTEL_REQUEST_STATUS_LOOKUP"
                : request.segments.length === 4 && command === "2"
                  ? "PAYMENT_REQUEST"
                  : "INVALID_FLOW";
    await this.repository.touchIntegration(integration.id);
    await this.repository.touchUssdSession({
      integrationId: integration.id,
      organizationId: integration.organizationId,
      sessionIdHash,
      lastAction: action,
      status: "ACTIVE",
    });

    if (isNewSession) {
      await this.recordEvent(integration, sessionIdHash, "USSD_SESSION_STARTED");
    }

    if (request.rrn) {
      await this.recordEvent(integration, sessionIdHash, "USSD_CALLBACK_RECEIVED");
      return this.handlePaymentCallback(integration, request, sessionIdHash);
    }
    if (request.segments.length === 2) {
      await this.recordEvent(integration, sessionIdHash, "USSD_MENU_SHOWN");
      const choices = [
        integration.config.orderStatusEnabled ? "1-وضعیت سفارش" : null,
        integration.config.paymentEnabled ? "2-پرداخت سفارش" : null,
        "3-عضویت در باشگاه",
        "4-وضعیت درخواست هتل",
      ].filter((value): value is string => Boolean(value));
      return choices.length ? choices.join("\n") : UNAVAILABLE_RESPONSE;
    }
    if (request.segments.length === 3) {
      if (command === "1" && integration.config.orderStatusEnabled) {
        return ORDER_TRACKING_PROMPT;
      }
      if (command === "4") {
        return HOTEL_TRACKING_PROMPT;
      }
      if (command === "3") {
        await this.recordEvent(integration, sessionIdHash, "USSD_ERROR", { reason: "MEMBERSHIP_ENROLLMENT_REQUESTED" });
        return this.handleMembershipEnrollment(integration, request.mobile);
      }
      return this.rejectInvalidFlow(
        integration,
        request,
        sessionIdHash,
        !isNewSession,
        "UNSUPPORTED_THREE_SEGMENT_COMMAND",
      );
    }
    if (request.segments.length !== 4) {
      return this.rejectInvalidFlow(
        integration,
        request,
        sessionIdHash,
        !isNewSession,
        "UNSUPPORTED_SEGMENT_COUNT",
      );
    }

    const trackingToken = request.segments[3];
    if (!trackingToken || trackingToken.length > 64) {
      return this.rejectInvalidFlow(
        integration,
        request,
        sessionIdHash,
        !isNewSession,
        "INVALID_TRACKING_TOKEN",
      );
    }
    if (command === "1") {
      const trackingCode = normalizeTrackingDisplayCode(trackingToken);
      if (!trackingCode) {
        return this.rejectInvalidFlow(
          integration,
          request,
          sessionIdHash,
          !isNewSession,
          "INVALID_TRACKING_CODE",
        );
      }
      await this.recordEvent(integration, sessionIdHash, "USSD_ORDER_STATUS_REQUESTED", {
        trackingCodeLength: trackingToken.length,
        trackingCodeNumeric: /^\d+$/.test(trackingToken),
      });
      return this.handleOrderStatus(integration, trackingCode, request.mobile);
    }
    if (command === "4") {
      const trackingCode = normalizeTrackingDisplayCode(trackingToken);
      if (!trackingCode) {
        return this.rejectInvalidFlow(
          integration,
          request,
          sessionIdHash,
          !isNewSession,
          "INVALID_HOTEL_TRACKING_CODE",
        );
      }
      await this.recordEvent(integration, sessionIdHash, "USSD_ORDER_STATUS_REQUESTED", {
        target: "HOTEL_REQUEST",
        trackingCodeLength: trackingToken.length,
        trackingCodeNumeric: /^\d+$/.test(trackingToken),
      });
      return this.handleHotelRequestStatus(integration, trackingCode, request.mobile);
    }
    if (command === "2") {
      await this.recordEvent(integration, sessionIdHash, "USSD_PAYMENT_SELECTED", {
        trackingTokenPresent: true,
        trackingTokenLength: trackingToken.length,
      });
      return this.handlePaymentRequest(integration, request, trackingToken, sessionIdHash, activePaymentAccount);
    }
    if (command === "3") {
      await this.recordEvent(integration, sessionIdHash, "USSD_ERROR", { reason: "MEMBERSHIP_ENROLLMENT_REQUESTED" });
      return this.handleMembershipEnrollment(integration, request.mobile);
    }
    return this.rejectInvalidFlow(
      integration,
      request,
      sessionIdHash,
      !isNewSession,
      "UNSUPPORTED_FOUR_SEGMENT_COMMAND",
    );
  }

  private async rejectInvalidFlow(
    integration: ResolvedInotiIntegration,
    request: ParsedUssdRequest,
    sessionIdHash: string,
    sessionWasExisting: boolean,
    rejectionReason: string,
  ) {
    let orderTrackingMatchPosition: number | null = null;
    let orderTrackingLookupResult = "NOT_CHECKED";
    if (integration.config.orderStatusEnabled) {
      orderTrackingLookupResult = "NO_MATCH";
      const candidates = request.segments
        .map((segment, index) => ({ segment, position: index + 1 }))
        .filter(({ segment, position }) => position >= 3 && /^\d{6}$/.test(segment));
      if (candidates.length > 0) {
        if (!allowUssdTrackingLookup(integration.id, request.mobile)) {
          orderTrackingLookupResult = "LOOKUP_RATE_LIMITED";
        } else {
          try {
            for (const candidate of candidates) {
              const order = await this.repository.findOrderByTrackingCode(integration, candidate.segment, request.mobile);
              if (order) {
                orderTrackingMatchPosition = candidate.position;
                orderTrackingLookupResult = "MATCHED";
                break;
              }
            }
          } catch {
            orderTrackingLookupResult = "LOOKUP_UNAVAILABLE";
          }
        }
      }
    }

    await this.recordEvent(integration, sessionIdHash, "USSD_ERROR", {
      reason: "WORKFLOW_SHAPE_REJECTED",
      rejectionReason,
      segmentCount: request.segments.length,
      segments: safeCallSegmentDiagnostics(request.segments),
      commandValue: request.segments[2] === "1" || request.segments[2] === "2"
        ? request.segments[2]
        : null,
      sessionWasExisting,
      orderTrackingLookupResult,
      orderTrackingMatchPosition,
      responseStatus: 200,
      responseContentType: "text/plain; charset=utf-8",
      responseBody: INVALID_RESPONSE,
    });
    return INVALID_RESPONSE;
  }

  private async recordEvent(
    integration: ResolvedInotiIntegration,
    sessionIdHash: string,
    eventType: "USSD_SESSION_STARTED" | "USSD_MENU_SHOWN" | "USSD_ORDER_STATUS_REQUESTED" | "USSD_PAYMENT_SELECTED" | "USSD_PAYMENT_CREATED" | "USSD_CALLBACK_RECEIVED" | "USSD_PROVIDER_VERIFICATION_STARTED" | "USSD_PROVIDER_VERIFICATION_FAILED" | "USSD_SETTLEMENT_BLOCKED" | "USSD_ERROR",
    metadata?: Record<string, unknown>,
  ) {
    try {
      await this.repository.recordUssdEvent({
        organizationId: integration.organizationId,
        integrationId: integration.id,
        sessionIdHash,
        eventType,
        metadata: metadata as any,
      });
    } catch {
      // observability must not break USSD flow
    }
  }

  private async handleOrderStatus(integration: ResolvedInotiIntegration, trackingCode: string, mobile: string) {
    if (!integration.config.orderStatusEnabled) return UNAVAILABLE_RESPONSE;
    if (!allowUssdTrackingLookup(integration.id, mobile)) return UNAVAILABLE_RESPONSE;
    const order = await this.repository.findOrderByTrackingCode(integration, trackingCode, mobile);
    return order ? `وضعیت سفارش: ${statusLabel(order.status)}` : ORDER_NOT_FOUND;
  }

  private async handleHotelRequestStatus(integration: ResolvedInotiIntegration, trackingCode: string, mobile: string) {
    if (!allowUssdTrackingLookup(integration.id, mobile)) return UNAVAILABLE_RESPONSE;
    const status = await this.repository.findHotelRequestTrackingStatus(integration, trackingCode, mobile);
    return status ? `وضعیت درخواست هتل: ${hotelRequestStatusLabel(status)}` : HOTEL_NOT_FOUND;
  }

  private async handleMembershipEnrollment(integration: ResolvedInotiIntegration, mobile: string) {
    let origin = integration.callbackOrigin;
    if (!origin) {
      try {
        const { resolveCustomerAuthDestination } = await import("@/lib/customer-auth/context.server");
        const dest = await resolveCustomerAuthDestination(integration.organizationId);
        origin = dest?.origin ?? null;
      } catch { origin = null; }
    }
    if (origin) {
      try {
        const { customerPhoneAuthService, customerPhoneAuthAvailableWithoutSms } = await import("@/lib/customer-auth/core.server");
        if (!customerPhoneAuthAvailableWithoutSms()) return "auth disabled";
        const { normalizeIranianMobile } = await import("@/lib/integrations/inoti-ussd/parser");
        const normPhone = normalizeIranianMobile(mobile);
        if (!normPhone) return `phone normalize failed: ${mobile}`;
        const secret = process.env.NEXTAUTH_SECRET ?? "";
        if (secret.length < 32) return `secret too short: ${secret.length}`;
        const result = await customerPhoneAuthService.requestUssdOtp({
          phone: mobile,
          organizationId: integration.organizationId,
          origin,
          ip: "unknown",
          source: "USSD",
        });
        return inotiUssdOtpLoginResponse(result.otp);
      } catch (e) {
        return `خطا: ${e instanceof Error ? e.message : String(e)}`;
      }
    }
    return "origin یافت نشد";
  }

  private async handlePaymentRequest(
    integration: ResolvedInotiIntegration,
    request: ParsedUssdRequest,
    trackingToken: string,
    sessionIdHash: string,
    resolvedAccount: Awaited<ReturnType<typeof resolveInotiPaymentAccount>>,
  ) {
    const initiationPermitted = this.initiationAllowed
      ? this.initiationAllowed()
      : this.provider !== inotiUssdProvider || inotiLivePaymentsAllowed();
    if (!integration.config.paymentEnabled || !initiationPermitted) {
      return "پرداخت در دسترس نیست";
    }
    const account = resolvedAccount;
    const readiness = this.provider.getReadiness(account?.profile ?? null);
    if (!account || !readiness.ready || request.segments[1] !== account.codeName) {
      return "پرداخت در دسترس نیست";
    }

    const order = await this.repository.findOrderByTrackingToken(integration, trackingToken);
    if (!order) return ORDER_NOT_FOUND;
    if (order.paymentStatus === "COMPLETED") return "سفارش قبلا پرداخت شده است";

    let amountToman: bigint;
    let amountRial: bigint;
    try {
      amountToman = parsePositiveToman(order.totalToman);
      amountRial = tomanToInotiRial(amountToman);
    } catch {
      return "مبلغ سفارش نامعتبر است";
    }
    const intent = await this.repository.createOrGetPaymentIntent({
      integration,
      order,
      sessionIdHash,
      mobileHash: hashInotiEvidence(request.mobile),
      mobileMasked: maskInotiMobile(request.mobile),
      amountToman,
      merchantAccountKey: account.merchantAccountKey,
      credentialProfileKeySnapshot: account.credentialProfileKey,
      merchantCodeName: account.codeName,
    });
    if (intent.status === "SETTLED") return "سفارش قبلا پرداخت شده است";
    if (intent.amountRial !== amountRial) return "مبلغ سفارش نامعتبر است";
    await this.recordEvent(integration, sessionIdHash, "USSD_PAYMENT_CREATED", {
      intentId: intent.id,
      merchantFactorId: intent.merchantFactorId,
      amountRial: intent.amountRial.toString(),
    });
    return `9900|${intent.merchantFactorId}|${intent.amountRial.toString()}`;
  }

  private async handlePaymentCallback(
    integration: ResolvedInotiIntegration,
    request: ParsedUssdRequest,
    sessionIdHash: string,
  ) {
    const mobileHash = hashInotiEvidence(request.mobile);
    const callHash = hashInotiEvidence(request.call);
    const rrnHash = hashInotiEvidence(request.rrn ?? "");
    const idempotencyKey = paymentCallbackIdentity(integration.id, request);
    const factors = request.segments.slice(-2);
    const merchantFactorId = factors[0] ?? "";
    const providerFactorId = factors[1] ?? "";

    if (
      !/^(?:\d{9}|BZ[A-Fa-f0-9]{32})$/.test(merchantFactorId) ||
      !/^[A-Za-z0-9_-]{1,64}$/.test(providerFactorId)
    ) {
      await this.repository.recordCallbackEvent({
        integration, idempotencyKey, sessionIdHash, mobileHash, callHash, rrnHash,
        outcome: "REJECTED", errorCode: "INVALID_PAYMENT_CALLBACK",
      });
      return PAYMENT_FAILED_RESPONSE;
    }

    const intent = await this.repository.findPaymentIntent(integration.id, merchantFactorId);
    if (!intent || request.segments[1] !== intent.merchantCodeName ||
        !sameText(intent.sessionIdHash, sessionIdHash) || !sameText(intent.mobileHash, mobileHash)) {
      await this.repository.recordCallbackEvent({
        integration, paymentIntentId: intent?.id, idempotencyKey, sessionIdHash, mobileHash, callHash, rrnHash,
        outcome: "REJECTED", errorCode: "INTENT_CONTEXT_MISMATCH",
      });
      return PAYMENT_FAILED_RESPONSE;
    }

    const credentialProfile = await resolveBoundInotiPaymentAccount({
      organizationId: intent.organizationId,
      merchantAccountKey: intent.merchantAccountKey,
      credentialProfileKey: intent.credentialProfileKeySnapshot,
      merchantCodeName: intent.merchantCodeName,
      credentialProvider: this.credentialProvider,
    });
    const readiness = this.provider.getReadiness(credentialProfile);
    if (!readiness.ready) {
      await this.repository.recordCallbackEvent({
        integration, paymentIntentId: intent.id, idempotencyKey, sessionIdHash, mobileHash, callHash, rrnHash,
        outcome: "REJECTED", errorCode: readiness.code,
      });
      return PAYMENT_FAILED_RESPONSE;
    }

    if (intent.status === "SETTLED") {
      const exactReplay = intent.providerFactorId && intent.rrn &&
        sameText(intent.providerFactorId, providerFactorId) &&
        sameText(intent.rrn, request.rrn ?? "");
      await this.repository.recordCallbackEvent({
        integration, paymentIntentId: intent.id, idempotencyKey, sessionIdHash, mobileHash, callHash, rrnHash,
        outcome: exactReplay ? "DUPLICATE" : "REJECTED",
        errorCode: exactReplay ? null : "SETTLED_INTENT_REPLAY_MISMATCH",
      });
      return exactReplay ? "پرداخت تایید شد" : PAYMENT_FAILED_RESPONSE;
    }

    try {
      await this.repository.markPaymentVerificationStarted({
        integration,
        intent,
        providerFactorId,
        rrn: request.rrn ?? "",
      });
    } catch {
      await this.repository.recordCallbackEvent({
        integration, paymentIntentId: intent.id, idempotencyKey, sessionIdHash, mobileHash, callHash, rrnHash,
        outcome: "REJECTED", errorCode: "PROVIDER_IDENTITY_CONFLICT",
      });
      return PAYMENT_FAILED_RESPONSE;
    }
    await this.recordEvent(integration, sessionIdHash, "USSD_PROVIDER_VERIFICATION_STARTED", {
      intentId: intent.id,
      merchantFactorId: intent.merchantFactorId,
    });

    if (correlationKeyReadiness().configured) {
      try {
        const { scheduleDurablePaymentVerification } = await import("@/lib/integrations/inoti-ussd/durable-verification");
        const scheduled = await scheduleDurablePaymentVerification({
          organizationId: integration.organizationId,
          integrationId: integration.id,
          paymentIntentId: intent.id,
          providerAttemptId: intent.providerAttemptId,
          correlation: {
            sessionId: request.sessionId,
            mobile: request.mobile,
            call: request.call,
            rrn: request.rrn ?? "",
            merchantFactorId,
            providerFactorId,
          },
        });
        if (scheduled.kind === "CONFLICT") return PAYMENT_FAILED_RESPONSE;
        return "پرداخت در حال بررسی است";
      } catch {
        await this.repository.recordCallbackEvent({
          integration, paymentIntentId: intent.id, idempotencyKey, sessionIdHash, mobileHash, callHash, rrnHash,
          outcome: "FAILED", errorCode: "DURABLE_VERIFICATION_SCHEDULE_FAILED",
        });
        return PAYMENT_FAILED_RESPONSE;
      }
    }
    if (this.provider === inotiUssdProvider) {
      await this.repository.recordCallbackEvent({
        integration, paymentIntentId: intent.id, idempotencyKey, sessionIdHash, mobileHash, callHash, rrnHash,
        outcome: "FAILED", errorCode: "DURABLE_CORRELATION_KEY_MISSING",
      });
      return PAYMENT_FAILED_RESPONSE;
    }

    const verification = await this.provider.verifyPayment(credentialProfile, {
      codeName: intent.merchantCodeName,
      sessionId: request.sessionId,
      mobile: request.mobile,
      amountRial: intent.amountRial,
      merchantFactorId,
      providerFactorId,
      rrn: request.rrn ?? "",
    });
    if ("code" in verification) {
      const retryable = verification.code !== "CORRELATION_MISMATCH";
      await this.repository.markPaymentVerificationFailed({
        integration,
        intent,
        reason: `PROVIDER_${verification.code}`,
        retryable,
      });
      await this.repository.recordCallbackEvent({
        integration, paymentIntentId: intent.id, idempotencyKey, sessionIdHash, mobileHash, callHash, rrnHash,
        outcome: "FAILED", errorCode: `PROVIDER_${verification.code}`,
      });
      await this.recordEvent(integration, sessionIdHash, "USSD_PROVIDER_VERIFICATION_FAILED", {
        intentId: intent.id,
        code: verification.code,
      });
      return PAYMENT_FAILED_RESPONSE;
    }

    const record = verification.record;
    const verified = record.successful &&
      sameText(record.sessionId, request.sessionId) &&
      sameText(record.mobile, request.mobile) &&
      record.amountRial === intent.amountRial &&
      sameText(record.merchantFactorId, merchantFactorId) &&
      sameText(record.providerFactorId, providerFactorId) &&
      sameText(record.rrn, request.rrn ?? "");
    if (!verified) {
      await this.repository.markPaymentVerificationFailed({
        integration,
        intent,
        reason: "PROVIDER_RECORD_MISMATCH",
        retryable: false,
      });
      await this.repository.recordCallbackEvent({
        integration, paymentIntentId: intent.id, idempotencyKey, sessionIdHash, mobileHash, callHash, rrnHash,
        outcome: "REJECTED", errorCode: "PROVIDER_RECORD_MISMATCH",
      });
      return PAYMENT_FAILED_RESPONSE;
    }

    if (!this.settlementAllowed()) {
      await this.repository.recordCallbackEvent({
        integration, paymentIntentId: intent.id, idempotencyKey, sessionIdHash, mobileHash, callHash, rrnHash,
        outcome: "REJECTED", errorCode: "PAYMENT_SETTLEMENT_DISABLED",
      });
      await this.recordEvent(integration, sessionIdHash, "USSD_SETTLEMENT_BLOCKED", {
        intentId: intent.id,
        merchantFactorId: intent.merchantFactorId,
      });
      return PAYMENT_FAILED_RESPONSE;
    }

    try {
      const settlement = await this.repository.settleVerifiedPayment({
        integration,
        intent,
        idempotencyKey,
        sessionIdHash,
        mobileHash,
        callHash,
        rrnHash,
        rrn: record.rrn,
        providerFactorId: record.providerFactorId,
        providerResult: record.result,
      });
      if (settlement.kind === "RECONCILIATION_REQUIRED") return PAYMENT_FAILED_RESPONSE;
      if (settlement.notification) {
        try {
          await this.notifyPayment({
            organizationId: settlement.notification.organizationId,
            orderId: settlement.notification.orderId,
            orderNumber: settlement.notification.orderNumber,
            previousStatus: settlement.notification.previousStatus,
            newStatus: "COMPLETED",
            customerId: settlement.notification.customerId,
            guestCustomerId: settlement.notification.guestCustomerId,
            guestPhone: settlement.notification.guestPhone,
            actorUserId: null,
          });
          await this.repository.markNotificationAttempted(settlement.notification.intentId);
        } catch {
          await this.repository.recordCallbackEvent({
            integration,
            paymentIntentId: settlement.notification.intentId,
            idempotencyKey,
            sessionIdHash,
            mobileHash,
            callHash,
            rrnHash,
            outcome: "FAILED",
            errorCode: "NOTIFICATION_FAILED",
          });
        }
      }
      return "پرداخت تایید شد";
    } catch {
      return PAYMENT_FAILED_RESPONSE;
    }
  }
}

export const inotiUssdWorkflow = new InotiUssdWorkflow(prismaUssdIntegrationRepository, inotiUssdProvider, environmentInotiCredentialProvider);
