import assert from "node:assert/strict";
import { before, mock, test } from "node:test";

type JwtSession = { user?: { id?: string; role?: string; name?: string | null; email?: string | null; locale?: string | null; isTeamMember?: boolean | null; theme?: string | null; organizationId?: string | null; phoneSessionId?: string; customerOrigin?: string } } | null;
let jwtSession: JwtSession = null;
let persistedRole: string | null = "CUSTOMER";
let persistedTeamMember = false;
let persistedActive = true;
let membershipRole: string | null = "ADMIN";
let membershipActive = true;
let organizationActive = true;
let organizationDeletedAt: Date | null = null;
let memberUserActive = true;
let memberUserDeletedAt: Date | null = null;
const userQueries: Array<{ where: Record<string, unknown>; select?: Record<string, unknown> }> = [];
const membershipQueries: Array<Record<string, unknown>> = [];
let resolvedCustomerContext: { organizationId: string; slug: string; origin: string } | null = { organizationId: "org-a", slug: "shop-a", origin: "https://shop-a.example.test" };
let phoneSessionValid = true;
const customerSessionQueries: Array<Record<string, unknown>> = [];

const prisma = {
  user: {
    findFirst: async (query: { where: Record<string, unknown>; select?: Record<string, unknown> }) => {
      userQueries.push(query);
      if (!persistedActive || query.where.isActive !== true || query.where.deletedAt !== null) return null;
      if (query.where.role && query.where.role !== persistedRole) return null;
      return query.where.role ? { id: "actor" } : { role: persistedRole, isTeamMember: persistedTeamMember };
    },
  },
  organizationMember: {
    findFirst: async (query: Record<string, unknown>) => {
      membershipQueries.push(query);
      if (!membershipActive) return null;
      const include = query.include as { organization?: { select?: object }; user?: { select?: object } } | undefined;
      return {
        id: "membership-1",
        organizationId: "org-a",
        organizationSlug: "org-a",
        userId: "actor",
        role: membershipRole,
        isActive: membershipActive,
        joinedAt: new Date("2026-01-01T00:00:00.000Z"),
        organization: include?.organization ? { id: "org-a", slug: "org-a", type: "SHOP", name: "Org A", isActive: organizationActive, deletedAt: organizationDeletedAt } : undefined,
        user: include?.user ? { id: "actor", role: persistedRole, isActive: memberUserActive, deletedAt: memberUserDeletedAt } : undefined,
      };
    },
  },
  order: {
    findFirst: async () => ({ id: "order-1", organizationSlug: "shop-a", customerId: "actor", driverId: null }),
  },
};

mock.module("@/lib/auth", { namedExports: { auth: async () => jwtSession } });
mock.module("@/lib/db", { namedExports: { prisma, default: prisma } });
mock.module("@/lib/customer-auth/context.server", { namedExports: {
  resolveCustomerAuthContext: async () => resolvedCustomerContext,
} });
mock.module("@/lib/customer-auth/core.server", { namedExports: {
  validateCustomerPhoneSession: async (query: Record<string, unknown>) => { customerSessionQueries.push(query); return phoneSessionValid; },
} });

let guards: typeof import("@/lib/api-guards");
before(async () => { guards = await import("@/lib/api-guards"); });

function reset() {
  jwtSession = { user: { id: "actor", role: "CUSTOMER", name: "Actor", email: "actor@example.test", organizationId: "org-a" } };
  persistedRole = "CUSTOMER";
  persistedTeamMember = false;
  persistedActive = true;
  membershipRole = "ADMIN";
  membershipActive = true;
  organizationActive = true;
  organizationDeletedAt = null;
  memberUserActive = true;
  memberUserDeletedAt = null;
  userQueries.length = 0;
  membershipQueries.length = 0;
  resolvedCustomerContext = { organizationId: "org-a", slug: "shop-a", origin: "https://shop-a.example.test" };
  phoneSessionValid = true;
  customerSessionQueries.length = 0;
}

const session = (role: string, organizationId: string | null = "org-a") => ({ user: { id: "actor", role, organizationId } }) as Parameters<typeof guards.requireOrgAccess>[0];
function hasStatus(status: number) {
  return (error: unknown) => error instanceof guards.ApiError && error.status === status;
}

