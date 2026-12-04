import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { createHotelOfflinePaymentService, type OfflinePaymentActor } from "../../lib/hotel/offline-payments/service";
import { createPrismaHotelOfflinePaymentRepository } from "../../lib/hotel/offline-payments/prisma-repository";
import { readHotelTransferInstructions, saveHotelTransferInstructions } from "../../lib/hotel/offline-payments/transfer-instructions.server";

const enabled = process.env.HOTEL_OFFLINE_PAYMENT_PG_ACCEPTANCE === "1";
const day = (value: string) => new Date(`${value}T00:00:00.000Z`);

function guardedConnection() {
  assert.notEqual(process.env.NODE_ENV, "production");
  assert.notEqual(process.env.VERCEL_ENV, "production");
  assert.ok(!process.env.VERCEL, "hosted execution is forbidden");
  assert.equal(process.env.DATABASE_RUNTIME_ADAPTER, "postgresql");
  assert.equal(process.env.LOCAL_PRISMA_EXPECTED_PORT, "55439");
  assert.equal(process.env.RETAIL_HERO_EXPECTED_DATABASE, "retail_hero_test");
  const url = new URL(process.env.DATABASE_URL ?? "https://missing.invalid");
  assert.ok(["postgres:", "postgresql:"].includes(url.protocol));
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.port, "55439");
  assert.equal(url.pathname, "/retail_hero_test");
  assert.equal(decodeURIComponent(url.username), "hero_test");
  assert.equal(decodeURIComponent(url.password), "local_admin_fixture_only");
  assert.equal(url.search, "");
  assert.equal(url.hash, "");
  assert.equal(process.env.DIRECT_URL, url.toString());
  return url;
}

