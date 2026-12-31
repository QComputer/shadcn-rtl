import "server-only";

import { Prisma } from "@prisma/client";
import prisma from "@/lib/db";
import { generateBazarBaazFactorId } from "@/lib/payments/payment-request.service";
import { tomanToInotiRial } from "@/lib/integrations/inoti-ussd/currency";
import { getRetailPaymentPolicy } from "@/lib/retail/payment-policy.server";
import { expireRetailOrderAfterPaymentDeadlineTx } from "@/lib/retail/payment-expiration.server";
import { normalizeRetailOrderTrackingCode } from "@/lib/retail/order-tracking-code.server";
import { normalizePublicTrackingCode } from "@/lib/hotel/tracking-display-code";
import { resolvePublicTrackingStatusForLoadedRequest } from "@/lib/hotel/public-tracking-status.server";
import { resolveOrderOwnerPhones, selectUniqueOwnedRecord } from "@/lib/integrations/inoti-ussd/order-owner-phone";
import { buildHotelTrackingPropertyWhere } from "@/lib/integrations/inoti-ussd/hotel-tracking-scope";
import type {
  PaymentSettlementInput,
  PaymentSettlementResult,
  ResolvedInotiIntegration,
  UssdOrderProjection,
  UssdPaymentIntentProjection,
} from "@/lib/integrations/inoti-ussd/types";

import type { JsonValue } from "@prisma/client/runtime/library";

export interface UssdIntegrationRepository {
  resolveIntegration(publicId: string): Promise<ResolvedInotiIntegration | null>;
  touchIntegration(integrationId: string): Promise<void>;
  touchUssdSession(input: {
    integrationId: string;
    organizationId: string;
    sessionIdHash: string;
    lastAction: string;
    status?: "STARTED" | "ACTIVE" | "COMPLETED" | "EXPIRED" | "FAILED";
  }): Promise<void>;
  findUssdSession(integrationId: string, sessionIdHash: string): Promise<{ lastSeenAt: Date } | null>;
  recordUssdEvent(input: {
    organizationId: string;
    integrationId: string;
    sessionIdHash: string;
    eventType: "USSD_SESSION_STARTED" | "USSD_MENU_SHOWN" | "USSD_ORDER_STATUS_REQUESTED" | "USSD_PAYMENT_SELECTED" | "USSD_PAYMENT_CREATED" | "USSD_CALLBACK_RECEIVED" | "USSD_PROVIDER_VERIFICATION_STARTED" | "USSD_PROVIDER_VERIFICATION_FAILED" | "USSD_SETTLEMENT_BLOCKED" | "USSD_ERROR";
    metadata?: JsonValue | null;
  }): Promise<void>;
  findOrderByTrackingToken(integration: ResolvedInotiIntegration, token: string): Promise<UssdOrderProjection | null>;
  /** Look up a retail order by its 6-digit code only when the caller owns the order phone. */
  findOrderByTrackingCode(integration: ResolvedInotiIntegration, trackingCode: string, callerMobile: string): Promise<UssdOrderProjection | null>;
  /** Resolve coarse hotel guest-request status only when the caller owns the request phone. */
  findHotelRequestTrackingStatus(integration: ResolvedInotiIntegration, trackingCode: string, callerMobile: string): Promise<string | null>;
  enrollCustomerMembership(input: { organizationId: string; mobile: string }): Promise<{ customerId: string; created: boolean }>;
  createOrGetPaymentIntent(input: {
    integration: ResolvedInotiIntegration;
    order?: UssdOrderProjection | null;
    paymentRequestId?: string | null;
    sessionIdHash: string;
    mobileHash: string;
    mobileMasked: string;
    amountToman: bigint;
    merchantAccountKey: string;
    credentialProfileKeySnapshot: string;
    merchantCodeName: string;
  }): Promise<UssdPaymentIntentProjection>;
  findPaymentIntent(integrationId: string, merchantFactorId: string): Promise<UssdPaymentIntentProjection | null>;
  recordCallbackEvent(input: {
    integration: ResolvedInotiIntegration;
    paymentIntentId?: string | null;
    idempotencyKey: string;
    sessionIdHash: string;
    mobileHash: string;
    callHash: string;
    rrnHash?: string | null;
    outcome: "ACCEPTED" | "REJECTED" | "DUPLICATE" | "FAILED";
    errorCode?: string | null;
  }): Promise<void>;
  markPaymentVerificationStarted(input: {
    integration: ResolvedInotiIntegration;
    intent: UssdPaymentIntentProjection;
    providerFactorId: string;
    rrn: string;
  }): Promise<void>;
  markPaymentVerificationFailed(input: {
    integration: ResolvedInotiIntegration;
    intent: UssdPaymentIntentProjection;
    reason: string;
    retryable: boolean;
  }): Promise<void>;
  settleVerifiedPayment(input: PaymentSettlementInput): Promise<PaymentSettlementResult>;
  markNotificationAttempted(intentId: string): Promise<void>;
}

