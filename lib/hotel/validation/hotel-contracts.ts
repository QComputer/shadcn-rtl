import { z } from "zod";
import { HOTEL_AMENITY_KEY_PATTERN } from "../amenity-key";
import { MAX_HOTEL_STAY_NIGHTS } from "@/lib/hotel/domain/policy";

/**
 * Shared hotel validation contracts.
 *
 * These are the single validation boundary for anything entering the hotel
 * vertical from the network. They are pure schemas — no DB, no auth — so they
 * can be reused by the public search route, the dashboard, and future
 * background jobs identically.
 *
 * Dates are validated as `YYYY-MM-DD` strings rather than `z.date()` because a
 * hotel stay is a property-local calendar concept. Parsing to an instant and
 * back is lossy for zones east of UTC and silently shifts stays by a day.
 */

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const stayDateSchema = z
  .string()
  .regex(ISO_DATE_PATTERN, "Expected an ISO calendar date (YYYY-MM-DD)");

export const propertySlugSchema = z
  .string()
  .min(2)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Expected a lowercase kebab-case slug");

export const roomTypeSlugSchema = propertySlugSchema;

const integerRial = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);

export const hotelAmenityKeySchema = z.string().regex(HOTEL_AMENITY_KEY_PATTERN);

export const occupancySchema = z
  .object({
    adults: z.number().int().min(1).max(12),
    children: z.number().int().min(0).max(12).default(0),
    childAges: z.array(z.number().int().min(0).max(17)).max(12).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.children > 0 && value.childAges === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["childAges"],
        message: "childAges must contain one entry per child",
      });
    } else if (value.childAges && value.childAges.length !== value.children) {
      ctx.addIssue({
        code: "custom",
        path: ["childAges"],
        message: "childAges must contain one entry per child",
      });
    }
  });

/** Public availability search. Read-only; safe for anonymous callers. */
export const availabilitySearchSchema = z
  .object({
    property: propertySlugSchema,
    checkIn: stayDateSchema,
    checkOut: stayDateSchema,
    occupancy: occupancySchema,
    roomTypes: z.array(roomTypeSlugSchema).max(50).optional(),
    ratePlan: z.string().max(64).optional(),
    amenities: z.array(hotelAmenityKeySchema).max(20).optional(),
    maxNightlyRate: integerRial.optional(),
  })
  .superRefine((value, ctx) => {
    if (value.checkOut <= value.checkIn) {
      ctx.addIssue({
        code: "custom",
        path: ["checkOut"],
        message: "checkOut must be after checkIn",
      });
      return;
    }
    const nights =
      (Date.parse(`${value.checkOut}T00:00:00Z`) - Date.parse(`${value.checkIn}T00:00:00Z`)) / 86_400_000;
    if (nights > MAX_HOTEL_STAY_NIGHTS) {
      ctx.addIssue({
        code: "custom",
        path: ["checkOut"],
        message: `Stay cannot exceed ${MAX_HOTEL_STAY_NIGHTS} nights`,
      });
    }
  });

export type AvailabilitySearchInputDto = z.infer<typeof availabilitySearchSchema>;

/** A request for reception follow-up; it never creates a hold or confirmed reservation. */
const hotelGuestRequestFields = z.object({
  property: propertySlugSchema,
  checkIn: stayDateSchema,
  checkOut: stayDateSchema,
  occupancy: occupancySchema,
  guestNames: z.array(z.string().trim().min(2).max(120)).min(1).max(50),
  contact: z.object({
    fullName: z.string().trim().min(2).max(120),
    phone: z.string().trim().min(8).max(24).regex(/^[+\d][\d\s\-()]{7,23}$/),
    email: z.string().trim().email().max(200).optional(),
  }),
  specialRequests: z.string().trim().max(500).optional(),
  /// Guest-selected payment preference. Defaults to PAY_AT_HOTEL.
  /// BANK_TRANSFER is only offered when the property has transfer instructions.
  paymentMethod: z.enum(["PAY_AT_HOTEL", "BANK_TRANSFER"]).optional(),
});

