import assert from "node:assert/strict";
import { before, mock, test } from "node:test";
import type { PrismaClient, UserRole } from "@prisma/client";

class FixtureApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

mock.module("@/lib/api-guards", { namedExports: { ApiError: FixtureApiError } });
let authorizeHotelBookingActor: typeof import("@/lib/hotel/services/booking-context").authorizeHotelBookingActor;
before(async () => {
  ({ authorizeHotelBookingActor } = await import("@/lib/hotel/services/booking-context"));
});

const ids = { organization: "org-one", property: "property-one", user: "user-one" };

function fixture(globalRole: UserRole, membershipRole: UserRole) {
  const member = { role: membershipRole, active: true, assigned: true };
  const property = { id: ids.property };
  const db = {
    user: {
      findFirst: async ({ where }: { where: { id: string; role: UserRole } }) =>
        where.id === ids.user && where.role === globalRole ? { id: ids.user, role: globalRole } : null,
    },
    hotelProperty: {
      findFirst: async ({ where }: { where: { id: string; organizationId: string } }) =>
        where.id === ids.property && where.organizationId === ids.organization ? property : null,
    },
    organizationMember: {
      findFirst: async ({ where }: { where: { organizationId: string; userId: string; isActive: boolean; role: { in: UserRole[] }; hotelPropertyAssignments?: { some: { organizationId: string; propertyId: string } } } }) =>
        where.organizationId === ids.organization && where.userId === ids.user &&
        where.isActive === member.active && where.role.in.includes(member.role) &&
        (member.role !== "STAFF" || (member.assigned && where.hotelPropertyAssignments?.some.organizationId === ids.organization &&
          where.hotelPropertyAssignments.some.propertyId === ids.property)) ? { id: "membership-one" } : null,
    },
  } as unknown as PrismaClient;
  const actor = { userId: ids.user, role: globalRole, organizationId: ids.organization };
  return { db, actor, member, property };
}

test("stale privileged Hotel actors lose access when their membership is downgraded", async () => {
  for (const [before, after] of [["MANAGER", "STAFF"], ["ADMIN", "MANAGER"]] as const) {
    const { db, actor, member, property } = fixture(before, before);
    assert.equal(await authorizeHotelBookingActor(db, actor, ids.organization, ids.property), property);
    member.role = after;
    await assert.rejects(authorizeHotelBookingActor(db, actor, ids.organization, ids.property), { status: 403 });
  }
});

test("Hotel booking accepts authorized Staff and denies inactive members and other tenants", async () => {
  const { db, actor, member, property } = fixture("CUSTOMER", "STAFF");
  const staffActor = { ...actor, globalRole: actor.role, role: "STAFF" };
  assert.equal(await authorizeHotelBookingActor(db, staffActor, ids.organization, ids.property), property);
  await assert.rejects(authorizeHotelBookingActor(db, staffActor, "org-two", ids.property), { status: 403 });
  await assert.rejects(authorizeHotelBookingActor(db, { ...staffActor, role: "SUPER_ADMIN" }, ids.organization, ids.property), { status: 403 });
  member.assigned = false;
  await assert.rejects(authorizeHotelBookingActor(db, staffActor, ids.organization, ids.property), { status: 403 });
  member.assigned = true;
  member.active = false;
  await assert.rejects(authorizeHotelBookingActor(db, staffActor, ids.organization, ids.property), { status: 403 });
});
