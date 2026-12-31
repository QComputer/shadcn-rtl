import { assertTrackingDisplayCode, createTrackingDisplayCode } from "@/lib/hotel/tracking-display-code";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { Prisma } from "@prisma/client";
import { ApiError } from "@/lib/api-guards";
import { prisma } from "@/lib/db-runtime";
import type { HotelGuestBookingRequestInput } from "@/lib/hotel/validation/hotel-contracts";
import { resolveHotelTenantForHost, isCurrentHotelPublicationApproved } from "@/lib/hotel/services/hotel-publication.service";
import { searchPublishedHotelAvailability } from "@/lib/hotel/services/public-availability.service";
import { isApprovedHotelPublicationAvailable } from "@/lib/hotel/services/public-publication-gate";
import { recordGuestRequestNotifications, pushGuestRequestNotifications } from "@/lib/hotel/guest-request-notifications.server";
import { readHotelTransferInstructions } from "@/lib/hotel/offline-payments/transfer-instructions.server";

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

export function legacyRequestDocumentToken(reference: string) {
  const secret = process.env.AUTH_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) throw new ApiError(503, "Guest request tracking is unavailable");
  return "l." + createHmac("sha256", secret).update("hotel-request-document:v1:" + reference).digest("base64url");
}

export function verifyLegacyRequestDocumentToken(reference: string, token: string) {
  const expected = legacyRequestDocumentToken(reference);
  return Buffer.byteLength(token) === Buffer.byteLength(expected) && timingSafeEqual(Buffer.from(token), Buffer.from(expected));
}

function referenceFor(organizationId: string, idempotencyHash: string) {
  const secret = process.env.AUTH_SECRET;
  if (!secret || Buffer.byteLength(secret, "utf8") < 32) throw new ApiError(503, "Guest request tracking is unavailable");
  return createHmac("sha256", secret).update(`hotel-guest-request:v1:${organizationId}:${idempotencyHash}`).digest("base64url");
}

function fingerprint(input: HotelGuestBookingRequestInput) {
  return sha256(JSON.stringify({
    property: input.property,
    ...("roomType" in input
      ? { roomType: input.roomType, ratePlan: input.ratePlan }
      : { kind: input.kind, preferredCategory: input.preferredCategory }),
    paymentMethod: input.paymentMethod ?? "PAY_AT_HOTEL",
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    occupancy: { adults: input.occupancy.adults, children: input.occupancy.children, childAges: input.occupancy.childAges ?? [] },
    guestNames: input.guestNames.map(name => name.trim()),
    contact: { fullName: input.contact.fullName.trim(), phone: input.contact.phone.trim(), email: input.contact.email?.trim().toLowerCase() ?? "" },
    specialRequests: input.specialRequests?.trim() ?? "",
  }));
}

