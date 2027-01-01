import test from "node:test";
import assert from "node:assert/strict";
import type { PrismaClient } from "@prisma/client";
import {
  CustomerUssdAccountBinding,
  CustomerUssdBindingConflictError,
  CustomerUssdBindingError,
  staffBindingSessionId,
} from "../../lib/customer-auth/ussd-account-binding.server";

type FixtureOptions = {
  role: "SUPER_ADMIN" | "ADMIN" | "MANAGER" | "STAFF" | "DRIVER";
  organizationId: string | null;
  memberOf?: boolean;
  existingIdentity?: { phone: string; userId: string };
};

function fixture(options: FixtureOptions) {
  const links = new Map<string, Record<string, unknown>>();
  const identities: Array<{ phone: string; userId: string; verifiedAt?: Date }> = [];
  if (options.existingIdentity) identities.push(options.existingIdentity);
  const actor = {
    kind: "staff" as const,
    userId: "staff-1",
    sessionId: staffBindingSessionId("staff-1", options.organizationId),
    organizationId: options.organizationId,
    origin: "https://tenant.example",
  };
  const tx = {
    $queryRaw: async () => [],
    user: { findFirst: async () => ({ role: options.role }) },
    organizationMember: { findFirst: async () => (options.memberOf === false ? null : { id: "member-1" }) },
    customerAccessLink: {
      count: async () => 0,
      create: async ({ data }: { data: Record<string, unknown> }) => { links.set(String(data.id), data); return data; },
      findUnique: async ({ where }: { where: { id: string } }) => links.get(where.id) ?? null,
      updateMany: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const link = links.get(where.id);
        if (!link || link.consumedAt) return { count: 0 };
        Object.assign(link, data);
        return { count: 1 };
      },
    },
    userPhoneIdentity: {
      findMany: async ({ where }: { where: { OR: Array<{ phone?: string; userId?: string }> } }) =>
        identities.filter(identity => where.OR.some(query => query.phone === identity.phone || query.userId === identity.userId)),
      create: async ({ data }: { data: { phone: string; userId: string; verifiedAt: Date } }) => { identities.push(data); return data; },
    },
  };
  const db = { $transaction: async (fn: (value: typeof tx) => Promise<unknown>) => fn(tx) } as unknown as PrismaClient;
  const service = new CustomerUssdAccountBinding(db, "test-secret-with-at-least-thirty-two-characters", {
    verify: async evidence => {
      if (typeof evidence !== "string") return null;
      const link = links.get(evidence);
      return link ? { challengeId: evidence, phone: String(link.phone) } : null;
    },
  });
  return { service, actor, links, identities };
}

test("staff binds their own phone and creates their own identity", async () => {
  const { service, actor, identities } = fixture({ role: "MANAGER", organizationId: "org-a" });
  const { challengeId } = await service.issue(actor, "۰۹۱۲۳۴۵۶۷۸۹");
  assert.deepEqual(await service.complete(actor, challengeId), { verified: true });
  assert.equal(identities.length, 1);
  assert.equal(identities[0].phone, "09123456789");
  assert.equal(identities[0].userId, "staff-1");
});

test("staff global super admin binds without an organization", async () => {
  const { service, actor, identities } = fixture({ role: "SUPER_ADMIN", organizationId: null });
  const { challengeId } = await service.issue(actor, "09123456799");
  assert.deepEqual(await service.complete(actor, challengeId), { verified: true });
  assert.equal(identities[0].userId, "staff-1");
});

test("staff cannot bind a phone owned by another user and no identity is created", async () => {
  const { service, actor, links, identities } = fixture({
    role: "STAFF",
    organizationId: "org-a",
    existingIdentity: { phone: "09123456789", userId: "other" },
  });
  const { challengeId } = await service.issue(actor, "09123456789");
  await assert.rejects(
    service.complete(actor, challengeId),
    (error: unknown) => error instanceof CustomerUssdBindingConflictError && error.code === "PHONE_BOUND_OTHER",
  );
  assert.equal(identities.length, 1);
  assert.equal(links.get(challengeId)?.consumedAt ?? null, null);
});

test("staff cannot switch an already-bound account to a different phone", async () => {
  const { service, actor, identities } = fixture({
    role: "MANAGER",
    organizationId: "org-a",
    existingIdentity: { phone: "09123456789", userId: "staff-1" },
  });
  const { challengeId } = await service.issue(actor, "09123456799");
  await assert.rejects(
    service.complete(actor, challengeId),
    (error: unknown) => error instanceof CustomerUssdBindingConflictError && error.code === "USER_HAS_DIFFERENT_PHONE",
  );
  assert.equal(identities.length, 1);
});

test("staff without an active organization membership is rejected", async () => {
  const { service, actor } = fixture({ role: "STAFF", organizationId: "org-a", memberOf: false });
  await assert.rejects(service.issue(actor, "09123456789"), CustomerUssdBindingError);
});