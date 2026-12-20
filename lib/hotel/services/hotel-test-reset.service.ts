import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db-runtime";
import { ApiError } from "@/lib/api-guards";
import { authorizeHotelBookingActor, type HotelBookingActor } from "./booking-context";
import { PrismaHotelRepositories } from "../persistence/prisma-hotel-repositories";
import { enumerateStayNights, stayNightCount } from "../domain/stay-dates";
import { MAX_HOTEL_STAY_NIGHTS } from "../domain/policy";

const LIMIT = 500;
const RESET = "HOTEL_PRELAUNCH_TEST_RESET";
const dateOnly = (date: Date) => date.toISOString().slice(0, 10);
const conflict = (message: string): never => { throw new ApiError(409, message); };

/** An operator must explicitly allow the exact tenant/property pair before launch. */
export function isPrelaunchResetAllowed(organizationId: string, propertyId: string, env: Readonly<Record<string, string | undefined>> = process.env) {
  if (env.HOTEL_PRELAUNCH_TEST_RESET_ENABLED !== "1") return false;
  try {
    const scope: unknown = JSON.parse(env.HOTEL_PRELAUNCH_TEST_RESET_SCOPE ?? "null");
    return !!scope && typeof scope === "object" && !Array.isArray(scope)
      && Object.keys(scope).length === 2
      && "organizationId" in scope && scope.organizationId === organizationId
      && "propertyId" in scope && scope.propertyId === propertyId;
  } catch { return false; }
}

export class HotelTestResetService {
  constructor(private readonly db: PrismaClient = prisma) {}

  private async authorize(tx: Prisma.TransactionClient, actor: HotelBookingActor, organizationId: string, propertyId: string) {
    if (!isPrelaunchResetAllowed(organizationId, propertyId) || !["ADMIN", "SUPER_ADMIN"].includes(actor.role)) throw new ApiError(403, "Reset is unavailable");
    await authorizeHotelBookingActor(tx, actor, organizationId, propertyId);
  }

  private async plan(tx: Prisma.TransactionClient, organizationId: string, propertyId: string) {
    const scope = { organizationId, propertyId };
    const [reservations, holds, requests, stays, quotes, waitlist, groups] = await Promise.all([
      tx.hotelReservation.findMany({ where: scope, take: LIMIT + 1, orderBy: { id: "asc" }, select: { id: true, version: true, status: true, holdId: true, checkIn: true, checkOut: true, paidAmount: true, refundedAmount: true, paymentMethod: true, guestCustomerId: true, _count: { select: { allocations: true, offlinePayments: true, guestProfileLinks: true } }, customerOwnership: { select: { reservationId: true } }, guestClaimProof: { select: { reservationId: true } }, guestRecoveryCredential: { select: { reservationId: true } } } }),
      tx.hotelBookingHold.findMany({ where: scope, take: LIMIT + 1, orderBy: { id: "asc" }, select: { id: true, roomTypeId: true, checkIn: true, checkOut: true, quantity: true, status: true, reservation: { select: { id: true, organizationId: true, propertyId: true } } } }),
      tx.hotelGuestBookingRequest.findMany({ where: scope, take: LIMIT + 1, orderBy: { id: "asc" }, select: { id: true, version: true } }),
      tx.hotelStayRequest.findMany({ where: scope, take: LIMIT + 1, orderBy: { id: "asc" }, select: { id: true, updatedAt: true } }),
      tx.hotelStayQuote.findMany({ where: scope, take: LIMIT + 1, orderBy: { id: "asc" }, select: { id: true, request: { select: { organizationId: true, propertyId: true } } } }),
      tx.hotelReceptionWaitlist.count({ where: scope }),
      tx.hotelInventoryIdempotency.count({ where: { organizationId, operationScope: "HOTEL_MANUAL_GROUP_RESERVATION", resultJson: { path: ["propertyId"], equals: propertyId } } }),
    ]);
    if ([reservations, holds, requests, stays, quotes].some(rows => rows.length > LIMIT)) conflict("Reset exceeds the safe batch limit");
    const paymentActivity = await tx.paymentRequest.count({ where: { organizationId, OR: [
      { metadata: { path: ["hotelPropertyId"], equals: propertyId } },
      ...reservations.map(row => ({ metadata: { path: ["hotelReservationId"], equals: row.id } })),
    ] } });
    const protectedReservations = reservations.filter(row => !["PENDING_PAYMENT", "CONFIRMED", "CANCELLED", "EXPIRED", "NO_SHOW"].includes(row.status)
      || row.paidAmount !== BigInt(0) || row.refundedAmount !== BigInt(0) || row.paymentMethod !== null || row.guestCustomerId !== null
      || row._count.allocations || row._count.offlinePayments || row._count.guestProfileLinks || row.customerOwnership || row.guestClaimProof || row.guestRecoveryCredential).length;
    const linkedHolds = new Set(reservations.flatMap(row => row.holdId ? [row.holdId] : []));
    const invalidHolds = holds.filter(row => !["ACTIVE", "RELEASED", "EXPIRED", "CONSUMED"].includes(row.status) || (row.status === "CONSUMED" && !linkedHolds.has(row.id)) || (row.status === "ACTIVE" && linkedHolds.has(row.id)) || (row.reservation && (row.reservation.organizationId !== organizationId || row.reservation.propertyId !== propertyId))).length;
    const foreignQuoteLinks = quotes.filter(row => row.request && (row.request.organizationId !== organizationId || row.request.propertyId !== propertyId)).length;
    const missingHolds = reservations.filter(row => row.holdId && !holds.some(h => h.id === row.holdId)).length;
    const invalidWindows = [...reservations, ...holds].filter(row => {
      const nights = stayNightCount(dateOnly(row.checkIn), dateOnly(row.checkOut));
      return nights < 1 || nights > MAX_HOTEL_STAY_NIGHTS || ("quantity" in row && row.quantity < 1);
    }).length;
    const blockers = { protectedReservations, paymentActivity, waitlist, groups, invalidHolds, foreignQuoteLinks, missingHolds, invalidWindows };
    const review = createHash("sha256").update(JSON.stringify({ reservations: reservations.map(r => [r.id, r.version]), holds: holds.map(h => [h.id, h.status]), requests: requests.map(r => [r.id, r.version]), stays, quotes, blockers })).digest("hex");
    return { reservations, holds, requests, stays, quotes, blockers, review };
  }

