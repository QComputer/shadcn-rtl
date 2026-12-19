import "server-only";
import { createHash } from "node:crypto";
import { ApiError } from "@/lib/api-guards";
import { prisma } from "@/lib/db-runtime";
import { resolveHotelTenantForHost } from "@/lib/hotel/services/hotel-publication.service";
import { readMultiRoomProjection } from "@/lib/hotel/multi-room-request.server";
import { verifyLegacyRequestDocumentToken } from "@/lib/hotel/guest-booking-request.server";
import { readHotelTransferInstructions } from "@/lib/hotel/offline-payments/transfer-instructions.server";
import { hotelWebsiteContentSchema } from "@/lib/hotel/content/hotel-website-contract";
import { isCanonicalTenantDiskUrl } from "@/lib/storage/media-url-validator";
import { getPersistentDiskAssetMetadata } from "@/lib/storage/persistent-disk-storage";

export type HotelDocumentKind = "REQUEST" | "VOUCHER" | "OUTCOME";
export type HotelDocumentLine = {
  room: string | null; rate: string | null; capacity: number | null; beds: string | null;
  size: string | null; amenities: string[]; assigned: string | null; guests: string[]; amount: string | null;
  policy: string | null;
  nightlyRates?: string[];
  roomLocalized?: Record<string, string>; rateLocalized?: Record<string, string>;
  amenitiesCurrent?: boolean;
  policyTerms?: { cutoffHours: number | null; retention: number | null; tiers: { hours: number; basisPoints: number; basis: string }[] };
};
export type HotelDocument = {
  kind: HotelDocumentKind; reference: string; bookingReference: string; issuedAt: string; version: number;
  status: string; hotel: string; logo: string | null; address: string | null; phone: string | null; website: string | null;
  checkIn: string; checkOut: string; nights: number; checkInTime: string; checkOutTime: string;
  adults: number; children: number; lines: HotelDocumentLine[]; currency: string | null;
  total: string | null; paid: string | null; refunded: string | null; balance: string | null;
  accommodation?: string | null; additionalCharges?: string | null; discounts?: string | null;
  deposit: string | null; paymentStatus: string | null; paymentMethod: string | null; deadline: string | null;
  paymentInstructions: string | null; message: string | null; specialRequests: string | null;
  paymentOnArrival?: boolean;
  hotelLocalized?: Record<string, string>; brandColor?: string | null;
  logoOrganizationId?: string;
};
const missing = () => new ApiError(404, "Document not found");
const date = (d: Date) => d.toISOString().slice(0, 10);
function nightlyRates(reservation: { checkIn: Date; checkOut: Date; totalAmount: bigint; hold: { nightlyRates: unknown; checkIn: Date; checkOut: Date } | null } | null | undefined) {
  const rates = reservation?.hold?.nightlyRates;
  if (!reservation?.hold || +reservation.hold.checkIn !== +reservation.checkIn || +reservation.hold.checkOut !== +reservation.checkOut ||
      !Array.isArray(rates) || rates.length !== Math.round((+reservation.checkOut - +reservation.checkIn) / 86400000)) return undefined;
  const values = rates.map(v => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? String(v) :
    typeof v === "string" && /^\d+$/.test(v) ? v : null);
  if (values.some(v => v === null) || values.reduce((sum, v) => sum + BigInt(v || "0"), BigInt(0)) !== reservation.totalAmount) return undefined;
  return values as string[];
}
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const object = (v: unknown): Record<string, unknown> => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
const str = (v: unknown) => typeof v === "string" && v.trim() ? v : null;
const localized = (v: unknown): Record<string, string> => {
  const o = object(v);
  return Object.fromEntries(["fa", "en", "ar"].flatMap(k => str(o[k]) ? [[k, str(o[k])!]] : []));
};
const number = (v: unknown) => typeof v === "number" && Number.isFinite(v) ? v : null;
const policyText = (v: unknown) => {
  const p = object(v);
  return [str(p.name), str(p.description)].filter(Boolean).join(" · ") || null;
};
const policyTerms = (v: unknown): HotelDocumentLine["policyTerms"] => {
  const p = object(v);
  return { cutoffHours: number(p.freeCancellationCutoffHours), retention: number(p.fullCancellationRetention),
    tiers: Array.isArray(p.cancellationTiers) ? p.cancellationTiers.flatMap(t => {
      const tier = object(t), hours = number(tier.cutoffHours), basisPoints = number(tier.retentionBasisPoints), basis = str(tier.penaltyBasis);
      return hours !== null && basisPoints !== null && basis ? [{ hours, basisPoints, basis }] : [];
    }) : [] };
};
function kindFor(statuses: string[]): HotelDocumentKind {
  if (statuses.some(s => ["CANCELLED", "NO_SHOW", "REFUNDED", "DECLINED", "UNAVAILABLE", "EXPIRED"].includes(s))) return "OUTCOME";
  if (statuses.length && statuses.every(s => ["CONFIRMED", "CHECKED_IN", "CHECKED_OUT"].includes(s))) return "VOUCHER";
  return "REQUEST";
}
async function identity(organizationId: string, propertyId: string) {
  const [property, organization, publication] = await Promise.all([
    prisma.hotelProperty.findFirst({ where: { id: propertyId, organizationId }, select: { name: true, localizedContent: true, addressLine1: true, checkInTime: true, checkOutTime: true, manualConfirmationPolicy: true, minimumVerifiedDepositAmount: true } }),
    prisma.organization.findFirst({ where: { id: organizationId }, select: { branding: { select: { logoUrl: true, themeColor: true } }, logo: true } }),
    prisma.hotelWebsitePublication.findFirst({ where: { organizationId, propertyId, revokedAt: null, page: { pageKey: "HOME" }, revision: { status: "APPROVED" } }, orderBy: { publishedAt: "desc" }, select: { revision: { select: { content: true } } } }),
  ]);
  if (!property || !organization) throw missing();
  const content = publication && hotelWebsiteContentSchema.safeParse(publication.revision.content);
  const contact = content?.success ? content.data.contact : null;
  const logo = organization.branding?.logoUrl || organization.logo;
  // Only packaged assets or public media belonging to this tenant can be embedded.
  const filename = logo?.split("/").at(-1);
  let safeLogo = logo && ((/^\/brand\/[a-zA-Z0-9_./-]+\.(png|jpe?g)$/i.test(logo) && !logo.includes("..")) ||
    (filename && /\.(png|jpe?g|webp|gif)$/i.test(filename) && isCanonicalTenantDiskUrl(logo, organizationId, filename))) ? logo : null;
  if (safeLogo && filename && safeLogo.startsWith("/api/media/")) {
    try {
      const metadata = await getPersistentDiskAssetMetadata({ organizationId, key: `tenants/${organizationId}/uploads/${filename}` });
      if (metadata?.access !== "public" || !/^image\/(png|jpeg|webp|gif)$/.test(metadata.mimeType)) safeLogo = null;
    } catch { safeLogo = null; }
  }
  const color = organization.branding?.themeColor;
  return { property, hotel: property.name, hotelLocalized: localized(property.localizedContent), brandColor: color && /^#[0-9a-f]{6}$/i.test(color) ? color : null, logo: safeLogo,
    address: property.addressLine1 || contact?.address?.fa || null, phone: contact?.phone || null, website: null };
}
type PaymentRow = { status: string; totalAmount: bigint; paidAmount: bigint; refundedAmount: bigint; paymentMethod: string | null; hold: { expiresAt: Date } | null };
function payment(rows: PaymentRow[], currency: string | null) {
  if (!rows.length) return { currency, total: null, paid: null, refunded: null, balance: null, paymentStatus: null, paymentMethod: null, deadline: null };
  const total = rows.reduce((a, r) => a + r.totalAmount, BigInt(0));
  const paid = rows.reduce((a, r) => a + r.paidAmount, BigInt(0));
  const refunded = rows.reduce((a, r) => a + r.refundedAmount, BigInt(0));
  const methods = [...new Set(rows.flatMap(r => r.paymentMethod ? [r.paymentMethod] : []))];
  const deadlines = rows.filter(r => r.status === "PENDING_PAYMENT" && r.hold).map(r => r.hold!.expiresAt.toISOString()).sort();
  return { currency, total: String(total), paid: String(paid), refunded: String(refunded), balance: String(total - paid + refunded > BigInt(0) ? total - paid + refunded : BigInt(0)),
    paymentStatus: refunded > BigInt(0) ? (paid === BigInt(0) ? "REFUNDED" : "PARTIALLY_REFUNDED") : paid === BigInt(0) ? "UNPAID" : paid >= total ? "PAID" : "PARTIALLY_PAID",
    paymentMethod: methods.join(" / ") || null, deadline: deadlines[0] || null };
}
async function finish(base: Omit<HotelDocument, "deposit" | "paymentInstructions">, organizationId: string, propertyId: string, property: Awaited<ReturnType<typeof identity>>["property"], rows: PaymentRow[]) {
  const deposit = rows.length && property.manualConfirmationPolicy === "MINIMUM_VERIFIED_DEPOSIT" && property.minimumVerifiedDepositAmount !== null
    ? String(property.minimumVerifiedDepositAmount) : null;
  const bankDue = rows.some(r => r.status === "PENDING_PAYMENT" && r.paymentMethod === "BANK_TRANSFER" && r.paidAmount < r.totalAmount && r.hold && r.hold.expiresAt > new Date());
  const paymentInstructions = bankDue ? await readHotelTransferInstructions(prisma, { organizationId, propertyId }) : null;
  const paymentOnArrival = property.manualConfirmationPolicy === "CASH_ON_ARRIVAL" && rows.some(r =>
    ["PENDING_PAYMENT", "CONFIRMED", "CHECKED_IN"].includes(r.status) && ["CASH", "POS"].includes(r.paymentMethod || "") && r.paidAmount < r.totalAmount);
  return { ...base, logoOrganizationId: organizationId, deposit, paymentInstructions, paymentOnArrival } satisfies HotelDocument;
}
export async function readHotelRequestDocument(reference: string, token: string, host: string | null): Promise<HotelDocument> {
  const tenant = await resolveHotelTenantForHost(host);
  if (!tenant) throw missing();
  const multi = !token.startsWith("l.") ? await readMultiRoomProjection({ reference, trackingToken: token }, host) : null;
  if (!multi && !verifyLegacyRequestDocumentToken(reference, token)) throw missing();
  const request = await prisma.hotelGuestBookingRequest.findFirst({
    where: { organizationId: tenant.organizationId, trackingReferenceHash: digest(reference) },
    include: { lines: { orderBy: { position: "asc" }, include: { reservation: { include: { hold: true, nights: { include: { room: { select: { code: true } } } } } } } } },
  });
  if (!request || !request.propertyId || Boolean(request.lines.length) !== Boolean(multi)) throw missing();
  const id = await identity(tenant.organizationId, request.propertyId);
  const currentTypes = multi ? await prisma.hotelRoomType.findMany({
    where: { organizationId: tenant.organizationId, propertyId: request.propertyId, id: { in: multi.lines.map(l => l.roomTypeId) } },
    select: { id: true, amenities: { where: { organizationId: tenant.organizationId }, select: { amenity: { select: { label: true } } } } },
  }) : [];
  const [legacyRoom, legacyRate] = multi ? [null, null] : await Promise.all([
    prisma.hotelRoomType.findFirst({ where: { organizationId: tenant.organizationId, propertyId: request.propertyId, slug: request.roomTypeSlug || "" },
      select: { name: true, localizedContent: true } }),
    prisma.hotelRatePlan.findFirst({ where: { organizationId: tenant.organizationId, propertyId: request.propertyId,
      code: request.ratePlanCode || "", roomType: { slug: request.roomTypeSlug || "" } }, select: { name: true, localizedContent: true } }),
  ]);
  const rows = request.lines.flatMap(l => l.reservation ? [l.reservation] : []);
  const statuses = rows.map(r => r.status);
  const kind = statuses.length ? kindFor(statuses) : kindFor([request.status]);
  // A closed request without an actual confirmed reservation is never a voucher.
  const lines: HotelDocumentLine[] = multi ? multi.lines.map((l, i) => {
    const snapshot = object(l.room), room = object(snapshot.room), rate = object(snapshot.rate);
    return { room: str(room.name), roomLocalized: localized(room.localizedContent), rate: str(rate.name), rateLocalized: localized(rate.localizedContent), capacity: number(room.maxOccupancy), beds: Array.isArray(room.beds) ? room.beds.map(b => [object(b).count, object(b).kind].filter(Boolean).join(" ")).join(", ") : null,
      size: room.sizeSqm == null ? null : String(room.sizeSqm), amenities: currentTypes.find(t => t.id === l.roomTypeId)?.amenities.map(a => a.amenity.label) || [], amenitiesCurrent: true,
      assigned: l.reservationStatus && ["CONFIRMED", "CHECKED_IN", "CHECKED_OUT", "CANCELLED"].includes(l.reservationStatus) ? l.assignedRoom : null, guests: l.guestNames, amount: l.totalAmount, nightlyRates: nightlyRates(request.lines[i].reservation), policy: policyText(request.lines[i].policySnapshot), policyTerms: policyTerms(request.lines[i].policySnapshot) };
  }) : [{ room: legacyRoom?.name || null, roomLocalized: localized(legacyRoom?.localizedContent),
    rate: legacyRate?.name || null, rateLocalized: localized(legacyRate?.localizedContent),
    capacity: null, beds: null, size: null, amenities: [], assigned: null, guests: request.guestNames, amount: null, policy: null }];
  const amounts = multi ? payment(rows, multi.lines[0]?.currency || null) : payment([], null);
  if (multi && !rows.length) amounts.total = multi.totalAmount;
  return finish({ kind, reference: `HD-${kind}-${reference}`, bookingReference: reference, issuedAt: new Date().toISOString(), version: request.version, hotelLocalized: id.hotelLocalized, brandColor: id.brandColor,
    status: statuses.length ? statuses.join(" / ") : request.status, hotel: id.hotel, logo: id.logo, address: id.address, phone: id.phone, website: id.website,
    checkIn: date(request.checkIn), checkOut: date(request.checkOut), nights: Math.round((+request.checkOut - +request.checkIn) / 86400000),
    checkInTime: id.property.checkInTime, checkOutTime: id.property.checkOutTime, adults: request.adults, children: request.children,
    lines, ...amounts, accommodation: multi?.totalAmount ?? null, additionalCharges: multi?.additionalCharges ?? null, discounts: multi?.discountAmount ?? null,
    message: request.managerMessage, specialRequests: request.guestNote }, tenant.organizationId, request.propertyId, id.property, rows);
}

