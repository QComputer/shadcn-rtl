import "server-only";
import type { Prisma, PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { normalizeIranianMobile } from "@/lib/integrations/inoti-ussd/parser";
import { normalizeDomainHost } from "@/lib/custom-domain-routing";
import { createCustomerAccessToken, customerAuthDigest, encryptCustomerAuthPayload } from "./crypto";
import { customerAuthSmsRuntimeAvailable } from "./sms-runtime.server";
import { guestClaimBinding, type GuestClaimScope } from "./guest-claim.contract";
import { completeGuestClaim, guestClaimEligible } from "./guest-claim.server";

export class CustomerPhoneAuthError extends Error {
  readonly code = "CUSTOMER_AUTH_UNAVAILABLE";
  constructor() { super("CUSTOMER_AUTH_UNAVAILABLE"); }
}
export interface CustomerPhoneAuthOptions {
  enabled?: boolean;
  /** Isolated test override; production requires both explicitly enabled gates. */
  guestClaimEnabled?: boolean;
  secret?: string;
  senderAvailable?: () => boolean;
  now?: () => Date;
  /** Trusted platform origins, supplied by server configuration, never request input. */
  platformOrigins?: string[];
}
export function customerPhoneAuthSenderAvailable() { return customerAuthSmsRuntimeAvailable(); }
export function customerPhoneAuthAvailable() {
  return process.env.CUSTOMER_PHONE_AUTH_ENABLED === "1" && (process.env.NEXTAUTH_SECRET?.length ?? 0) >= 32 && customerPhoneAuthSenderAvailable();
}
export function customerPhoneAuthAvailableWithoutSms() {
  return process.env.CUSTOMER_PHONE_AUTH_ENABLED === "1" && (process.env.NEXTAUTH_SECRET?.length ?? 0) >= 32;
}
const privilegedRoles = ["SUPER_ADMIN", "ADMIN", "MANAGER", "STAFF", "DRIVER"] as const;
const safeCustomer = {
  role: "CUSTOMER" as const, isActive: true, isTeamMember: false, deletedAt: null,
  memberOf: { none: { isActive: true, role: { in: [...privilegedRoles] } } },
};
async function database(db?: PrismaClient) { return db ?? (await import("@/lib/db")).prisma; }

function generateOtp(): string {
  const num = randomInt(0, 10000);
  return num.toString().padStart(4, "0");
}

function hashOtp(otp: string, secret: string): string {
  return customerAuthDigest(`otp:${otp}`, secret);
}

type PhoneAuthRequest = { phone: string; organizationId: string; origin: string; ip: string; source: "WEB" | "USSD"; idempotencyKey?: string };
type PhoneAuthConsume = { token?: string; otp?: string; phone?: string; organizationId?: string; origin: string };
export type CustomerVerificationPurpose = "PHONE_PROOF" | "ACCOUNT_SIGN_IN" | "ACCOUNT_ENROLL";
type ChallengePurpose = CustomerVerificationPurpose | "LEGACY" | "GUEST_RECORD_CLAIM";
type PurposeOtpInput = { challengeId: string; otp: string; phone: string; organizationId: string; origin: string };
type ChallengeScope = { id: string; phone: string; organizationId: string; origin: string };
const purposeTag = (purpose: Exclude<ChallengePurpose, "LEGACY">, binding?: string) =>
  purpose === "GUEST_RECORD_CLAIM" ? `g3:v1:${purpose}:${binding}:` : `g3:v1:${purpose}:`;
function challengeHash(otp: string, secret: string, purpose: ChallengePurpose, scope: ChallengeScope, binding?: string) {
  if (purpose === "LEGACY") return hashOtp(otp, secret);
  const fields = ["g3:v1", purpose, scope.id, scope.phone, scope.organizationId, scope.origin, otp];
  if (purpose === "GUEST_RECORD_CLAIM") fields.push(binding ?? "");
  return purposeTag(purpose, binding) + customerAuthDigest(JSON.stringify(fields), secret);
}
function matchesPurpose(hash: string | null | undefined, purpose: ChallengePurpose, binding?: string) {
  if (purpose === "LEGACY") return typeof hash === "string" && /^[a-f0-9]{64}$/.test(hash);
  return typeof hash === "string" && hash.startsWith(purposeTag(purpose, binding)) && /^[a-f0-9]{64}$/.test(hash.slice(purposeTag(purpose, binding).length));
}

export class CustomerPhoneAuthService {
  constructor(private readonly db?: PrismaClient, private readonly options: CustomerPhoneAuthOptions = {}) {}
  private now() { return this.options.now?.() ?? new Date(); }
  private secret() { return this.options.secret ?? process.env.NEXTAUTH_SECRET ?? ""; }
  private enabled() { return this.options.enabled ?? process.env.CUSTOMER_PHONE_AUTH_ENABLED === "1"; }
  private async destination(tx: Prisma.TransactionClient, organizationId: string | undefined, origin: string) {
    let url: URL;
    try { url = new URL(origin); } catch { throw new CustomerPhoneAuthError(); }
    const localHttp = url.protocol === "http:" && process.env.NODE_ENV !== "production" && (["localhost", "127.0.0.1"].includes(url.hostname) || url.hostname.endsWith(".localhost"));
    if (url.origin !== origin || url.username || url.password || (url.protocol !== "https:" && !localHttp)) throw new CustomerPhoneAuthError();
    if (!organizationId) return null;
    const organization = await tx.organization.findFirst({ where: { id: organizationId, isActive: true, deletedAt: null }, select: { id: true, slug: true, locale: true } });
    if (!organization) throw new CustomerPhoneAuthError();
    if (this.options.platformOrigins?.includes(origin)) return organization;
    const domain = await tx.organizationDomain.findFirst({ where: { organizationId, normalizedDomain: normalizeDomainHost(url.hostname), status: "ACTIVE", providerVerified: true, dnsConfigured: true, sslReady: true, deletedAt: null, disabledAt: null, removedAt: null }, select: { id: true } });
    if (!domain) throw new CustomerPhoneAuthError();
    return organization;
  }

  async request(input: PhoneAuthRequest): Promise<{ accepted: true; requiresOtp?: boolean }> {
    return this.requestForPurpose(input, "LEGACY", randomUUID());
  }

  /** USSD-only: generate an OTP, store it hashed, and return it for on-screen display.
   *  No SMS is sent; the user enters the OTP on the website to register/login. */
  async requestUssdOtp(input: PhoneAuthRequest): Promise<{ accepted: true; otp: string }> {
    const phone = normalizeIranianMobile(input.phone);
    if (!phone || !this.enabled() || !(this.options.secret ?? process.env.NEXTAUTH_SECRET ?? "").length || (this.options.secret ?? process.env.NEXTAUTH_SECRET ?? "").length < 32 || !input.ip || input.ip.length > 256) {
      throw new CustomerPhoneAuthError();
    }
    const secret = this.secret();
    const db = await database(this.db);
    let issuedOtp = "";
    await db.$transaction(async (tx) => {
      const now = this.now();
      // 60-second resend cooldown: do not issue a new OTP if an unconsumed
      // link for the same phone was created within the last 60s.
      const cooldownWindow = new Date(now.getTime() - 60_000);
      const recentLink = await tx.customerAccessLink.findFirst?.({
        where: { phone, consumedAt: null, createdAt: { gt: cooldownWindow } },
        select: { id: true },
      });
      if (recentLink) throw new CustomerPhoneAuthError();
      const destination = await this.destination(tx, input.organizationId, input.origin).catch(() => null);
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`identity:${phone}`}, 0))::text`;
      const issuanceKey = input.idempotencyKey ? customerAuthDigest(`${input.source}:${input.organizationId}:${phone}:${input.idempotencyKey}`, secret) : null;
      const keys = [
        { key: `phone:${customerAuthDigest(phone, secret)}`, limit: 3 },
        { key: `ip:${customerAuthDigest(input.ip, secret)}`, limit: 15 },
        { key: `org:${input.organizationId}`, limit: 100 },
      ].sort((a, b) => a.key.localeCompare(b.key));
      for (const item of keys) await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${item.key}, 0))::text`;
      if (issuanceKey && await tx.customerAccessLink.findUnique({ where: { issuanceKey }, select: { id: true } })) {
        // Already issued; return accepted without new OTP
        throw new CustomerPhoneAuthError();
      }
      const windowStart = new Date(Math.floor(now.getTime() / 900_000) * 900_000);
      for (const item of keys) {
        const counter = await tx.customerPhoneAuthQuota.findUnique({ where: { key_windowStart: { key: item.key, windowStart } } });
        if ((counter?.count ?? 0) >= item.limit) throw new CustomerPhoneAuthError();
      }
      for (const item of keys) await tx.customerPhoneAuthQuota.upsert({ where: { key_windowStart: { key: item.key, windowStart } }, create: { key: item.key, windowStart, count: 1 }, update: { count: { increment: 1 } } });
      await tx.customerAccessLink.updateMany({ where: { phone, organizationId: input.organizationId, origin: input.origin, source: { not: "USSD_PHONE_BIND" }, consumedAt: null, otpCodeHash: { not: null }, expiresAt: { gt: now } }, data: { expiresAt: now, otpExpiresAt: now } });
      const otp = generateOtp();
      issuedOtp = otp;
      const id = randomUUID();
      const token = createCustomerAccessToken();
      await tx.customerAccessLink.create({
        data: {
          id, phone, organizationId: null, origin: input.origin, source: input.source,
          tokenDigest: customerAuthDigest(token, secret), issuanceKey,
          expiresAt: new Date(now.getTime() + 300_000), createdAt: now,
          otpCodeHash: hashOtp(otp, secret), otpExpiresAt: new Date(now.getTime() + 300_000), otpAttempts: 0,
        },
      });
    }, { maxWait: 5000, timeout: 10_000 });
    if (!issuedOtp) throw new CustomerPhoneAuthError();
    return { accepted: true, otp: issuedOtp };
  }


  /** Internal G3 contract only. Always return a fresh opaque ID, even when issuance is suppressed.
   * Future HTTP callers must bind this to the current flow and never infer issuance/delivery from it. */
  async requestVerification(input: Omit<PhoneAuthRequest, "source" | "idempotencyKey">, purpose: CustomerVerificationPurpose) {
    const challengeId = randomUUID();
    if (purpose === "PHONE_PROOF" || purpose === "ACCOUNT_SIGN_IN" || purpose === "ACCOUNT_ENROLL") {
      await this.requestForPurpose({ ...input, source: "WEB", idempotencyKey: undefined }, purpose, challengeId);
    }
    return { accepted: true as const, challengeId };
  }

  private guestClaimEnabled() {
    return this.options.guestClaimEnabled ?? (process.env.CUSTOMER_GUEST_CLAIM_ENABLED === "1" && process.env.CUSTOMER_PROGRESSIVE_ENROLLMENT_ENABLED === "1");
  }

  /** Internal record-bound challenge. No public endpoint or bearer proof. */
  async requestGuestClaim(scope: GuestClaimScope, ip: string) {
    const challengeId = randomUUID();
    const binding = this.guestClaimEnabled() && (scope.kind !== "HOTEL" || process.env.HOTEL_GUEST_RESERVATION_CLAIM_ENABLED === "1") ? guestClaimBinding(scope, this.secret()) : null;
    if (binding) await this.requestForPurpose({ phone: scope.phone, organizationId: scope.organizationId, origin: scope.origin, ip, source: "WEB" },
      "GUEST_RECORD_CLAIM", challengeId, { scope, binding });
    return { accepted: true as const, challengeId };
  }

  /** The explicit claim and OTP consumption commit or roll back together. */
  async claimGuestRecord(scope: GuestClaimScope, challengeId: string, otp: string) {
    const binding = this.guestClaimEnabled() && (scope.kind !== "HOTEL" || process.env.HOTEL_GUEST_RESERVATION_CLAIM_ENABLED === "1") ? guestClaimBinding(scope, this.secret()) : null;
    if (!binding) throw new CustomerPhoneAuthError();
    return this.consumeForPurpose({ phone: scope.phone, organizationId: scope.organizationId, origin: scope.origin, otp },
      "GUEST_RECORD_CLAIM", challengeId, async (tx, _link, now) => {
        const result = await completeGuestClaim(tx, scope, now, this.secret());
        if (!result) throw new CustomerPhoneAuthError();
        return result;
      }, binding);
  }

  private async requestForPurpose(input: PhoneAuthRequest, purpose: ChallengePurpose, id: string, guestClaim?: { scope: GuestClaimScope; binding: string }): Promise<{ accepted: true }> {
    const accepted = { accepted: true as const };
    const phone = normalizeIranianMobile(input.phone);
    if (!phone || !this.enabled() || !(this.options.senderAvailable ?? customerPhoneAuthSenderAvailable)()) return accepted;
    const secret = this.secret();
    if (secret.length < 32 || !input.ip || input.ip.length > 256 || (input.idempotencyKey?.length ?? 0) > 256) return accepted;
    try {
      const db = await database(this.db);
      await db.$transaction(async tx => {
      const destination = await this.destination(tx, input.organizationId, input.origin).catch(() => null);
        // Serialize issuance and consumption for this phone before checking quota or challenge state.
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`identity:${phone}`}, 0))::text`;
        const issuanceKey = input.idempotencyKey ? customerAuthDigest(`${input.source}:${input.organizationId}:${phone}:${input.idempotencyKey}`, secret) : null;
        const keys = [
          { key: `phone:${customerAuthDigest(phone, secret)}`, limit: 3 },
          { key: `ip:${customerAuthDigest(input.ip, secret)}`, limit: 15 },
          { key: `org:${input.organizationId}`, limit: 100 },
        ].sort((a, b) => a.key.localeCompare(b.key));
        for (const item of keys) await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${item.key}, 0))::text`;
        const now = this.now();
        if (purpose === "GUEST_RECORD_CLAIM" && (!guestClaim || !await guestClaimEligible(tx, guestClaim.scope, now, this.secret()))) return;
        if (issuanceKey && await tx.customerAccessLink.findUnique({ where: { issuanceKey }, select: { id: true } })) return;
        // 60-second resend cooldown: do not issue a new OTP if an unconsumed
        // link for the same phone+org+origin was created within the last 60s.
        const cooldownWindow = new Date(now.getTime() - 60_000);
        const recentLink = await tx.customerAccessLink.findFirst?.({
          where: {
            phone,
            organizationId: input.organizationId,
            origin: input.origin,
            source: { not: "USSD_PHONE_BIND" },
            consumedAt: null,
            createdAt: { gt: cooldownWindow },
          },
          select: { id: true },
        });
        if (recentLink) return;
        const windowStart = new Date(Math.floor(now.getTime() / 900_000) * 900_000);
        for (const item of keys) {
          const counter = await tx.customerPhoneAuthQuota.findUnique({ where: { key_windowStart: { key: item.key, windowStart } } });
          if ((counter?.count ?? 0) >= item.limit) return;
        }
        for (const item of keys) await tx.customerPhoneAuthQuota.upsert({ where: { key_windowStart: { key: item.key, windowStart } }, create: { key: item.key, windowStart, count: 1 }, update: { count: { increment: 1 } } });
        // Reissuing an OTP supersedes older OTP challenges in this exact origin/tenant scope.
        // Never revive an older still-valid code after consuming the replacement.
        await tx.customerAccessLink.updateMany({ where: { phone, organizationId: input.organizationId, origin: input.origin, source: { not: "USSD_PHONE_BIND" }, consumedAt: null, otpCodeHash: { not: null }, expiresAt: { gt: now } }, data: { expiresAt: now, otpExpiresAt: now } });
        const otp = generateOtp();
        const token = createCustomerAccessToken();
        const locale = destination && ["fa", "en", "ar"].includes(destination.locale) ? destination.locale : "fa";
        const url = new URL(`/${locale}/login/phone`, input.origin);
        url.searchParams.set("organization", destination.slug);
        url.hash = new URLSearchParams({ token }).toString();
        await tx.customerAccessLink.create({ data: { id, phone, organizationId: input.organizationId, origin: input.origin, source: input.source, tokenDigest: customerAuthDigest(token, secret), issuanceKey, expiresAt: new Date(now.getTime() + 300_000), createdAt: now, otpCodeHash: challengeHash(otp, secret, purpose, { id, phone, organizationId: input.organizationId, origin: input.origin }, guestClaim?.binding), otpExpiresAt: new Date(now.getTime() + 120_000), otpAttempts: 0, smsOutbox: { create: { encryptedPayload: encryptCustomerAuthPayload({ phone, url: `OTP:${otp}` }, secret, id), nextAttemptAt: now } } } });
      }, { maxWait: 5000, timeout: 10_000 });
    } catch (error) {
      if (!(error instanceof CustomerPhoneAuthError)) console.warn("CUSTOMER_PHONE_AUTH_REQUEST_FAILED");
    }
    return accepted;
  }
  /** Compatibility only: existing WEB/USSD sign-in still supports old account creation.
   * Do not use this method in a progressive enrollment or guest ownership flow. */
  async consume(input: PhoneAuthConsume) {
    return this.consumeForPurpose(input, "LEGACY", undefined, (tx, link, now) => this.completeAccount(tx, link, now, "LEGACY", input.organizationId));
  }

  /** Verifies contact control only. Result is server-local evidence, not a session or bearer grant.
   * G3-B must bind specific guest records and consume proof atomically in its own design. */
  async verifyPhone(input: PurposeOtpInput) {
    return this.consumeForPurpose(input, "PHONE_PROOF", input.challengeId, async (_tx, link, now) => ({
      purpose: "PHONE_PROOF" as const, challengeId: link.id, phone: link.phone,
      organizationId: link.organizationId, origin: link.origin, verifiedAt: now,
    }));
  }

  /** No implicit enrollment on sign-in; no implicit sign-in from an enrollment challenge. */
  async signInVerified(input: PurposeOtpInput) {
    return this.consumeForPurpose(input, "ACCOUNT_SIGN_IN", input.challengeId, (tx, link, now) => this.completeAccount(tx, link, now, "ACCOUNT_SIGN_IN"));
  }
  async enrollVerified(input: PurposeOtpInput & { enrollmentConfirmed: true }) {
    if (input.enrollmentConfirmed !== true) throw new CustomerPhoneAuthError();
    return this.consumeForPurpose(input, "ACCOUNT_ENROLL", input.challengeId, (tx, link, now) => this.completeAccount(tx, link, now, "ACCOUNT_ENROLL"));
  }

  private async consumeForPurpose<T>(input: PhoneAuthConsume, purpose: ChallengePurpose, challengeId: string | undefined, complete: (tx: Prisma.TransactionClient, link: ChallengeScope, now: Date) => Promise<T>, binding?: string): Promise<T> {
    if (purpose !== "LEGACY" && (!challengeId || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(challengeId) || !input.otp || input.token)) throw new CustomerPhoneAuthError();
    if (!this.enabled() || this.secret().length < 32) throw new CustomerPhoneAuthError();
    try {
      const db = await database(this.db);
      const result = await db.$transaction(async tx => {
        await this.destination(tx, input.organizationId, input.origin).catch(() => null);
        let link;
        let now: Date;
        const usingOtp = Boolean(input.otp);
        if (usingOtp) {
          const phone = normalizeIranianMobile(input.phone ?? "");
          if (input.phone && !phone) throw new CustomerPhoneAuthError();
          if (input.token) throw new CustomerPhoneAuthError();
          // The lock must precede the challenge read, including the attempt counter.
          if (phone) await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`identity:${phone}`}, 0))::text`;
          now = this.now();
          // Do not fall back to an older challenge when the latest is consumed or expired.
          // Phoneless USSD link is platform-level (org null): look it up by OTP hash only,
          // then bind the target org (from the request host) for membership/session.
          const lookupWhere = phone
            ? { organizationId: input.organizationId, origin: input.origin, source: { not: "USSD_PHONE_BIND" as const }, otpCodeHash: { not: null }, phone }
            : { source: { not: "USSD_PHONE_BIND" as const }, otpCodeHash: customerAuthDigest(`otp:${input.otp!.replace(/\s/g, "")}`, this.secret()) };
          link = await tx.customerAccessLink.findFirst({ where: lookupWhere, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
          if (!link || link.consumedAt || link.otpConsumedAt || link.expiresAt <= now || !link.otpExpiresAt || link.otpExpiresAt <= now || link.otpAttempts >= 3 || !link.otpCodeHash) throw new CustomerPhoneAuthError();
          // Never spend another purpose's attempts or revive a prior challenge.
          if (!matchesPurpose(link.otpCodeHash, purpose, binding) || (purpose !== "LEGACY" && link.id !== challengeId)) throw new CustomerPhoneAuthError();
          const code = input.otp.replace(/\s/g, "");
          const expectedHash = Buffer.from(link.otpCodeHash);
          const hash = Buffer.from(challengeHash(code, this.secret(), purpose, link, binding));
          if (!/^\d{4}$/.test(code) || expectedHash.length !== hash.length || !timingSafeEqual(expectedHash, hash)) {
            await tx.customerAccessLink.updateMany({ where: { id: link.id, otpAttempts: { lt: 3 }, consumedAt: null, otpConsumedAt: null, expiresAt: { gt: now }, otpExpiresAt: { gt: now } }, data: { otpAttempts: { increment: 1 } } });
            // Returning rather than throwing commits the failed attempt in this transaction.
            return null;
          }
        } else if (input.token && /^[A-Za-z0-9_-]{43}$/.test(input.token)) {
          const tokenDigest = customerAuthDigest(input.token, this.secret());
          const candidate = await tx.customerAccessLink.findUnique({ where: { tokenDigest } });
          if (!candidate || candidate.organizationId !== input.organizationId || candidate.origin !== input.origin) throw new CustomerPhoneAuthError();
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`identity:${candidate.phone}`}, 0))::text`;
          now = this.now();
          link = await tx.customerAccessLink.findUnique({ where: { tokenDigest } });
        } else {
          throw new CustomerPhoneAuthError();
        }
        if (!link || link.consumedAt || link.expiresAt <= now) throw new CustomerPhoneAuthError();
        if (input.phone && (link.organizationId !== input.organizationId || link.origin !== input.origin)) throw new CustomerPhoneAuthError();
        // A random compatibility token must never turn a tagged challenge into legacy sign-in.
        if (!usingOtp && (purpose !== "LEGACY" || (link.otpCodeHash != null && !matchesPurpose(link.otpCodeHash, "LEGACY")))) throw new CustomerPhoneAuthError();
        const claimed = await tx.customerAccessLink.updateMany({ where: { id: link.id, consumedAt: null, expiresAt: { gt: now }, ...(usingOtp ? { otpConsumedAt: null, otpExpiresAt: { gt: now }, otpAttempts: { lt: 3 } } : {}) }, data: { consumedAt: now, otpConsumedAt: now } });
        if (claimed.count !== 1) throw new CustomerPhoneAuthError();
        return complete(tx, link, now);
      }, { maxWait: 5000, timeout: 15_000, ...(purpose === "GUEST_RECORD_CLAIM" ? { isolationLevel: "Serializable" as const } : {}) });
      if (!result) throw new CustomerPhoneAuthError();
      return result;
    } catch (error) {
      if (!(error instanceof CustomerPhoneAuthError)) console.warn("CUSTOMER_PHONE_AUTH_CONSUME_FAILED");
      throw new CustomerPhoneAuthError();
    }
  }

  private async completeAccount(tx: Prisma.TransactionClient, link: ChallengeScope, now: Date, purpose: Exclude<ChallengePurpose, "PHONE_PROOF" | "GUEST_RECORD_CLAIM">, targetOrgId?: string) {
    const identity = await tx.customerPhoneIdentity.findUnique({ where: { phone: link.phone } });
    let user;
    if (identity) {
      if (purpose === "ACCOUNT_ENROLL") throw new CustomerPhoneAuthError();
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${identity.userId} FOR UPDATE`;
      user = await tx.user.findFirst({ where: { id: identity.userId, ...safeCustomer } });
      if (!user) throw new CustomerPhoneAuthError();
    } else {
      if (purpose === "ACCOUNT_SIGN_IN") throw new CustomerPhoneAuthError();
      const existing = await tx.user.findMany({
        where: { role: "CUSTOMER", isTeamMember: false, phone: { in: [link.phone, link.phone.slice(1), `98${link.phone.slice(1)}`, `+98${link.phone.slice(1)}`, `0098${link.phone.slice(1)}`] } },
        select: { id: true },
        take: 2,
      });
      if (existing.length > 1) throw new CustomerPhoneAuthError();
      if (existing.length === 1) {
        // Phone verified via USSD: link to the existing account instead of throwing.
        user = existing[0];
      } else {
        user = await tx.user.create({ data: { name: link.phone, phone: link.phone, password: await bcrypt.hash(createCustomerAccessToken(), 12), role: "CUSTOMER", isTeamMember: false } });
      }
      await tx.customerPhoneIdentity.create({ data: { phone: link.phone, userId: user.id, verifiedAt: now } });
    }
    // Signing in is not club consent. Absence of membership is valid; existing
    // explicit non-active restrictions remain fail-closed until a separate access policy exists.
    const orgId = targetOrgId ?? link.organizationId ?? undefined;
    if (orgId) {
      const membership = await tx.customerClubMembership.findUnique({ where: { organizationId_customerId: { organizationId: orgId, customerId: user.id } }, select: { status: true } });
      if (membership && membership.status !== "ACTIVE") throw new CustomerPhoneAuthError();
      if (!membership) {
        await tx.customerClubMembership.create({ data: { organizationId: orgId, customerId: user.id, status: "ACTIVE" } });
      }
    }
    const session = await tx.customerPhoneSession.create({ data: { userId: user.id, organizationId: orgId ?? null, expiresAt: new Date(now.getTime() + 30 * 86_400_000) } });
    return { id: user.id, name: user.name, password: user.password, locale: user.locale, theme: user.theme, phoneSessionId: session.id, organizationId: orgId ?? null };
  }
}

export const customerPhoneAuthService = new CustomerPhoneAuthService();

export async function validateCustomerPhoneSession(input: { sessionId: string; userId: string; organizationId?: string | null }, db?: PrismaClient) {
  try {
    const client = await database(db);
    const baseWhere: any = { id: input.sessionId, userId: input.userId, revokedAt: null, expiresAt: { gt: new Date() }, organization: { isActive: true, deletedAt: null } };
    if (input.organizationId) {
      baseWhere.organizationId = input.organizationId;
      baseWhere.user = { ...safeCustomer, customerClubMemberships: { none: { organizationId: input.organizationId, status: { not: "ACTIVE" } } } };
    }
    return !!await client.customerPhoneSession.findFirst({ where: baseWhere, select: { id: true } });
  } catch { console.warn("CUSTOMER_PHONE_AUTH_SESSION_CHECK_FAILED"); return false; }
}

/** Create a persisted tenant-bound session for an existing customer password login. */
export async function createCustomerPasswordSession(userId: string, organizationId: string, db?: PrismaClient) {
  try {
    const client = await database(db);
    return await client.$transaction(async tx => {
      const user = await tx.user.findFirst({ where: { id: userId, ...safeCustomer }, select: { id: true } });
      const organization = await tx.organization.findFirst({ where: { id: organizationId, isActive: true, deletedAt: null }, select: { id: true } });
      const membership = user && organization
        ? await tx.customerClubMembership.findUnique({ where: { organizationId_customerId: { organizationId, customerId: user.id } }, select: { status: true } })
        : null;
      if (!user || !organization || (membership && membership.status !== "ACTIVE")) throw new CustomerPhoneAuthError();
      const session = await tx.customerPhoneSession.create({
        data: { userId: user.id, organizationId, expiresAt: new Date(Date.now() + 30 * 86_400_000) },
        select: { id: true },
      });
      return session.id;
    }, { maxWait: 5000, timeout: 10_000 });
  } catch (error) {
    if (!(error instanceof CustomerPhoneAuthError)) console.warn("CUSTOMER_PASSWORD_SESSION_CREATE_FAILED");
    throw new CustomerPhoneAuthError();
  }
}

export async function revokeCustomerPhoneSession(input: { sessionId: string; userId: string }, db?: PrismaClient) {
  return (await database(db)).customerPhoneSession.updateMany({ where: { id: input.sessionId, userId: input.userId, revokedAt: null }, data: { revokedAt: new Date() } });
}
export async function revokeAllCustomerPhoneSessions(userId: string, db?: PrismaClient) {
  return (await database(db)).customerPhoneSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
}