export const hotelGuestBookingRequestSchema = z.union([
  hotelGuestRequestFields.extend({
    kind: z.undefined().optional(),
    roomType: roomTypeSlugSchema,
    ratePlan: z.string().min(1).max(64),
  }),
  hotelGuestRequestFields.extend({
    kind: z.literal("coordination"),
    preferredCategory: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80).optional(),
    checkIn: z.iso.date(),
    checkOut: z.iso.date(),
  }).strict(),
]).superRefine((value, ctx) => {
  if (value.checkOut <= value.checkIn) {
    ctx.addIssue({ code: "custom", path: ["checkOut"], message: "checkOut must be after checkIn" });
    return;
  }
  if (value.guestNames.length !== value.occupancy.adults + (value.occupancy.children ?? 0) || value.guestNames[0] !== value.contact.fullName) {
    ctx.addIssue({ code: "custom", path: ["guestNames"], message: "Enter the full name of every guest, starting with the contact" });
  }
  const nights = (Date.parse(`${value.checkOut}T00:00:00Z`) - Date.parse(`${value.checkIn}T00:00:00Z`)) / 86_400_000;
  if (!Number.isInteger(nights) || nights < 1 || nights > MAX_HOTEL_STAY_NIGHTS) {
    ctx.addIssue({ code: "custom", path: ["checkOut"], message: `Stay must be between 1 and ${MAX_HOTEL_STAY_NIGHTS} nights` });
  }
});

export type HotelGuestBookingRequestInput = z.infer<typeof hotelGuestBookingRequestSchema>;

export const hotelGuestBookingRequestStatusSchema = z.object({
  reference: z.string().min(40).max(64).regex(/^[A-Za-z0-9_-]+$/),
  trackingCode: z.string().trim().refine(value => /^[0-9]{6}$/.test(value), "Invalid tracking code"),
});

export const hotelGuestBookingRequestUpdateSchema = z.object({
  status: z.enum(["RECEIVED", "IN_REVIEW", "OPTION_OFFERED", "UNAVAILABLE", "DECLINED", "CLOSED"]).optional(),
  expectedVersion: z.number().int().nonnegative().safe(),
  managerMessage: z.string().trim().max(500).optional(),
  internalNote: z.string().trim().max(2000).optional(),
  /// Switch the guest's collection preference. Switching to BANK_TRANSFER
  /// requires the property to have transfer instructions configured.
  paymentMethod: z.enum(["PAY_AT_HOTEL", "BANK_TRANSFER"]).optional(),
}).refine((value) => value.status !== undefined || value.managerMessage !== undefined || value.internalNote !== undefined || value.paymentMethod !== undefined, "A status, message, or payment method is required");

export const guestSchema = z.object({
  fullName: z.string().min(2).max(120),
  isPrimary: z.boolean().default(false),
  isChild: z.boolean().default(false),
  age: z.number().int().min(0).max(120).optional(),
});

/**
 * Booking submission contract.
 *
 * Amounts are supplied by the server only. A client-submitted total would be
 * a price-tampering vector, so the DTO deliberately has no total field.
 */
export const bookingRequestSchema = z
  .object({
    property: propertySlugSchema,
    roomType: roomTypeSlugSchema,
    ratePlan: z.string().min(1).max(64),
    checkIn: stayDateSchema,
    checkOut: stayDateSchema,
    occupancy: occupancySchema,
    guests: z.array(guestSchema).min(1).max(12),
    contact: z.object({
      fullName: z.string().min(2).max(120),
      phone: z.string().min(8).max(24),
      email: z.string().email().max(200).optional(),
    }),
    /** Idempotency key so a retried submit cannot create two reservations. */
    idempotencyKey: z.string().min(8).max(128),
    specialRequests: z.string().max(2000).optional(),
    acceptedCancellationPolicyKey: z.string().min(1).max(64),
    acceptedCancellationPolicyVersion: z.number().int().positive().optional(),
    // Server-verifiable reviewed quote from availability; never trusted as pricing authority.
    acceptedTotalRate: z.string().regex(/^\d+$/).max(24).optional(),
    acceptedCurrency: z.string().max(16).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.checkOut <= value.checkIn) {
      ctx.addIssue({ code: "custom", path: ["checkOut"], message: "checkOut must be after checkIn" });
    }
    if (!value.guests.some((guest) => guest.isPrimary)) {
      ctx.addIssue({ code: "custom", path: ["guests"], message: "At least one primary guest is required" });
    }
    const expectedGuests = value.occupancy.adults + value.occupancy.children;
    if (value.guests.length > expectedGuests) {
      ctx.addIssue({
        code: "custom",
        path: ["guests"],
        message: "Guest list cannot exceed the declared occupancy",
      });
    }
  });

export type BookingRequestDto = z.infer<typeof bookingRequestSchema>;

/** Anonymous hold creation reuses the booking request contract but never accepts price authority. */
export const anonymousHoldRequestSchema = bookingRequestSchema;
export type AnonymousHoldRequestDto = z.infer<typeof anonymousHoldRequestSchema>;

export const reservationLookupSchema = z.object({
  reference: z.string().min(4).max(32).regex(/^[A-Z0-9-]+$/, "Expected an uppercase reservation reference"),
  contactPhone: z.string().min(8).max(24),
});

export type ReservationLookupDto = z.infer<typeof reservationLookupSchema>;