test("offline Hotel payments use tenant locks, staff authorization and partial verified balances on isolated PostgreSQL", {
  skip: !enabled,
  concurrency: false,
}, async () => {
  const connection = guardedConnection();
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: connection.toString(), max: 8 }), log: [] });
  const token = randomUUID().replaceAll("-", "").slice(0, 14);
  const orgIds: string[] = [];
  const userIds: string[] = [];
  const propertyIds: string[] = [];
  const roomTypeIds: string[] = [];
  const ratePlanIds: string[] = [];
  const guestIds: string[] = [];
  const reservationIds: string[] = [];
  const service = createHotelOfflinePaymentService({
    repository: createPrismaHotelOfflinePaymentRepository(db),
    now: () => new Date("2027-11-20T12:00:00.000Z"),
  });
  let cancelLockReady!: () => void;
  let releaseCancel!: () => void;
  const cancelReady = new Promise<void>((resolve) => { cancelLockReady = resolve; });
  const cancelGate = new Promise<void>((resolve) => { releaseCancel = resolve; });

  try {
    const identity = await db.$queryRaw<Array<{ database: string; role: string; port: number }>>`
      SELECT current_database()::text AS database, current_user::text AS role, inet_server_port() AS port`;
    assert.equal(identity.length, 1);
    assert.equal(identity[0].database, "retail_hero_test");
    assert.equal(identity[0].role, "hero_test");
    assert.ok([5432, 55439].includes(identity[0].port), "expected mapped Docker or direct disposable fixture");

    const orgA = await db.organization.create({ data: { type: "SHOP", vertical: "HOTEL", name: `Offline Hotel A ${token}`, slug: `offline-hotel-a-${token}` } }); orgIds.push(orgA.id);
    const orgB = await db.organization.create({ data: { type: "SHOP", vertical: "HOTEL", name: `Offline Hotel B ${token}`, slug: `offline-hotel-b-${token}` } }); orgIds.push(orgB.id);
    const staffA = await db.user.create({ data: { name: `offline-staff-a-${token}`, password: "fixture-only", role: "ADMIN", isTeamMember: true } }); userIds.push(staffA.id);
    const staffB = await db.user.create({ data: { name: `offline-staff-b-${token}`, password: "fixture-only", role: "ADMIN", isTeamMember: true } }); userIds.push(staffB.id);
    const guestA = await db.user.create({ data: { name: `offline-guest-a-${token}`, password: "fixture-only", role: "CUSTOMER", isTeamMember: false } }); userIds.push(guestA.id);
    const guestB = await db.user.create({ data: { name: `offline-guest-b-${token}`, password: "fixture-only", role: "CUSTOMER", isTeamMember: false } }); userIds.push(guestB.id);
    await db.organizationMember.createMany({ data: [
      { organizationId: orgA.id, organizationSlug: orgA.slug, userId: staffA.id, role: "ADMIN", isActive: true },
      { organizationId: orgB.id, organizationSlug: orgB.slug, userId: staffB.id, role: "ADMIN", isActive: true },
    ] });
    const guestCustomerA = await db.guestCustomer.create({ data: { name: `Offline guest A ${token}`, sessionId: `offline-a-${token}` } }); guestIds.push(guestCustomerA.id);
    const guestCustomerB = await db.guestCustomer.create({ data: { name: `Offline guest B ${token}`, sessionId: `offline-b-${token}` } }); guestIds.push(guestCustomerB.id);
    await db.customerIdentity.createMany({ data: [
      { organizationId: orgA.id, userId: guestA.id, guestCustomerId: guestCustomerA.id, status: "ACTIVE" },
      { organizationId: orgB.id, userId: guestB.id, guestCustomerId: guestCustomerB.id, status: "ACTIVE" },
    ] });
    const propertyA = await db.hotelProperty.create({ data: { organizationId: orgA.id, organizationSlug: orgA.slug, slug: `property-a-${token}`, name: `Offline property A ${token}` } }); propertyIds.push(propertyA.id);
    const propertyB = await db.hotelProperty.create({ data: { organizationId: orgB.id, organizationSlug: orgB.slug, slug: `property-b-${token}`, name: `Offline property B ${token}` } }); propertyIds.push(propertyB.id);
    const roomA = await db.hotelRoomType.create({ data: { organizationId: orgA.id, propertyId: propertyA.id, slug: `room-a-${token}`, name: "Room A", maxAdults: 2, maxChildren: 0, maxOccupancy: 2, beds: [] } }); roomTypeIds.push(roomA.id);
    const roomB = await db.hotelRoomType.create({ data: { organizationId: orgB.id, propertyId: propertyB.id, slug: `room-b-${token}`, name: "Room B", maxAdults: 2, maxChildren: 0, maxOccupancy: 2, beds: [] } }); roomTypeIds.push(roomB.id);
    const rateA = await db.hotelRatePlan.create({ data: { organizationId: orgA.id, propertyId: propertyA.id, roomTypeId: roomA.id, code: `rate-a-${token}`, name: "Rate A", baseNightlyRate: BigInt(1000000) } }); ratePlanIds.push(rateA.id);
    const rateB = await db.hotelRatePlan.create({ data: { organizationId: orgB.id, propertyId: propertyB.id, roomTypeId: roomB.id, code: `rate-b-${token}`, name: "Rate B", baseNightlyRate: BigInt(1000000) } }); ratePlanIds.push(rateB.id);
    const createReservation = (input: { organizationId: string; propertyId: string; roomTypeId: string; ratePlanId: string; guestCustomerId: string | null; label: string }) => db.hotelReservation.create({ data: {
      id: `offline-${input.label}-${token}`, organizationId: input.organizationId, propertyId: input.propertyId, roomTypeId: input.roomTypeId,
      ratePlanId: input.ratePlanId, reference: `offline-ref-${input.label}-${token}`, status: "PENDING_PAYMENT", checkIn: day("2027-12-10"),
      checkOut: day("2027-12-12"), currency: "TOMAN", totalAmount: BigInt(1000000), cancellationPolicyKey: "offline-test",
      cancellationPolicySnapshot: { key: "offline-test" }, guestCustomerId: input.guestCustomerId,
      idempotencyKey: `offline-res-${input.label}-${token}`,
    } });
    const reservationA = await createReservation({ organizationId: orgA.id, propertyId: propertyA.id, roomTypeId: roomA.id, ratePlanId: rateA.id, guestCustomerId: guestCustomerA.id, label: "primary" }); reservationIds.push(reservationA.id);
    const cancellationReservation = await createReservation({ organizationId: orgA.id, propertyId: propertyA.id, roomTypeId: roomA.id, ratePlanId: rateA.id, guestCustomerId: guestCustomerA.id, label: "cancel-race" }); reservationIds.push(cancellationReservation.id);

    const cashCollector: OfflinePaymentActor = { organizationId: orgA.id, userId: staffA.id, permissions: ["hotel:offline-payment:record-cash"] };
    const verifier: OfflinePaymentActor = { organizationId: orgA.id, userId: staffA.id, permissions: ["hotel:offline-payment:verify-transfer"] };
    const rejector: OfflinePaymentActor = { organizationId: orgA.id, userId: staffA.id, permissions: ["hotel:offline-payment:reject-transfer"] };
    const reverser: OfflinePaymentActor = { organizationId: orgA.id, userId: staffA.id, permissions: ["hotel:offline-payment:reverse-cash"] };
    const submitter: OfflinePaymentActor = { organizationId: orgA.id, userId: guestA.id, permissions: ["hotel:offline-payment:submit-transfer"] };
    const foreignCollector: OfflinePaymentActor = { organizationId: orgB.id, userId: staffB.id, permissions: ["hotel:offline-payment:record-cash"] };
    const foreignGuest: OfflinePaymentActor = { organizationId: orgA.id, userId: guestB.id, permissions: ["hotel:offline-payment:submit-transfer"] };
    const foreignReverser: OfflinePaymentActor = { organizationId: orgA.id, userId: staffB.id, permissions: ["hotel:offline-payment:reverse-cash"] };

    const mixed = await createReservation({ organizationId: orgA.id, propertyId: propertyA.id, roomTypeId: roomA.id, ratePlanId: rateA.id, guestCustomerId: guestCustomerA.id, label: "mixed-offline" });
    reservationIds.push(mixed.id);
    const posCollector: OfflinePaymentActor = { organizationId: orgA.id, userId: staffA.id, permissions: ["hotel:offline-payment:record-pos"] };
    const transfer = await service.submitBankTransfer({ actor: submitter, reservationId: mixed.id, amountToman: BigInt(250000), idempotencyKey: `mixed-transfer-${token}`, bankReference: `mixed-bank-${token}` });
    assert.equal(transfer.outcome, "APPLIED");
    assert.equal(transfer.entry.status, "SUBMITTED");
    assert.equal((await db.hotelReservation.findUniqueOrThrow({ where: { id: mixed.id } })).paidAmount, BigInt(0));
    const approval = { actor: verifier, reservationId: mixed.id, ledgerEntryId: transfer.entry.id, idempotencyKey: `mixed-approval-${token}` };
    assert.equal((await service.verifyBankTransfer(approval)).outcome, "APPLIED");
    assert.equal((await service.verifyBankTransfer(approval)).outcome, "REPLAY");
    assert.equal((await service.recordCash({ actor: cashCollector, reservationId: mixed.id, amountToman: BigInt(150000), idempotencyKey: `mixed-cash-${token}` })).outcome, "APPLIED");
    const pos = { actor: posCollector, reservationId: mixed.id, amountToman: BigInt(300000), terminalReference: `mixed-terminal-${token}`, idempotencyKey: `mixed-pos-${token}` };
    assert.equal((await service.recordPos({ ...pos, actor: cashCollector })).outcome, "UNAUTHORIZED");
    const recordedPos = await service.recordPos(pos);
    assert.equal(recordedPos.outcome, "APPLIED");
    assert.equal(recordedPos.entry.method, "POS");
    assert.equal(recordedPos.entry.status, "VERIFIED");
    assert.equal(recordedPos.entry.terminalReference, pos.terminalReference);
    assert.equal((await service.recordPos(pos)).outcome, "REPLAY");
    assert.equal((await service.recordPos({ ...pos, terminalReference: "different-reference" })).outcome, "IDEMPOTENCY_CONFLICT");
    const partial = await db.hotelReservation.findUniqueOrThrow({ where: { id: mixed.id } });
    assert.equal(partial.paidAmount, BigInt(700000));
    assert.equal(partial.totalAmount - partial.paidAmount, BigInt(300000));
    assert.equal((await service.recordPos({ ...pos, amountToman: BigInt(300001), idempotencyKey: `mixed-overpayment-${token}` })).outcome, "OVERPAYMENT");
    assert.equal((await service.recordPos({ ...pos, terminalReference: undefined, idempotencyKey: `mixed-final-${token}` })).outcome, "APPLIED");
    const settled = await db.hotelReservation.findUniqueOrThrow({ where: { id: mixed.id } });
    assert.equal(settled.paidAmount, settled.totalAmount);
    assert.equal(settled.status, "PENDING_PAYMENT", "collection remains separate from authorized reservation confirmation");
    assert.equal(await db.hotelOfflinePayment.count({ where: { reservationId: mixed.id, status: "VERIFIED" } }), 4);
    assert.equal(await db.hotelOfflinePaymentAuditEvent.count({ where: { ledgerEntryId: recordedPos.entry.id, organizationId: orgA.id } }), 1);

    const posReverser: OfflinePaymentActor = { ...posCollector, permissions: ["hotel:offline-payment:reverse-pos"] };
    const correction = { actor: posReverser, reservationId: mixed.id, ledgerEntryId: recordedPos.entry.id, idempotencyKey: `pos-correction-${token}`, reason: "Terminal entry recorded twice" };
    assert.equal((await service.reversePos({ ...correction, actor: posCollector })).outcome, "UNAUTHORIZED");
    assert.equal((await service.reversePos({ ...correction, actor: { ...posReverser, organizationId: orgB.id, userId: staffB.id } })).outcome, "NOT_FOUND");
    assert.equal((await service.reversePos({ ...correction, ledgerEntryId: transfer.entry.id })).outcome, "PAYMENT_NOT_PENDING");
    const competingCorrections = [correction, { ...correction, idempotencyKey: `pos-correction-race-${token}` }];
    const results = await Promise.all(competingCorrections.map((command) => service.reversePos(command)));
    assert.deepEqual(results.map((result) => result.outcome).sort(), ["APPLIED", "PAYMENT_NOT_PENDING"]);
    const appliedIndex = results.findIndex((result) => result.outcome === "APPLIED");
    const applied = results[appliedIndex]!;
    assert.equal(applied.outcome, "APPLIED");
    assert.equal(applied.entry.method, "POS");
    assert.equal(applied.entry.status, "REVERSED");
    assert.equal(applied.entry.terminalReference, pos.terminalReference);
    assert.equal((await service.reversePos(competingCorrections[appliedIndex]!)).outcome, "REPLAY");
    assert.equal((await service.reversePos({ ...competingCorrections[appliedIndex]!, reason: "Different reason" })).outcome, "IDEMPOTENCY_CONFLICT");
    const correctedBalance = await db.hotelReservation.findUniqueOrThrow({ where: { id: mixed.id } });
    assert.equal(correctedBalance.totalAmount - correctedBalance.paidAmount, BigInt(300000));
    assert.equal(correctedBalance.status, settled.status);
    const correctionAudit = await db.hotelOfflinePaymentAuditEvent.findMany({
      where: { organizationId: orgA.id, ledgerEntryId: recordedPos.entry.id },
      select: { eventType: true, reason: true, actorUserId: true, amountToman: true },
    });
    assert.equal(correctionAudit.length, 2);
    assert.ok(correctionAudit.some((event) => event.eventType === "POS_RECORDED"));
    assert.deepEqual(correctionAudit.find((event) => event.eventType === "POS_REVERSED"), {
      eventType: "POS_REVERSED", reason: correction.reason, actorUserId: posReverser.userId, amountToman: BigInt(300000),
    });

    const cash = await service.recordCash({ actor: cashCollector, reservationId: reservationA.id, amountToman: BigInt(200000), idempotencyKey: `cash-${token}` });
    assert.equal(cash.outcome, "APPLIED");
    if (cash.outcome !== "APPLIED") return;
    assert.equal(await db.hotelOfflinePaymentAuditEvent.count({ where: { organizationId: orgA.id, ledgerEntryId: cash.entry.id, eventType: "CASH_RECORDED" } }), 1);
    const cashReplay = await service.recordCash({ actor: cashCollector, reservationId: reservationA.id, amountToman: BigInt(200000), idempotencyKey: `cash-${token}` });
    assert.equal(cashReplay.outcome, "REPLAY");
    assert.equal(await db.hotelOfflinePaymentAuditEvent.count({ where: { organizationId: orgA.id, ledgerEntryId: cash.entry.id, eventType: "CASH_RECORDED" } }), 1, "replay does not duplicate the append-only cash event");
    const cashConflict = await service.recordCash({ actor: cashCollector, reservationId: reservationA.id, amountToman: BigInt(100000), idempotencyKey: `cash-${token}` });
    assert.equal(cashConflict.outcome, "IDEMPOTENCY_CONFLICT");
    const submitted = await service.submitBankTransfer({ actor: submitter, reservationId: reservationA.id, amountToman: BigInt(300000), idempotencyKey: `transfer-${token}`, bankReference: `synthetic-${token}` });
    assert.equal(submitted.outcome, "APPLIED");
    if (submitted.outcome !== "APPLIED") return;
    assert.equal(submitted.entry.status, "SUBMITTED");
    const receiptFlagConflict = await service.submitBankTransfer({ actor: submitter, reservationId: reservationA.id, amountToman: BigInt(300000), idempotencyKey: `transfer-${token}`, bankReference: `synthetic-${token}`, receiptPending: true });
    assert.equal(receiptFlagConflict.outcome, "IDEMPOTENCY_CONFLICT", "receiptPending participates in the durable request fingerprint");
    assert.equal((await db.hotelReservation.findUniqueOrThrow({ where: { id: reservationA.id } })).paidAmount, BigInt(200000));
    const sequentialDuplicateReference = await service.submitBankTransfer({ actor: submitter, reservationId: reservationA.id, amountToman: BigInt(25000), idempotencyKey: `transfer-duplicate-reference-${token}`, bankReference: ` SYNTHETIC-${token.toUpperCase()} ` });
    assert.equal(sequentialDuplicateReference.outcome, "PAYMENT_NOT_PENDING", "a previously claimed normalized bank reference cannot be submitted again");
    const [referenceRaceA, referenceRaceB] = await Promise.all([
      service.submitBankTransfer({ actor: submitter, reservationId: reservationA.id, amountToman: BigInt(50000), idempotencyKey: `transfer-reference-race-a-${token}`, bankReference: ` concurrent-${token} ` }),
      service.submitBankTransfer({ actor: submitter, reservationId: reservationA.id, amountToman: BigInt(50000), idempotencyKey: `transfer-reference-race-b-${token}`, bankReference: `CONCURRENT-${token.toUpperCase()}` }),
    ]);
    assert.equal([referenceRaceA, referenceRaceB].filter((result) => result.outcome === "APPLIED").length, 1);
    assert.equal([referenceRaceA, referenceRaceB].filter((result) => result.outcome === "PAYMENT_NOT_PENDING").length, 1, "concurrent normalized references cannot both be claimed in one tenant");
    const [verifiedA, verifiedB] = await Promise.all([
      service.verifyBankTransfer({ actor: verifier, reservationId: reservationA.id, ledgerEntryId: submitted.entry.id, idempotencyKey: `verify-${token}` }),
      service.verifyBankTransfer({ actor: verifier, reservationId: reservationA.id, ledgerEntryId: submitted.entry.id, idempotencyKey: `verify-concurrent-${token}` }),
    ]);
    assert.equal([verifiedA, verifiedB].filter((result) => result.outcome === "APPLIED").length, 1);
    assert.equal([verifiedA, verifiedB].filter((result) => result.outcome === "PAYMENT_NOT_PENDING").length, 1, "concurrent verification with distinct idempotency keys applies once");
    const verifyReplay = await service.verifyBankTransfer({ actor: verifier, reservationId: reservationA.id, ledgerEntryId: submitted.entry.id, idempotencyKey: verifiedA.outcome === "APPLIED" ? `verify-${token}` : `verify-concurrent-${token}` });
    assert.equal(verifyReplay.outcome, "REPLAY");
    assert.deepEqual((await db.hotelOfflinePaymentAuditEvent.findMany({ where: { organizationId: orgA.id, ledgerEntryId: submitted.entry.id }, orderBy: { createdAt: "asc" }, select: { eventType: true } })).map(event => event.eventType), ["BANK_TRANSFER_SUBMITTED", "BANK_TRANSFER_VERIFIED"]);
    assert.equal((await db.hotelReservation.findUniqueOrThrow({ where: { id: reservationA.id } })).paidAmount, BigInt(500000));
    assert.equal((await db.hotelReservation.findUniqueOrThrow({ where: { id: reservationA.id } })).status, "PENDING_PAYMENT");
    const [concurrentA, concurrentB] = await Promise.all([
      service.recordCash({ actor: cashCollector, reservationId: reservationA.id, amountToman: BigInt(400000), idempotencyKey: `partial-a-${token}` }),
      service.recordCash({ actor: cashCollector, reservationId: reservationA.id, amountToman: BigInt(200000), idempotencyKey: `partial-b-${token}` }),
    ]);
    assert.equal([concurrentA, concurrentB].filter((result) => result.outcome === "APPLIED").length, 1);
    assert.equal([concurrentA, concurrentB].filter((result) => result.outcome === "OVERPAYMENT").length, 1);
    const finalReservation = await db.hotelReservation.findUniqueOrThrow({ where: { id: reservationA.id } });
    assert.ok(finalReservation.paidAmount <= finalReservation.totalAmount);
    assert.equal(finalReservation.status, "PENDING_PAYMENT");
    const missingReceiptFlag = await service.submitBankTransfer({ actor: submitter, reservationId: reservationA.id, amountToman: BigInt(50000), idempotencyKey: `receipt-no-flag-${token}`, bankReference: null });
    assert.equal(missingReceiptFlag.outcome, "INVALID_INPUT", "reference-free claims require explicit receiptPending");
    const receiptOnly = await service.submitBankTransfer({ actor: submitter, reservationId: reservationA.id, amountToman: BigInt(50000), idempotencyKey: `receipt-pending-${token}`, bankReference: null, receiptPending: true });
    assert.equal(receiptOnly.outcome, "APPLIED");
    if (receiptOnly.outcome !== "APPLIED") return;
    assert.equal(receiptOnly.entry.status, "SUBMITTED");
    assert.equal(receiptOnly.entry.receiptAttached, false);
    assert.equal((await db.hotelReservation.findUniqueOrThrow({ where: { id: reservationA.id } })).paidAmount, finalReservation.paidAmount, "receipt-only submission never changes paidAmount");
    const verifyWithoutReceipt = await service.verifyBankTransfer({ actor: verifier, reservationId: reservationA.id, ledgerEntryId: receiptOnly.entry.id, idempotencyKey: `verify-receipt-before-${token}` });
    assert.equal(verifyWithoutReceipt.outcome, "PAYMENT_NOT_PENDING");
    const attachedReceipt = await db.hotelOfflinePayment.update({ where: { id: receiptOnly.entry.id }, data: { receiptKey: `hotel-payment/${orgA.id}/${token}.png` } });
    assert.ok(attachedReceipt.receiptKey);
    const verifyWithReceipt = await service.verifyBankTransfer({ actor: verifier, reservationId: reservationA.id, ledgerEntryId: receiptOnly.entry.id, idempotencyKey: `verify-receipt-after-${token}` });
    assert.equal(verifyWithReceipt.outcome, "APPLIED");
    assert.equal(verifyWithReceipt.outcome === "APPLIED" && verifyWithReceipt.entry.receiptAttached, true, "verification can rely on the receipt on that exact ledger row");
    assert.equal((await db.hotelReservation.findUniqueOrThrow({ where: { id: reservationA.id } })).paidAmount, finalReservation.paidAmount + BigInt(50000));

    const transferToReject = await service.submitBankTransfer({ actor: submitter, reservationId: reservationA.id, amountToman: BigInt(10000), idempotencyKey: `reject-transfer-${token}`, bankReference: `reject-${token}` });
    assert.equal(transferToReject.outcome, "APPLIED");
    if (transferToReject.outcome !== "APPLIED") return;
    const paidBeforeReject = (await db.hotelReservation.findUniqueOrThrow({ where: { id: reservationA.id } })).paidAmount;
    assert.equal((await service.rejectBankTransfer({ actor: foreignReverser, reservationId: reservationA.id, ledgerEntryId: transferToReject.entry.id, idempotencyKey: `foreign-reject-${token}`, reason: "foreign tenant" })).outcome, "UNAUTHORIZED");
    assert.equal((await service.rejectBankTransfer({ actor: rejector, reservationId: reservationA.id, ledgerEntryId: transferToReject.entry.id, idempotencyKey: `reject-${token}`, reason: "Receipt amount does not match" })).outcome, "APPLIED");
    assert.equal((await db.hotelOfflinePayment.findUniqueOrThrow({ where: { id: transferToReject.entry.id } })).status, "REJECTED");
    assert.equal((await db.hotelReservation.findUniqueOrThrow({ where: { id: reservationA.id } })).paidAmount, paidBeforeReject);
    const rejectionEvents = await db.hotelOfflinePaymentAuditEvent.findMany({ where: { organizationId: orgA.id, ledgerEntryId: transferToReject.entry.id, eventType: "BANK_TRANSFER_REJECTED" } });
    assert.equal(rejectionEvents.length, 1);
    assert.equal(rejectionEvents[0]?.actorUserId, staffA.id);
    assert.equal(rejectionEvents[0]?.amountToman, BigInt(10000));
    assert.equal(rejectionEvents[0]?.reason, "Receipt amount does not match");
    assert.equal((await service.verifyBankTransfer({ actor: verifier, reservationId: reservationA.id, ledgerEntryId: transferToReject.entry.id, idempotencyKey: `verify-rejected-${token}` })).outcome, "PAYMENT_NOT_PENDING");
    assert.equal((await service.rejectBankTransfer({ actor: rejector, reservationId: reservationA.id, ledgerEntryId: transferToReject.entry.id, idempotencyKey: `reject-${token}`, reason: "Receipt amount does not match" })).outcome, "REPLAY");
    assert.equal((await service.rejectBankTransfer({ actor: rejector, reservationId: reservationA.id, ledgerEntryId: transferToReject.entry.id, idempotencyKey: `reject-${token}`, reason: "Another reason" })).outcome, "IDEMPOTENCY_CONFLICT");
    const beforeResubmission = await db.hotelReservation.findUniqueOrThrow({ where: { id: reservationA.id } });
    const corrected = await service.submitBankTransfer({ actor: submitter, reservationId: reservationA.id, amountToman: BigInt(10000), idempotencyKey: `resubmit-transfer-${token}`, bankReference: `reject-${token}` });
    assert.equal(corrected.outcome, "APPLIED");
    assert.equal(corrected.entry.status, "SUBMITTED");
    assert.notEqual(corrected.entry.id, transferToReject.entry.id);
    assert.equal((await db.hotelReservation.findUniqueOrThrow({ where: { id: reservationA.id } })).paidAmount, beforeResubmission.paidAmount);

    const cashToReverse = await service.recordCash({ actor: cashCollector, reservationId: reservationA.id, amountToman: BigInt(10000), idempotencyKey: `cash-reverse-source-${token}` });
    assert.equal(cashToReverse.outcome, "APPLIED");
    if (cashToReverse.outcome !== "APPLIED") return;
    const beforeReverse = await db.hotelReservation.findUniqueOrThrow({ where: { id: reservationA.id } });
    assert.equal((await service.reverseCash({ actor: foreignReverser, reservationId: reservationA.id, ledgerEntryId: cashToReverse.entry.id, idempotencyKey: `foreign-reverse-${token}`, reason: "foreign tenant" })).outcome, "UNAUTHORIZED");
    assert.equal((await service.reverseCash({ actor: reverser, reservationId: reservationA.id, ledgerEntryId: cashToReverse.entry.id, idempotencyKey: `reverse-${token}`, reason: "Duplicate till entry" })).outcome, "APPLIED");
    assert.equal((await db.hotelOfflinePayment.findUniqueOrThrow({ where: { id: cashToReverse.entry.id } })).status, "REVERSED");
    const afterReverse = await db.hotelReservation.findUniqueOrThrow({ where: { id: reservationA.id } });
    const paidAfterReverse = afterReverse.paidAmount;
    assert.equal(paidAfterReverse, beforeReverse.paidAmount - BigInt(10000));
    assert.equal(afterReverse.refundedAmount, beforeReverse.refundedAmount, "cash reversal does not create a refund amount");
    assert.ok(paidAfterReverse >= BigInt(0));
    const reversalEvents = await db.hotelOfflinePaymentAuditEvent.findMany({ where: { organizationId: orgA.id, ledgerEntryId: cashToReverse.entry.id, eventType: "CASH_REVERSED" } });
    assert.equal(reversalEvents.length, 1);
    assert.equal(reversalEvents[0]?.actorUserId, staffA.id);
    assert.equal(reversalEvents[0]?.amountToman, BigInt(10000));
    assert.equal(reversalEvents[0]?.reason, "Duplicate till entry");
    assert.equal((await service.reverseCash({ actor: reverser, reservationId: reservationA.id, ledgerEntryId: cashToReverse.entry.id, idempotencyKey: `reverse-${token}`, reason: "Duplicate till entry" })).outcome, "REPLAY");
    assert.equal((await service.reverseCash({ actor: reverser, reservationId: reservationA.id, ledgerEntryId: cashToReverse.entry.id, idempotencyKey: `reverse-again-${token}`, reason: "Again" })).outcome, "PAYMENT_NOT_PENDING");
    assert.equal((await service.recordCash({ actor: foreignCollector, reservationId: reservationA.id, amountToman: BigInt(1), idempotencyKey: `foreign-${token}` })).outcome, "NOT_FOUND");
    assert.equal((await service.submitBankTransfer({ actor: foreignGuest, reservationId: reservationA.id, amountToman: BigInt(1), idempotencyKey: `foreign-guest-${token}`, bankReference: `foreign-${token}` })).outcome, "UNAUTHORIZED");

    const cashBeforeCancelRace = await service.recordCash({ actor: cashCollector, reservationId: cancellationReservation.id, amountToman: BigInt(10000), idempotencyKey: `cancel-race-source-${token}` });
    assert.equal(cashBeforeCancelRace.outcome, "APPLIED");
    if (cashBeforeCancelRace.outcome !== "APPLIED") return;
    let cancellationCommitted = false;
    const cancelTx = db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "HotelReservation" WHERE "id"=${cancellationReservation.id} AND "organizationId"=${orgA.id} FOR UPDATE`;
      cancelLockReady();
      await cancelGate;
      await tx.hotelReservation.update({ where: { id: cancellationReservation.id }, data: { status: "CANCELLED", cancelledAt: new Date(), version: { increment: 1 } } });
      cancellationCommitted = true;
    });
    await cancelReady;
    let reversalSettled = false;
    const afterLock = service.reverseCash({ actor: reverser, reservationId: cancellationReservation.id, ledgerEntryId: cashBeforeCancelRace.entry.id, idempotencyKey: `cancel-race-reverse-${token}`, reason: "Reservation cancelled concurrently" }).finally(() => { reversalSettled = true; });
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(reversalSettled, false, "cash reversal must wait for the cancellation row lock");
    releaseCancel();
    await cancelTx;
    const afterCancelled = await afterLock;
    assert.equal(cancellationCommitted, true);
    assert.equal(afterCancelled.outcome, "PAYMENT_NOT_PENDING");
    assert.equal((await db.hotelReservation.findUniqueOrThrow({ where: { id: cancellationReservation.id } })).paidAmount, BigInt(10000));
    assert.equal((await db.hotelOfflinePayment.findUniqueOrThrow({ where: { id: cashBeforeCancelRace.entry.id } })).status, "VERIFIED", "a cancellation race cannot erase or reverse the original cash evidence");
    assert.equal(await db.hotelOfflinePaymentAuditEvent.count({ where: { organizationId: orgA.id, ledgerEntryId: cashBeforeCancelRace.entry.id, eventType: "CASH_REVERSED" } }), 0);

    const recorded = await db.hotelOfflinePayment.findMany({ where: { organizationId: orgA.id, reservationId: reservationA.id }, orderBy: { createdAt: "asc" } });
    assert.equal(recorded.filter((row) => row.method === "CASH" && row.status === "VERIFIED").length, 2);
    const cashRow = recorded.find((row) => row.method === "CASH")!;
    assert.equal(cashRow.recordedByUserId, staffA.id);
    assert.equal(cashRow.verifiedByUserId, staffA.id);
    assert.ok(cashRow.verifiedAt);
    assert.equal(await db.hotelOfflinePayment.count({ where: { organizationId: orgB.id, reservationId: reservationA.id } }), 0);
  } finally {
    if (cancelLockReady && releaseCancel) releaseCancel();
    if (orgIds.length) {
      await db.hotelOfflinePaymentAuditEvent.deleteMany({ where: { organizationId: { in: orgIds } } });
      await db.hotelOfflinePaymentCommandIdempotency.deleteMany({ where: { organizationId: { in: orgIds } } });
      await db.hotelOfflinePayment.deleteMany({ where: { organizationId: { in: orgIds } } });
      await db.hotelReservation.deleteMany({ where: { id: { in: reservationIds } } });
      await db.customerIdentity.deleteMany({ where: { organizationId: { in: orgIds } } });
      await db.organizationMember.deleteMany({ where: { organizationId: { in: orgIds } } });
      if (guestIds.length) await db.guestCustomer.deleteMany({ where: { id: { in: guestIds } } });
      await db.hotelRatePlan.deleteMany({ where: { id: { in: ratePlanIds } } });
      await db.hotelRoomType.deleteMany({ where: { id: { in: roomTypeIds } } });
      await db.hotelProperty.deleteMany({ where: { id: { in: propertyIds } } });
      await db.organization.deleteMany({ where: { id: { in: orgIds } } });
      await db.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await db.$disconnect();
  }
});

test("Hotel transfer instructions lock persisted authority and audit private changes", { skip: !enabled }, async () => {
  const connection = guardedConnection();
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: connection.toString(), max: 3 }), log: [] });
  const marker = randomUUID();
  let organizationId: string | undefined;
  let userId: string | undefined;
  try {
    const [target] = await db.$queryRaw<Array<{ database: string; role: string }>>`
      SELECT current_database()::text AS database, current_user::text AS role`;
    assert.deepEqual(target, { database: "retail_hero_test", role: "hero_test" });
    const organization = await db.organization.create({ data: { type: "SHOP", vertical: "HOTEL", name: "Synthetic property", slug: `hotel-transfer-${marker}` } });
    organizationId = organization.id;
    const user = await db.user.create({ data: { name: `transfer-manager-${marker}`, password: "fixture-only", role: "MANAGER", isTeamMember: true } });
    userId = user.id;
    const member = await db.organizationMember.create({ data: { organizationId, organizationSlug: organization.slug, userId, role: "MANAGER", isActive: true } });
    const property = await db.hotelProperty.create({ data: { organizationId, organizationSlug: organization.slug, slug: "primary", name: "Primary fixture" } });
    const otherProperty = await db.hotelProperty.create({ data: { organizationId, organizationSlug: organization.slug, slug: "secondary", name: "Secondary fixture" } });
    const scope = { organizationId, propertyId: property.id, organizationSlug: organization.slug, userId, role: "MANAGER" as const };
    const instructions = "Synthetic payment reference for this property";
    await saveHotelTransferInstructions(db, scope, instructions);
    assert.equal(await readHotelTransferInstructions(db, scope), instructions);
    assert.equal(await readHotelTransferInstructions(db, { organizationId, propertyId: otherProperty.id }), null);
    await db.organizationMember.update({ where: { id: member.id }, data: { role: "STAFF" } });
    await assert.rejects(saveHotelTransferInstructions(db, scope, "unauthorized change"), { status: 403 });
    assert.equal(await readHotelTransferInstructions(db, scope), instructions);
    await db.organizationMember.update({ where: { id: member.id }, data: { role: "MANAGER" } });
    await saveHotelTransferInstructions(db, scope, null);
    assert.equal(await readHotelTransferInstructions(db, scope), null);
    const audit = await db.auditLog.findMany({ where: { organizationId, entityType: "HotelOfflineTransferInstructions", entityId: property.id }, select: { newValue: true, description: true } });
    assert.deepEqual(audit.map(({ newValue }) => newValue).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))), [{ configured: false }, { configured: true }]);
    assert.ok(!JSON.stringify(audit).includes(instructions));
  } finally {
    if (organizationId) {
      await db.auditLog.deleteMany({ where: { organizationId } });
      await db.organizationMember.deleteMany({ where: { organizationId } });
      await db.hotelProperty.deleteMany({ where: { organizationId } });
      await db.organization.delete({ where: { id: organizationId } });
    }
    if (userId) await db.user.delete({ where: { id: userId } });
    await db.$disconnect();
  }
});