function readConfig(value: Prisma.JsonValue | null): ResolvedInotiIntegration["config"] {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { orderStatusEnabled: false, paymentEnabled: false };
  }
  const config = value as Prisma.JsonObject;
  return {
    orderStatusEnabled: config.orderStatusEnabled === true,
    paymentEnabled: config.paymentEnabled === true,
  };
}

function toIntentProjection(intent: {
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
  status: UssdPaymentIntentProjection["status"];
  providerFactorId: string | null;
  rrn: string | null;
}): UssdPaymentIntentProjection {
  return intent;
}

export class PrismaUssdIntegrationRepository implements UssdIntegrationRepository {
  async resolveIntegration(publicId: string) {
    const integration = await prisma.organizationIntegration.findUnique({
      where: { publicId },
      select: {
        id: true,
        publicId: true,
        organizationId: true,
        provider: true,
        status: true,
        codeName: true,
        credentialProfileKey: true,
        configuration: true,
        callbackOrigin: true,
        organization: { select: { slug: true, isActive: true, deletedAt: true, isPlatformOwner: true } },
      },
    });
    if (!integration || integration.provider !== "INOTI_USSD" || !integration.organization.isActive || integration.organization.deletedAt) {
      return null;
    }
    return {
      id: integration.id,
      publicId: integration.publicId,
      organizationId: integration.organizationId,
      organizationSlug: integration.organization.slug,
      isPlatformOwner: integration.organization.isPlatformOwner,
      status: integration.status,
      codeName: integration.codeName,
      credentialProfileKey: integration.credentialProfileKey,
      callbackOrigin: integration.callbackOrigin,
      config: readConfig(integration.configuration),
    };
  }

  async touchIntegration(integrationId: string) {
    await prisma.organizationIntegration.update({ where: { id: integrationId }, data: { lastCallbackAt: new Date() } });
  }

  async touchUssdSession(input: {
    integrationId: string;
    organizationId: string;
    sessionIdHash: string;
    lastAction: string;
    status?: "STARTED" | "ACTIVE" | "COMPLETED" | "EXPIRED" | "FAILED";
  }) {
    const now = new Date();
    await prisma.ussdSession.upsert({
      where: { integrationId_sessionIdHash: { integrationId: input.integrationId, sessionIdHash: input.sessionIdHash } },
      create: {
        organizationId: input.organizationId,
        integrationId: input.integrationId,
        sessionIdHash: input.sessionIdHash,
        status: input.status ?? "STARTED",
        metadata: { lastAction: input.lastAction },
        startedAt: now,
        lastSeenAt: now,
      },
      update: {
        status: input.status ?? "STARTED",
        metadata: { lastAction: input.lastAction },
        lastSeenAt: now,
      },
    });
  }

  async findUssdSession(integrationId: string, sessionIdHash: string): Promise<{ lastSeenAt: Date } | null> {
    const session = await prisma.ussdSession.findUnique({
      where: { integrationId_sessionIdHash: { integrationId, sessionIdHash } },
      select: { lastSeenAt: true },
    });
    return session ?? null;
  }

  async recordUssdEvent(input: {
    organizationId: string;
    integrationId: string;
    sessionIdHash: string;
    eventType: "USSD_SESSION_STARTED" | "USSD_MENU_SHOWN" | "USSD_ORDER_STATUS_REQUESTED" | "USSD_PAYMENT_SELECTED" | "USSD_PAYMENT_CREATED" | "USSD_CALLBACK_RECEIVED" | "USSD_PROVIDER_VERIFICATION_STARTED" | "USSD_PROVIDER_VERIFICATION_FAILED" | "USSD_SETTLEMENT_BLOCKED" | "USSD_ERROR";
    metadata?: JsonValue | null;
  }) {
    await prisma.ussdEvent.create({
      data: {
        organizationId: input.organizationId,
        integrationId: input.integrationId,
        sessionIdHash: input.sessionIdHash,
        eventType: input.eventType,
        metadata: input.metadata ?? undefined,
      },
    });
  }