test("requireAuthSession uses the persisted role and team flag for staff sessions", async () => {
  reset();
  jwtSession = { user: { id: "actor", role: "CUSTOMER", name: "Actor", email: "actor@example.test", isTeamMember: true, organizationId: "org-a" } };
  persistedRole = "MANAGER";
  persistedTeamMember = true;
  membershipRole = "STAFF";
  const current = await guards.requireAuthSession();
  assert.equal(current.user.role, "MANAGER");
  assert.equal(current.user.isTeamMember, true);
  assert.equal(current.user.organizationRole, "STAFF");
  assert.equal(current.user.organizationId, "org-a");
  assert.deepEqual(userQueries[0], { where: { id: "actor", isActive: true, deletedAt: null }, select: { role: true, isTeamMember: true } });
  membershipActive = false;
  await assert.rejects(guards.requireAuthSession(), hasStatus(401));
});

test("requireAuthSession rejects inactive persisted users", async () => {
  reset();
  persistedActive = false;
  await assert.rejects(guards.requireAuthSession(), hasStatus(401));
});

test("requestless customer sessions remain compatible while domain requests require a persisted session", async () => {
  reset();
  const legacy = await guards.requireAuthSession();
  assert.equal(legacy.user.role, "CUSTOMER");
  assert.equal(legacy.customerContext, undefined);
  assert.equal(customerSessionQueries.length, 0);
  jwtSession = { user: { id: "actor", role: "CUSTOMER", isTeamMember: false, organizationId: "org-a", phoneSessionId: "session-a", customerOrigin: "https://shop-a.example.test" } };
  const request = new Request("https://shop-a.example.test/api/private", { headers: { host: "shop-a.example.test" } });
  phoneSessionValid = false;
  await assert.rejects(guards.requireAuthSession(request), hasStatus(403));
  assert.equal(customerSessionQueries.length, 1);
});

test("customer request context must match the trusted tenant, signed origin, and persisted session", async () => {
  reset();
  jwtSession = { user: { id: "actor", role: "CUSTOMER", isTeamMember: false, organizationId: "org-a", phoneSessionId: "session-a", customerOrigin: "https://shop-a.example.test" } };
  const request = new Request("https://shop-a.example.test/api/private", { headers: { host: "shop-a.example.test" } });
  const result = await guards.requireAuthSession(request);
  assert.deepEqual(result.customerContext, { organizationId: "org-a", slug: "shop-a", origin: "https://shop-a.example.test" });
  assert.deepEqual(customerSessionQueries[0], { sessionId: "session-a", userId: "actor", organizationId: "org-a" });

  reset();
  jwtSession = { user: { id: "actor", role: "CUSTOMER", isTeamMember: false, organizationId: "org-a", phoneSessionId: "session-a", customerOrigin: "https://other.example.test" } };
  await assert.rejects(guards.requireAuthSession(request), hasStatus(403));

  reset();
  jwtSession = { user: { id: "actor", role: "CUSTOMER", isTeamMember: false, organizationId: "org-a", phoneSessionId: "session-a", customerOrigin: "https://shop-a.example.test" } };
  resolvedCustomerContext = { organizationId: "org-b", slug: "shop-b", origin: "https://shop-b.example.test" };
  await assert.rejects(guards.requireAuthSession(request), hasStatus(403));
});

test("customer unsafe methods require Origin to equal the resolved tenant origin", async () => {
  reset();
  jwtSession = { user: { id: "actor", role: "CUSTOMER", isTeamMember: false, organizationId: "org-a", phoneSessionId: "session-a", customerOrigin: "https://shop-a.example.test" } };
  const request = new Request("https://shop-a.example.test/api/private", { method: "POST", headers: { host: "shop-a.example.test", origin: "https://attacker.example" } });
  await assert.rejects(guards.requireAuthSession(request), hasStatus(403));
});