  async preview(actor: HotelBookingActor, organizationId: string, propertyId: string) {
    return this.db.$transaction(async tx => {
      await this.authorize(tx, actor, organizationId, propertyId);
      const p = await this.plan(tx, organizationId, propertyId);
      return { reservations: p.reservations.length, holds: p.holds.length, requests: p.requests.length, stayRequests: p.stays.length, quotes: p.quotes.length, blockers: p.blockers, review: p.review };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10000, timeout: 20000 });
  }

  async reset(actor: HotelBookingActor, organizationId: string, propertyId: string, key: string, review: string) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key) || !/^[a-f0-9]{64}$/.test(review)) throw new ApiError(400, "Invalid reset request");
    return this.db.$transaction(async tx => {
      await this.authorize(tx, actor, organizationId, propertyId);
      const fingerprint = `${propertyId}:${actor.userId}:${review}`;
      const existing = await tx.hotelInventoryIdempotency.findUnique({ where: { organizationId_operationScope_idempotencyKey: { organizationId, operationScope: RESET, idempotencyKey: key } } });
      if (existing) {
        if (existing.operationScope !== RESET || existing.requestFingerprint !== fingerprint || existing.status !== "COMPLETED") conflict("Reset key conflict");
        return existing.resultJson;
      }
      const p = await this.plan(tx, organizationId, propertyId);
      if (p.review !== review) conflict("Reset review is out of date");
      if (Object.values(p.blockers).some(Boolean)) conflict("Protected or unsupported records prevent reset");
      const scope = { organizationId, propertyId };
      const now = new Date();
      const repo = new PrismaHotelRepositories(this.db);
      for (const row of p.reservations) {
        if (row.status === "PENDING_PAYMENT" || row.status === "CONFIRMED") {
          const result = await repo.cancelReservationAndReleaseInventory({ scope: { organizationId }, reservationId: row.id, expectedStatus: ["PENDING_PAYMENT", "CONFIRMED"], now }, tx);
          if (!result.isUpdated) conflict("Reservation changed during reset");
        }
      }
      for (const hold of p.holds.filter(h => h.status === "ACTIVE")) {
        await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "HotelRoomType" WHERE "id"=${hold.roomTypeId} AND "organizationId"=${organizationId} AND "propertyId"=${propertyId} FOR UPDATE`);
        for (const date of enumerateStayNights(dateOnly(hold.checkIn), dateOnly(hold.checkOut))) {
          const changed = await tx.hotelInventory.updateMany({ where: { ...scope, roomTypeId: hold.roomTypeId, date: new Date(date + "T00:00:00.000Z"), held: { gte: hold.quantity } }, data: { held: { decrement: hold.quantity } } });
          if (changed.count !== 1) conflict("Hold inventory is inconsistent");
        }
      }
      await tx.hotelGuestBookingRequest.deleteMany({ where: scope });
      await tx.hotelStayRequest.deleteMany({ where: scope });
      await tx.hotelStayQuote.deleteMany({ where: scope });
      await tx.hotelReservation.deleteMany({ where: scope });
      await tx.hotelBookingHoldIdempotency.deleteMany({ where: { organizationId, holdId: { in: p.holds.map(h => h.id) } } });
      await tx.hotelBookingHold.deleteMany({ where: scope });
      await tx.hotelInventoryIdempotency.deleteMany({ where: { organizationId, operationScope: { in: ["HOTEL_OPERATIONAL_ACTION", "HOTEL_MANUAL_RESERVATION", "HOTEL_OPERATIONAL_SYSTEM_EXPIRY"] }, resultJson: { path: ["propertyId"], equals: propertyId } } });
      await tx.hotelInventoryIdempotency.deleteMany({ where: { organizationId, operationScope: "HOTEL_OPERATIONAL_QUOTE", idempotencyKey: { in: p.quotes.map(q => q.id) } } });
      const result = { propertyId, reservations: p.reservations.length, holds: p.holds.length, requests: p.requests.length, stayRequests: p.stays.length, quotes: p.quotes.length };
      await tx.auditLog.create({ data: { action: "CHANGE_STATUS", entityType: "HotelPrelaunchTestReset", entityId: propertyId, organizationId, userId: actor.userId, newValue: result } });
      await tx.hotelInventoryIdempotency.create({ data: { id: randomUUID(), organizationId, operationScope: RESET, idempotencyKey: key, requestFingerprint: fingerprint, status: "COMPLETED", resultJson: result, completedAt: now } });
      return result;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10000, timeout: 20000 });
  }
}