  async findOrderByTrackingToken(integration: ResolvedInotiIntegration, token: string) {
    const order = await prisma.order.findFirst({
      where: {
        publicTrackingToken: token,
        deletedAt: null,
        organization: { id: integration.organizationId, isActive: true, deletedAt: null },
      },
      select: {
        id: true,
        orderNumber: true,
        publicTrackingToken: true,
        trackingCode: true,
        status: true,
        paymentStatus: true,
        paymentMethod: true,
        retailCheckoutKey: true,
        retailPaymentDeadlineAt: true,
        total: true,
        customerId: true,
        guestCustomerId: true,
        guestCustomer: { select: { phone: true } },
      },
    });
    if (!order?.publicTrackingToken) return null;
    if (order.retailCheckoutKey) {
      if (order.paymentMethod !== "INOTI_USSD" || order.paymentStatus !== "PENDING" ||
          ["CANCELLED", "REFUNDED"].includes(order.status) ||
          (order.retailPaymentDeadlineAt && order.retailPaymentDeadlineAt <= new Date())) return null;
      const policy = await getRetailPaymentPolicy(integration.organizationSlug);
      if (!policy.inotiUssdEnabled) return null;
    }
    return {
      id: order.id,
      orderNumber: order.orderNumber,
      publicTrackingToken: order.publicTrackingToken,
      trackingCode: order.trackingCode,
      status: order.status,
      paymentStatus: order.paymentStatus,
      paymentMethod: order.paymentMethod,
      totalToman: order.total.toString(),
      paymentDeadlineAt: order.retailPaymentDeadlineAt?.toISOString() ?? null,
      customerId: order.customerId,
      guestCustomerId: order.guestCustomerId,
      guestPhone: order.guestCustomer?.phone ?? null,
    };
  }

  async findOrderByTrackingCode(integration: ResolvedInotiIntegration, rawTrackingCode: string, callerMobile: string) {
    const trackingCode = normalizeRetailOrderTrackingCode(rawTrackingCode);
    if (!trackingCode) return null;
    const organizationFilter = integration.isPlatformOwner
      ? { organization: { isActive: true, deletedAt: null, isPlatformOwner: false } }
      : {
          organizationSlug: integration.organizationSlug,
          organization: { id: integration.organizationId, isActive: true, deletedAt: null, isPlatformOwner: false },
        };
    const orders = await prisma.order.findMany({
      where: {
        trackingCode,
        deletedAt: null,
        ...organizationFilter,
      },
      select: {
        id: true,
        orderNumber: true,
        publicTrackingToken: true,
        trackingCode: true,
        status: true,
        paymentStatus: true,
        paymentMethod: true,
        total: true,
        customerId: true,
        guestCustomerId: true,
        guestCustomer: { select: { phone: true } },
        customer: { select: { phone: true, customerPhoneIdentity: { select: { phone: true, verifiedAt: true } } } },
      },
      take: 100,
    });
    // A full page cannot be proven unique platform-wide; fail closed.
    if (orders.length >= 100) return null;
    const order = selectUniqueOwnedRecord(
      orders,
      (candidate) => resolveOrderOwnerPhones({
        guestCustomer: candidate.guestCustomer,
        customer: candidate.customer,
      }),
      callerMobile,
    );
    if (!order) return null;
    return {
      id: order.id,
      orderNumber: order.orderNumber,
      publicTrackingToken: order.publicTrackingToken ?? "",
      trackingCode: order.trackingCode,
      status: order.status,
      paymentStatus: order.paymentStatus,
      paymentMethod: order.paymentMethod,
      totalToman: order.total.toString(),
      paymentDeadlineAt: null,
      customerId: order.customerId,
      guestCustomerId: order.guestCustomerId,
      guestPhone: order.guestCustomer?.phone ?? null,
    };
  }

  async findHotelRequestTrackingStatus(integration: ResolvedInotiIntegration, rawTrackingCode: string, callerMobile: string) {
    const trackingCode = normalizePublicTrackingCode(rawTrackingCode);
    if (!trackingCode) return null;
    const propertyWhere = buildHotelTrackingPropertyWhere({
      organizationId: integration.organizationId,
      isPlatformOwner: integration.isPlatformOwner === true,
    });
    if (!propertyWhere) return null;
    const requests = await prisma.hotelGuestBookingRequest.findMany({
      where: {
        trackingCode,
        property: propertyWhere as Prisma.HotelPropertyWhereInput,
      },
      select: {
        id: true,
        organizationId: true,
        propertyId: true,
        status: true,
        guestPhone: true,
        lines: { select: { reservation: { select: { status: true } } } },
      },
      take: 100,
    });
    if (requests.length >= 100) return null;
    const request = selectUniqueOwnedRecord(
      requests,
      (candidate) => [candidate.guestPhone],
      callerMobile,
    );
    if (!request) return null;
    return resolvePublicTrackingStatusForLoadedRequest(prisma, request.organizationId, request);
  }

