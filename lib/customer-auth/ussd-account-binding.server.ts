import "server-only";
import { randomUUID, timingSafeEqual } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { normalizeIranianMobile } from "@/lib/integrations/inoti-ussd/parser";
import { customerAuthDigest } from "./crypto";

type Actor = { userId: string; sessionId: string; organizationId: string; origin: string };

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

function binding(secret: string, actor: Actor, id: string, phone: string) {
  return tag + customerAuthDigest(JSON.stringify([id, phone, actor.userId, actor.sessionId, actor.organizationId, actor.origin]), secret);
}

function equal(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

async function requireActor(tx: Prisma.TransactionClient, actor: Actor, now: Date) {
  const session = await tx.customerPhoneSession.findFirst({ where: {
    id: actor.sessionId, userId: actor.userId, organizationId: actor.organizationId,
    revokedAt: null, expiresAt: { gt: now }, user: safeCustomer,
    organization: { isActive: true, deletedAt: null, isPlatformOwner: false },
  }, select: { id: true } });
  if (!session) throw new CustomerUssdBindingError();
}

/** Internal staging contract. No public route or provider implementation is enabled here. */
export class CustomerUssdAccountBinding {
  constructor(private readonly db: PrismaClient, private readonly secret: string, private readonly verifier: CustomerUssdProofVerifier) {}

  async issue(actor: Actor, rawPhone: string) {
    const phone = normalizeIranianMobile(rawPhone);
    if (!phone || this.secret.length < 32) throw new CustomerUssdBindingError();
    const id = randomUUID();
    return this.db.$transaction(async tx => {
      const now = new Date();
      await requireActor(tx, actor, now);
      const expiresAt = new Date(now.getTime() + 300_000);
      // The tagged digest cannot be consumed by the legacy OTP or token flows.
      await tx.customerAccessLink.create({ data: {
        id, phone, organizationId: actor.organizationId, origin: actor.origin, source: "USSD_PHONE_BIND",
        tokenDigest: customerAuthDigest(`ussd-bind-token:${id}`, this.secret),
        otpCodeHash: binding(this.secret, actor, id, phone), expiresAt, otpExpiresAt: expiresAt,
      } });
      return { challengeId: id, expiresAt };
    });
  }

  async complete(actor: Actor, evidence: unknown) {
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
        const identities = await tx.customerPhoneIdentity.findMany({ where: { OR: [{ phone }, { userId: actor.userId }] } });
        if (identities.some(identity => identity.phone !== phone || identity.userId !== actor.userId)) throw new CustomerUssdBindingError();
        const consumed = await tx.customerAccessLink.updateMany({ where: { id: link.id, consumedAt: null, expiresAt: { gt: now } }, data: { consumedAt: now } });
        if (consumed.count !== 1) throw new CustomerUssdBindingError();
        if (!identities.length) await tx.customerPhoneIdentity.create({ data: { phone, userId: actor.userId, verifiedAt: now } });
        return { verified: true as const };
      }, { maxWait: 5000, timeout: 10000 });
    } catch { throw new CustomerUssdBindingError(); }
  }
}