export async function submitHotelGuestBookingRequest(input: HotelGuestBookingRequestInput, headers: Headers, idempotencyKey: string) {
  const tenant = await resolveHotelTenantForHost(headers.get("host"));
  if (!tenant) throw new ApiError(404, "Hotel is not available");
  if ((input.occupancy.children ?? 0) > 0 && input.occupancy.childAges?.length !== input.occupancy.children) {
    throw new ApiError(400, "Enter one age for each child");
  }
  const paymentMethod = input.paymentMethod ?? "PAY_AT_HOTEL";
  if (paymentMethod === "BANK_TRANSFER") {
    // Bank Transfer is only offered when the property has configured transfer instructions.
    const property = await prisma.hotelProperty.findFirst({ where: { organizationId: tenant.organizationId, slug: input.property, isActive: true, deletedAt: null }, select: { id: true } });
    if (!property) throw new ApiError(404, "Hotel is not available");
    const instructions = await readHotelTransferInstructions(prisma, { organizationId: tenant.organizationId, propertyId: property.id });
    if (!instructions) throw new ApiError(400, "Bank transfer is not available for this property");
  }

  const idempotencyHash = sha256(`${tenant.organizationId}\u0000${idempotencyKey}`);
  const requestFingerprint = fingerprint(input);
  const reference = referenceFor(tenant.organizationId, idempotencyHash);
  const trackingReferenceHash = sha256(reference);
  const coordination = !("roomType" in input);
  const where = { organizationId: tenant.organizationId, idempotencyHash };
  const findExisting = () => prisma.hotelGuestBookingRequest.findFirst({
    where,
    select: { requestFingerprint: true, trackingReferenceHash: true, trackingCode: true, status: true, availabilityHint: true },
  });
  const replay = (existing: NonNullable<Awaited<ReturnType<typeof findExisting>>>) => {
    if (existing.requestFingerprint !== requestFingerprint || existing.trackingReferenceHash !== trackingReferenceHash) {
      throw new ApiError(409, "Idempotency-Key was used with a different request");
    }
    return { reference, trackingCode: existing.trackingCode, documentToken: legacyRequestDocumentToken(reference), status: existing.status, availabilityHint: coordination ? undefined : existing.availabilityHint, replay: true };
  };

  const existing = await findExisting();
  if (existing) return replay(existing);
  if (process.env.HOTEL_GUEST_BOOKING_REQUEST_ENABLED !== "1") throw new ApiError(503, "Guest booking requests are not operationally enabled");

  const data = {
    ...where,
    trackingReferenceHash,
    requestFingerprint,
    paymentMethod,
    checkIn: new Date(`${input.checkIn}T00:00:00.000Z`),
    checkOut: new Date(`${input.checkOut}T00:00:00.000Z`),
    adults: input.occupancy.adults,
    children: input.occupancy.children ?? 0,
    childAges: input.occupancy.childAges ?? [],
    guestName: input.contact.fullName.trim(),
    guestNames: input.guestNames.map(name => name.trim()),
    guestPhone: input.contact.phone.trim(),
    guestEmail: input.contact.email?.trim().toLowerCase() || null,
    guestNote: input.specialRequests?.trim() || null,
  };

  let trackingCode: string | null = null;
  let notificationRecipients: string[] = [];
  let notificationPropertyId = "";
  for (let attempt = 0; ; attempt++) try {
    if (coordination) {
      await prisma.$transaction(async (tx) => {
        // Serialize submission with property disablement and scope the property to the verified host.
        const [property] = await tx.$queryRaw<Array<{ id: string; trackingCodeLength: number; operationalMode: "REQUEST_ONLY" | "RESERVATION" }>>(Prisma.sql`
          SELECT "id", "trackingCodeLength", "operationalMode" FROM "HotelProperty"
          WHERE "organizationId" = ${tenant.organizationId} AND "slug" = ${input.property}
            AND "isActive" AND "deletedAt" IS NULL AND "operationalMode" IN ('REQUEST_ONLY', 'RESERVATION')
          FOR SHARE
        `);
        if (!property) throw new ApiError(404, "Stay requests are not enabled for this property");
        if (property.operationalMode === "RESERVATION" && input.preferredCategory) {
          const scope = { organizationId: tenant.organizationId, propertyId: property.id };
          const room = await tx.hotelRoomType.findFirst({
            where: { ...scope, slug: input.preferredCategory, isActive: true, deletedAt: null },
            select: { id: true },
          });
          if (!room || !await isCurrentHotelPublicationApproved({ ...scope, resourceType: "PROPERTY", resourceId: property.id, scope: "availability" }, tx) ||
              !await isCurrentHotelPublicationApproved({ ...scope, resourceType: "ROOM_TYPE", resourceId: room.id, scope: "availability" }, tx)) {
            throw new ApiError(404, "Room category is not available for this property");
          }
          const plans = await tx.hotelRatePlan.findMany({
            where: { ...scope, roomTypeId: room.id, isActive: true }, select: { id: true },
          });
          let publishedRate = false;
          for (const plan of plans) {
            if (await isCurrentHotelPublicationApproved({ ...scope, resourceType: "RATE_PLAN", resourceId: plan.id, scope: "availability" }, tx)) {
              publishedRate = true;
              break;
            }
          }
          if (!publishedRate) throw new ApiError(404, "Room category is not available for this property");
        }
        trackingCode = createTrackingDisplayCode(property.trackingCodeLength);
        await tx.hotelGuestBookingRequest.create({
          data: { ...data, trackingCode, propertyId: property.id, preferredCategory: input.preferredCategory },
        });
        notificationPropertyId = property.id;
        notificationRecipients = await recordGuestRequestNotifications(tx, tenant.organizationId);
      });
    } else {
      if (!isApprovedHotelPublicationAvailable()) throw new ApiError(503, "Hotel availability is not operationally enabled");

      const availability = await searchPublishedHotelAvailability(headers.get("host"), {
        property: input.property,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
        occupancy: input.occupancy,
      });
      const option = availability?.options.find((candidate) => candidate.roomType.slug === input.roomType && candidate.ratePlan.code === input.ratePlan && candidate.isAvailable);
      if (!availability || !option) throw new ApiError(409, "The selected room is not currently listed as available. Check the dates and request again.");

      await prisma.$transaction(async (tx) => {
        const property = await tx.hotelProperty.findFirst({ where: { id: availability.property.id, organizationId: tenant.organizationId, isActive: true, deletedAt: null }, select: { trackingCodeLength: true } });
        if (!property) throw new ApiError(404, "Hotel is not available");
        trackingCode = createTrackingDisplayCode(property.trackingCodeLength);
        await tx.hotelGuestBookingRequest.create({ data: {
          ...data, trackingCode, propertyId: availability.property.id, roomTypeSlug: option.roomType.slug,
          ratePlanCode: option.ratePlan.code, availabilityHint: "AVAILABLE",
        } });
        notificationPropertyId = availability.property.id;
        notificationRecipients = await recordGuestRequestNotifications(tx, tenant.organizationId);
      });
    }
    break;
  } catch (error) {
    // Concurrent identical submissions resolve to the single tenant-scoped row.
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") throw error;
    const concurrent = await findExisting();
    if (concurrent) return replay(concurrent);
    if (attempt < 5) continue;
    throw error;
  }

  await pushGuestRequestNotifications(tenant.organizationId, notificationPropertyId, notificationRecipients).catch(() => undefined);
  return { reference, trackingCode, documentToken: legacyRequestDocumentToken(reference), status: "RECEIVED" as const, availabilityHint: coordination ? undefined : "AVAILABLE", replay: false };
}

