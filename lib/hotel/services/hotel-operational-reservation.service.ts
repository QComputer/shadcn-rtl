import "server-only";
import { recordHotelRequestActivity } from "@/lib/hotel/guest-request-notifications.server";
import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { Prisma, type PrismaClient } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db-runtime";
import { ApiError } from "@/lib/api-guards";
import { authorizeHotelBookingActor, type HotelBookingActor } from "./booking-context";
import { priceHotelStay, type HotelPricedQuote, type HotelPricingProperty } from "./booking-quote";
import { PrismaHotelRepositories } from "../persistence/prisma-hotel-repositories";
import { enumerateStayNights } from "../domain/stay-dates";
import { canMarkManualNoShow, projectReceptionHistory, receptionClock, receptionArrivalTiming, receptionDepartureTiming, earlyDepartureBoundary, currentReceptionRoom } from "../domain/reception-professional";
import { propertyCalendarDate } from "../domain/property-calendar";
import { amendManualHotelStay } from "./hotel-stay-amendment";
import { decideReservationTransition } from "../domain/booking-state";
import { HOTEL_BOOKING_BASE_PROPERTY_SELECT } from "./booking-context";
import { assertHotelOperationalReservationSchemaReady } from "./hotel-schema-readiness";
import { approveHotelPublication, isCurrentHotelPublicationApproved, resolveHotelTenantForHost } from "./hotel-publication.service";
import { HOTEL_MAINTENANCE_SCHEMA_NOT_READY, isMissingHotelMaintenanceTableError } from "./hotel-maintenance-schema";
import { hashCustomerIdentifier, normalizeCustomerPhone } from "@/lib/customer-identity/customer-identity.service";
import { isDamoonDemoOrganizationSlug } from "./damoon-demo-booking";

import { distinctGroupRooms, orderGroupRooms, validGroupReference, GROUP_PAGE_SIZE, MAX_GROUP_ROOMS } from "../domain/group-reservations";

const id = z.string().trim().min(1).max(200);
const MAX_RIAL = BigInt(Number.MAX_SAFE_INTEGER);
const stay = { roomTypeId: id, ratePlanId: id, checkIn: z.iso.date(), checkOut: z.iso.date(), adults: z.number().int().min(1).max(30), childAges: z.array(z.number().int().min(0).max(17)).max(20) };
const confirmationAmount = z.union([z.number().int().safe().nonnegative(), z.string().regex(/^\d{1,16}$/)]).nullable().optional();
const manualReservation = z.object({
  roomId: id, roomTypeId: id, ratePlanId: id, checkIn: z.iso.date(), checkOut: z.iso.date(),
  adults: z.number().int().min(1).max(30), childAges: z.array(z.number().int().min(0).max(17)).max(20),
  source: z.enum(["WALK_IN", "PHONE", "RECEPTION"]),
  guests: z.array(z.object({ fullName: z.string().trim().min(1).max(150), isPrimary: z.boolean(), isChild: z.boolean().optional(), age: z.number().int().min(0).max(17).optional(), phone: z.string().trim().min(8).max(24).optional() }).strict()).min(1).max(50),
}).strict();
const groupReservation = z.object({
  name: z.string().trim().min(1).max(120).refine(value => !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(value)),
  checkIn: z.iso.date(), checkOut: z.iso.date(),
  rooms: z.array(manualReservation.omit({ checkIn: true, checkOut: true })).min(2).max(MAX_GROUP_ROOMS),
}).strict();
const groupMember = z.object({ reservationId: id, reference: id, totalAmount: z.string().regex(/^\d+$/), currency: z.literal("IRR") });
const groupReceipt = z.object({ groupReference: z.string().refine(validGroupReference), name: z.string(), checkIn: z.iso.date(), checkOut: z.iso.date(), members: z.array(groupMember).min(2).max(MAX_GROUP_ROOMS) });
const GROUP_RESERVATIONS = "HOTEL_MANUAL_GROUP_RESERVATION";
export const hotelOperationalCommand = z.discriminatedUnion("action", [
  z.object({ action: z.literal("quote"), ...stay }).strict(),
  z.object({ action: z.literal("search"), ...stay }).strict(),
  z.object({ action: z.literal("quote-request"), requestId: id }).strict(),
  z.object({ action: z.literal("hold"), quoteId: id }).strict(),
  z.object({ action: z.literal("reserve"), quoteId: id, holdId: id, guests: z.array(z.object({ fullName: z.string().trim().min(1).max(150), isPrimary: z.boolean(), isChild: z.boolean().optional(), age: z.number().int().min(0).max(120).optional() }).strict()).min(1).max(50) }).strict(),
  z.object({ action: z.literal("cancel"), reservationId: id }).strict(),
  z.object({ action: z.literal("mark-no-show"), reservationId: id }).strict(),
  z.object({ action: z.literal("select-payment-method"), reservationId: id, method: z.enum(["CASH", "BANK_TRANSFER"]) }).strict(),
  z.object({ action: z.literal("confirm-reservation"), reservationId: id }).strict(),
  z.object({ action: z.literal("assign-room"), reservationId: id, roomId: id }).strict(),
  z.object({ action: z.literal("move-room"), reservationId: id, roomId: id, expectedRoomId: id }).strict(),
  z.object({ action: z.literal("preview-amend-stay"), reservationId: id, checkIn: z.iso.date(), checkOut: z.iso.date() }).strict(),
  z.object({ action: z.literal("amend-stay"), reservationId: id, checkIn: z.iso.date(), checkOut: z.iso.date(), expectedVersion: z.number().int().nonnegative(), expectedTotal: z.string().regex(/^\d{1,16}$/) }).strict(),
  z.object({ action: z.literal("check-in"), reservationId: id, allowEarlyArrival: z.boolean().optional() }).strict(),
  z.object({ action: z.literal("check-out"), reservationId: id, retainBookedNights: z.boolean().optional(), earlyDeparture: z.object({ checkOut: z.iso.date(), expectedVersion: z.number().int().nonnegative(), expectedTotal: z.string().regex(/^\d{1,16}$/) }).strict().optional() }).strict(),
]);
const ACTIONS = "HOTEL_OPERATIONAL_ACTION";
const QUOTES = "HOTEL_OPERATIONAL_QUOTE";
const MANUAL_RESERVATIONS = "HOTEL_MANUAL_RESERVATION";
const fail = (message: string, status = 409): never => { throw new ApiError(status, message); };
const HOTEL_MANAGEMENT_ROLES = new Set(["ADMIN", "MANAGER", "SUPER_ADMIN"]);
const HOTEL_STAFF_RECEPTION_ACTIONS = new Set(["assign-room", "check-in", "check-out"]);
const staffReceptionReceipt = z.object({
  reservation: z.object({ id: z.string(), reference: z.string(), status: z.string() }),
});
function receptionActions(role: HotelBookingActor["role"], enabled: boolean, manualEnabled = enabled) {
  const manager = HOTEL_MANAGEMENT_ROLES.has(role);
  const receptionist = manager || role === "STAFF";
  return {
    assignRoom: receptionist && enabled,
    checkIn: receptionist && enabled,
    checkOut: receptionist && enabled,
    moveRoom: manager && manualEnabled,
    manageReservations: manager,
  };
}
const json = (value: unknown) => JSON.parse(JSON.stringify(value, (_key, item) => typeof item === "bigint" ? item.toString() : item)) as Prisma.InputJsonValue;
const dateOnly = (value: Date) => value.toISOString().slice(0, 10);
type Tx = Prisma.TransactionClient;

/** Deployable orchestration around the existing pricing, inventory and reservation repositories. */
export class HotelOperationalReservationService {
  constructor(private readonly db: PrismaClient = prisma, private readonly now = () => new Date(), private readonly price = priceHotelStay) {}

  async configureWithAvailabilityApproval(actor: HotelBookingActor, organizationId: string, propertyId: string, host: string | null, input: unknown) {
    const command = z.object({
      mode: z.literal("RESERVATION"), approveAvailability: z.literal(true),
      approveAllEligible: z.literal(true), checkIn: z.iso.date(), checkOut: z.iso.date(),
    }).strict().parse(input);
    if (!["ADMIN", "SUPER_ADMIN"].includes(actor.role)) fail("Organization administrator required", 403);
    return this.db.$transaction(async tx => {
      const tenant = await resolveHotelTenantForHost(host, tx);
      if (!tenant || tenant.organizationId !== organizationId) fail("Hotel property not found", 404);
      const scopedProperty = await authorizeHotelBookingActor(tx, actor, organizationId, propertyId);
      const property = await tx.hotelProperty.findFirst({
        where: { id: propertyId, organizationId, isActive: true, deletedAt: null },
        select: { operationalMode: true },
      });
      if (!property || property.operationalMode !== "REQUEST_ONLY") fail("Property must be in request-only mode", 409);
      const today = propertyCalendarDate(scopedProperty.timezone, this.now());
      const nights = (Date.parse(command.checkOut) - Date.parse(command.checkIn)) / 86_400_000;
      if (command.checkIn < today || !Number.isInteger(nights) || nights < scopedProperty.minStayNights || nights > Math.min(31, scopedProperty.maxStayNights)) fail("Invalid approval verification dates", 422);
      const plans = await tx.hotelRatePlan.findMany({
        where: { organizationId, propertyId, isActive: true },
        orderBy: { id: "asc" }, take: 101,
        select: { id: true, roomTypeId: true, cancellationPolicyId: true,
          roomType: { select: { isActive: true, deletedAt: true } },
          cancellationPolicy: { select: { isActive: true, organizationId: true, propertyId: true } } },
      });
      if (plans.length > 100) fail("Too many rate plans for one approval", 409);
      const eligible: Array<{ roomTypeId: string; ratePlanId: string; cancellationPolicyId: string }> = [];
      const capacity = new Map<string, number>();
      const skipped = { invalidLink: 0, unavailable: 0, invalidPriceOrPolicy: 0 };
      for (const plan of plans) {
        if (!plan.roomType.isActive || plan.roomType.deletedAt || !plan.cancellationPolicyId || !plan.cancellationPolicy?.isActive ||
          plan.cancellationPolicy.organizationId !== organizationId || plan.cancellationPolicy.propertyId !== propertyId) {
          skipped.invalidLink++; continue;
        }
        const physical = await tx.hotelRoom.count({ where: { organizationId, propertyId, roomTypeId: plan.roomTypeId, isActive: true, deletedAt: null, isOutOfService: false } });
        if (!physical) { skipped.unavailable++; continue; }
        const criteria = { roomTypeId: plan.roomTypeId, ratePlanId: plan.id, checkIn: command.checkIn, checkOut: command.checkOut, adults: 1, childAges: [] };
        try {
          const availability = await this.price(tx, scopedProperty, actor.userId, { ...criteria, action: "search" }, this.now());
          if ((availability.remaining ?? 0) < 1) { skipped.unavailable++; continue; }
          const priced = await this.price(tx, scopedProperty, actor.userId, { ...criteria, action: "quote" }, this.now());
          if (!priced.quote || BigInt(priced.quote.totalAmount) <= BigInt(0)) { skipped.invalidPriceOrPolicy++; continue; }
          capacity.set(plan.roomTypeId, Math.max(capacity.get(plan.roomTypeId) ?? 0, Math.min(physical, availability.remaining ?? 0)));
          eligible.push({ roomTypeId: plan.roomTypeId, ratePlanId: plan.id, cancellationPolicyId: plan.cancellationPolicyId });
        } catch (error) {
          if (!(error instanceof ApiError) || ![409, 422].includes(error.status)) throw error;
          skipped.invalidPriceOrPolicy++;
        }
      }
      if ([...capacity.values()].reduce((sum, count) => sum + count, 0) < 2) fail("Two units are not available for the selected dates", 409);
      const result = await this.configure(actor, organizationId, propertyId, { mode: "RESERVATION" }, tx);
      await approveHotelPublication({
        organizationId, propertyId, resourceType: "PROPERTY", resourceId: propertyId,
        scope: { availability: true, quote: false, policies: false },
        userId: actor.userId, role: actor.role,
      }, tx);
      const resources = [
        ...[...new Set(eligible.map(item => item.roomTypeId))].map(resourceId => ({ resourceType: "ROOM_TYPE" as const, resourceId })),
        ...[...new Set(eligible.map(item => item.ratePlanId))].map(resourceId => ({ resourceType: "RATE_PLAN" as const, resourceId })),
        ...[...new Set(eligible.map(item => item.cancellationPolicyId))].map(resourceId => ({ resourceType: "CANCELLATION_POLICY" as const, resourceId })),
      ];
      for (const { resourceType, resourceId } of resources) {
        const scope = resourceType === "CANCELLATION_POLICY" ? { availability: false, quote: false, policies: true } : { availability: true, quote: false, policies: false };
        await approveHotelPublication({ organizationId, propertyId, resourceType, resourceId, scope, userId: actor.userId, role: actor.role }, tx);
        if (!await isCurrentHotelPublicationApproved({ organizationId, propertyId, resourceType, resourceId, scope: resourceType === "CANCELLATION_POLICY" ? "policies" : "availability" }, tx)) {
          fail("Selected resource approval could not be verified", 409);
        }
      }
      if (!await isCurrentHotelPublicationApproved({ organizationId, propertyId, resourceType: "PROPERTY", resourceId: propertyId, scope: "availability" }, tx)) {
        fail("Property availability approval could not be verified", 409);
      }
      return { ...result, approved: { roomTypes: new Set(eligible.map(item => item.roomTypeId)).size, ratePlans: new Set(eligible.map(item => item.ratePlanId)).size, policies: new Set(eligible.map(item => item.cancellationPolicyId)).size }, skipped };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 60000 });
  }