  async enrollCustomerMembership(input: { organizationId: string; mobile: string }) {
    const phone = input.mobile.replace(/\D/g, "");
    const normalizedPhone = phone.startsWith("98") ? `0${phone.slice(2)}` : phone.startsWith("0") ? phone : `0${phone}`;
    return prisma.$transaction(async (tx) => {
      let user = await tx.user.findFirst({ where: { phone: normalizedPhone, role: "CUSTOMER" } });
      let created = false;
      if (!user) {
        user = await tx.user.create({
          data: { name: normalizedPhone, phone: normalizedPhone, password: await (await import("bcryptjs")).hash(Math.random().toString(36), 12), role: "CUSTOMER", isTeamMember: false },
        });
        created = true;
        await tx.customerPhoneIdentity.create({ data: { phone: normalizedPhone, userId: user.id, verifiedAt: new Date() } });
      }
      const existing = await tx.customerClubMembership.findUnique({
        where: { organizationId_customerId: { organizationId: input.organizationId, customerId: user.id } },
      });
      if (!existing) {
        await tx.customerClubMembership.create({
          data: { organizationId: input.organizationId, customerId: user.id, status: "ACTIVE", source: "PUBLIC_SHOP", tier: "MEMBER" },
        });
      } else if (existing.status !== "ACTIVE") {
        await tx.customerClubMembership.update({
          where: { id: existing.id },
          data: { status: "ACTIVE", leftAt: null },
        });
      }
      return { customerId: user.id, created };
    });
  }