export async function readHotelGuestBookingRequestStatus(reference: string, host: string | null, trackingCode?: string) {
  const tenant = await resolveHotelTenantForHost(host);
  if (!tenant) throw new ApiError(404, "Hotel is not available");
  const trackingReferenceHash = sha256(reference);
  const request = await prisma.hotelGuestBookingRequest.findFirst({
    where: { organizationId: tenant.organizationId, trackingReferenceHash, lines: { none: {} } },
    select: { id: true, trackingCode: true, status: true, availabilityHint: true, roomTypeSlug: true, ratePlanCode: true, paymentMethod: true, propertyId: true, createdAt: true, updatedAt: true },
  });
  if (!request || !assertTrackingDisplayCode(request.trackingCode, trackingCode)) throw new ApiError(404, "Request not found");
  // This capability lookup deliberately returns no name, contact, dates, room,
  // price, note, or organization data before guest OTP is activated.
  const hasRoomSelection = request.roomTypeSlug !== null || request.ratePlanCode !== null;
  const status: Record<string, unknown> = {
    trackingCode: request.trackingCode,
    status: request.status,
    createdAt: request.createdAt.toISOString(),
    updatedAt: request.updatedAt.toISOString(),
    paymentMethod: request.paymentMethod,
  };
  if (hasRoomSelection) status.availabilityHint = request.availabilityHint;
  if (request.paymentMethod === "BANK_TRANSFER") {
    status.transferInstructions = await readHotelTransferInstructions(prisma, { organizationId: tenant.organizationId, propertyId: request.propertyId });
  }
  const reports = await prisma.hotelGuestRequestPayment.findMany({
    where: { organizationId: tenant.organizationId, requestId: request.id },
    orderBy: { createdAt: "asc" },
  });
  if (reports.length) {
    status.paymentReports = reports.map((report) => ({
      id: report.id,
      method: report.method,
      status: report.status,
      amountRial: report.amountRial.toString(),
      ...(report.bankReference ? { bankReference: report.bankReference } : {}),
      ...(report.receiptKey ? { receiptAttached: true } : {}),
      ...(report.status === "REJECTED" && report.rejectionReason ? { rejectionReason: report.rejectionReason } : {}),
      ...(report.verifiedAt ? { verifiedAt: report.verifiedAt.toISOString() } : {}),
    }));
  }
  return status;
}
