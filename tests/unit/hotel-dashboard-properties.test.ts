import assert from "node:assert/strict";
import test from "node:test";
import type { PrismaClient } from "@prisma/client";
import { HotelDashboardPropertiesService } from "@/lib/hotel/management/hotel-dashboard-properties.service";

test("staff property choices are current-membership scoped, read-only and label the existing training property", async () => {
  const calls: Array<{ model: string; args: Record<string, unknown> }> = [];
  const record = (model: string, args: Record<string, unknown>) => { calls.push({ model, args }); };
  const db = {
    user: { findFirst: async (args: Record<string, unknown>) => { record("user", args); return { id: "staff-1" }; } },
    organizationMember: { findFirst: async (args: Record<string, unknown>) => { record("member", args); return { role: "STAFF" }; } },
    organization: { findFirst: async (args: Record<string, unknown>) => {
      record("organization", args);
      return {
        id: "org-damoon",
        name: "Damoon",
        slug: "damoon-hotel",
        vertical: "HOTEL",
        capabilities: [{ key: "HOTEL_BOOKING" }, { key: "HOTEL_WEBSITE" }],
        hotelProperties: [
          { id: "property-real", name: "Damoon", slug: "damoon-hotel", timezone: "Asia/Tehran" },
          { id: "property-training", name: "Training", slug: "damoon-demo", timezone: "Asia/Tehran" },
        ],
      };
    } },
  } as unknown as PrismaClient;

  const result = await new HotelDashboardPropertiesService(db).listForStaff({
    actor: { userId: "staff-1", role: "STAFF", organizationId: "org-damoon" },
    organizationId: "org-damoon",
  });

  assert.deepEqual(result.scope.organization, {
    id: "org-damoon",
    name: "Damoon",
    vertical: "HOTEL",
    effectiveRole: "STAFF",
    activeCapabilities: ["HOTEL_BOOKING", "HOTEL_WEBSITE"],
  });
  assert.deepEqual(result.scope.properties.map(({ id, environment, environmentSource }) => ({ id, environment, environmentSource })), [
    { id: "property-real", environment: "OPERATIONS", environmentSource: "ACTIVE_PROPERTY_DEFAULT" },
    { id: "property-training", environment: "TRAINING", environmentSource: "EXISTING_DEMO_MARKER" },
  ]);

  const userQuery = calls.find(({ model }) => model === "user")?.args as { where: Record<string, unknown> };
  assert.deepEqual(userQuery.where, { id: "staff-1", role: "STAFF", isActive: true, deletedAt: null });
  const membershipQuery = calls.find(({ model }) => model === "member")?.args as { where: Record<string, unknown> };
  assert.equal(membershipQuery.where.organizationId, "org-damoon");
  assert.equal(membershipQuery.where.isActive, true);
  assert.equal(membershipQuery.where.role, "STAFF");
  const organizationQuery = calls.find(({ model }) => model === "organization")?.args as { where: Record<string, unknown>; select: Record<string, unknown> };
  assert.deepEqual(organizationQuery.where.capabilities, { some: { key: { in: ["HOTEL_BOOKING"] }, status: "ACTIVE", enabledAt: { not: null } } });
  assert.deepEqual(organizationQuery.select.hotelProperties, {
    where: { isActive: true, deletedAt: null, staffAssignments: { some: {
      organizationId: "org-damoon", member: { userId: "staff-1", isActive: true, role: "STAFF" },
    } } },
    orderBy: { name: "asc" },
    select: { id: true, name: true, slug: true, timezone: true },
  });
});

test("staff scope rejects role and organization-path changes before database lookup", async () => {
  let queries = 0;
  const db = {
    user: { findFirst: async () => { queries += 1; return { id: "staff-1" }; } },
    organizationMember: { findFirst: async () => { queries += 1; return { role: "STAFF" }; } },
    organization: { findFirst: async () => { queries += 1; return null; } },
  } as unknown as PrismaClient;
  const service = new HotelDashboardPropertiesService(db);

  await assert.rejects(() => service.listForStaff({
    actor: { userId: "staff-1", role: "MANAGER", organizationId: "org-a" },
    organizationId: "org-a",
  }), { status: 403 });
  await assert.rejects(() => service.listForStaff({
    actor: { userId: "staff-1", role: "STAFF", organizationId: "org-a" },
    organizationId: "org-b",
  }), { status: 403 });
  assert.equal(queries, 0);
});

