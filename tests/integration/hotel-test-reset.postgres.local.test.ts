import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { HotelTestResetService } from "../../lib/hotel/services/hotel-test-reset.service";

test("prelaunch reset releases inventory and purges only the reviewed property", {
  skip: process.env.HOTEL_TEST_RESET_PG_ACCEPTANCE !== "1", concurrency: false,
}, async () => {
  const url = new URL(process.env.DATABASE_URL ?? "https://invalid.invalid");
  assert.equal(process.env.NODE_ENV, "test");
  assert.ok(!process.env.VERCEL && process.env.VERCEL_ENV !== "production");
  assert.equal(process.env.DATABASE_RUNTIME_ADAPTER, "postgresql");
  assert.equal(url.protocol, "postgresql:"); assert.equal(url.hostname, "127.0.0.1");
  assert.match(process.env.LOCAL_PRISMA_EXPECTED_PORT ?? "", /^\d{2,5}$/);
  assert.equal(url.port, process.env.LOCAL_PRISMA_EXPECTED_PORT);
  const hostedFixture = process.env.CI === "true" && process.env.HOTEL_TEST_DATABASE_NAME === "retail_hero_test" &&
    process.env.LOCAL_PRISMA_EXPECTED_PORT === "55439";
  const expectedDatabase = hostedFixture ? "retail_hero_test" : "hotel_reset_test";
  const expectedRole = hostedFixture ? "hero_test" : "reset_test";
  assert.equal(url.pathname, "/" + expectedDatabase); assert.equal(url.username, expectedRole);
  assert.equal(url.password, hostedFixture ? "local_admin_fixture_only" : "local_fixture_only"); assert.equal(url.search, "");
  assert.equal(process.env.DIRECT_URL, url.toString());
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.toString(), max: 4 }), log: [] });
  const previous = { enabled: process.env.HOTEL_PRELAUNCH_TEST_RESET_ENABLED, scope: process.env.HOTEL_PRELAUNCH_TEST_RESET_SCOPE };
  try {
    const identity = await db.$queryRaw<Array<{ database: string; role: string }>>`SELECT current_database()::text AS database, current_user::text AS role`;
    assert.deepEqual(identity, [{ database: expectedDatabase, role: expectedRole }]);
    const tag = randomUUID();
    const orgs = await Promise.all(["target", "foreign"].map(side => db.organization.create({ data: { type: "SHOP", vertical: "HOTEL", name: `Fixture ${side}`, slug: `reset-${side}-${tag}` } })));
    const admin = await db.user.create({ data: { name: `reset-admin-${tag}`, password: "fixture-only", role: "ADMIN", isTeamMember: true } });
    await db.organizationMember.create({ data: { organizationId: orgs[0]!.id, organizationSlug: orgs[0]!.slug, userId: admin.id, role: "ADMIN", isActive: true } });
    await db.organizationCapability.createMany({ data: orgs.map(org => ({ organizationId: org.id, key: "HOTEL_BOOKING", status: "ACTIVE", enabledAt: new Date() })) });
    const date = new Date("2099-01-01T00:00:00.000Z"), out = new Date("2099-01-02T00:00:00.000Z");
    const fixtures = [];
    for (const org of orgs) {
      const property = await db.hotelProperty.create({ data: { organizationId: org.id, organizationSlug: org.slug, slug: "fixture", name: "Fixture" } });
      const type = await db.hotelRoomType.create({ data: { organizationId: org.id, propertyId: property.id, slug: "standard", name: "Standard", maxAdults: 2, maxOccupancy: 2, beds: [], totalAllotment: 3 } });
      const rate = await db.hotelRatePlan.create({ data: { organizationId: org.id, propertyId: property.id, roomTypeId: type.id, code: "standard", name: "Standard", baseNightlyRate: BigInt(100) } });
      await db.hotelInventory.create({ data: { organizationId: org.id, propertyId: property.id, roomTypeId: type.id, date, allotment: 3, booked: 1, held: 1 } });
      const hold = await db.hotelBookingHold.create({ data: { organizationId: org.id, propertyId: property.id, roomTypeId: type.id, reference: `consumed-${tag}`, checkIn: date, checkOut: out, expiresAt: out, status: "CONSUMED" } });
      await db.hotelBookingHold.create({ data: { organizationId: org.id, propertyId: property.id, roomTypeId: type.id, reference: `active-${tag}`, checkIn: date, checkOut: out, expiresAt: out, status: "ACTIVE" } });
      const reservation = await db.hotelReservation.create({ data: { organizationId: org.id, propertyId: property.id, roomTypeId: type.id, ratePlanId: rate.id, reference: `reservation-${tag}`, idempotencyKey: `reservation-${tag}`, status: "CONFIRMED", checkIn: date, checkOut: out, totalAmount: BigInt(100), cancellationPolicyKey: "fixture", cancellationPolicySnapshot: {}, holdId: hold.id } });
      await db.hotelReservationRoom.create({ data: { organizationId: org.id, reservationId: reservation.id, roomTypeId: type.id, date, rate: BigInt(100) } });
      const request = await db.hotelGuestBookingRequest.create({ data: { organizationId: org.id, propertyId: property.id, trackingReferenceHash: `${org.id}-${tag}`, idempotencyHash: tag, requestFingerprint: tag, checkIn: date, checkOut: out, adults: 1, guestName: "Synthetic", guestPhone: "fixture" } });
      fixtures.push({ org, property, type, rate, reservation, request });
    }
    const target = fixtures[0]!, foreign = fixtures[1]!;
    // Exercise the same state and inventory shape produced by reception checkout.
    for (const status of ["CHECKED_IN", "CHECKED_OUT"]) {
      const hold = await db.hotelBookingHold.create({ data: {
        organizationId: target.org.id, propertyId: target.property.id, roomTypeId: target.type.id,
        reference: `hold-${status}-${tag}`, checkIn: date, checkOut: out, expiresAt: out, status: "CONSUMED",
      } });
      const reservation = await db.hotelReservation.create({ data: {
        organizationId: target.org.id, propertyId: target.property.id, roomTypeId: target.type.id, ratePlanId: target.rate.id,
        reference: `reservation-${status}-${tag}`, idempotencyKey: `reservation-${status}-${tag}`,
        status, checkIn: date, checkOut: out, totalAmount: BigInt(100), cancellationPolicyKey: "fixture",
        cancellationPolicySnapshot: {}, holdId: hold.id, checkedInAt: date,
        ...(status === "CHECKED_OUT" ? { checkedOutAt: out } : {}),
      } });
      await db.hotelReservationRoom.create({ data: { organizationId: target.org.id, reservationId: reservation.id, roomTypeId: target.type.id, date, rate: BigInt(100) } });
    }
    await db.hotelInventory.updateMany({ where: { organizationId: target.org.id, propertyId: target.property.id }, data: { booked: { increment: 2 }, allotment: 5 } });
    process.env.HOTEL_PRELAUNCH_TEST_RESET_ENABLED = "1";
    process.env.HOTEL_PRELAUNCH_TEST_RESET_SCOPE = JSON.stringify({ organizationId: target.org.id, propertyId: target.property.id });
    const actor = { userId: admin.id, role: "ADMIN", organizationId: target.org.id };
    const service = new HotelTestResetService(db);
    await assert.rejects(service.preview(actor, foreign.org.id, foreign.property.id));
    await db.hotelReservation.update({ where: { id: target.reservation.id }, data: { paidAmount: BigInt(1) } });
    const protectedPreview = await service.preview(actor, target.org.id, target.property.id);
    assert.equal(protectedPreview.blockers.protectedReservations, 1);
    await assert.rejects(service.reset(actor, target.org.id, target.property.id, randomUUID(), protectedPreview.review));
    await db.hotelReservation.update({ where: { id: target.reservation.id }, data: { paidAmount: BigInt(0) } });
    const preview = await service.preview(actor, target.org.id, target.property.id);
    assert.equal(preview.reservations, 3); assert.equal(preview.holds, 4); assert.equal(preview.requests, 1);
    assert.deepEqual(preview.lifecycleCounts, { checkedIn: 1, checkedOut: 1 });
    await db.hotelGuestBookingRequest.update({ where: { id: target.request.id }, data: { version: { increment: 1 } } });
    await assert.rejects(service.reset(actor, target.org.id, target.property.id, randomUUID(), preview.review));
    const current = await service.preview(actor, target.org.id, target.property.id), key = randomUUID();
    // A missing booked night must roll back the entire purge.
    const targetScope = { organizationId: target.org.id, propertyId: target.property.id };
    await db.hotelInventory.updateMany({ where: targetScope, data: { booked: 0 } });
    await assert.rejects(service.reset(actor, target.org.id, target.property.id, randomUUID(), current.review));
    assert.equal(await db.hotelReservation.count({ where: targetScope }), 3);
    await db.hotelInventory.updateMany({ where: targetScope, data: { booked: 3 } });
    const result = await service.reset(actor, target.org.id, target.property.id, key, current.review);
    assert.deepEqual(await service.reset(actor, target.org.id, target.property.id, key, current.review), result);
    assert.equal(await db.hotelReservation.count({ where: targetScope }), 0);
    assert.equal(await db.hotelBookingHold.count({ where: targetScope }), 0);
    assert.equal(await db.hotelGuestBookingRequest.count({ where: targetScope }), 0);
    const inventory = await db.hotelInventory.findFirstOrThrow({ where: targetScope });
    assert.equal(inventory.booked, 0); assert.equal(inventory.held, 0);
    assert.equal(await db.hotelRoomType.count({ where: { id: target.type.id } }), 1);
    assert.equal(await db.hotelRatePlan.count({ where: { id: target.rate.id } }), 1);
    assert.equal(await db.auditLog.count({ where: { organizationId: target.org.id, entityType: "HotelPrelaunchTestReset", entityId: target.property.id } }), 1);
    assert.equal(await db.hotelReservation.count({ where: { id: foreign.reservation.id } }), 1);
    assert.equal(await db.hotelGuestBookingRequest.count({ where: { id: foreign.request.id } }), 1);
    const foreignInventory = await db.hotelInventory.findFirstOrThrow({ where: { organizationId: foreign.org.id, propertyId: foreign.property.id } });
    assert.equal(foreignInventory.booked, 1); assert.equal(foreignInventory.held, 1);
  } finally {
    if (previous.enabled === undefined) delete process.env.HOTEL_PRELAUNCH_TEST_RESET_ENABLED; else process.env.HOTEL_PRELAUNCH_TEST_RESET_ENABLED = previous.enabled;
    if (previous.scope === undefined) delete process.env.HOTEL_PRELAUNCH_TEST_RESET_SCOPE; else process.env.HOTEL_PRELAUNCH_TEST_RESET_SCOPE = previous.scope;
    await db.$disconnect();
  }
});
