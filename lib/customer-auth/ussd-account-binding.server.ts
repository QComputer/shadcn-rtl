import "server-only";
import { randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { normalizeIranianMobile } from "@/lib/integrations/inoti-ussd/parser";
import { customerAuthDigest } from "./crypto";

type Actor = { kind: "customer"; userId: string; sessionId: string; organizationId: string; origin: string };
export type StaffActor = { kind: "staff"; userId: string; sessionId: string; organizationId: string | null; origin: string };
export type BindingActor = Actor | StaffActor;

/** Stable, deterministic challenge binding for a stateless staff session (no server-side staff session id exists). */
export function staffBindingSessionId(userId: string, organizationId: string | null) {
  return `staff:${userId}:${organizationId ?? "global"}`;
}

/** Typed conflict returned instead of a generic failure when the phone or the account is already bound elsewhere. Never auto-merges. */
export class CustomerUssdBindingConflictError extends Error {
  constructor(readonly code: "PHONE_BOUND_OTHER" | "USER_HAS_DIFFERENT_PHONE") { super(code); }
}

/** Implement only with provider-authenticated evidence that includes the challenge correlation. */
export interface CustomerUssdProofVerifier {
  verify(evidence: unknown): Promise<{ challengeId: string; phone: string } | null>;
}

export class CustomerUssdBindingError extends Error {
  constructor() { super("CUSTOMER_USSD_BINDING_UNAVAILABLE"); }
}

const privilegedRoles = ["SUPER_ADMIN", "ADMIN", "MANAGER", "STAFF", "DRIVER"] as const;
const safeCustomer = {
  role: "CUSTOMER" as const, isActive: true, isTeamMember: false, deletedAt: null,
  memberOf: { none: { isActive: true, role: { in: [...privilegedRoles] } } },
};
const tag = "ussd-account-bind:v1:";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const codeDigest = (secret: string, code: string) => customerAuthDigest(`ussd-bind-code:${code}`, secret);
export function customerUssdBindDialPath() {
  const path = process.env.INOTI_USSD_BIND_DIAL_PATH ?? "";
  return /^[0-9]{3,16}(?:\*[0-9]{1,16}){0,4}$/.test(path) ? path : null;
}

function binding(secret: string, actor: BindingActor, id: string, phone: string) {
  return tag + customerAuthDigest(JSON.stringify([id, phone, actor.userId, actor.sessionId, actor.organizationId, actor.origin]), secret);
}

function equal(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

async function requireActor(tx: Prisma.TransactionClient, actor: BindingActor, now: Date) {
  if (actor.kind === "customer") {
    const session = await tx.customerPhoneSession.findFirst({ where: {
      id: actor.sessionId, userId: actor.userId, organizationId: actor.organizationId,
      revokedAt: null, expiresAt: { gt: now }, user: safeCustomer,
      organization: { isActive: true, deletedAt: null, isPlatformOwner: false },
    }, select: { id: true } });
    if (!session) throw new CustomerUssdBindingError();
    return;
  }
  // Staff / superadmin bind their own phone under their staff session (stateless JWT).
  const user = await tx.user.findFirst({ where: { id: actor.userId, isActive: true, deletedAt: null }, select: { role: true } });
  if (!user) throw new CustomerUssdBindingError();
  if (actor.organizationId === null) {
    if (user.role !== "SUPER_ADMIN") throw new CustomerUssdBindingError();
    return;
  }
  const membership = await tx.organizationMember.findFirst({ where: {
    userId: actor.userId, organizationId: actor.organizationId, isActive: true,
    organization: { isActive: true, deletedAt: null },
  }, select: { id: true } });
  if (!membership) throw new CustomerUssdBindingError();
}

/** Internal staging contract. No public route or provider implementation is enabled here. */
export class CustomerUssdAccountBinding {
  constructor(private readonly db: PrismaClient, private readonly secret: string, private readonly verifier: CustomerUssdProofVerifier) {}

  async issue(actor: BindingActor, rawPhone: string) {
    const phone = normalizeIranianMobile(rawPhone);
    if (!phone || this.secret.length < 32) throw new CustomerUssdBindingError();
    const id = randomUUID();
    const code = String(randomInt(0, 1_000_000_000)).padStart(9, "0") + String(randomInt(0, 1_000_000)).padStart(6, "0");
    return this.db.$transaction(async tx => {
      const now = new Date();
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`identity:${phone}`}, 0))::text`;
      await requireActor(tx, actor, now);
      const recent = await tx.customerAccessLink.count({ where: { phone, source: "USSD_PHONE_BIND", createdAt: { gt: new Date(now.getTime() - 900_000) } } });
      if (recent >= 5) throw new CustomerUssdBindingError();
      const expiresAt = new Date(now.getTime() + 300_000);
      // The tagged digest cannot be consumed by the legacy OTP or token flows.
      await tx.customerAccessLink.create({ data: {
        id, phone, organizationId: actor.organizationId, origin: actor.origin, source: "USSD_PHONE_BIND",
        tokenDigest: codeDigest(this.secret, code),
        otpCodeHash: binding(this.secret, actor, id, phone), expiresAt, otpExpiresAt: expiresAt,
      } });
      return { challengeId: id, code, expiresAt };
    });
  }

  async complete(actor: BindingActor, evidence: unknown) {
    if (this.secret.length < 32) throw new CustomerUssdBindingError();
    const proof = await this.verifier.verify(evidence);
    const phone = proof && normalizeIranianMobile(proof.phone);
    if (!proof || !phone || !uuid.test(proof.challengeId)) throw new CustomerUssdBindingError();
    try {
      return await this.db.$transaction(async tx => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`identity:${phone}`}, 0))::text`;
        await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${actor.userId} FOR UPDATE`;
        const now = new Date();
        await requireActor(tx, actor, now);
        const link = await tx.customerAccessLink.findUnique({ where: { id: proof.challengeId } });
        if (!link || link.source !== "USSD_PHONE_BIND" || link.phone !== phone ||
          link.organizationId !== actor.organizationId || link.origin !== actor.origin || link.consumedAt ||
          link.expiresAt <= now || !link.otpCodeHash || !equal(link.otpCodeHash, binding(this.secret, actor, link.id, phone))) {
          throw new CustomerUssdBindingError();
        }
        const identities = await tx.userPhoneIdentity.findMany({ where: { OR: [{ phone }, { userId: actor.userId }] } });
        if (identities.some(identity => identity.phone !== phone || identity.userId !== actor.userId)) {
          const phoneBoundToOther = identities.some(identity => identity.phone === phone && identity.userId !== actor.userId);
          throw new CustomerUssdBindingConflictError(phoneBoundToOther ? "PHONE_BOUND_OTHER" : "USER_HAS_DIFFERENT_PHONE");
        }
        const consumed = await tx.customerAccessLink.updateMany({ where: { id: link.id, consumedAt: null, expiresAt: { gt: now } }, data: { consumedAt: now } });
        if (consumed.count !== 1) throw new CustomerUssdBindingError();
        if (!identities.length) await tx.userPhoneIdentity.create({ data: { phone, userId: actor.userId, verifiedAt: now } });
        return { verified: true as const };
      }, { maxWait: 5000, timeout: 10000 });
    } catch (error) {
      if (error instanceof CustomerUssdBindingConflictError) throw error;
      throw new CustomerUssdBindingError();
    }
  }
}

/** Called only after the iNoti secure envelope has been authenticated and replay-claimed. */
export async function recordVerifiedUssdBinding(db: PrismaClient, secret: string, code: string, rawPhone: string) {
  const phone = normalizeIranianMobile(rawPhone);
  if (!phone || !/^\d{15}$/.test(code) || secret.length < 32) return false;
  const now = new Date();
  const result = await db.customerAccessLink.updateMany({ where: {
    tokenDigest: codeDigest(secret, code), source: "USSD_PHONE_BIND", phone,
    consumedAt: null, otpConsumedAt: null, expiresAt: { gt: now },
  }, data: { otpConsumedAt: now } });
  return result.count === 1;
}

export function recordedUssdBinding(db: PrismaClient, secret: string) {
  return new CustomerUssdAccountBinding(db, secret, { verify: async evidence => {
    if (typeof evidence !== "string" || !uuid.test(evidence)) return null;
    const link = await db.customerAccessLink.findFirst({ where: {
      id: evidence, source: "USSD_PHONE_BIND", otpConsumedAt: { not: null }, consumedAt: null, expiresAt: { gt: new Date() },
    }, select: { id: true, phone: true } });
    return link ? { challengeId: link.id, phone: link.phone } : null;
  } });
}
