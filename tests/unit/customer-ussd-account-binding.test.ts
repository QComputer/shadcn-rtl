import test from "node:test";
import assert from "node:assert/strict";
import type { PrismaClient } from "@prisma/client";
import { CustomerUssdAccountBinding, CustomerUssdBindingConflictError, CustomerUssdBindingError } from "../../lib/customer-auth/ussd-account-binding.server";

const actor = { kind: "customer" as const, userId: "user-a", sessionId: "session-a", organizationId: "org-a", origin: "https://tenant.example" };
function fixture() {
  const links = new Map<string, Record<string, unknown>>();
  const identities: Array<{ phone: string; userId: string; verifiedAt?: Date }> = [];
  const tx = {
    $queryRaw: async () => [],
    customerPhoneSession: { findFirst: async ({ where }: { where: { userId: string; id: string; organizationId: string } }) =>
      where.userId === actor.userId && where.id === actor.sessionId && where.organizationId === actor.organizationId ? { id: actor.sessionId } : null },
    customerAccessLink: {
      count: async () => 0,
      create: async ({ data }: { data: Record<string, unknown> }) => { links.set(String(data.id), data); return data; },
      findUnique: async ({ where }: { where: { id: string } }) => links.get(where.id) ?? null,
      updateMany: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const link = links.get(where.id);
        if (!link || link.consumedAt) return { count: 0 };
        Object.assign(link, data); return { count: 1 };
      },
    },
    userPhoneIdentity: {
      findMany: async ({ where }: { where: { OR: Array<{ phone?: string; userId?: string }> } }) =>
        identities.filter(i => where.OR.some(q => q.phone === i.phone || q.userId === i.userId)),
      create: async ({ data }: { data: { phone: string; userId: string; verifiedAt: Date } }) => { identities.push(data); return data; },
    },
  };
  const db = { $transaction: async (fn: (value: typeof tx) => Promise<unknown>) => fn(tx) } as unknown as PrismaClient;
  const service = new CustomerUssdAccountBinding(db, "test-secret-with-at-least-thirty-two-characters", {
    verify: async evidence => evidence === "trusted-fixture" ? { challengeId: [...links.keys()][0], phone: "+98 912 345 6789" } : null,
  });
  return { service, links, identities };
}

test("binds a verified provider challenge once to its signed-in customer", async () => {
  const { service, identities } = fixture();
  await service.issue(actor, "۰۹۱۲۳۴۵۶۷۸۹");
  await assert.rejects(service.complete(actor, "untrusted"), CustomerUssdBindingError);
  assert.deepEqual(await service.complete(actor, "trusted-fixture"), { verified: true });
  assert.deepEqual(identities, [{ phone: "09123456789", userId: actor.userId, verifiedAt: identities[0].verifiedAt }]);
  await assert.rejects(service.complete(actor, "trusted-fixture"), CustomerUssdBindingError);
});

test("rejects expired challenges, other sessions and conflicting phone owners", async () => {
  const { service, links, identities } = fixture();
  const { challengeId } = await service.issue(actor, "09123456789");
  await assert.rejects(service.complete({ ...actor, sessionId: "other" }, "trusted-fixture"), CustomerUssdBindingError);
  identities.push({ phone: "09123456789", userId: "other" });
  await assert.rejects(
    service.complete(actor, "trusted-fixture"),
    (error: unknown) => error instanceof CustomerUssdBindingConflictError && error.code === "PHONE_BOUND_OTHER",
  );
  identities.length = 0;
  links.get(challengeId)!.expiresAt = new Date(0);
  await assert.rejects(service.complete(actor, "trusted-fixture"), CustomerUssdBindingError);
});
