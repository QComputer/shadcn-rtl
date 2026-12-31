import { assertTrackingDisplayCode, createTrackingDisplayCode, trackingDisplayCodeInput } from "@/lib/hotel/tracking-display-code";
import { checkHotelMultiRoomTrackRateLimit } from "@/lib/hotel/guest-request-rate-limit.server";
import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { ApiError } from "@/lib/api-guards";
import { prisma } from "@/lib/db-runtime";
import { resolveHotelTenantForHost, isCurrentHotelPublicationApproved } from "./services/hotel-publication.service";
import { isApprovedHotelPublicationAvailable } from "./services/public-publication-gate";
import { priceHotelStay, type HotelPricedQuote } from "./services/booking-quote";
import { hotelWebsiteContentSchema } from "./content/hotel-website-contract";
import { isPublicStayWindowAllowed } from "./domain/public-stay-window";

const id = z.string().min(1).max(200);
const unit = z.object({ roomTypeId: id, ratePlanId: id, adults: z.number().int().min(1).max(30), childAges: z.array(z.number().int().min(0).max(17)).max(20) }).strict();
const stay = z.object({ property: z.string().min(1).max(100), checkIn: z.iso.date(), checkOut: z.iso.date(), units: z.array(unit).min(1).max(8) }).strict();
const submit = z.object({
  token: z.string().max(32000),
  policyAccepted: z.literal(true),
  guests: z.array(z.array(z.string().trim().min(2).max(120)).min(1).max(50)).min(1).max(8),
  contact: z.object({ fullName: z.string().trim().min(2).max(120), phone: z.string().trim().regex(/^[+\d۰-۹٠-٩][\d۰-۹٠-٩\s\-()]{7,23}$/).refine(value => {
    const digits = value.replace(/[^\d۰-۹٠-٩]/g, "").length;
    return digits >= 8 && digits <= 15;
  }), email: z.string().email().max(200).optional() }).strict(),
  specialRequests: z.string().trim().max(500).optional(),
}).strict();
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
function mac(s: string) {
  const secret = process.env.AUTH_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) throw new ApiError(503, "Booking requests unavailable");
  return createHmac("sha256", secret).update(s).digest("base64url");
}
function sign(payload: unknown) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return body + "." + mac("hotel-multi-quote:" + body);
}
function verify(token: string) {
  const [body, signature, extra] = token.split(".");
  const expected = mac("hotel-multi-quote:" + body);
  if (!body || !signature || extra || Buffer.byteLength(signature) !== Buffer.byteLength(expected) || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) throw new ApiError(400, "Invalid quote");
  try { return JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { organizationId: string; propertyId: string; expiresAt: number; stay: z.infer<typeof stay>; quotes: HotelPricedQuote[] }; }
  catch { throw new ApiError(400, "Invalid quote"); }
}
async function propertyFor(host: string | null, slug: string, db: Prisma.TransactionClient) {
  const tenant = await resolveHotelTenantForHost(host, db);
  if (!tenant || !isApprovedHotelPublicationAvailable() || process.env.HOTEL_GUEST_BOOKING_REQUEST_ENABLED !== "1" || process.env.HOTEL_MULTI_ROOM_REQUEST_ENABLED !== "1") throw new ApiError(404, "Booking requests unavailable");
  const property = await db.hotelProperty.findFirst({ where: { organizationId: tenant.organizationId, slug, isActive: true, deletedAt: null, operationalMode: "RESERVATION" } });
  if (!property) throw new ApiError(404, "Booking requests unavailable");
  if (!(await isCurrentHotelPublicationApproved({ organizationId: tenant.organizationId, propertyId: property.id, resourceType: "PROPERTY", resourceId: property.id, scope: "availability" }, db))) throw new ApiError(404, "Booking requests unavailable");
  return property;
}
async function price(db: Prisma.TransactionClient, host: string | null, input: z.infer<typeof stay>) {
  const property = await propertyFor(host, input.property, db);
  if (!isPublicStayWindowAllowed(property, input.checkIn, input.checkOut)) throw new ApiError(422, "Stay outside property limits");
  const quotes: HotelPricedQuote[] = [];
  const counts = new Map<string, number>();
  for (const { unit, index } of input.units.map((unit, index) => ({ unit, index })).sort((a, b) => a.unit.roomTypeId.localeCompare(b.unit.roomTypeId) || a.index - b.index)) {
    const scope = { organizationId: property.organizationId, propertyId: property.id };
    const plan = await db.hotelRatePlan.findFirst({ where: { id: unit.ratePlanId, roomTypeId: unit.roomTypeId, ...scope, isActive: true }, select: { cancellationPolicyId: true } });
    if (!plan?.cancellationPolicyId ||
        !(await isCurrentHotelPublicationApproved({ ...scope, resourceType: "ROOM_TYPE", resourceId: unit.roomTypeId, scope: "availability" }, db)) ||
        !(await isCurrentHotelPublicationApproved({ ...scope, resourceType: "RATE_PLAN", resourceId: unit.ratePlanId, scope: "availability" }, db)) ||
        !(await isCurrentHotelPublicationApproved({ ...scope, resourceType: "CANCELLATION_POLICY", resourceId: plan.cancellationPolicyId, scope: "policies" }, db))) throw new ApiError(404, "Room unavailable");
    const count = (counts.get(unit.roomTypeId) ?? 0) + 1;
    counts.set(unit.roomTypeId, count);
    const availability = await priceHotelStay(db, property, "guest-request", { action: "search", ...unit, checkIn: input.checkIn, checkOut: input.checkOut }, new Date(), { requirePhysicalContinuity: true });
    if (!availability.available || (availability.remaining ?? 0) < count) throw new ApiError(409, "Insufficient inventory");
    const result = await priceHotelStay(db, property, "guest-request", { action: "quote", ...unit, checkIn: input.checkIn, checkOut: input.checkOut }, new Date(), { requirePhysicalContinuity: true });
    if (!result.quote) throw new ApiError(409, "Room unavailable");
    quotes[index] = result.quote;
  }
  return { property, quotes };
}
export async function quoteMultiRoomRequest(input: unknown, host: string | null) {
  const parsed = stay.parse(input);
  return prisma.$transaction(async tx => {
    const { property, quotes } = await price(tx, host, parsed);
    const expiresAt = Date.now() + 600000;
    return { token: sign({ organizationId: property.organizationId, propertyId: property.id, expiresAt, stay: parsed, quotes }), expiresAt, totals: quotes.map(q => q.totalAmount), policies: quotes.map(q => ({ name: q.policy.name, description: q.policy.description })), currency: property.currency };
  });
}
export async function submitMultiRoomRequest(input: unknown, host: string | null, key: string) {
  if (key.length < 16 || key.length > 128) throw new ApiError(400, "Invalid idempotency key");
  const body = submit.parse(input), signed = verify(body.token);
  const requested = stay.parse(signed.stay);
  if (body.guests.length !== requested.units.length || body.guests.some((names, i) => names.length !== requested.units[i].adults + requested.units[i].childAges.length)) throw new ApiError(422, "Guest details do not match rooms");
  const hash = digest(`${signed.organizationId}\0${key}`), fingerprint = digest(JSON.stringify(body));
  const reference = mac("hotel-multi-reference:" + hash + ":" + signed.organizationId);
  const transact = () => prisma.$transaction(async tx => {
    const property = await propertyFor(host, requested.property, tx);
    if (property.id !== signed.propertyId || property.organizationId !== signed.organizationId) throw new ApiError(403, "Quote scope mismatch");
    await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${hash}, 0))`);
    const prior = await tx.hotelGuestBookingRequest.findUnique({ where: { organizationId_idempotencyHash: { organizationId: property.organizationId, idempotencyHash: hash } } });
    if (prior) {
      if (prior.requestFingerprint !== fingerprint) throw new ApiError(409, "Idempotency conflict");
      return { reference, trackingCode: prior.trackingCode, trackingToken: mac("hotel-multi-track:" + reference), status: prior.status };
    }
    if (signed.expiresAt <= Date.now()) throw new ApiError(409, "Quote expired");
    const fresh = await price(tx, host, requested);
    if (fresh.quotes.some((q, i) => q.totalAmount !== signed.quotes[i]?.totalAmount || q.currency !== signed.quotes[i]?.currency || q.policy.id !== signed.quotes[i]?.policy.id || q.policyVersion !== signed.quotes[i]?.policyVersion)) throw new ApiError(409, "Price or policy changed; request a new quote");
    const roomTypes = await tx.hotelRoomType.findMany({ where: { organizationId: property.organizationId, propertyId: property.id, id: { in: requested.units.map(u => u.roomTypeId) } }, select: { id: true, name: true, localizedContent: true, maxAdults: true, maxChildren: true, maxOccupancy: true, beds: true, sizeSqm: true } });
    const plans = await tx.hotelRatePlan.findMany({ where: { organizationId: property.organizationId, propertyId: property.id, id: { in: requested.units.map(u => u.ratePlanId) } }, select: { id: true, name: true, code: true, mealPlan: true } });
    const trackingCode = createTrackingDisplayCode(property.trackingCodeLength);
    const request = await tx.hotelGuestBookingRequest.create({ data: {
      trackingCode,
      organizationId: property.organizationId, propertyId: property.id, idempotencyHash: hash, requestFingerprint: fingerprint, trackingReferenceHash: digest(reference),
      checkIn: new Date(requested.checkIn), checkOut: new Date(requested.checkOut),
      adults: requested.units.reduce((n, u) => n + u.adults, 0), children: requested.units.reduce((n, u) => n + u.childAges.length, 0),
      childAges: requested.units.flatMap(u => u.childAges), guestName: body.contact.fullName, guestNames: body.guests.flat(),
      guestPhone: body.contact.phone.replace(/[۰-۹٠-٩]/g, digit => String(digit.charCodeAt(0) - (digit >= "۰" ? 0x6f0 : 0x660))), guestEmail: body.contact.email || null, guestNote: body.specialRequests || null,
      availabilityHint: "AVAILABLE",
    }, select: { id: true } });
    await tx.hotelGuestBookingRequestLine.createMany({ data: requested.units.map((u, i) => ({
        requestId: request.id,
        organizationId: property.organizationId, propertyId: property.id, position: i, roomTypeId: u.roomTypeId, ratePlanId: u.ratePlanId,
        adults: u.adults, childAges: u.childAges, guestNames: body.guests[i], totalAmount: BigInt(fresh.quotes[i].totalAmount),
        currency: fresh.quotes[i].currency, policySnapshot: JSON.parse(JSON.stringify(fresh.quotes[i].policy)) as Prisma.InputJsonValue,
        roomSnapshot: JSON.parse(JSON.stringify({ room: roomTypes.find(r => r.id === u.roomTypeId), rate: plans.find(p => p.id === u.ratePlanId) })) as Prisma.InputJsonValue,
      })) });
    return { reference, trackingCode, trackingToken: mac("hotel-multi-track:" + reference), status: "RECEIVED" };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 20000 });
  for (let attempt = 0; ; attempt++) {
    try { return await transact(); }
    catch (error) {
      if (attempt < 2 && error instanceof Prisma.PrismaClientKnownRequestError &&
          (["P2002", "P2034"].includes(error.code) || (error.code === "P2010" && ["40001", "40P01"].includes(String(error.meta?.code))))) continue;
      throw error;
    }
  }
}

/** The tracking capability is separate from the human-facing reference. */
export async function readMultiRoomProjection(input: unknown, host: string | null) {
  const { reference, trackingToken, trackingCode } = z.object({ trackingCode: trackingDisplayCodeInput, reference: z.string().regex(/^[A-Za-z0-9_-]{43}$/), trackingToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/).optional() }).strict().parse(input);
  const tenant = await resolveHotelTenantForHost(host);
  if (!tenant) throw new ApiError(404, "Request not found");
  const rate = await checkHotelMultiRoomTrackRateLimit({ organizationId: tenant.organizationId, reference, db: prisma });
  if (rate.storeUnavailable) throw new ApiError(503, "Booking requests temporarily unavailable");
  if (!rate.allowed) throw new ApiError(429, "Please try again later");
  if (trackingToken) {
    const expected = mac("hotel-multi-track:" + reference);
    if (!timingSafeEqual(Buffer.from(expected), Buffer.from(trackingToken))) throw new ApiError(404, "Request not found");
  }
  const request = await prisma.hotelGuestBookingRequest.findFirst({
    where: { organizationId: tenant.organizationId, trackingReferenceHash: digest(reference) },
    include: { lines: { orderBy: { position: "asc" }, include: { reservation: { include: { nights: { select: { room: { select: { code: true } } } } } } } }, property: true },
  });
  if (!request?.lines.length || !assertTrackingDisplayCode(request.trackingCode, trackingCode)) throw new ApiError(404, "Request not found");
  const lines = request.lines.map(line => ({
    roomTypeId: line.roomTypeId, ratePlanId: line.ratePlanId, adults: line.adults, childAges: line.childAges,
    guestNames: line.guestNames, totalAmount: String(line.totalAmount), currency: line.currency,
    room: line.roomSnapshot, policy: publicPolicy(line.policySnapshot), assignedRoom: line.reservation ? line.reservation.nights.find(n => n.room)?.room?.code ?? null : null,
    reservationReference: line.reservation?.reference ?? null, reservationStatus: line.reservation?.status ?? null,
    paidAmount: String(line.reservation?.paidAmount ?? BigInt(0)),
  }));
  const total = request.lines.reduce((sum, line) => sum + line.totalAmount, BigInt(0));
  const paid = request.lines.reduce((sum, line) => sum + (line.reservation?.paidAmount ?? BigInt(0)), BigInt(0));
  const refunded = request.lines.reduce((sum, line) => sum + (line.reservation?.refundedAmount ?? BigInt(0)), BigInt(0));
  const [events, publication] = await Promise.all([
    prisma.auditLog.findMany({ where: { organizationId: tenant.organizationId, entityType: "HotelGuestBookingRequest", entityId: request.id, action: "CHANGE_STATUS" }, orderBy: { createdAt: "asc" }, take: 50, select: { createdAt: true, newValue: true } }),
    prisma.hotelWebsitePublication.findFirst({ where: { organizationId: tenant.organizationId, propertyId: request.propertyId, revokedAt: null, page: { pageKey: "HOME" }, revision: { status: "APPROVED" } }, orderBy: { publishedAt: "desc" }, select: { revision: { select: { content: true } } } }),
  ]);
  const content = publication ? hotelWebsiteContentSchema.safeParse(publication.revision.content) : null;
  return {
    reference, trackingCode: request.trackingCode, status: request.status, createdAt: request.createdAt, decisionAt: request.decisionAt,
    reservationStatuses: [...new Set(lines.flatMap(line => line.reservationStatus ? [line.reservationStatus] : []))],
    timeline: [{ status: "RECEIVED", at: request.createdAt }, ...events.flatMap(event => {
      const value = event.newValue as { status?: unknown } | null;
      return typeof value?.status === "string" && ["IN_REVIEW", "OPTION_OFFERED", "UNAVAILABLE", "DECLINED", "CLOSED"].includes(value.status) ? [{ status: value.status, at: event.createdAt }] : [];
    })],
    checkIn: request.checkIn.toISOString().slice(0, 10), checkOut: request.checkOut.toISOString().slice(0, 10),
    nights: (request.checkOut.getTime() - request.checkIn.getTime()) / 86400000,
    lines, totalAmount: String(total), discountAmount: "0", additionalCharges: "0", paidAmount: String(paid), refundedAmount: String(refunded), outstandingAmount: String(total - paid + refunded),
    paymentStatus: refunded > BigInt(0) ? (refunded >= paid ? "REFUNDED" : "PARTIALLY_REFUNDED") : paid === BigInt(0) ? "UNPAID" : paid >= total ? "PAID" : "PARTIALLY_PAID",
    specialRequests: request.guestNote,
    hotel: { name: request.property.name, address: request.property.addressLine1, checkInTime: request.property.checkInTime, checkOutTime: request.property.checkOutTime,
      contact: content?.success ? content.data.contact : null },
  };
}

function publicPolicy(value: Prisma.JsonValue) {
  const p = value as Record<string, Prisma.JsonValue>;
  return { name: p.name, description: p.description, freeCancellationCutoffHours: p.freeCancellationCutoffHours, fullCancellationRetention: p.fullCancellationRetention, cancellationTiers: p.cancellationTiers };
}