  async createOrGetPaymentIntent(input: {
    integration: ResolvedInotiIntegration;
    order?: UssdOrderProjection | null;
    paymentRequestId?: string | null;
    sessionIdHash: string;
    mobileHash: string;
    mobileMasked: string;
    amountToman: bigint;
    merchantAccountKey: string;
    credentialProfileKeySnapshot: string;
    merchantCodeName: string;
  }) {
    if (!input.order && !input.paymentRequestId) throw new Error("PAYMENT_REQUEST_OR_ORDER_REQUIRED");
    const existing = input.paymentRequestId
      ? await prisma.ussdPaymentIntent.findUnique({
          where: {
            paymentRequestId_organizationId: {
              paymentRequestId: input.paymentRequestId,
              organizationId: input.integration.organizationId,
            },
          },
        })
      : await prisma.ussdPaymentIntent.findUnique({
          where: {
            integrationId_orderId_sessionIdHash: {
              integrationId: input.integration.id,
              orderId: input.order!.id,
              sessionIdHash: input.sessionIdHash,
            },
          },
        });
    const assertSameIntent = (intent: NonNullable<typeof existing>) => {
      if (
        intent.amountRial !== tomanToInotiRial(input.amountToman) ||
        intent.sessionIdHash !== input.sessionIdHash ||
        intent.mobileHash !== input.mobileHash ||
        intent.merchantAccountKey !== input.merchantAccountKey ||
        intent.credentialProfileKeySnapshot !== input.credentialProfileKeySnapshot ||
        intent.merchantCodeName !== input.merchantCodeName
      ) throw new Error("USSD_PAYMENT_INTENT_IDEMPOTENCY_CONFLICT");
    };
    if (existing) {
      assertSameIntent(existing);
      return toIntentProjection(existing);
    }

    for (let collisionAttempt = 0; collisionAttempt < 8; collisionAttempt += 1) {
      const merchantFactorId = generateBazarBaazFactorId();
      try {
        const created = await prisma.$transaction(async (tx) => {
          const paymentRequest = input.paymentRequestId
            ? await tx.paymentRequest.findFirst({
                where: {
                  id: input.paymentRequestId,
                  organizationId: input.integration.organizationId,
                  providerIntegrationId: input.integration.id,
                  amountToman: input.amountToman,
                  currency: "TOMAN",
                  status: { in: ["CREATED", "AWAITING_CUSTOMER", "PENDING_VERIFICATION"] },
                  OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
                },
              })
            : await tx.paymentRequest.create({
                data: {
                  organizationId: input.integration.organizationId,
                  orderId: input.order!.id,
                  providerIntegrationId: input.integration.id,
                  merchantAccountKey: input.merchantAccountKey,
                  credentialProfileKeySnapshot: input.credentialProfileKeySnapshot,
                  merchantCodeName: input.merchantCodeName,
                  accountBoundAt: new Date(),
                  amountToman: input.amountToman,
                  currency: "TOMAN",
                  purpose: "ORDER_PAYMENT",
                  status: "AWAITING_CUSTOMER",
                  expiresAt: input.order?.paymentDeadlineAt ? new Date(input.order.paymentDeadlineAt) : undefined,
                  metadata: { source: "INOTI_USSD", merchantFactorId, amountUnit: "TOMAN" },
                },
              });
          if (!paymentRequest) throw new Error("PAYMENT_REQUEST_NOT_INITIABLE");
          if (paymentRequest.status === "CREATED") {
            if (paymentRequest.merchantAccountKey && (
              paymentRequest.merchantAccountKey !== input.merchantAccountKey ||
              paymentRequest.credentialProfileKeySnapshot !== input.credentialProfileKeySnapshot ||
              paymentRequest.merchantCodeName !== input.merchantCodeName
            )) throw new Error("PAYMENT_ACCOUNT_ALREADY_BOUND");
            await tx.paymentRequest.update({ where: { id: paymentRequest.id }, data: {
              status: "AWAITING_CUSTOMER",
              merchantAccountKey: input.merchantAccountKey,
              credentialProfileKeySnapshot: input.credentialProfileKeySnapshot,
              merchantCodeName: input.merchantCodeName,
              accountBoundAt: paymentRequest.accountBoundAt ?? new Date(),
            } });
          } else if (paymentRequest.merchantAccountKey !== input.merchantAccountKey ||
            paymentRequest.credentialProfileKeySnapshot !== input.credentialProfileKeySnapshot ||
            paymentRequest.merchantCodeName !== input.merchantCodeName) {
            throw new Error("PAYMENT_ACCOUNT_ALREADY_BOUND");
          }
          const providerAttempt = await tx.paymentProviderAttempt.create({
            data: {
              organizationId: input.integration.organizationId,
              paymentRequestId: paymentRequest.id,
              providerIntegrationId: input.integration.id,
              merchantAccountKey: input.merchantAccountKey,
              credentialProfileKeySnapshot: input.credentialProfileKeySnapshot,
              merchantCodeName: input.merchantCodeName,
              provider: "INOTI_USSD",
              status: "AWAITING_CUSTOMER",
              amountToman: input.amountToman,
              merchantFactorId,
              idempotencyKey: `INOTI_INIT:${paymentRequest.id}`,
            },
          });
          return tx.ussdPaymentIntent.create({
            data: {
              organizationId: input.integration.organizationId,
              integrationId: input.integration.id,
              orderId: paymentRequest.orderId,
              paymentRequestId: paymentRequest.id,
              providerAttemptId: providerAttempt.id,
              merchantAccountKey: input.merchantAccountKey,
              credentialProfileKeySnapshot: input.credentialProfileKeySnapshot,
              merchantCodeName: input.merchantCodeName,
              merchantFactorId,
              amountRial: tomanToInotiRial(input.amountToman),
              sessionIdHash: input.sessionIdHash,
              mobileHash: input.mobileHash,
              mobileMasked: input.mobileMasked,
            },
          });
        });
        return toIntentProjection(created);
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) throw error;
        const raced = input.paymentRequestId
          ? await prisma.ussdPaymentIntent.findUnique({ where: { paymentRequestId_organizationId: { paymentRequestId: input.paymentRequestId, organizationId: input.integration.organizationId } } })
          : await prisma.ussdPaymentIntent.findUnique({ where: { integrationId_orderId_sessionIdHash: { integrationId: input.integration.id, orderId: input.order!.id, sessionIdHash: input.sessionIdHash } } });
        if (raced) {
          assertSameIntent(raced);
          return toIntentProjection(raced);
        }
      }
    }
    throw new Error("USSD_MERCHANT_FACTOR_COLLISION_RETRY_EXHAUSTED");
  }

  async findPaymentIntent(integrationId: string, merchantFactorId: string) {
    const intent = await prisma.ussdPaymentIntent.findFirst({ where: { integrationId, merchantFactorId } });
    return intent ? toIntentProjection(intent) : null;
  }

  async recordCallbackEvent(input: Parameters<UssdIntegrationRepository["recordCallbackEvent"]>[0]) {
    await prisma.ussdCallbackEvent.createMany({
      data: {
        organizationId: input.integration.organizationId,
        integrationId: input.integration.id,
        paymentIntentId: input.paymentIntentId ?? null,
        idempotencyKey: input.idempotencyKey,
        sessionIdHash: input.sessionIdHash,
        mobileHash: input.mobileHash,
        callHash: input.callHash,
        rrnHash: input.rrnHash ?? null,
        outcome: input.outcome,
        errorCode: input.errorCode ?? null,
      },
      skipDuplicates: true,
    });
  }

  async markPaymentVerificationStarted(input: Parameters<UssdIntegrationRepository["markPaymentVerificationStarted"]>[0]) {
    await prisma.$transaction(async (tx) => {
      const claim = await tx.ussdPaymentIntent.updateMany({
        where: {
          id: input.intent.id,
          integrationId: input.integration.id,
          organizationId: input.integration.organizationId,
          status: { notIn: ["SETTLED", "VERIFIED"] },
        },
        data: {
          status: "VERIFYING",
          providerFactorId: input.providerFactorId,
          rrn: input.rrn,
        },
      });
      if (claim.count !== 1) return;
      if (input.intent.paymentRequestId) {
        await tx.paymentRequest.updateMany({
          where: {
            id: input.intent.paymentRequestId,
            organizationId: input.integration.organizationId,
            status: { notIn: ["EXPIRED", "CANCELLED", "PAID"] },
          },
          data: { status: "PENDING_VERIFICATION", providerReference: input.providerFactorId },
        });
      }
      if (input.intent.providerAttemptId) {
        await tx.paymentProviderAttempt.update({
          where: { id_organizationId: { id: input.intent.providerAttemptId, organizationId: input.integration.organizationId } },
          data: {
            status: "PENDING_VERIFICATION",
            providerFactorId: input.providerFactorId,
            rrn: input.rrn,
            callbackEvidence: {
              provider: "INOTI_USSD",
              evidenceType: "CALLBACK_UNTRUSTED",
            },
            callbackReceivedAt: new Date(),
            verificationStartedAt: new Date(),
          },
        });
      }
    });
  }

  async markPaymentVerificationFailed(input: Parameters<UssdIntegrationRepository["markPaymentVerificationFailed"]>[0]) {
    await prisma.$transaction(async (tx) => {
      const claim = await tx.ussdPaymentIntent.updateMany({
        where: {
          id: input.intent.id,
          integrationId: input.integration.id,
          organizationId: input.integration.organizationId,
          status: { notIn: ["SETTLED", "VERIFIED"] },
        },
        data: {
          status: input.retryable ? "REQUESTED" : "REJECTED",
          providerResult: input.reason.slice(0, 64),
        },
      });
      if (claim.count !== 1) return;
      if (input.intent.paymentRequestId) {
        await tx.paymentRequest.updateMany({
          where: {
            id: input.intent.paymentRequestId,
            organizationId: input.integration.organizationId,
            status: { notIn: ["EXPIRED", "CANCELLED", "PAID"] },
          },
          data: input.retryable
            ? { status: "PENDING_VERIFICATION", failedAt: null }
            : { status: "FAILED", failedAt: new Date() },
        });
      }
      if (input.intent.providerAttemptId) {
        await tx.paymentProviderAttempt.update({
          where: { id_organizationId: { id: input.intent.providerAttemptId, organizationId: input.integration.organizationId } },
          data: {
            status: input.retryable ? "PENDING_VERIFICATION" : "FAILED",
            failureReason: input.reason.slice(0, 256),
          },
        });
      }
    });
  }

  async settleVerifiedPayment(input: PaymentSettlementInput): Promise<PaymentSettlementResult> {
    const settlementEventKey = `settlement:${input.idempotencyKey}`;
    try {
      return await prisma.$transaction(async (tx) => {
      const priorEvent = await tx.ussdCallbackEvent.findUnique({ where: { idempotencyKey: settlementEventKey } });
      if (priorEvent) return { kind: "DUPLICATE", notification: null };

      const intent = await tx.ussdPaymentIntent.findFirst({
        where: {
          id: input.intent.id,
          integrationId: input.integration.id,
          organizationId: input.integration.organizationId,
        },
        include: {
          paymentRequest: true,
          order: {
            include: {
              guestCustomer: { select: { phone: true } },
            },
          },
        },
      });
      if (!intent) throw new Error("PAYMENT_INTENT_NOT_FOUND");

      // Serialize a retail cancellation against settlement. The original
      // projection can be stale if an operator cancelled the order while the
      // provider verification was running.
      if (intent.orderId && intent.order?.retailCheckoutKey) {
        await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${intent.orderId} FOR UPDATE`;
      }
      const currentRetailOrder = intent.order?.retailCheckoutKey && intent.orderId
        ? await tx.order.findUnique({ where: { id: intent.orderId }, select: { status: true, paymentStatus: true, retailPaymentDeadlineAt: true } })
        : null;
      const currentPaymentRequest = intent.paymentRequestId
        ? await tx.paymentRequest.findUnique({ where: { id: intent.paymentRequestId }, select: { status: true } })
        : null;
      const deadlineElapsed = Boolean(currentRetailOrder?.retailPaymentDeadlineAt && currentRetailOrder.retailPaymentDeadlineAt <= new Date());
      const expiredAtDeadline = deadlineElapsed && intent.orderId
        ? await expireRetailOrderAfterPaymentDeadlineTx(tx, intent.orderId, new Date())
        : false;
      const cancelledRetailOrder = Boolean(currentRetailOrder && ["CANCELLED", "REFUNDED"].includes(currentRetailOrder.status));

      if (intent.status === "SETTLED") {
        await tx.ussdCallbackEvent.create({
          data: {
            organizationId: input.integration.organizationId,
            integrationId: input.integration.id,
            paymentIntentId: intent.id,
            idempotencyKey: settlementEventKey,
            sessionIdHash: input.sessionIdHash,
            mobileHash: input.mobileHash,
            callHash: input.callHash,
            rrnHash: input.rrnHash,
            outcome: "DUPLICATE",
          },
        });
        return { kind: "DUPLICATE", notification: null };
      }

      if (!intent.paymentRequest) throw new Error("PAYMENT_REQUEST_NOT_FOUND");
      if (cancelledRetailOrder || expiredAtDeadline || ["EXPIRED", "CANCELLED", "PAID"].includes(currentPaymentRequest?.status ?? intent.paymentRequest.status)) {
        const reconciliationStatus = cancelledRetailOrder ? "CANCELLED" : expiredAtDeadline ? "EXPIRED" : (currentPaymentRequest?.status ?? intent.paymentRequest.status);
        const claim = await tx.ussdPaymentIntent.updateMany({
          where: { id: intent.id, status: { notIn: ["VERIFIED", "SETTLED"] } },
          data: {
            status: "VERIFIED",
            providerFactorId: input.providerFactorId,
            rrn: input.rrn,
            providerResult: input.providerResult.slice(0, 64),
            verifiedAt: new Date(),
          },
        });
        if (claim.count !== 1) return { kind: "DUPLICATE", notification: null };
        if (intent.providerAttemptId) {
          await tx.paymentProviderAttempt.update({
            where: { id_organizationId: { id: intent.providerAttemptId, organizationId: input.integration.organizationId } },
            data: {
              status: "VERIFIED",
              providerFactorId: input.providerFactorId,
              rrn: input.rrn,
              providerResult: input.providerResult.slice(0, 64),
              verificationEvidence: {
                provider: "INOTI_USSD",
                verification: "GetPayments",
                amountRial: intent.amountRial.toString(),
                reconciliationRequired: true,
                paymentRequestStatus: reconciliationStatus,
              },
              verifiedAt: new Date(),
            },
          });
        }
        await tx.ussdCallbackEvent.create({
          data: {
            organizationId: input.integration.organizationId,
            integrationId: input.integration.id,
            paymentIntentId: intent.id,
            idempotencyKey: settlementEventKey,
            sessionIdHash: input.sessionIdHash,
            mobileHash: input.mobileHash,
            callHash: input.callHash,
            rrnHash: input.rrnHash,
            outcome: "ACCEPTED",
            errorCode: `RECONCILIATION_REQUIRED_${reconciliationStatus}`,
          },
        });
        await tx.auditLog.create({
          data: {
            action: "CHANGE_STATUS",
            entityType: "PaymentRequest",
            entityId: intent.paymentRequest.id,
            description: "Verified iNoti payment requires reconciliation",
            previousValue: { status: reconciliationStatus },
            newValue: { status: reconciliationStatus, providerVerified: true, settlementApplied: false },
            organizationId: input.integration.organizationId,
            organizationSlug: input.integration.organizationSlug,
          },
        });
        return {
          kind: "RECONCILIATION_REQUIRED",
          notification: null,
          requestStatus: reconciliationStatus as "EXPIRED" | "CANCELLED" | "PAID",
        };
      }

      const previousStatus = intent.order?.paymentStatus ?? null;
      const claim = await tx.ussdPaymentIntent.updateMany({
        where: { id: intent.id, status: { not: "SETTLED" } },
        data: {
          status: "SETTLED",
          providerFactorId: input.providerFactorId,
          rrn: input.rrn,
          providerResult: input.providerResult.slice(0, 64),
          verifiedAt: new Date(),
          settledAt: new Date(),
        },
      });
      if (claim.count !== 1) return { kind: "DUPLICATE", notification: null };
      if (intent.paymentRequestId) {
        await tx.paymentRequest.update({
          where: { id_organizationId: { id: intent.paymentRequestId, organizationId: input.integration.organizationId } },
          data: {
            status: "PAID",
            providerReference: input.providerFactorId,
            paidAt: new Date(),
          },
        });
      }
      if (intent.providerAttemptId) {
        await tx.paymentProviderAttempt.update({
          where: { id_organizationId: { id: intent.providerAttemptId, organizationId: input.integration.organizationId } },
          data: {
            status: "VERIFIED",
            providerFactorId: input.providerFactorId,
            rrn: input.rrn,
            providerResult: input.providerResult.slice(0, 64),
            verificationEvidence: {
              provider: "INOTI_USSD",
              verification: "GetPayments",
              amountRial: intent.amountRial.toString(),
            },
            verifiedAt: new Date(),
          },
        });
      }
      if (intent.order) await tx.order.update({
        where: { id: intent.orderId },
        data: {
          paymentStatus: "COMPLETED",
          paymentMethod: "INOTI_USSD",
          paymentId: input.providerFactorId,
          paidAt: new Date(),
          payment: {
            upsert: {
              create: {
                amount: intent.order.total,
                method: "INOTI_USSD",
                status: "COMPLETED",
                transactionId: input.providerFactorId,
                metadata: { provider: "INOTI_USSD", merchantFactorId: intent.merchantFactorId },
              },
              update: {
                status: "COMPLETED",
                method: "INOTI_USSD",
                transactionId: input.providerFactorId,
                metadata: { provider: "INOTI_USSD", merchantFactorId: intent.merchantFactorId },
              },
            },
          },
        },
      });
      if (intent.order && previousStatus !== "COMPLETED") {
        await tx.paymentEvent.create({
          data: {
            orderId: intent.orderId,
            previousStatus: previousStatus!,
            newStatus: "COMPLETED",
            method: "INOTI_USSD",
            amount: intent.order.total,
            transactionId: input.providerFactorId,
            note: "Verified iNoti USSD payment",
          },
        });
      }
      await tx.ussdCallbackEvent.create({
        data: {
          organizationId: input.integration.organizationId,
          integrationId: input.integration.id,
          paymentIntentId: intent.id,
          idempotencyKey: settlementEventKey,
          sessionIdHash: input.sessionIdHash,
          mobileHash: input.mobileHash,
          callHash: input.callHash,
          rrnHash: input.rrnHash,
          outcome: "ACCEPTED",
        },
      });
      await tx.auditLog.create({
        data: {
          action: "CHANGE_STATUS",
          entityType: "UssdPaymentIntent",
          entityId: intent.id,
          description: "iNoti USSD payment verified and settled",
          previousValue: { paymentStatus: previousStatus, paymentRequestStatus: intent.paymentRequest.status },
          newValue: { paymentStatus: intent.order ? "COMPLETED" : null, paymentRequestStatus: "PAID", provider: "INOTI_USSD", merchantFactorId: intent.merchantFactorId },
          organizationId: input.integration.organizationId,
          organizationSlug: input.integration.organizationSlug,
        },
      });

      return {
        kind: "SETTLED",
        notification: !intent.order || previousStatus === "COMPLETED" ? null : {
          intentId: intent.id,
          organizationId: input.integration.organizationId,
          orderId: intent.order.id,
          orderNumber: intent.order.orderNumber,
          previousStatus: previousStatus!,
          customerId: intent.order.customerId,
          guestCustomerId: intent.order.guestCustomerId,
          guestPhone: intent.order.guestCustomer?.phone ?? null,
        },
        };
      }, { maxWait: 10_000, timeout: 10_000 });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const winner = await prisma.ussdCallbackEvent.findUnique({ where: { idempotencyKey: settlementEventKey } });
        if (winner) return { kind: "DUPLICATE", notification: null };
      }
      throw error;
    }
  }

  async markNotificationAttempted(intentId: string) {
    await prisma.ussdPaymentIntent.update({ where: { id: intentId }, data: { notificationAttemptedAt: new Date() } });
  }
}

export const prismaUssdIntegrationRepository = new PrismaUssdIntegrationRepository();