test("staff scope denies inactive user, missing active membership, or inactive/non-Hotel organization", async () => {
  const variants = [
    { user: null, member: { role: "STAFF" }, organization: { id: "org-a", name: "A", slug: "a", vertical: "HOTEL", capabilities: [], hotelProperties: [] } },
    { user: { id: "staff-1" }, member: null, organization: { id: "org-a", name: "A", slug: "a", vertical: "HOTEL", capabilities: [], hotelProperties: [] } },
    { user: { id: "staff-1" }, member: { role: "STAFF" }, organization: null },
  ];
  for (const fixture of variants) {
    const db = {
      user: { findFirst: async () => fixture.user },
      organizationMember: { findFirst: async () => fixture.member },
      organization: { findFirst: async () => fixture.organization },
    } as unknown as PrismaClient;
    await assert.rejects(() => new HotelDashboardPropertiesService(db).listForStaff({
      actor: { userId: "staff-1", role: "STAFF", organizationId: "org-a" },
      organizationId: "org-a",
    }), { status: 403 });
  }
});

test("manager selector returns only the active authorized organization and its active properties", async () => {
  const calls: Array<{ model: string; args: Record<string, unknown> }> = [];
  const db = {
    user: { findFirst: async (args: Record<string, unknown>) => { calls.push({ model: "user", args }); return { id: "manager-1" }; } },
    organizationMember: { findFirst: async (args: Record<string, unknown>) => { calls.push({ model: "member", args }); return { role: "MANAGER" }; } },
    organization: { findFirst: async (args: Record<string, unknown>) => {
      calls.push({ model: "organization", args });
      return { id: "org-a", name: "Hotel A", slug: "hotel-a", capabilities: [{ key: "HOTEL_WEBSITE" }], hotelProperties: [{ id: "property-a", name: "Hotel A", slug: "hotel-a", timezone: "Asia/Tehran" }] };
    } },
  } as unknown as PrismaClient;

  const result = await new HotelDashboardPropertiesService(db).listForDashboard({
    actor: { userId: "manager-1", role: "MANAGER", organizationId: "org-a" },
    organizationId: "org-a",
  });
  assert.equal(result.scope.organization.effectiveRole, "MANAGER");
  assert.deepEqual(result.scope.properties, [{
    id: "property-a", name: "Hotel A", slug: "hotel-a", timezone: "Asia/Tehran",
    environment: "OPERATIONS", environmentSource: "ACTIVE_PROPERTY_DEFAULT",
  }]);
  const membershipQuery = calls.find(({ model }) => model === "member")?.args as { where: Record<string, unknown> };
  assert.equal(membershipQuery.where.organizationId, "org-a");
  assert.deepEqual(membershipQuery.where.role, { in: ["ADMIN", "MANAGER"] });
  assert.deepEqual((membershipQuery.where.organization as { capabilities: unknown }).capabilities, {
    some: { key: { in: ["HOTEL_BOOKING", "HOTEL_WEBSITE"] }, status: "ACTIVE", enabledAt: { not: null } },
  });
});

test("SUPER_ADMIN selector requires and returns only the explicitly requested organization", async () => {
  const calls: Array<{ model: string; args: Record<string, unknown> }> = [];
  const db = {
    user: { findFirst: async (args: Record<string, unknown>) => { calls.push({ model: "user", args }); return { id: "root-1", role: "SUPER_ADMIN" }; } },
    organizationMember: { findFirst: async () => { throw new Error("SUPER_ADMIN must not borrow a tenant membership"); } },
    organization: { findFirst: async (args: Record<string, unknown>) => {
      calls.push({ model: "organization", args });
      return { id: "explicit-org", name: "Explicit Hotel", slug: "explicit-hotel", capabilities: [], hotelProperties: [] };
    } },
  } as unknown as PrismaClient;

  const result = await new HotelDashboardPropertiesService(db).listForDashboard({
    actor: { userId: "root-1", role: "SUPER_ADMIN", organizationId: null },
    organizationId: "explicit-org",
  });
  assert.equal(result.scope.organization.id, "explicit-org");
  assert.equal(result.scope.organization.effectiveRole, "SUPER_ADMIN");
  assert.equal(calls.find(({ model }) => model === "organization")?.args && ((calls.find(({ model }) => model === "organization")?.args as { where: Record<string, unknown> }).where.id), "explicit-org");
});