test("order access preserves legacy customerId checks but enforces tenant when request context is bound", async () => {
  reset();
  const legacy = await guards.requireAuthSession();
  assert.equal((await guards.requireOrderAccess(legacy, "order-1", ["CUSTOMER"])).id, "order-1");

  jwtSession = { user: { id: "actor", role: "CUSTOMER", isTeamMember: false, organizationId: "org-a", phoneSessionId: "session-a", customerOrigin: "https://shop-a.example.test" } };
  const bound = await guards.requireAuthSession(new Request("https://shop-a.example.test/api/orders", { headers: { host: "shop-a.example.test" } }));
  assert.equal((await guards.requireOrderAccess(bound, "order-1", ["CUSTOMER"])).id, "order-1");
  bound.customerContext = { organizationId: "org-b", slug: "shop-b", origin: "https://shop-b.example.test" };
  await assert.rejects(guards.requireOrderAccess(bound, "order-1", ["CUSTOMER"]), hasStatus(403));
});

test("scoped CUSTOMER can exercise active organization ADMIN and MANAGER membership grants", async () => {
  for (const role of ["ADMIN", "MANAGER"]) {
    reset();
    membershipRole = role;
    const result = await guards.requireOrgAccess(session("CUSTOMER"), "org-a", ["ADMIN", "MANAGER"]);
    assert.equal(result?.role, role);
    assert.equal(guards.getMembershipRole(result), role);
  }
});

test("requireOrgAccess rejects a foreign tenant before membership lookup", async () => {
  reset();
  await assert.rejects(guards.requireOrgAccess(session("CUSTOMER"), "org-b"), hasStatus(403));
  assert.deepEqual(membershipQueries, []);
});

test("stale SUPER_ADMIN claims require persisted global authority", async () => {
  reset();
  persistedRole = "CUSTOMER";
  await assert.rejects(guards.requireOrgAccess(session("SUPER_ADMIN", null), "org-a"), hasStatus(403));
  assert.deepEqual(userQueries[0], { where: { id: "actor", role: "SUPER_ADMIN", isActive: true, deletedAt: null }, select: { id: true } });
});

test("current organization admin guard rejects sessions without explicit tenant context", async () => {
  reset();
  await assert.rejects(guards.requireCurrentOrgAdminOrManager(session("CUSTOMER", null)), hasStatus(403));
  assert.deepEqual(membershipQueries, []);
});

test("membership role helper does not fall back to the user's global role", () => {
  assert.equal(guards.getMembershipRole({ user: { role: "SUPER_ADMIN" } }), undefined);
  assert.equal(guards.getMembershipRole({ role: null, user: { role: "ADMIN" } }), undefined);
});

test("active membership resolution is deterministic by join time then id", async () => {
  reset();
  await guards.getActiveMembership("actor", "org-a");
  assert.deepEqual(membershipQueries[0], {
    where: { userId: "actor", isActive: true, organizationId: "org-a" },
    orderBy: [{ joinedAt: "asc" }, { id: "asc" }],
    include: {
      organization: { select: { id: true, slug: true, type: true, name: true, isActive: true, deletedAt: true } },
      user: { select: { id: true, role: true, isActive: true, deletedAt: true } },
    },
  });
});

test("manageable organization resolution rejects a mismatched requested tenant", async () => {
  reset();
  const current = session("CUSTOMER");
  await assert.rejects(guards.resolveManageableOrganizationId(current, "org-b"), hasStatus(403));
});

test("ApiError preserves the standard response unless sanitized diagnostics are explicitly supplied", async () => {
  const plain = guards.jsonError(new guards.ApiError(409, "Conflict"));
  assert.equal(plain.status, 409);
  assert.deepEqual(await plain.json(), { error: "Conflict" });

  const unsafe = [
    { path: "hero.desktopImageId", mediaId: "media-1", reason: "UNAVAILABLE", error: "override", status: 200, foreignOrganization: "private" },
    { path: "../../other-tenant", mediaId: "secret-path", reason: "UNAVAILABLE" },
    { path: "sections.1.imageId", mediaId: "bad\nvalue", reason: "UNAVAILABLE" },
  ] as unknown as import("@/lib/api-guards").ApiErrorDiagnostic[];
  const detailed = guards.jsonError(new guards.ApiError(422, "Invalid image", unsafe));
  assert.equal(detailed.status, 422);
  assert.deepEqual(await detailed.json(), {
    error: "Invalid image",
    diagnostics: [{ path: "hero.desktopImageId", mediaId: "media-1", reason: "UNAVAILABLE" }],
  });
});
