import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { after, test } from "node:test";
import { closePdfRenderer } from "../../lib/documents/chromium-pdf.server";
import { prisma } from "../../lib/db-runtime";
import { quoteMultiRoomRequest, submitMultiRoomRequest, readMultiRoomProjection } from "../../lib/hotel/multi-room-request.server";
import { approveHotelPublication } from "../../lib/hotel/services/hotel-publication.service";
import { HotelOperationalReservationService } from "../../lib/hotel/services/hotel-operational-reservation.service";
import { HotelManagementService } from "../../lib/hotel/management/hotel-management.service";
import { readHotelGuestBookingRequestStatus, submitHotelGuestBookingRequest } from "../../lib/hotel/guest-booking-request.server";
import { readHotelRequestDocument } from "../../lib/hotel/documents/projection.server";
import { renderHotelDocumentHtml, renderHotelDocumentPdf } from "../../lib/hotel/documents/render.server";

after(closePdfRenderer);

test("multi-room requests preserve scope, price, atomic allocation and private tracking", {
  skip: process.env.HOTEL_MULTI_ROOM_ACCEPTANCE !== "1", concurrency: false,
}, async () => {
  const url = new URL(process.env.DATABASE_URL || "https://invalid.invalid");
  assert.ok(["postgres:", "postgresql:"].includes(url.protocol));
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.port, "55439");
  const dedicated = /^\/booking_pr2_fresh_[a-f0-9]{10}$/.test(url.pathname);
  const ciFixture = process.env.CI === "true" && url.pathname === "/retail_hero_test" &&
    url.username === "hero_test" && url.password === "local_admin_fixture_only";
  assert.ok(dedicated || ciFixture, "Only the dedicated local database or job-owned CI fixture is permitted");
  assert.equal(process.env.DIRECT_URL, process.env.DATABASE_URL);
  assert.equal(process.env.DATABASE_RUNTIME_ADAPTER, "postgresql");
  assert.notEqual(process.env.NODE_ENV, "production");
  assert.ok(!process.env.VERCEL);
  const identity = await prisma.$queryRaw<Array<{ db: string }>>`SELECT current_database()::text AS db`;
  assert.equal(identity[0].db, url.pathname.slice(1));
  Object.assign(process.env, {
    AUTH_SECRET: randomUUID() + randomUUID(), HOTEL_PUBLICATION_OPERATIONAL_ENABLED: "1",
    HOTEL_GUEST_BOOKING_REQUEST_ENABLED: "1", HOTEL_MULTI_ROOM_REQUEST_ENABLED: "1",
    HOTEL_MANUAL_ROOM_MANAGEMENT_ENABLED: "1",
    WEB_PUSH_ENABLED: "false", WEB_PUSH_REAL_SEND_ENABLED: "false",
  });
  const tag = randomUUID().slice(0, 8);
  const org = await prisma.organization.create({ data: { type: "SHOP", vertical: "HOTEL", capabilitiesInitializedAt: new Date(), name: "Synthetic " + tag, slug: "multi-" + tag } });
  const other = await prisma.organization.create({ data: { type: "SHOP", vertical: "HOTEL", capabilitiesInitializedAt: new Date(), name: "Other " + tag, slug: "other-" + tag } });
  const host = "multi-" + tag + ".localhost";
  const otherHost = "other-" + tag + ".localhost";
  await prisma.organizationCapability.createMany({ data: [org, other].map(o => ({ organizationId: o.id, key: "HOTEL_BOOKING", status: "ACTIVE", enabledAt: new Date() })) });
  await prisma.organizationDomain.createMany({ data: [org, other].map((o, i) => ({ organizationId: o.id, domain: i ? otherHost : host, normalizedDomain: i ? otherHost : host, status: "ACTIVE" })) });
  const password = "fixture-" + randomUUID();
  const admin = await prisma.user.create({ data: { name: "synthetic-" + tag, password: await bcrypt.hash(password, 10), role: "ADMIN", isTeamMember: true, locale: "en" } });
  await prisma.organizationMember.create({ data: { organizationId: org.id, organizationSlug: org.slug, userId: admin.id, role: "ADMIN", isActive: true } });
  const property = await prisma.hotelProperty.create({ data: { organizationId: org.id, organizationSlug: org.slug, slug: "damoon-hotel", name: "Synthetic hotel", timezone: "UTC", operationalMode: "RESERVATION" } });
  const policy = await prisma.hotelCancellationPolicy.create({ data: { organizationId: org.id, propertyId: property.id, key: "flex", name: "Flexible", freeCancellationCutoffHours: 24, version: 1 } });
  const types = [], plans = [], rooms = [];
  for (const name of ["standard", "suite"]) {
    const type = await prisma.hotelRoomType.create({ data: { organizationId: org.id, propertyId: property.id, slug: name, name, maxAdults: 2, maxChildren: 1, maxOccupancy: 3, beds: [{ kind: "queen", count: 1 }], totalAllotment: 4 } });
    const plan = await prisma.hotelRatePlan.create({ data: { organizationId: org.id, propertyId: property.id, roomTypeId: type.id, code: name, name, baseNightlyRate: BigInt(100000), cancellationPolicyId: policy.id } });
    types.push(type); plans.push(plan);
    rooms.push(await Promise.all(["1", "2", "3", "4"].map(code => prisma.hotelRoom.create({ data: { organizationId: org.id, propertyId: property.id, roomTypeId: type.id, code: name + code } }))));
  }
  const approve = async (resourceType: "PROPERTY" | "ROOM_TYPE" | "RATE_PLAN" | "CANCELLATION_POLICY", resourceId: string) =>
    approveHotelPublication({ organizationId: org.id, propertyId: property.id, resourceType, resourceId, userId: admin.id, role: "ADMIN", scope: { availability: true, quote: true, policies: true } });
  await approve("PROPERTY", property.id); await approve("CANCELLATION_POLICY", policy.id);
  for (const type of types) await approve("ROOM_TYPE", type.id);
  for (const plan of plans) await approve("RATE_PLAN", plan.id);
  const day = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
  const unit = (i: number) => ({ roomTypeId: types[i].id, ratePlanId: plans[i].id, adults: 1, childAges: [] });
  const stay = { property: "damoon-hotel", checkIn: day(60), checkOut: day(62), units: [unit(0), unit(1), unit(0)] };
  await assert.rejects(() => quoteMultiRoomRequest({ ...stay, units: Array(9).fill(unit(0)) }, host));
  await assert.rejects(() => quoteMultiRoomRequest({ ...stay, units: [{ ...unit(0), adults: 9 }] }, host));
  await assert.rejects(() => quoteMultiRoomRequest({ ...stay, units: Array(5).fill(unit(0)) }, host));
  await assert.rejects(() => quoteMultiRoomRequest(stay, otherHost));
  const quote = await quoteMultiRoomRequest(stay, host);
  const body = { token: quote.token, policyAccepted: true, guests: [["Guest One"], ["Guest Two"], ["Guest Three"]], contact: { fullName: "Guest One", phone: "+989123456789" }, specialRequests: "Synthetic request" };
  const key = randomUUID();
  await assert.rejects(() => submitMultiRoomRequest({ ...body, token: quote.token + "x" }, host, key));
  const [submitted, replayed] = await Promise.all([submitMultiRoomRequest(body, host, key), submitMultiRoomRequest(body, host, key)]);
  assert.deepEqual(replayed, submitted, "concurrent submissions share one receipt");
  assert.deepEqual(await submitMultiRoomRequest(body, host, key), submitted);
  await assert.rejects(() => submitMultiRoomRequest({ ...body, specialRequests: "Changed" }, host, key));
  const request = await prisma.hotelGuestBookingRequest.findFirstOrThrow({ where: { organizationId: org.id }, include: { lines: { orderBy: { position: "asc" } } } });
  const tracking = { reference: submitted.reference, trackingToken: submitted.trackingToken };
  const pendingDocument = await readHotelRequestDocument(tracking.reference, tracking.trackingToken, host);
  assert.equal(pendingDocument.kind, "REQUEST");
  assert.equal(pendingDocument.lines.length, 3);
  assert.deepEqual(pendingDocument.lines.flatMap(l => l.guests), ["Guest One", "Guest Two", "Guest Three"]);
  assert.ok(pendingDocument.lines.every(l => l.assigned === null));
  await assert.rejects(() => readHotelRequestDocument(tracking.reference, "x".repeat(43), host));
  await assert.rejects(() => readHotelRequestDocument(tracking.reference, tracking.trackingToken, otherHost));
  await assert.rejects(() => readHotelGuestBookingRequestStatus(submitted.reference, host));
  await assert.rejects(() => readMultiRoomProjection({ ...tracking, trackingToken: "x".repeat(43) }, host));
  await assert.rejects(() => readMultiRoomProjection(tracking, otherHost));
  const actor = { userId: admin.id, role: "ADMIN", organizationId: org.id } as const;
  const ops = new HotelOperationalReservationService();
  const management = new HotelManagementService();
  const assignments = request.lines.map((line, i) => ({ lineId: line.id, roomId: rooms[i === 1 ? 1 : 0][i === 2 ? 1 : 0].id }));
  await assert.rejects(() => ops.allocateGuestRequest(actor, org.id, property.id, request.id, { expectedVersion: request.version, assignments: [assignments[0], { ...assignments[1], roomId: rooms[0][2].id }, assignments[2]] }));
  assert.equal(await prisma.hotelReservation.count({ where: { organizationId: org.id } }), 0, "failed allocation rolls back every member");
  await assert.rejects(() => ops.allocateGuestRequest({ ...actor, organizationId: other.id }, org.id, property.id, request.id, { expectedVersion: request.version, assignments }));
  const command = { expectedVersion: request.version, assignments, message: "Welcome" };
  const outcomes = await Promise.allSettled([1, 2].map(() => ops.allocateGuestRequest(actor, org.id, property.id, request.id, command)));
  assert.ok(outcomes.some(result => result.status === "fulfilled"));
  await ops.allocateGuestRequest(actor, org.id, property.id, request.id, command);
  assert.equal(await prisma.hotelReservation.count({ where: { organizationId: org.id } }), 3);
  const projection = await readMultiRoomProjection(tracking, host);
  assert.deepEqual(projection.lines.map(line => line.assignedRoom), ["standard1", "suite1", "standard2"]);
  assert.equal(projection.paymentStatus, "UNPAID"); assert.ok(!("message" in projection)); assert.ok(!JSON.stringify(projection).includes("Welcome"));
  assert.equal(projection.lines[0].policy.name, "Flexible");
  const voucher = await readHotelRequestDocument(tracking.reference, tracking.trackingToken, host);
  assert.equal(voucher.kind, "VOUCHER");
  assert.deepEqual(voucher.lines.map(l => l.assigned), ["standard1", "suite1", "standard2"]);
  assert.equal(voucher.lines[0].policyTerms?.cutoffHours, 24);
  assert.equal(voucher.paid, "0");
  assert.ok(!("message" in voucher)); assert.ok(!JSON.stringify(voucher).includes("Welcome"));
  assert.ok(!renderHotelDocumentHtml(voucher, "fa").includes("Private"));
  assert.equal((await renderHotelDocumentPdf(voucher, "fa")).subarray(0, 5).toString(), "%PDF-");
  const oneQuote = await quoteMultiRoomRequest({ ...stay, units: [unit(0)] }, host);
  const contenders = await Promise.all([1, 2].map(() => submitMultiRoomRequest({ ...body, token: oneQuote.token, guests: [["Guest One"]] }, host, randomUUID())));
  const competingRows = await Promise.all(contenders.map(async result => {
    const projection = await readMultiRoomProjection({ reference: result.reference, trackingToken: result.trackingToken }, host);
    assert.equal(projection.status, "RECEIVED");
    const hash = (await import("node:crypto")).createHash("sha256").update(result.reference).digest("hex");
    return prisma.hotelGuestBookingRequest.findFirstOrThrow({ where: { organizationId: org.id, trackingReferenceHash: hash } });
  }));
  const competing = await prisma.hotelGuestBookingRequestLine.findMany({ where: { requestId: { in: competingRows.map(r => r.id) } } });
  const attempts = await Promise.allSettled(competingRows.map(row => ops.allocateGuestRequest(actor, org.id, property.id, row.id, {
    expectedVersion: row.version, assignments: [{ lineId: competing.find(line => line.requestId === row.id)!.id, roomId: rooms[0][2].id }],
  })));
  assert.equal(attempts.filter(result => result.status === "fulfilled").length, 1, "concurrent requests cannot allocate the same room");
  const rejected = await submitMultiRoomRequest({ ...body, token: oneQuote.token, guests: [["Guest One"]] }, host, randomUUID());
  const rejectedRow = await prisma.hotelGuestBookingRequest.findFirstOrThrow({ where: { organizationId: org.id, trackingReferenceHash: (await import("node:crypto")).createHash("sha256").update(rejected.reference).digest("hex") } });
  await management.updateGuestBookingRequestStatus(actor, { organizationId: org.id }, property.id, rejectedRow.id, { expectedVersion: rejectedRow.version, internalNote: "Private" });
  await management.updateGuestBookingRequestStatus(actor, { organizationId: org.id }, property.id, rejectedRow.id, { expectedVersion: rejectedRow.version + 1, status: "DECLINED", managerMessage: "Unavailable for your dates" });
  const outcome = await readMultiRoomProjection({ reference: rejected.reference, trackingToken: rejected.trackingToken }, host);
  assert.equal(outcome.status, "DECLINED"); assert.ok(!("message" in outcome)); assert.ok(!JSON.stringify(outcome).includes("Unavailable for your dates"));
  assert.ok(!JSON.stringify(outcome).includes("Private"));
  const rejectedDocument = await readHotelRequestDocument(rejected.reference, rejected.trackingToken, host);
  assert.equal(rejectedDocument.kind, "OUTCOME");
  assert.ok(!("message" in rejectedDocument)); assert.ok(!JSON.stringify(rejectedDocument).includes("Unavailable for your dates"));
  assert.ok(!JSON.stringify(rejectedDocument).includes("Private"));
  const member = await prisma.hotelGuestBookingRequestLine.findFirstOrThrow({ where: { requestId: request.id }, select: { reservationId: true } });
  assert.ok(member.reservationId);
  await ops.execute(actor, org.id, property.id, { action: "cancel", reservationId: member.reservationId }, randomUUID());
  const cancelled = await readHotelRequestDocument(tracking.reference, tracking.trackingToken, host);
  assert.equal(cancelled.kind, "OUTCOME");
  assert.ok(cancelled.status.includes("CANCELLED"));
  const single = await submitHotelGuestBookingRequest({
    property: "damoon-hotel", roomType: "standard", ratePlan: "standard",
    checkIn: stay.checkIn, checkOut: stay.checkOut, occupancy: { adults: 1, children: 0 },
    guestNames: ["Single Guest"], contact: { fullName: "Single Guest", phone: "+989123456789" },
  }, new Headers({ host }), randomUUID());
  const singleDocument = await readHotelRequestDocument(single.reference, single.documentToken, host);
  assert.equal(singleDocument.kind, "REQUEST");
  assert.equal(singleDocument.lines.length, 1);
  assert.equal(singleDocument.lines[0].room, "standard");
  assert.deepEqual(singleDocument.lines[0].guests, ["Single Guest"]);
  await assert.rejects(() => readHotelRequestDocument(single.reference, single.documentToken, otherHost));
  await assert.rejects(() => readHotelRequestDocument(single.reference, "l." + "x".repeat(43), host));
  if (process.env.HOTEL_MULTI_ROOM_BROWSER_ACCEPTANCE === "1") {
    const { runMultiRoomBrowser } = await import("../e2e/hotel-multi-room-browser");
    await runMultiRoomBrowser({ host, organizationId: org.id, propertyId: property.id, username: admin.name!, password, checkIn: stay.checkIn, checkOut: stay.checkOut });
  }
  await prisma.$disconnect();
});