export async function readOwnedHotelDocument(input: { reservationId: string; userId: string; organizationId: string; host: string | null }): Promise<HotelDocument> {
  const tenant = await resolveHotelTenantForHost(input.host);
  if (!tenant || tenant.organizationId !== input.organizationId) throw missing();
  const owned = await prisma.hotelReservationOwnership.findFirst({
    where: { reservationId: input.reservationId, organizationId: tenant.organizationId, userId: input.userId },
    include: { reservation: { include: { roomType: { include: { amenities: { include: { amenity: true } } } }, guests: true, hold: true, nights: { include: { room: { select: { code: true } } } } } } },
  });
  if (!owned || owned.reservation.propertyId !== owned.propertyId) throw missing();
  const r = owned.reservation;
  const [id, rate] = await Promise.all([
    identity(tenant.organizationId, owned.propertyId),
    prisma.hotelRatePlan.findFirst({ where: { id: r.ratePlanId, organizationId: tenant.organizationId, propertyId: owned.propertyId }, select: { name: true, localizedContent: true } }),
  ]);
  const assigned = [...new Set(r.nights.flatMap(n => n.room ? [n.room.code] : []))].join(", ") || null;
  const line: HotelDocumentLine = { room: r.roomType.name, roomLocalized: localized(r.roomType.localizedContent), rate: rate?.name || null, rateLocalized: localized(rate?.localizedContent), capacity: r.roomType.maxOccupancy,
    beds: Array.isArray(r.roomType.beds) ? r.roomType.beds.map(b => [object(b).count, object(b).kind].filter(Boolean).join(" ")).join(", ") : null,
    size: r.roomType.sizeSqm == null ? null : String(r.roomType.sizeSqm), amenities: r.roomType.amenities.map(a => a.amenity.label),
    assigned: ["CONFIRMED", "CHECKED_IN", "CHECKED_OUT", "CANCELLED"].includes(r.status) ? assigned : null, guests: r.guests.map(g => g.fullName), amount: String(r.totalAmount), nightlyRates: nightlyRates(r), policy: policyText(r.cancellationPolicySnapshot), policyTerms: policyTerms(r.cancellationPolicySnapshot) };
  const amounts = payment([r], r.currency);
  return finish({ kind: kindFor([r.status]), reference: `HD-${kindFor([r.status])}-${r.reference}`, bookingReference: r.reference,
    issuedAt: new Date().toISOString(), version: r.version, status: r.status, hotel: id.hotel, hotelLocalized: id.hotelLocalized, brandColor: id.brandColor, logo: id.logo, address: id.address, phone: id.phone, website: id.website,
    checkIn: date(r.checkIn), checkOut: date(r.checkOut), nights: Math.round((+r.checkOut - +r.checkIn) / 86400000),
    checkInTime: id.property.checkInTime, checkOutTime: id.property.checkOutTime, adults: r.adults ?? r.guests.filter(g => !g.isChild).length,
    children: r.children ?? r.guests.filter(g => g.isChild).length, lines: [line], ...amounts, message: null, specialRequests: null },
    tenant.organizationId, owned.propertyId, id.property, [r]);
}