  async configure(actor: HotelBookingActor, organizationId: string, propertyId: string, input: unknown, db: PrismaClient | Prisma.TransactionClient = this.db) {
    const parsed = z.object({
      mode: z.enum(["DISABLED", "REQUEST_ONLY", "RESERVATION"]),
      manualConfirmationPolicy: z.enum(["DISABLED", "CASH_ON_ARRIVAL", "MINIMUM_VERIFIED_DEPOSIT"]).optional(),
      // These methods can be selected by the guest. Reception POS only affects the offline ledger.
      allowedOfflinePaymentMethods: z.array(z.enum(["CASH", "BANK_TRANSFER"])).max(2).optional(),
      minimumVerifiedDepositAmount: confirmationAmount,
      pendingPaymentMinutes: z.number().int().min(5).max(10080).optional(),
    }).strict().parse(input);
    const { mode } = parsed;
    await authorizeHotelBookingActor(db, actor, organizationId, propertyId);
    if (!["ADMIN", "SUPER_ADMIN"].includes(actor.role)) fail("Organization administrator required", 403);
    if (actor.role !== "SUPER_ADMIN" && !await db.organizationMember.findFirst({ where: { organizationId, userId: actor.userId, isActive: true, role: "ADMIN" } })) fail("Organization administrator required", 403);
    await assertHotelOperationalReservationSchemaReady(db);
    const hasPaymentConfig = parsed.manualConfirmationPolicy !== undefined || parsed.allowedOfflinePaymentMethods !== undefined || parsed.minimumVerifiedDepositAmount !== undefined;
    const data: Prisma.HotelPropertyUpdateInput = { operationalMode: mode };
    if (parsed.pendingPaymentMinutes !== undefined) data.pendingPaymentMinutes = parsed.pendingPaymentMinutes;
    if (hasPaymentConfig) {
      if (parsed.manualConfirmationPolicy === undefined || parsed.allowedOfflinePaymentMethods === undefined) fail("Confirmation policy and allowed methods must be configured together", 400);
      const methods = parsed.allowedOfflinePaymentMethods;
      if (new Set(methods).size !== methods.length) fail("Duplicate payment method", 400);
      const rawMinimum = parsed.minimumVerifiedDepositAmount;
      const minimum = rawMinimum == null ? null : BigInt(rawMinimum);
      if (minimum !== null && (minimum <= BigInt(0) || minimum > MAX_RIAL)) fail("Minimum deposit is outside the supported rial range", 400);
      if (parsed.manualConfirmationPolicy === "CASH_ON_ARRIVAL" && (!methods.includes("CASH") || minimum !== null)) fail("Cash-on-arrival policy requires CASH and no minimum deposit", 400);
      if (parsed.manualConfirmationPolicy === "MINIMUM_VERIFIED_DEPOSIT" && (!methods.length || minimum === null)) fail("Minimum-deposit policy requires allowed methods and a positive minimum", 400);
      if (parsed.manualConfirmationPolicy === "DISABLED" && minimum !== null) fail("Disabled confirmation policy cannot set a minimum deposit", 400);
      data.manualConfirmationPolicy = parsed.manualConfirmationPolicy;
      data.allowedOfflinePaymentMethods = methods;
      data.minimumVerifiedDepositAmount = minimum;
    }
    const updated = await db.hotelProperty.update({ where: { id: propertyId, organizationId }, data });
    return { mode, manualConfirmationPolicy: updated.manualConfirmationPolicy, allowedOfflinePaymentMethods: updated.allowedOfflinePaymentMethods, minimumVerifiedDepositAmount: updated.minimumVerifiedDepositAmount?.toString() ?? null, pendingPaymentMinutes: updated.pendingPaymentMinutes };
  }
  private async authorize(actor: HotelBookingActor, organizationId: string, propertyId: string) {
    if (process.env.HOTEL_OPERATIONAL_RESERVATIONS_ENABLED !== "1" || process.env.HOTEL_GUEST_PORTAL_ENABLED !== "1") fail("Operational reservations are disabled", 403);
    await assertHotelOperationalReservationSchemaReady(this.db);
    await authorizeHotelBookingActor(this.db, actor, organizationId, propertyId);
    const property = await this.db.hotelProperty.findFirst({
      where: { id: propertyId, organizationId, operationalMode: "RESERVATION", isActive: true, deletedAt: null },
      select: { ...HOTEL_BOOKING_BASE_PROPERTY_SELECT, operationalMode: true, manualConfirmationPolicy: true, allowedOfflinePaymentMethods: true, minimumVerifiedDepositAmount: true, pendingPaymentMinutes: true },
    });
    if (!property) fail("Operational reservations are disabled for this property", 403);
    return property;
  }
  private async authorizeManual(actor: HotelBookingActor, organizationId: string, propertyId: string) {
    if (actor.role === "CUSTOMER") fail("Reception role required", 403);
    const scoped = await authorizeHotelBookingActor(this.db, actor, organizationId, propertyId);
    const organization = scoped.slug === "damoon-demo" ? await this.db.organization.findFirst({ where: { id: organizationId, vertical: "HOTEL", isActive: true, deletedAt: null }, select: { slug: true } }) : null;
    const demoManual = scoped.slug === "damoon-demo" && isDamoonDemoOrganizationSlug(organization?.slug);
    if (process.env.HOTEL_MANUAL_ROOM_MANAGEMENT_ENABLED !== "1" && !demoManual) fail("Manual room management is disabled", 403);
    await assertHotelOperationalReservationSchemaReady(this.db);
    const property = await this.db.hotelProperty.findFirst({ where: { id: propertyId, organizationId, isActive: true, deletedAt: null }, select: { ...HOTEL_BOOKING_BASE_PROPERTY_SELECT, operationalMode: true, manualConfirmationPolicy: true, allowedOfflinePaymentMethods: true, minimumVerifiedDepositAmount: true, pendingPaymentMinutes: true } });
    if (!property) fail("Hotel property not found", 404);
    return property;
  }
  private async quotes(tx: Prisma.TransactionClient | PrismaClient, organizationId: string, propertyId: string, actor?: HotelBookingActor) {
    return tx.hotelStayQuote.findMany({ where: { organizationId, propertyId, ...(actor?.role === "CUSTOMER" ? { userId: actor.userId } : {}), id: { in: (await tx.hotelInventoryIdempotency.findMany({ where: { organizationId, operationScope: QUOTES }, select: { idempotencyKey: true } })).map(row => row.idempotencyKey) } } });
  }
  /** Request-driven expiry; does not enable a scheduler or touch sandbox holds. */
  private async expire(organizationId: string, propertyId: string) {
    const quotes = await this.quotes(this.db, organizationId, propertyId);
    const repo = new PrismaHotelRepositories(this.db);
    for (const row of quotes) {
      const quote = row.snapshot as unknown as HotelPricedQuote;
      if (!quote.holdId) continue;
      const held = await this.db.hotelBookingHold.findFirst({ where: { id: quote.holdId, organizationId, propertyId, expiresAt: { lte: this.now() } } });
      if (!held) continue;
      if (held.status === "ACTIVE") await repo.releaseHold({ organizationId }, held.id, this.now());
      else if (held.status === "CONSUMED" && quote.reservationId) await this.db.$transaction(async tx => {
        const cancelled = await repo.cancelReservationAndReleaseInventory({ scope: { organizationId }, reservationId: quote.reservationId!, expectedStatus: ["PENDING_PAYMENT"], now: this.now() }, tx);
        if (cancelled.isUpdated) {
          await tx.hotelReservation.update({ where: { id: cancelled.reservation.id }, data: { status: "EXPIRED" } });
          await tx.hotelInventoryIdempotency.create({ data: { id: randomUUID(), organizationId, operationScope: "HOTEL_OPERATIONAL_SYSTEM_EXPIRY", idempotencyKey: "expire:" + cancelled.reservation.id, requestFingerprint: "SERVER_EXPIRY", status: "COMPLETED", resultJson: json({ propertyId, action: "expire", reservation: { id: cancelled.reservation.id, status: "EXPIRED" }, actorUserId: "SYSTEM" }), completedAt: this.now() } });
        }
      });
    }
  }
  private async receptionHistory(organizationId: string, propertyId: string, reservationIds: string[]) {
    if (!reservationIds.length) return [];
    const rows = await this.db.hotelInventoryIdempotency.findMany({
      where: { organizationId, operationScope: { in: [ACTIONS, MANUAL_RESERVATIONS, "HOTEL_OPERATIONAL_SYSTEM_EXPIRY"] }, status: "COMPLETED", resultJson: { path: ["propertyId"], equals: propertyId } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 200,
      select: { id: true, createdAt: true, resultJson: true },
    });
    return projectReceptionHistory(rows, new Set(reservationIds));
  }
  async get(actor: HotelBookingActor, organizationId: string, propertyId: string, receptionCenter = false) {
    if (actor.role === "STAFF" && !receptionCenter) fail("Reception view required", 403);
    // The demo reception view reads only the isolated demo property. It deliberately
    // bypasses operational booking gates and mutations, but keeps the normal
    // authenticated tenant/property authorization boundary.
    if (["ADMIN", "MANAGER", "STAFF"].includes(actor.role)) {
      const demoProperty = await authorizeHotelBookingActor(this.db, actor, organizationId, propertyId);
      const demoOrganization = await this.db.organization.findFirst({ where: { id: organizationId, vertical: "HOTEL", isActive: true, deletedAt: null }, select: { slug: true } });
      if (demoProperty.slug === "damoon-demo" && isDamoonDemoOrganizationSlug(demoOrganization?.slug)) {
        const staffView = actor.role === "STAFF";
        const [reservations, roomTypes, ratePlans, rooms, manualRows, maintenanceReady] = await Promise.all([
          staffView ? Promise.resolve([]) : this.db.hotelReservation.findMany({ where: { organizationId, propertyId }, include: { nights: { select: { date: true, roomId: true } }, guests: { select: { fullName: true, isPrimary: true, isChild: true, age: true } } }, orderBy: { createdAt: "desc" }, take: 100 }),
          this.db.hotelRoomType.findMany({ where: { organizationId, propertyId, isActive: true, deletedAt: null }, select: { id: true, name: true } }),
          staffView ? Promise.resolve([]) : this.db.hotelRatePlan.findMany({ where: { organizationId, propertyId, isActive: true }, select: { id: true, name: true, roomTypeId: true } }),
          this.db.hotelRoom.findMany({ where: { organizationId, propertyId, isActive: true, deletedAt: null, isOutOfService: false }, select: { id: true, code: true, roomTypeId: true } }),
          staffView ? Promise.resolve([]) : this.db.hotelInventoryIdempotency.findMany({ where: { organizationId, operationScope: MANUAL_RESERVATIONS, AND: [{ resultJson: { path: ["propertyId"], equals: propertyId } }] }, orderBy: { createdAt: "desc" }, take: 200, select: { resultJson: true } }),
          this.db.hotelRoomMaintenanceBlock.count({ where: { organizationId, propertyId } }).then(() => true).catch(error => { if (isMissingHotelMaintenanceTableError(error)) return false; throw error; }),
        ]);
        const manualSources = new Map(manualRows.flatMap(row => { const value = row.resultJson as Record<string, unknown> | null; return value && typeof value === "object" && typeof value.reservationId === "string" ? [[value.reservationId, typeof value.source === "string" ? value.source : null] as const] : []; }));
        return json({ mode: "MANUAL", view: "reception", receptionSchedule: { timezone: demoProperty.timezone, checkInTime: demoProperty.checkInTime, checkOutTime: demoProperty.checkOutTime }, demoBooking: true, maintenanceAvailable: maintenanceReady, manualRoomManagementEnabled: maintenanceReady, receptionActions: receptionActions(actor.role, maintenanceReady), roomTypes, ratePlans: staffView ? [] : ratePlans, rooms, receptionHistory: receptionCenter && !staffView ? await this.receptionHistory(organizationId, propertyId, reservations.map(row => row.id)) : [], history: [], ...(staffView ? {} : { confirmationPolicy: { manualConfirmationPolicy: "DISABLED", allowedOfflinePaymentMethods: [], minimumVerifiedDepositAmount: null, pendingPaymentMinutes: 0 } }), reservations: staffView ? [] : reservations.map(row => ({ id: row.id, reference: row.reference, guestName: row.guests.find(guest => guest.isPrimary)?.fullName ?? "Demo Guest", ...(receptionCenter ? { guests: row.guests } : {}), status: row.status, paymentMethod: manualSources.has(row.id) ? row.paymentMethod : null, roomTypeId: row.roomTypeId, checkIn: dateOnly(row.checkIn), checkOut: dateOnly(row.checkOut), totalAmount: row.totalAmount, currency: row.currency, paidAmount: row.paidAmount, refundedAmount: row.refundedAmount, outstandingAmount: manualSources.has(row.id) ? row.totalAmount - row.paidAmount : row.totalAmount, createdAt: row.createdAt, confirmedAt: row.confirmedAt, checkedInAt: row.checkedInAt, checkedOutAt: row.checkedOutAt, cancelledAt: row.cancelledAt, nights: row.nights, source: manualSources.get(row.id) ?? "DEMO_BOOKING", simulatedPaymentStatus: manualSources.has(row.id) ? null : ["CONFIRMED", "CHECKED_IN", "CHECKED_OUT"].includes(row.status) ? "SIMULATED_SUCCESS" : row.status === "PENDING_PAYMENT" ? "PENDING_SIMULATION" : null })) });
      }
    }
    if (receptionCenter) {
      if (actor.role === "CUSTOMER") fail("Reception role required", 403);
      const property = await authorizeHotelBookingActor(this.db, actor, organizationId, propertyId);
      const staffView = actor.role === "STAFF";
      const reservationFeatureEnabled = process.env.HOTEL_OPERATIONAL_RESERVATIONS_ENABLED === "1" && process.env.HOTEL_GUEST_PORTAL_ENABLED === "1";
      const operationalProperty = reservationFeatureEnabled
        ? await this.db.hotelProperty.findFirst({ where: { id: propertyId, organizationId, isActive: true, deletedAt: null }, select: { operationalMode: true } })
        : null;
      const operationalEnabled = reservationFeatureEnabled && operationalProperty?.operationalMode === "RESERVATION";
      const manualEnabled = process.env.HOTEL_MANUAL_ROOM_MANAGEMENT_ENABLED === "1";
      const actionEnabled = manualEnabled || operationalEnabled;
      const [reservations, roomTypes, ratePlans, rooms, manualRows] = await Promise.all([
        staffView ? Promise.resolve([]) : this.db.hotelReservation.findMany({ where: { organizationId, propertyId }, include: { nights: { select: { date: true, roomId: true } }, guests: { select: { fullName: true, isPrimary: true, isChild: true, age: true } } }, orderBy: { createdAt: "desc" }, take: 200 }),
        this.db.hotelRoomType.findMany({ where: { organizationId, propertyId, isActive: true, deletedAt: null }, select: { id: true, name: true } }),
        staffView ? Promise.resolve([]) : this.db.hotelRatePlan.findMany({ where: { organizationId, propertyId, isActive: true }, select: { id: true, name: true, roomTypeId: true } }),
        this.db.hotelRoom.findMany({ where: { organizationId, propertyId, isActive: true, deletedAt: null, isOutOfService: false }, select: { id: true, code: true, roomTypeId: true } }),
        staffView ? Promise.resolve([]) : this.db.hotelInventoryIdempotency.findMany({ where: { organizationId, operationScope: MANUAL_RESERVATIONS, AND: [{ resultJson: { path: ["propertyId"], equals: propertyId } }] }, orderBy: { createdAt: "desc" }, take: 200, select: { resultJson: true } }),
      ]);
      const manualSources = new Map(manualRows.flatMap((row) => {
        const value = row.resultJson as Record<string, unknown> | null;
        return value && typeof value === "object" && typeof value.reservationId === "string" ? [[value.reservationId, typeof value.source === "string" ? value.source : null] as const] : [];
      }));
      return json({
        mode: "MANUAL", view: "reception", receptionSchedule: { timezone: property.timezone, checkInTime: property.checkInTime, checkOutTime: property.checkOutTime }, demoBooking: property.slug === "damoon-demo" && isDamoonDemoOrganizationSlug(property.organizationSlug),
        manualRoomManagementEnabled: manualEnabled, waitlistEnabled: !staffView && process.env.HOTEL_RECEPTION_WAITLIST_ENABLED === "1" && property.slug !== "damoon-demo",
        receptionActions: receptionActions(actor.role, actionEnabled, manualEnabled), roomTypes, ratePlans, rooms, receptionHistory: staffView ? [] : await this.receptionHistory(organizationId, propertyId, reservations.map(row => row.id)),
        reservations: reservations.map((row) => ({
          id: row.id, reference: row.reference, guestName: row.guests.find((guest) => guest.isPrimary)?.fullName ?? "", guests: row.guests, status: row.status,
          paymentMethod: row.paymentMethod, roomTypeId: row.roomTypeId, checkIn: dateOnly(row.checkIn), checkOut: dateOnly(row.checkOut),
          totalAmount: row.totalAmount, currency: row.currency, paidAmount: row.paidAmount, refundedAmount: row.refundedAmount,
          createdAt: row.createdAt, confirmedAt: row.confirmedAt, checkedInAt: row.checkedInAt, checkedOutAt: row.checkedOutAt, cancelledAt: row.cancelledAt,
          nights: row.nights, source: manualSources.get(row.id) ?? null,
        })),
      });
    }
    const canUseManual = process.env.HOTEL_MANUAL_ROOM_MANAGEMENT_ENABLED === "1" && actor.role !== "CUSTOMER";
    const manualProperty = canUseManual ? await this.authorizeManual(actor, organizationId, propertyId) : null;
    const manualOnly = Boolean(manualProperty && (process.env.HOTEL_OPERATIONAL_RESERVATIONS_ENABLED !== "1" || process.env.HOTEL_GUEST_PORTAL_ENABLED !== "1" || manualProperty.operationalMode !== "RESERVATION"));
    const property = manualOnly ? manualProperty! : await this.authorize(actor, organizationId, propertyId);
    if (!manualOnly) await this.expire(organizationId, propertyId);
    const quotes = manualOnly ? [] : await this.quotes(this.db, organizationId, propertyId, actor);
    const ids = quotes.flatMap(row => { const quote = row.snapshot as unknown as HotelPricedQuote; return quote.reservationId ? [quote.reservationId] : []; });
    const manualRows = actor.role === "CUSTOMER" ? [] : await this.db.hotelInventoryIdempotency.findMany({ where: { organizationId, operationScope: MANUAL_RESERVATIONS, AND: [{ resultJson: { path: ["propertyId"], equals: propertyId } }] }, orderBy: { createdAt: "desc" }, take: 200, select: { resultJson: true } });
    const manualMeta = manualRows.flatMap(row => { const value = row.resultJson as Record<string, unknown> | null; return value && typeof value === "object" && typeof value.reservationId === "string" ? [{ id: value.reservationId, source: typeof value.source === "string" ? value.source : null }] : []; });
    const manualIds = manualMeta.map(item => item.id);
    const reservationIds = [...new Set([...ids, ...manualIds])];
    const reservations = await this.db.hotelReservation.findMany({ where: { organizationId, propertyId, id: { in: reservationIds } }, include: { nights: { select: { date: true, roomId: true } }, guests: { select: { fullName: true, isPrimary: true } } }, orderBy: { createdAt: "desc" }, take: 100 });
    const roomTypes = await this.db.hotelRoomType.findMany({ where: { organizationId, propertyId, isActive: true, deletedAt: null }, select: { id: true, name: true } });
    const ratePlans = await this.db.hotelRatePlan.findMany({ where: { organizationId, propertyId, isActive: true }, select: { id: true, name: true, roomTypeId: true } });
    const rooms = actor.role === "CUSTOMER" ? [] : await this.db.hotelRoom.findMany({ where: { organizationId, propertyId, isActive: true, deletedAt: null, isOutOfService: false }, select: { id: true, code: true, roomTypeId: true } });
    const history = await this.db.hotelInventoryIdempotency.findMany({ where: { organizationId, operationScope: { in: [ACTIONS, "HOTEL_OPERATIONAL_SYSTEM_EXPIRY", ...(actor.role === "CUSTOMER" ? [] : [MANUAL_RESERVATIONS])] }, AND: [{ resultJson: { path: ["propertyId"], equals: propertyId } }, ...(actor.role === "CUSTOMER" ? [{ resultJson: { path: ["actorUserId"], equals: actor.userId } }] : [])] }, orderBy: { createdAt: "desc" }, take: 200, select: { id: true, resultJson: true, createdAt: true } });
    return json({ mode: manualOnly ? "MANUAL" : "RESERVATION", ...(actor.role !== "CUSTOMER" ? { receptionSchedule: { timezone: property.timezone, checkInTime: property.checkInTime, checkOutTime: property.checkOutTime } } : {}), view: actor.role === "CUSTOMER" ? "guest" : "reception", waitlistEnabled: actor.role !== "CUSTOMER" && process.env.HOTEL_RECEPTION_WAITLIST_ENABLED === "1" && property.slug !== "damoon-demo", manualRoomManagementEnabled: process.env.HOTEL_MANUAL_ROOM_MANAGEMENT_ENABLED === "1", confirmationPolicy: { manualConfirmationPolicy: property.manualConfirmationPolicy, allowedOfflinePaymentMethods: property.allowedOfflinePaymentMethods, minimumVerifiedDepositAmount: property.minimumVerifiedDepositAmount?.toString() ?? null, pendingPaymentMinutes: property.pendingPaymentMinutes }, roomTypes, ratePlans, rooms, history, reservations: reservations.map(row => ({ id: row.id, reference: row.reference, guestName: row.guests.find(g => g.isPrimary)?.fullName ?? "", status: row.status, paymentMethod: row.paymentMethod, roomTypeId: row.roomTypeId, checkIn: dateOnly(row.checkIn), checkOut: dateOnly(row.checkOut), totalAmount: row.totalAmount, currency: row.currency, paidAmount: row.paidAmount, refundedAmount: row.refundedAmount, outstandingAmount: row.totalAmount - row.paidAmount, createdAt: row.createdAt, confirmedAt: row.confirmedAt, checkedInAt: row.checkedInAt, checkedOutAt: row.checkedOutAt, cancelledAt: row.cancelledAt, nights: row.nights, source: manualMeta.find(item => item.id === row.id)?.source ?? null })) });
  }
  private guestRequestKey(organizationId: string, propertyId: string, requestId: string) {
    return `guest-request:${createHash("sha256").update(JSON.stringify([organizationId, propertyId, requestId])).digest("hex")}`;
  }
  async listGuestRequestAllocation(actor: HotelBookingActor, organizationId: string, propertyId: string, requestId: string) {
    if (!HOTEL_MANAGEMENT_ROLES.has(actor.role)) fail("Manager authorization required", 403);
    const property = await this.authorizeManual(actor, organizationId, propertyId);
    const request = await this.db.hotelGuestBookingRequest.findFirst({ where: { id: requestId, organizationId, propertyId } });
    if (!request) fail("Request not found", 404);
    const lines = await this.db.hotelGuestBookingRequestLine.findMany({ where: { requestId, organizationId, propertyId }, orderBy: { position: "asc" } });
    if (lines.length) {
      if (!["RECEIVED", "IN_REVIEW", "OPTION_OFFERED"].includes(request.status)) return { candidates: [], lines: [], reservation: null };
      const rooms = await this.db.hotelRoom.findMany({
        where: { organizationId, propertyId, isActive: true, deletedAt: null, isOutOfService: false,
          reservationRooms: { none: { date: { gte: request.checkIn, lt: request.checkOut }, reservation: { status: { in: ["HELD", "PENDING_PAYMENT", "CONFIRMED", "CHECKED_IN"] } } } },
          maintenanceBlocks: { none: { releasedAt: null, from: { lt: request.checkOut }, to: { gt: request.checkIn } } } },
        select: { id: true, code: true, roomTypeId: true },
      });
      return { reservation: null, lines: lines.map(line => ({
        id: line.id, roomTypeId: line.roomTypeId, guestNames: line.guestNames, totalAmount: String(line.totalAmount), currency: line.currency,
        candidates: rooms.filter(room => room.roomTypeId === line.roomTypeId).map(room => ({ roomId: room.id, roomCode: room.code })),
      })), candidates: [] };
    }
    const receipt = await this.db.hotelInventoryIdempotency.findUnique({ where: { organizationId_operationScope_idempotencyKey: { organizationId, operationScope: MANUAL_RESERVATIONS, idempotencyKey: this.guestRequestKey(organizationId, propertyId, requestId) } } });
    if (receipt) {
      const stored = receipt.resultJson as Record<string, unknown>;
      return { candidates: [], reservation: { reservationId: stored.reservationId, reference: stored.reference, totalAmount: stored.totalAmount } };
    }
    if (!["RECEIVED", "IN_REVIEW", "OPTION_OFFERED"].includes(request.status)) return { candidates: [], reservation: null };
    const nights = enumerateStayNights(dateOnly(request.checkIn), dateOnly(request.checkOut));
    if (request.children !== request.childAges.length || nights.length < property.minStayNights || nights.length > Math.min(property.maxStayNights, 31) || dateOnly(request.checkIn) < propertyCalendarDate(property.timezone, this.now())) return { candidates: [], reservation: null };
    const [rooms, plans, allocations, maintenance] = await Promise.all([
      this.db.hotelRoom.findMany({ where: { organizationId, propertyId, isActive: true, deletedAt: null, roomType: { isActive: true, deletedAt: null } }, select: { id: true, code: true, roomTypeId: true, isOutOfService: true, roomType: { select: { name: true, slug: true } } }, orderBy: { code: "asc" } }),
      this.db.hotelRatePlan.findMany({ where: { organizationId, propertyId, isActive: true }, select: { id: true, code: true, name: true, roomTypeId: true } }),
      this.db.hotelReservationRoom.findMany({ where: { organizationId, date: { gte: request.checkIn, lt: request.checkOut }, room: { propertyId }, reservation: { status: { in: ["HELD", "PENDING_PAYMENT", "CONFIRMED", "CHECKED_IN"] } } }, select: { roomId: true } }),
      this.db.hotelRoomMaintenanceBlock.findMany({ where: { organizationId, propertyId, releasedAt: null, from: { lt: request.checkOut }, to: { gt: request.checkIn } }, select: { roomId: true } }),
    ]);
    const occupied = new Set(allocations.map(row => row.roomId));
    const blocked = new Set(maintenance.map(row => row.roomId));
    const usable = rooms.filter(room => !room.isOutOfService && !occupied.has(room.id) && !blocked.has(room.id));
    const candidates: Array<{ roomId: string; roomCode: string; roomTypeId: string; roomTypeName: string; ratePlanId: string; ratePlanName: string; totalAmount: string; preferred: boolean }> = [];
    for (const plan of plans) {
      const matching = usable.filter(room => room.roomTypeId === plan.roomTypeId);
      if (!matching.length) continue;
      try {
        const priced = await this.db.$transaction(tx => priceHotelStay(tx, property, actor.userId, { action: "quote", roomTypeId: plan.roomTypeId, ratePlanId: plan.id, checkIn: dateOnly(request.checkIn), checkOut: dateOnly(request.checkOut), adults: request.adults, childAges: request.childAges }, this.now()));
        if (!priced.quote) continue;
        for (const room of matching) candidates.push({ roomId: room.id, roomCode: room.code, roomTypeId: room.roomTypeId, roomTypeName: room.roomType.name, ratePlanId: plan.id, ratePlanName: plan.name, totalAmount: priced.quote.totalAmount, preferred: Boolean(request.roomTypeSlug && room.roomType.slug === request.roomTypeSlug && (!request.ratePlanCode || plan.code === request.ratePlanCode)) });
      } catch (error) {
        if (!(error instanceof ApiError) || ![409, 422].includes(error.status)) throw error;
      }
    }
    candidates.sort((a, b) => Number(b.preferred) - Number(a.preferred));
    const proposed = new Set(candidates.map(candidate => candidate.roomId));
    const exclusions = rooms.filter(room => !proposed.has(room.id)).map(room => ({ roomCode: room.code, roomTypeName: room.roomType.name, reason: room.isOutOfService || blocked.has(room.id) ? "MAINTENANCE" : occupied.has(room.id) ? "OCCUPIED" : "RATE_OR_INVENTORY" }));
    return { candidates, exclusions, reservation: null };
  }
  async allocateGuestRequest(actor: HotelBookingActor, organizationId: string, propertyId: string, requestId: string, input: unknown) {
    if (input && typeof input === "object" && "assignments" in input) {
      return this.allocateMultiRoomRequest(actor, organizationId, propertyId, requestId, input);
    }
    if (!HOTEL_MANAGEMENT_ROLES.has(actor.role)) fail("Manager authorization required", 403);
    const property = await this.authorizeManual(actor, organizationId, propertyId);
    const submitted = z.object({ roomId: id, ratePlanId: id, expectedVersion: z.number().int().nonnegative(), expectedTotal: z.string().regex(/^\d{1,16}$/), guests: manualReservation.shape.guests }).strict().parse(input);
    const key = this.guestRequestKey(organizationId, propertyId, requestId);
    try {
      return await this.db.$transaction(async tx => {
        await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "HotelGuestBookingRequest" WHERE "id"=${requestId} AND "organizationId"=${organizationId} AND "propertyId"=${propertyId} FOR UPDATE`);
        const request = await tx.hotelGuestBookingRequest.findFirst({ where: { id: requestId, organizationId, propertyId } });
        if (!request) fail("Request not found", 404);
        if (await tx.hotelGuestBookingRequestLine.count({ where: { requestId, organizationId, propertyId } })) fail("Assign all requested rooms together", 422);
        const receipt = await tx.hotelInventoryIdempotency.findUnique({ where: { organizationId_operationScope_idempotencyKey: { organizationId, operationScope: MANUAL_RESERVATIONS, idempotencyKey: key } } });
        if (receipt) return receipt.resultJson;
        if (request.version !== submitted.expectedVersion) fail("Request changed; reload and try again");
        if (request.children !== request.childAges.length) fail("Child ages are required for every child", 422);
        if (!["RECEIVED", "IN_REVIEW", "OPTION_OFFERED"].includes(request.status)) fail("Request is closed or unavailable");
        const room = await tx.hotelRoom.findFirst({ where: { id: submitted.roomId, organizationId, propertyId, isActive: true, deletedAt: null, isOutOfService: false }, select: { roomTypeId: true } });
        if (!room) fail("Selected physical room is unavailable", 422);
        if (submitted.guests.some(guest => guest.isPrimary && guest.isChild)) fail("The primary guest must be an adult", 422);
        // The request accepts international contact numbers, whereas the identity hash
        // currently supports Iranian mobile numbers only. Keep other numbers on the
        // request and omit the optional hash rather than blocking the reservation.
        const canHashPhone = Boolean(normalizeCustomerPhone(request.guestPhone));
        const guests = submitted.guests.map(guest => guest.isPrimary && canHashPhone ? { ...guest, phone: request.guestPhone } : guest);
        const command = manualReservation.parse({ roomId: submitted.roomId, roomTypeId: room.roomTypeId, ratePlanId: submitted.ratePlanId, checkIn: dateOnly(request.checkIn), checkOut: dateOnly(request.checkOut), adults: request.adults, childAges: request.childAges, source: "RECEPTION", guests });
        const result = await this.createManualInTransaction(tx, actor, organizationId, propertyId, property, command, key, submitted.expectedTotal);
        const updated = await tx.hotelGuestBookingRequest.updateMany({ where: { id: requestId, organizationId, propertyId, version: request.version }, data: { status: "CLOSED", version: { increment: 1 } } });
        if (updated.count !== 1) fail("Request changed; reload and try again");
        await tx.auditLog.create({ data: { action: "CHANGE_STATUS", entityType: "HotelGuestBookingRequest", entityId: requestId, organizationId, userId: actor.userId, previousValue: { status: request.status, version: request.version }, newValue: { status: "CLOSED", version: request.version + 1, action: "ALLOCATE_RESERVATION" } } });
        await recordHotelRequestActivity(tx, organizationId, "HOTEL_RESERVATION_ALLOCATED", "درخواست اقامت با تخصیص اتاق به رزرو تبدیل شد.");
        return result;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10000, timeout: 20000 });
    } catch (error) {
      if (isMissingHotelMaintenanceTableError(error)) throw new ApiError(503, HOTEL_MAINTENANCE_SCHEMA_NOT_READY);
      if (error instanceof Prisma.PrismaClientKnownRequestError && (
        error.code === "P2002" || error.code === "P2034" || (error.code === "P2010" && error.meta?.code === "40001")
      )) fail("Room or inventory changed while saving; refresh and choose another room", 409);
      throw error;
    }
  }

  private async allocateMultiRoomRequest(actor: HotelBookingActor, organizationId: string, propertyId: string, requestId: string, input: unknown) {
    if (!HOTEL_MANAGEMENT_ROLES.has(actor.role)) fail("Manager authorization required", 403);
    const property = await this.authorizeManual(actor, organizationId, propertyId);
    if (property.operationalMode !== "RESERVATION") fail("Operational reservations are disabled for this property", 403);
    const command = z.object({
      assignments: z.array(z.object({ lineId: id, roomId: id }).strict()).min(1).max(8),
      expectedVersion: z.number().int().nonnegative(),
      message: z.string().trim().max(500).optional(),
    }).strict().parse(input);
    if (new Set(command.assignments.map(a => a.roomId)).size !== command.assignments.length ||
        new Set(command.assignments.map(a => a.lineId)).size !== command.assignments.length) fail("Distinct rooms and lines required", 422);
    const key = this.guestRequestKey(organizationId, propertyId, requestId) + ":multi";
    const fingerprint = createHash("sha256").update(JSON.stringify([actor.userId, command])).digest("hex");
    try {
      return await this.db.$transaction(async tx => {
        await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "HotelGuestBookingRequest" WHERE "id"=${requestId} AND "organizationId"=${organizationId} AND "propertyId"=${propertyId} FOR UPDATE`);
        const request = await tx.hotelGuestBookingRequest.findFirst({ where: { id: requestId, organizationId, propertyId }, include: { lines: { orderBy: { position: "asc" } } } });
        if (!request) fail("Request not found", 404);
        const receipt = await tx.hotelInventoryIdempotency.findUnique({ where: { organizationId_operationScope_idempotencyKey: { organizationId, operationScope: MANUAL_RESERVATIONS, idempotencyKey: key } } });
        if (receipt) {
          if (receipt.requestFingerprint !== fingerprint) fail("Approval conflict");
          return receipt.resultJson;
        }
        if (request.version !== command.expectedVersion || !["RECEIVED", "IN_REVIEW", "OPTION_OFFERED"].includes(request.status)) fail("Request changed or closed");
        if (!request.lines.length || request.lines.length !== command.assignments.length) fail("Assign every requested room", 422);
        const typeIds = [...new Set(request.lines.map(line => line.roomTypeId))].sort();
        const lockedTypes = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          SELECT "id" FROM "HotelRoomType" WHERE "organizationId"=${organizationId} AND "propertyId"=${propertyId}
            AND "id" IN (${Prisma.join(typeIds)}) AND "isActive"=true AND "deletedAt" IS NULL ORDER BY "id" FOR UPDATE
        `);
        if (lockedTypes.length !== typeIds.length) fail("Requested room type is unavailable");
        const members = [];
        for (const line of [...request.lines].sort((a, b) => a.roomTypeId.localeCompare(b.roomTypeId) || a.position - b.position)) {
          const assignment = command.assignments.find(a => a.lineId === line.id);
          if (!assignment) fail("Missing room assignment", 422);
          const guests = line.guestNames.map((fullName, i) => ({
            fullName, isPrimary: i === 0, isChild: i >= line.adults,
            ...(i >= line.adults ? { age: line.childAges[i - line.adults] } : {}),
          }));
          const currentQuote = (await priceHotelStay(tx, property, actor.userId, {
            action: "quote", roomTypeId: line.roomTypeId, ratePlanId: line.ratePlanId,
            checkIn: dateOnly(request.checkIn), checkOut: dateOnly(request.checkOut), adults: line.adults, childAges: line.childAges,
          }, this.now())).quote!;
          const agreedPolicy = line.policySnapshot as unknown as { id: string; version: number };
          if (currentQuote.totalAmount !== String(line.totalAmount) || currentQuote.currency !== line.currency ||
              currentQuote.policy.id !== agreedPolicy.id || currentQuote.policy.version !== agreedPolicy.version) fail("Price or policy changed; customer consent is required");
          const result = await this.createManualInTransaction(tx, actor, organizationId, propertyId, property, manualReservation.parse({
            roomId: assignment.roomId, roomTypeId: line.roomTypeId, ratePlanId: line.ratePlanId,
            checkIn: dateOnly(request.checkIn), checkOut: dateOnly(request.checkOut),
            adults: line.adults, childAges: line.childAges, guests, source: "RECEPTION",
          }), key + ":" + line.position, String(line.totalAmount)) as { reservationId: string; reference: string };
          await tx.hotelGuestBookingRequestLine.update({ where: { id: line.id }, data: { reservationId: result.reservationId } });
          members.push(result);
        }
        const changed = await tx.hotelGuestBookingRequest.updateMany({ where: { id: requestId, organizationId, propertyId, version: command.expectedVersion }, data: { status: "CLOSED", decisionAt: this.now(), managerMessage: command.message === undefined ? request.managerMessage : command.message || null, version: { increment: 1 } } });
        if (changed.count !== 1) fail("Request changed");
        await tx.auditLog.create({ data: { action: "CHANGE_STATUS", entityType: "HotelGuestBookingRequest", entityId: requestId, organizationId, userId: actor.userId, previousValue: { status: request.status }, newValue: { status: "CLOSED", action: "ALLOCATE_RESERVATION" } } });
        await recordHotelRequestActivity(tx, organizationId, "HOTEL_RESERVATION_ALLOCATED", "درخواست اقامت با تخصیص اتاق به رزرو تبدیل شد.");
        const result = json({ members });
        await tx.hotelInventoryIdempotency.create({ data: { id: randomUUID(), organizationId, operationScope: MANUAL_RESERVATIONS, idempotencyKey: key, requestFingerprint: fingerprint, status: "COMPLETED", resultJson: result, completedAt: this.now() } });
        return result;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10000, timeout: 30000 });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError &&
          (["P2002", "P2034"].includes(error.code) || (error.code === "P2010" && ["40001", "40P01"].includes(String(error.meta?.code))))) fail("Inventory changed; reload and retry");
      throw error;
    }
  }
  /** Creates an immediately confirmed, unpaid reception booking behind the manual operations gate. */
  async createManual(actor: HotelBookingActor, organizationId: string, propertyId: string, input: unknown, idempotencyKey: string) {
    if (actor.role === "STAFF") fail("Manager authorization required", 403);
    const property = await this.authorizeManual(actor, organizationId, propertyId);
    const command = manualReservation.parse(input);
    if (idempotencyKey.trim().length < 8 || idempotencyKey.length > 200) fail("Idempotency-Key required", 400);
    try {
      return await this.db.$transaction(tx => this.createManualInTransaction(tx, actor, organizationId, propertyId, property, command, idempotencyKey), { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10000, timeout: 20000 });
    } catch (error) {
      if (isMissingHotelMaintenanceTableError(error)) throw new ApiError(503, HOTEL_MAINTENANCE_SCHEMA_NOT_READY);
      if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2002" || error.code === "P2034")) fail("Room or inventory changed while saving; refresh and choose another room", 409);
      throw error;
    }
  }
  private async createManualInTransaction(tx: Tx, actor: HotelBookingActor, organizationId: string, propertyId: string, property: HotelPricingProperty, command: z.infer<typeof manualReservation>, idempotencyKey: string, expectedTotal?: string) {
    const guestRecords = command.guests.map(guest => {
      const normalizedPhone = guest.phone ? normalizeCustomerPhone(guest.phone) : null;
      if (guest.phone && !normalizedPhone) fail("Enter a valid guest phone number", 422);
      return { fullName: guest.fullName, isPrimary: guest.isPrimary, isChild: guest.isChild ?? false, age: guest.isChild ? guest.age ?? null : null, phoneHash: normalizedPhone ? hashCustomerIdentifier(organizationId, normalizedPhone) : undefined };
    });
    if (command.guests.filter(guest => guest.isPrimary).length !== 1 || guestRecords.filter(guest => !guest.isChild).length !== command.adults || guestRecords.filter(guest => guest.isChild).length !== command.childAges.length || !isDeepStrictEqual(guestRecords.filter(guest => guest.isChild).map(guest => guest.age).sort(), [...command.childAges].sort())) fail("Guest details do not match the party size", 422);
    if (guestRecords.some(guest => guest.isChild && (guest.age === null || guest.age < 0 || guest.age > 17))) fail("Enter a valid age for each child", 422);
    const nights = enumerateStayNights(command.checkIn, command.checkOut);
    if (nights.length < property.minStayNights || nights.length > Math.min(property.maxStayNights, 31)) fail("Stay is outside property limits", 422);
    const fingerprint = createHash("sha256").update(JSON.stringify([actor.userId, propertyId, command])).digest("hex");

    await assertHotelOperationalReservationSchemaReady(tx);
    await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${JSON.stringify([organizationId, MANUAL_RESERVATIONS, idempotencyKey])},0))`);
    const key = { organizationId_operationScope_idempotencyKey: { organizationId, operationScope: MANUAL_RESERVATIONS, idempotencyKey } };
    const replay = await tx.hotelInventoryIdempotency.findUnique({ where: key });
    if (replay) { if (replay.requestFingerprint !== fingerprint) fail("Idempotency-Key conflict"); return replay.resultJson; }
    const activeProperty = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT "id" FROM "HotelProperty" WHERE "id"=${propertyId} AND "organizationId"=${organizationId} AND "isActive"=true AND "deletedAt" IS NULL FOR SHARE`);
    if (!activeProperty.length) fail("Hotel property is inactive", 404);
    const lockedType = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT "id" FROM "HotelRoomType" WHERE "id"=${command.roomTypeId} AND "propertyId"=${propertyId} AND "organizationId"=${organizationId} AND "isActive"=true AND "deletedAt" IS NULL FOR UPDATE`);
    if (!lockedType.length) fail("Room type is not available", 422);
    await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "HotelRoom" WHERE "id"=${command.roomId} AND "organizationId"=${organizationId} AND "propertyId"=${propertyId} FOR UPDATE`);
    const room = await tx.hotelRoom.findFirst({ where: { id: command.roomId, organizationId, propertyId, roomTypeId: command.roomTypeId, isActive: true, deletedAt: null, isOutOfService: false }, select: { id: true } });
    if (!room) fail("Selected physical room is unavailable", 422);
    const from = new Date(`${command.checkIn}T00:00:00.000Z`), to = new Date(`${command.checkOut}T00:00:00.000Z`);
    const [allocation, maintenance] = await Promise.all([
      tx.hotelReservationRoom.findFirst({ where: { organizationId, roomId: command.roomId, date: { in: nights.map(day => new Date(`${day}T00:00:00.000Z`)) }, reservation: { status: { in: ["HELD", "PENDING_PAYMENT", "CONFIRMED", "CHECKED_IN"] } } }, select: { date: true } }),
      tx.hotelRoomMaintenanceBlock.findFirst({ where: { organizationId, propertyId, roomId: command.roomId, releasedAt: null, from: { lt: to }, to: { gt: from } }, select: { id: true } }),
    ]);
    if (allocation) fail("Selected physical room is occupied for one or more stay nights");
    if (maintenance) fail("Selected physical room has scheduled maintenance during this stay");
    const now = this.now();
    const today = propertyCalendarDate(property.timezone, now);
    if (command.checkIn < today) fail("Stay is outside property limits: check-in precedes property today", 422);
    const quote = (await priceHotelStay(tx, property, actor.userId, { action: "quote", roomTypeId: command.roomTypeId, ratePlanId: command.ratePlanId, checkIn: command.checkIn, checkOut: command.checkOut, adults: command.adults, childAges: command.childAges }, now)).quote!;
    if (expectedTotal !== undefined && quote.totalAmount !== expectedTotal) fail("Price changed; refresh and review before confirming");
    const holdId = randomUUID(), reference = `HD-${holdId.slice(0, 12).toUpperCase()}`;
    const repository = new PrismaHotelRepositories(this.db);
    const claimed = await repository.claimInventoryAndCreateHold({ scope: { organizationId }, propertyId, roomTypeId: command.roomTypeId, nights, quantity: 1, now, hold: { id: holdId, organizationId, propertyId, roomTypeId: command.roomTypeId, reference, checkIn: command.checkIn, checkOut: command.checkOut, nights, quantity: 1, expiresAt: new Date(now.getTime() + 600_000), status: "ACTIVE", createdAt: now } }, tx);
    if (!claimed.isClaimed) fail(claimed.reason === "CONFLICT" ? "Inventory changed; reload and try again" : "No room inventory is available for these dates");
    const reservationKey = `manual:${createHash("sha256").update(idempotencyKey).digest("hex")}`;
    const reservation = await repository.createReservation({ id: randomUUID(), organizationId, propertyId, reference, idempotencyKey: reservationKey, holdId, roomTypeId: command.roomTypeId, ratePlanId: command.ratePlanId, status: "PENDING_PAYMENT", checkIn: command.checkIn, checkOut: command.checkOut, nights, nightlyRates: quote.nightlyRates, totalAmount: Number(quote.totalAmount), currency: quote.currency, cancellationPolicySnapshot: quote.policy, guests: guestRecords, occupancy: { adults: command.adults, children: command.childAges.length, childAges: command.childAges }, createdAt: now, updatedAt: now }, tx);
    await tx.hotelBookingHold.update({ where: { id: holdId }, data: { status: "CONSUMED", expiresAt: new Date("9999-12-31T00:00:00.000Z") } });
    await tx.hotelReservation.update({ where: { id: reservation.id }, data: { status: "CONFIRMED", confirmedAt: now } });
    const assigned = await tx.hotelReservationRoom.updateMany({ where: { organizationId, reservationId: reservation.id, roomId: null }, data: { roomId: command.roomId } });
    if (assigned.count !== nights.length) fail("Reservation room allocation could not be completed");
    const result = { reservationId: reservation.id, reference, status: "CONFIRMED", totalAmount: String(quote.totalAmount), currency: quote.currency, source: command.source, paymentStatus: "UNPAID" };
    await tx.hotelInventoryIdempotency.create({ data: { id: randomUUID(), organizationId, operationScope: MANUAL_RESERVATIONS, idempotencyKey, requestFingerprint: fingerprint, status: "COMPLETED", resultJson: json({ ...result, propertyId, action: "CREATE_MANUAL_RESERVATION", actorUserId: actor.userId }), completedAt: now } });
    return result;
  }
  async createGroup(actor: HotelBookingActor, organizationId: string, propertyId: string, input: unknown, idempotencyKey: string) {
    if (actor.role === "STAFF") fail("Manager authorization required", 403);
    const property = await this.authorizeManual(actor, organizationId, propertyId);
    const command = groupReservation.parse(input);
    if (idempotencyKey.trim().length < 8 || idempotencyKey.length > 200) fail("Idempotency-Key required", 400);
    if (!distinctGroupRooms(command.rooms)) fail("Distinct physical rooms required for a group", 422);
    const fingerprint = createHash("sha256").update(JSON.stringify([actor.userId, propertyId, command])).digest("hex");
    try {
      return await this.db.$transaction(async tx => {
        await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${JSON.stringify([organizationId, GROUP_RESERVATIONS, idempotencyKey])},0))`);
        const key = { organizationId_operationScope_idempotencyKey: { organizationId, operationScope: GROUP_RESERVATIONS, idempotencyKey } };
        const replay = await tx.hotelInventoryIdempotency.findUnique({ where: key });
        if (replay) {
          if (replay.requestFingerprint !== fingerprint || replay.status !== "COMPLETED") fail("Idempotency-Key conflict");
          return groupReceipt.parse(replay.resultJson);
        }
        const groupReference = `HG-${randomUUID().toUpperCase()}`;
        const members: Array<z.infer<typeof groupMember>> = [];
        for (const room of orderGroupRooms(command.rooms)) {
          const result = await this.createManualInTransaction(tx, actor, organizationId, propertyId, property, { ...room, checkIn: command.checkIn, checkOut: command.checkOut }, `group-member:${randomUUID()}`);
          members.push(groupMember.parse(result));
        }
        const receipt = { groupReference, name: command.name, checkIn: command.checkIn, checkOut: command.checkOut, members };
        await tx.hotelInventoryIdempotency.create({ data: { id: randomUUID(), organizationId, operationScope: GROUP_RESERVATIONS, idempotencyKey, requestFingerprint: fingerprint, status: "COMPLETED", resultJson: json({ ...receipt, propertyId, actorUserId: actor.userId }), completedAt: this.now() } });
        return receipt;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10000, timeout: 30000 });
    } catch (error) {
      if (isMissingHotelMaintenanceTableError(error)) throw new ApiError(503, HOTEL_MAINTENANCE_SCHEMA_NOT_READY);
      if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2002" || error.code === "P2034")) fail("Room or inventory changed while saving; refresh and choose another room", 409);
      throw error;
    }
  }
  async listGroups(actor: HotelBookingActor, organizationId: string, propertyId: string, reference: string | null) {
    if (actor.role === "STAFF") fail("Manager authorization required", 403);
    await this.authorizeManual(actor, organizationId, propertyId);
    if (reference !== null && !validGroupReference(reference)) fail("Invalid group reference", 400);
    const rows = await this.db.hotelInventoryIdempotency.findMany({ where: { organizationId, operationScope: GROUP_RESERVATIONS, status: "COMPLETED", AND: [{ resultJson: { path: ["propertyId"], equals: propertyId } }, ...(reference ? [{ resultJson: { path: ["groupReference"], equals: reference } }] : [])] }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: GROUP_PAGE_SIZE, select: { resultJson: true } });
    const receipts = rows.map(row => groupReceipt.parse(row.resultJson));
    const ids = receipts.flatMap(row => row.members.map(member => member.reservationId));
    const current = await this.db.hotelReservation.findMany({ where: { organizationId, propertyId, id: { in: ids } }, select: { id: true, status: true, checkIn: true, checkOut: true, totalAmount: true, currency: true } });
    const byId = new Map(current.map(row => [row.id, row]));
    return { groups: receipts.map(receipt => ({ ...receipt, members: receipt.members.map(member => {
      const row = byId.get(member.reservationId);
      return { ...member, current: row ? { status: row.status, checkIn: dateOnly(row.checkIn), checkOut: dateOnly(row.checkOut), totalAmount: row.totalAmount.toString(), currency: row.currency } : null };
    }) })) };
  }
  private async lockQuote(tx: Tx, actor: HotelBookingActor, organizationId: string, propertyId: string, quoteId: string) {
    await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "HotelStayQuote" WHERE "id"=${quoteId} AND "organizationId"=${organizationId} AND "propertyId"=${propertyId} FOR UPDATE`);
    const row = await tx.hotelStayQuote.findFirst({ where: { id: quoteId, organizationId, propertyId } });
    if (!row || (actor.role === "CUSTOMER" && row.userId !== actor.userId) || !await tx.hotelInventoryIdempotency.findFirst({ where: { organizationId, operationScope: QUOTES, idempotencyKey: quoteId } })) fail("Quote not found", 404);
    return { row: row!, quote: row!.snapshot as unknown as HotelPricedQuote };
  }
  async execute(actor: HotelBookingActor, organizationId: string, propertyId: string, input: unknown, idempotencyKey: string) {
    const submitted = hotelOperationalCommand.parse(input);
    if (actor.role === "STAFF" && (!HOTEL_STAFF_RECEPTION_ACTIONS.has(submitted.action) || (submitted.action === "check-out" && submitted.earlyDeparture !== undefined))) {
      fail("Manager authorization required", 403);
    }
    const stayChange = ["preview-amend-stay", "amend-stay", "move-room", "mark-no-show"].includes(submitted.action);
    if (stayChange && actor.role === "CUSTOMER") fail("Reception role required", 403);
    const manualAction = actor.role !== "CUSTOMER" && ["cancel", "assign-room", "check-in", "check-out", "preview-amend-stay", "amend-stay", "move-room", "mark-no-show"].includes(submitted.action);
    const demoManualLifecycle = manualAction && process.env.HOTEL_MANUAL_ROOM_MANAGEMENT_ENABLED !== "1" && await this.isDamoonDemoProperty(actor, organizationId, propertyId);
    const manualLifecycle = manualAction && (process.env.HOTEL_MANUAL_ROOM_MANAGEMENT_ENABLED === "1" || demoManualLifecycle);
    if (stayChange && !manualLifecycle) fail("Manual room management is disabled", 403);
    if (manualLifecycle) await this.authorizeManual(actor, organizationId, propertyId);
    else await this.authorize(actor, organizationId, propertyId);
    if (idempotencyKey.length < 8 || idempotencyKey.length > 200) fail("Idempotency-Key required", 400);
    if (["quote", "search", "quote-request"].includes(submitted.action)) await this.expire(organizationId, propertyId);
    const fingerprint = createHash("sha256").update(JSON.stringify([actor.userId, propertyId, submitted])).digest("hex");
    const receipt = await this.db.$transaction(async tx => {
      await assertHotelOperationalReservationSchemaReady(tx);
      await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${JSON.stringify([organizationId, ACTIONS, idempotencyKey])},0))`);
      const key = { organizationId_operationScope_idempotencyKey: { organizationId, operationScope: ACTIONS, idempotencyKey } };
      const replay = await tx.hotelInventoryIdempotency.findUnique({ where: key });
      if (replay) { if (replay.requestFingerprint !== fingerprint) fail("Idempotency-Key conflict"); return replay.resultJson; }
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "HotelProperty" WHERE "id"=${propertyId} AND "organizationId"=${organizationId} FOR SHARE`);
      const property = await tx.hotelProperty.findFirst({ where: { id: propertyId, organizationId, ...(!manualLifecycle ? { operationalMode: "RESERVATION" } : {}), isActive: true, deletedAt: null }, select: { ...HOTEL_BOOKING_BASE_PROPERTY_SELECT, operationalMode: true, manualConfirmationPolicy: true, allowedOfflinePaymentMethods: true, minimumVerifiedDepositAmount: true, pendingPaymentMinutes: true } });
      if (!property) fail("Operational reservations disabled", 403);
      const now = this.now(); const repo = new PrismaHotelRepositories(this.db);
      let result: Record<string, unknown>;
      const command = submitted.action === "quote-request" ? await (async () => {
        if (actor.role !== "CUSTOMER") fail("Customer account required", 403);
        const request = await tx.hotelStayRequest.findFirst({ where: { id: submitted.requestId, organizationId, propertyId, userId: actor.userId, status: { in: ["NEW", "CONTACTED"] } } });
        if (!request) fail("Request not found or closed", 404);
        const q = request!.snapshot as unknown as HotelPricedQuote;
        return { action: "quote" as const, roomTypeId: q.roomTypeId, ratePlanId: q.ratePlanId, checkIn: q.checkIn, checkOut: q.checkOut, adults: q.adults, childAges: q.childAges };
      })() : submitted;
      if (command.action === "quote" || command.action === "search") {
        const nights = enumerateStayNights(command.checkIn, command.checkOut);
        const today = propertyCalendarDate(property!.timezone, now);
        if (command.checkIn < today) fail("Stay is outside property limits: check-in precedes property today", 422);
        if (nights.length < property!.minStayNights || nights.length > property!.maxStayNights) fail("Stay is outside property limits", 422);
        const priced = await priceHotelStay(tx, property!, actor.userId, command, now);
        if (priced.quote) {
          const quote = priced.quote;
          await tx.hotelStayQuote.create({ data: { id: quote.id, organizationId, propertyId, userId: actor.userId, snapshot: json(quote), expiresAt: new Date(quote.expiresAt) } });
          await tx.hotelInventoryIdempotency.create({ data: { id: randomUUID(), organizationId, operationScope: QUOTES, idempotencyKey: quote.id, requestFingerprint: fingerprint, status: "COMPLETED", resultJson: json({ quoteId: quote.id }), completedAt: now } });
        }
        result = priced;
      } else if (command.action === "hold" || command.action === "reserve") {
        const { quote } = await this.lockQuote(tx, actor, organizationId, propertyId, command.quoteId);
        // Serialize pricing/resource edits against this transaction, then re-price on the server.
        await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "HotelRoomType" WHERE "id"=${quote.roomTypeId} AND "organizationId"=${organizationId} FOR SHARE`);
        await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "HotelRatePlan" WHERE "id"=${quote.ratePlanId} AND "organizationId"=${organizationId} FOR SHARE`);
        if (quote.policy.id) await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "HotelCancellationPolicy" WHERE "id"=${quote.policy.id} AND "organizationId"=${organizationId} FOR SHARE`);
        if (command.action === "reserve" && quote.reservationId) {
          const reservation = await tx.hotelReservation.findFirstOrThrow({ where: { id: quote.reservationId, organizationId, propertyId } });
          if (quote.holdId !== command.holdId) fail("Hold mismatch");
          const stored = await tx.hotelReservationGuest.findMany({ where: { reservationId: reservation.id }, select: { fullName: true, isPrimary: true, isChild: true, age: true }, orderBy: { fullName: "asc" } });
          const desired = command.guests.map(g => ({ fullName: g.fullName, isPrimary: g.isPrimary, isChild: g.isChild ?? false, age: g.age ?? null })).sort((a,b) => a.fullName.localeCompare(b.fullName));
          if (!isDeepStrictEqual(stored, desired)) fail("Reservation retry conflict");
          result = { reservation: this.summary(reservation) };
        } else {
          if (new Date(quote.expiresAt) <= now) fail("Quote expired");
          const repriced = (await priceHotelStay(tx, property!, quote.actorUserId, { ...quote, action: "quote" }, now, { requireAvailability: command.action === "hold" && !quote.holdId })).quote!;
          const terms = (q: HotelPricedQuote) => ({ total: q.totalAmount, currency: q.currency, nights: q.nightlyRates, version: q.policyVersion, policy: { ...q.policy, capturedAt: undefined } });
          if (!isDeepStrictEqual(json(terms(quote)), json(terms(repriced)))) fail("Quote changed; request a new quote");
          if (command.action === "hold") {
            if (quote.holdId) {
              const held = await tx.hotelBookingHold.findFirst({ where: { id: quote.holdId, organizationId, propertyId, status: "ACTIVE", expiresAt: { gt: now } } });
              if (!held) fail("Hold expired"); result = { hold: held };
            } else {
              const holdId = randomUUID(), reference = `HT-${holdId}`, expiresAt = new Date(Math.min(new Date(quote.expiresAt).getTime(), now.getTime() + 600000));
              const claimed = await repo.claimInventoryAndCreateHold({ scope: { organizationId }, propertyId, roomTypeId: quote.roomTypeId, nights: enumerateStayNights(quote.checkIn, quote.checkOut), quantity: 1, now, hold: { id: holdId, organizationId, propertyId, roomTypeId: quote.roomTypeId, reference, checkIn: quote.checkIn, checkOut: quote.checkOut, nights: enumerateStayNights(quote.checkIn, quote.checkOut), quantity: 1, expiresAt, status: "ACTIVE", createdAt: now } }, tx);
              if (!claimed.isClaimed) fail(claimed.reason ?? "Inventory conflict");
              await tx.hotelBookingHold.update({ where: { id: holdId }, data: { ratePlanId: quote.ratePlanId, currency: quote.currency, totalAmount: BigInt(quote.totalAmount), nightlyRates: quote.nightlyRates, cancellationPolicySnapshot: json(quote.policy) } });
              quote.holdId = holdId;
              result = { hold: { id: holdId, reference, expiresAt } };
            }
          } else {
            if (actor.role !== "CUSTOMER") fail("Customer account required to reserve", 403);
            if (!quote.holdId || quote.holdId !== command.holdId) fail("Quote and hold mismatch", 403);
            if (command.guests.length !== quote.adults + quote.childAges.length || command.guests.filter(g => g.isPrimary).length !== 1 || command.guests.filter(g => !g.isChild).length !== quote.adults || !isDeepStrictEqual(command.guests.filter(g => g.isChild).map(g => g.age).sort(), [...quote.childAges].sort())) fail("Guests do not match quoted occupancy", 422);
            const held = await tx.hotelBookingHold.findFirstOrThrow({ where: { id: quote.holdId, organizationId, propertyId } });
            if (held.status !== "ACTIVE" || held.expiresAt <= now) fail("Hold expired");
            const reservation = await repo.createReservation({ id: randomUUID(), organizationId, propertyId, reference: held.reference, idempotencyKey: `operational:${quote.id}`, holdId: held.id, roomTypeId: quote.roomTypeId, ratePlanId: quote.ratePlanId, status: "PENDING_PAYMENT", checkIn: quote.checkIn, checkOut: quote.checkOut, nights: enumerateStayNights(quote.checkIn, quote.checkOut), nightlyRates: quote.nightlyRates, totalAmount: Number(quote.totalAmount), currency: quote.currency, cancellationPolicySnapshot: quote.policy, guests: command.guests, createdAt: now, updatedAt: now }, tx);
            // An authenticated customer created this reservation from their
            // tenant-bound quote. Persist permanent ownership transactionally;
            // staff-created reservations remain unowned until explicit claim.
            if (actor.role === "CUSTOMER") {
              await tx.hotelReservationOwnership.create({
                data: { reservationId: reservation.id, organizationId, propertyId, userId: actor.userId, claimedAt: now },
              });
            }
            const pendingPaymentExpiresAt = new Date(now.getTime() + property!.pendingPaymentMinutes * 60_000);
            const consumedHold = await tx.hotelBookingHold.updateMany({ where: { id: held.id, organizationId, propertyId, status: "CONSUMED" }, data: { expiresAt: pendingPaymentExpiresAt } });
            if (consumedHold.count !== 1) fail("Reservation hold could not be converted");
            await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${JSON.stringify([organizationId, "HOTEL_OPERATIONAL_GUEST", actor.userId])},0))`);
            const guest = await tx.guestCustomer.upsert({ where: { sessionId: `hotel-operational:${organizationId}:${actor.userId}` }, update: {}, create: { sessionId: `hotel-operational:${organizationId}:${actor.userId}`, name: command.guests.find(g => g.isPrimary)!.fullName } });
            if (!await tx.customerIdentity.findFirst({ where: { organizationId, userId: actor.userId, guestCustomerId: guest.id } })) await tx.customerIdentity.create({ data: { organizationId, userId: actor.userId, guestCustomerId: guest.id } });
            await tx.hotelReservation.update({ where: { id: reservation.id }, data: { guestCustomerId: guest.id } });
            quote.reservationId = reservation.id; result = { reservation: this.summary(reservation) };
          }
          await tx.hotelStayQuote.update({ where: { id: quote.id }, data: { snapshot: json(quote) } });
        }
      } else {
        const candidates = await this.quotes(tx, organizationId, propertyId, actor);
        const manualCandidates = manualLifecycle ? await tx.hotelInventoryIdempotency.findMany({ where: { organizationId, operationScope: MANUAL_RESERVATIONS, AND: [{ resultJson: { path: ["propertyId"], equals: propertyId } }] }, select: { resultJson: true } }) : [];
        const isManualReservation = manualCandidates.some(row => row.resultJson && typeof row.resultJson === "object" && !Array.isArray(row.resultJson) && row.resultJson.reservationId === command.reservationId);
        const isQuotedReservation = candidates.some(row => (row.snapshot as unknown as HotelPricedQuote).reservationId === command.reservationId);
        const isDemoReservation = demoManualLifecycle && Boolean(await tx.hotelReservation.findFirst({ where: { id: command.reservationId, organizationId, propertyId }, select: { id: true } }));
        const quotedReceptionEnabled =
          (command.action === "assign-room" || command.action === "check-in" || command.action === "check-out") &&
          property?.operationalMode === "RESERVATION" &&
          process.env.HOTEL_OPERATIONAL_RESERVATIONS_ENABLED === "1" &&
          process.env.HOTEL_GUEST_PORTAL_ENABLED === "1";
        const canUseManualReservation = manualLifecycle && (isManualReservation || isDemoReservation);
        const canUseQuotedReservation = isQuotedReservation && (!manualLifecycle || quotedReceptionEnabled);
        if (!canUseManualReservation && !canUseQuotedReservation) fail("Reservation not found", 404);
        await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "HotelReservation" WHERE "id"=${command.reservationId} AND "organizationId"=${organizationId} AND "propertyId"=${propertyId} FOR UPDATE`);
        let reservation = await tx.hotelReservation.findFirstOrThrow({ where: { id: command.reservationId, organizationId, propertyId }, include: { nights: true, hold: true } });
        let stayChangeResult: Record<string, unknown> = {};
        if (command.action === "preview-amend-stay" || command.action === "amend-stay") {
          if (!isManualReservation || isQuotedReservation) fail("STAY_AMENDMENT_MANUAL_ONLY", 422);
          const amendment = await amendManualHotelStay(tx, { reservation, property: property!, actorUserId: actor.userId, command, now });
          stayChangeResult = { amendment };
          if (command.action === "amend-stay") reservation = await tx.hotelReservation.findFirstOrThrow({ where: { id: reservation.id, organizationId, propertyId }, include: { nights: true, hold: true } });
        } else if (command.action === "move-room") {
          const today = propertyCalendarDate(property!.timezone, now);
          if (reservation.status !== "CHECKED_IN" || today < dateOnly(reservation.checkIn) || today >= dateOnly(reservation.checkOut)) fail("Invalid reception transition");
          const remaining = reservation.nights.filter(n => dateOnly(n.date) >= today).sort((a,b) => a.date.getTime() - b.date.getTime());
          const dates = enumerateStayNights(today, dateOnly(reservation.checkOut));
          if (remaining.length !== dates.length || remaining.some((n,i) => dateOnly(n.date) !== dates[i] || n.roomId !== command.expectedRoomId || n.roomTypeId !== reservation.roomTypeId)) fail("STAY_AMENDMENT_STALE");
          if (!remaining.length || command.roomId === command.expectedRoomId) fail("STAY_AMENDMENT_NO_CHANGE", 422);
          await this.lockRoom(tx, organizationId, propertyId, reservation.roomTypeId, command.roomId);
          await this.assertNoInHouseOccupant(tx, organizationId, propertyId, command.roomId, reservation.id, today);
          await this.assertRoomMaintenanceClear(tx, organizationId, propertyId, command.roomId, new Date(today + "T00:00:00.000Z"), reservation.checkOut);
          if (await tx.hotelReservationRoom.findFirst({ where: { organizationId, roomId: command.roomId, date: { in: remaining.map(n => n.date) }, reservationId: { not: reservation.id } } })) fail("Room is already assigned");
          const moved = await tx.hotelReservationRoom.updateMany({ where: { organizationId, reservationId: reservation.id, roomId: command.expectedRoomId, date: { in: remaining.map(n => n.date) } }, data: { roomId: command.roomId } });
          if (moved.count !== remaining.length) fail("STAY_AMENDMENT_STALE");
          stayChangeResult = { roomMove: { fromRoomId: command.expectedRoomId, toRoomId: command.roomId, dates, effectiveDate: today } };
          reservation = await tx.hotelReservation.update({ where: { id: reservation.id }, data: { version: { increment: 1 } }, include: { nights: true, hold: true } });
        } else if (command.action === "select-payment-method") {
          if (actor.role !== "CUSTOMER") fail("Guest account required to select a payment method", 403);
          if (reservation.status !== "PENDING_PAYMENT") fail("Only pending reservations can select a payment method");
          if (!reservation.holdId) fail("Reservation hold is unavailable");
          await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "HotelBookingHold" WHERE "id"=${reservation.holdId} AND "organizationId"=${organizationId} AND "propertyId"=${propertyId} FOR UPDATE`);
          const activeHold = await tx.hotelBookingHold.findFirst({ where: { id: reservation.holdId, organizationId, propertyId } });
          if (!activeHold || activeHold.status !== "CONSUMED" || activeHold.expiresAt <= now) fail("Reservation hold expired");
          if (!property!.allowedOfflinePaymentMethods.includes(command.method)) fail("Payment method is not enabled for this property", 422);
          const selected = await tx.hotelReservation.updateMany({ where: { id: reservation.id, organizationId, propertyId, status: "PENDING_PAYMENT", version: reservation.version }, data: { paymentMethod: command.method, version: { increment: 1 } } });
          if (selected.count !== 1) fail("Reservation changed while selecting payment method");
          reservation = await tx.hotelReservation.findFirstOrThrow({ where: { id: reservation.id, organizationId, propertyId }, include: { nights: true, hold: true } });
        } else if (command.action === "confirm-reservation") {
          if (actor.role === "CUSTOMER") fail("Reception role required", 403);
          if (reservation.status !== "PENDING_PAYMENT") fail("Only pending reservations can be confirmed");
          if (!reservation.holdId || !reservation.hold || reservation.hold.status !== "CONSUMED") fail("Reservation hold is unavailable");
          await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "HotelBookingHold" WHERE "id"=${reservation.holdId} AND "organizationId"=${organizationId} AND "propertyId"=${propertyId} FOR UPDATE`);
          const hold = await tx.hotelBookingHold.findFirst({ where: { id: reservation.holdId, organizationId, propertyId } });
          if (!hold || hold.status !== "CONSUMED" || hold.expiresAt <= now) fail("Reservation hold expired");
          if (!reservation.paymentMethod || !property!.allowedOfflinePaymentMethods.includes(reservation.paymentMethod)) fail("Select an enabled payment method before confirmation");
          if (property!.manualConfirmationPolicy === "CASH_ON_ARRIVAL") {
            if (reservation.paymentMethod === "BANK_TRANSFER" && reservation.paidAmount < reservation.totalAmount) fail("Bank transfer confirmation requires a verified full payment");
          } else if (property!.manualConfirmationPolicy === "MINIMUM_VERIFIED_DEPOSIT") {
            const minimum = property!.minimumVerifiedDepositAmount;
            if (minimum === null || minimum <= BigInt(0) || minimum > MAX_RIAL || reservation.paidAmount < minimum) fail("Minimum verified deposit has not been received");
          } else {
            fail("Manual confirmation is disabled for this property", 403);
          }
          const confirmed = await tx.hotelReservation.updateMany({ where: { id: reservation.id, organizationId, propertyId, status: "PENDING_PAYMENT", version: reservation.version }, data: { status: "CONFIRMED", confirmedAt: now, version: { increment: 1 } } });
          if (confirmed.count !== 1) fail("Reservation changed while confirming");
          reservation = await tx.hotelReservation.findFirstOrThrow({ where: { id: reservation.id, organizationId, propertyId }, include: { nights: true, hold: true } });
        } else if (command.action === "mark-no-show") {
          if (!isManualReservation || isQuotedReservation) fail("STAY_AMENDMENT_MANUAL_ONLY", 422);
          if (!canMarkManualNoShow({ status: reservation.status, checkIn: dateOnly(reservation.checkIn), today: propertyCalendarDate(property!.timezone, now), checkedInAt: reservation.checkedInAt })) fail("NO_SHOW_NOT_DUE", 422);
          if (reservation.paidAmount !== BigInt(0) || reservation.refundedAmount !== BigInt(0) || reservation.paymentMethod !== null) fail("STAY_AMENDMENT_PAYMENT_ACTIVITY");
          const [allocations, offline, requests] = await Promise.all([
            tx.hotelPaymentAllocation.count({ where: { organizationId, hotelReservationId: reservation.id } }),
            tx.hotelOfflinePayment.count({ where: { organizationId, reservationId: reservation.id } }),
            tx.paymentRequest.count({ where: { organizationId, metadata: { path: ["hotelReservationId"], equals: reservation.id } } }),
          ]);
          if (allocations || offline || requests) fail("STAY_AMENDMENT_PAYMENT_ACTIVITY");
          const absent = await repo.cancelReservationAndReleaseInventory({ scope: { organizationId }, reservationId: reservation.id, expectedStatus: ["CONFIRMED"], now, outcome: "NO_SHOW" }, tx);
          if (!absent.isUpdated) fail(absent.reason);
          reservation = await tx.hotelReservation.findFirstOrThrow({ where: { id: reservation.id, organizationId, propertyId }, include: { nights: true, hold: true } });
        } else if (command.action === "cancel") {
          if (!["CANCELLED", "EXPIRED"].includes(reservation.status)) {
            const cancelled = await repo.cancelReservationAndReleaseInventory({ scope: { organizationId }, reservationId: reservation.id, expectedStatus: ["PENDING_PAYMENT", "CONFIRMED"], now }, tx);
            if (!cancelled.isUpdated) fail(cancelled.reason); reservation = await tx.hotelReservation.findUniqueOrThrow({ where: { id: reservation.id }, include: { nights: true, hold: true } });
          }
        } else {
          if (actor.role === "CUSTOMER") fail("Reception role required", 403);
          if (command.action === "assign-room") {
            if (reservation.status !== "CONFIRMED") fail("Only confirmed reservations can receive a room");
            await this.lockRoom(tx, organizationId, propertyId, reservation.roomTypeId, command.roomId);
            await this.assertRoomMaintenanceClear(tx, organizationId, propertyId, command.roomId, reservation.checkIn, reservation.checkOut);
            if (await tx.hotelReservationRoom.findFirst({ where: { organizationId, roomId: command.roomId, date: { in: reservation.nights.map(n => n.date) }, reservationId: { not: reservation.id } } })) fail("Room is already assigned");
            await tx.hotelReservationRoom.updateMany({ where: { organizationId, reservationId: reservation.id }, data: { roomId: command.roomId } });
            reservation = await tx.hotelReservation.update({ where: { id: reservation.id }, data: { version: { increment: 1 } }, include: { nights: true, hold: true } });
          } else {
            const checkingIn = command.action === "check-in";
            if (checkingIn ? reservation.status !== "CONFIRMED" : reservation.status !== "CHECKED_IN") fail("Invalid reception transition");
            const { today, localTime } = receptionClock(property!.timezone, now);
            const arrival = dateOnly(reservation.checkIn), departure = dateOnly(reservation.checkOut);
            const decision = decideReservationTransition({ current: checkingIn ? "CONFIRMED" : "CHECKED_IN", transition: checkingIn ? "CHECK_IN" : "CHECK_OUT", event: { type: checkingIn ? "GUEST_CHECKED_IN" : "GUEST_CHECKED_OUT", at: now.toISOString() }, now: now.toISOString() });
            if (!decision.isAllowed) fail(decision.reason);
            if (command.action === "check-in") {
              const roomId = reservation.nights[0]?.roomId;
              const expectedDates = enumerateStayNights(arrival, departure);
              if (!roomId || reservation.nights.length !== expectedDates.length || expectedDates.some(date => !reservation.nights.some(n => dateOnly(n.date) === date && n.roomId === roomId && n.roomTypeId === reservation.roomTypeId))) fail("Assign a room before check-in");
              const timing = receptionArrivalTiming(arrival, departure, today, localTime, property!.checkInTime);
              if (timing === "BEFORE_STAY" || timing === "STAY_ENDED") fail("RECEPTION_ARRIVAL_OUTSIDE_STAY", 422);
              if (timing === "EARLY" && !command.allowEarlyArrival) fail("RECEPTION_EARLY_ARRIVAL_CONFIRM", 422);
              await this.lockRoom(tx, organizationId, propertyId, reservation.roomTypeId, roomId);
              await this.assertNoInHouseOccupant(tx, organizationId, propertyId, roomId, reservation.id, today);
              await this.assertRoomMaintenanceClear(tx, organizationId, propertyId, roomId, new Date(today + "T00:00:00.000Z"), reservation.checkOut);
              stayChangeResult = { lifecycle: { timing, at: now.toISOString(), propertyDate: today, localTime } };
            } else if (command.action === "check-out") {
              if (!reservation.checkedInAt || reservation.checkedInAt > now) fail("Invalid reception transition");
              const timing = receptionDepartureTiming(departure, today, localTime, property!.checkOutTime);
              const boundary = earlyDepartureBoundary(today, departure);
              if (command.earlyDeparture) {
                if (!manualLifecycle || !isManualReservation || isQuotedReservation) fail("STAY_AMENDMENT_MANUAL_ONLY", 422);
                if (command.retainBookedNights || !boundary || command.earlyDeparture.checkOut !== boundary) fail("RECEPTION_EARLY_DEPARTURE_STALE", 409);
                // Same reservation lock and transaction as the checkout status update; existing pricing and financial guards are reused.
                const amendment = await amendManualHotelStay(tx, { reservation, property: property!, actorUserId: actor.userId, now, command: { action: "amend-stay", reservationId: reservation.id, checkIn: arrival, ...command.earlyDeparture } });
                stayChangeResult = { amendment };
                reservation = await tx.hotelReservation.findFirstOrThrow({ where: { id: reservation.id, organizationId, propertyId }, include: { nights: true, hold: true } });
              } else if (boundary && !command.retainBookedNights) {
                fail("RECEPTION_EARLY_DEPARTURE_CONFIRM", 422);
              }
              stayChangeResult = { ...stayChangeResult, lifecycle: { timing, at: now.toISOString(), propertyDate: today, localTime, previousCheckOut: departure, retainedBookedNights: !command.earlyDeparture } };
            }
            reservation = await tx.hotelReservation.update({ where: { id: reservation.id }, data: { status: checkingIn ? "CHECKED_IN" : "CHECKED_OUT", ...(checkingIn ? { checkedInAt: now } : { checkedOutAt: now }), version: { increment: 1 } }, include: { nights: true, hold: true } });
          }
        }
        result = { reservation: this.summary(reservation), ...stayChangeResult };
      }
      const durable = json({ ...result, simulated: false, propertyId, action: command.action, actorUserId: actor.userId });
      await tx.hotelInventoryIdempotency.create({ data: { id: randomUUID(), organizationId, operationScope: ACTIONS, idempotencyKey, requestFingerprint: fingerprint, status: "COMPLETED", resultJson: durable, completedAt: now } });
      return durable;
    }, { maxWait: 10000, timeout: 20000 }).catch(error => {
      if (stayChange && isMissingHotelMaintenanceTableError(error)) fail(HOTEL_MAINTENANCE_SCHEMA_NOT_READY, 503);
      if (stayChange && error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2002" || error.code === "P2034")) fail("Room or inventory changed while saving; refresh and choose another room", 409);
      throw error;
    });
    return actor.role === "STAFF" ? staffReceptionReceipt.parse(receipt) : receipt;
  }
  private summary(row: { id: string; reference: string; status: string; paymentMethod?: string | null; totalAmount: string | number | bigint; currency: string }) { return { id: row.id, reference: row.reference, status: row.status, paymentMethod: row.paymentMethod ?? null, totalAmount: row.totalAmount.toString(), currency: row.currency, simulated: false }; }
  private async isDamoonDemoProperty(actor: HotelBookingActor, organizationId: string, propertyId: string) {
    const property = await authorizeHotelBookingActor(this.db, actor, organizationId, propertyId);
    if (property.slug !== "damoon-demo") return false;
    const organization = await this.db.organization.findFirst({ where: { id: organizationId, vertical: "HOTEL", isActive: true, deletedAt: null }, select: { slug: true } });
    return isDamoonDemoOrganizationSlug(organization?.slug);
  }
  private async lockRoom(tx: Tx, organizationId: string, propertyId: string, roomTypeId: string, roomId: string) {
    await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "HotelRoom" WHERE "id"=${roomId} AND "organizationId"=${organizationId} AND "propertyId"=${propertyId} FOR UPDATE`);
    if (!await tx.hotelRoom.findFirst({ where: { id: roomId, organizationId, propertyId, roomTypeId, isActive: true, deletedAt: null, isOutOfService: false }, select: { id: true } })) fail("Room is not available");
  }
  // An overdue checked-in guest still occupies the last assigned physical room,
  // even when that room's booked-night rows no longer overlap the next stay.
  // Caller holds the destination room row lock, serializing arrivals and moves.
  private async assertNoInHouseOccupant(tx: Tx, organizationId: string, propertyId: string, roomId: string, reservationId: string, today: string) {
    const occupants = await tx.hotelReservation.findMany({
      where: { organizationId, propertyId, status: "CHECKED_IN", id: { not: reservationId }, nights: { some: { roomId } } },
      select: { nights: { where: { date: { lte: new Date(today + "T00:00:00.000Z") } }, orderBy: { date: "desc" }, take: 1, select: { date: true, roomId: true } } },
    });
    if (occupants.some(occupant => currentReceptionRoom(occupant.nights, today) === roomId)) fail("RECEPTION_ROOM_OCCUPIED", 409);
  }
  private async assertRoomMaintenanceClear(tx: Tx, organizationId: string, propertyId: string, roomId: string, checkIn: Date, checkOut: Date) {
    try {
      const overlap = await tx.hotelRoomMaintenanceBlock.findFirst({ where: { organizationId, propertyId, roomId, releasedAt: null, from: { lt: checkOut }, to: { gt: checkIn } }, select: { id: true } });
      if (overlap) fail("ROOM_MAINTENANCE_CONFLICT");
    } catch (error) {
      if (isMissingHotelMaintenanceTableError(error)) throw new ApiError(503, HOTEL_MAINTENANCE_SCHEMA_NOT_READY);
      throw error;
    }
  }
}
