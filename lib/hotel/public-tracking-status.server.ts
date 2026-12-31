import { z } from "zod";
import { createHash } from "node:crypto";
import { ApiError } from "@/lib/api-guards";
import { prisma } from "@/lib/db-runtime";
import { normalizePublicTrackingCode } from "@/lib/hotel/tracking-display-code";

export const publicTrackingStatusInput = z.object({
  property: z.string().min(1).max(100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  trackingCode: z.string().max(20).transform(normalizePublicTrackingCode)
    .pipe(z.string()),
}).strict();

const publicStatuses = new Set(["RECEIVED", "IN_REVIEW", "OPTION_OFFERED", "UNAVAILABLE", "DECLINED", "CLOSED"]);
const activeConfirmed = (status: string | undefined) => status === "CONFIRMED" || status === "CHECKED_IN";
const hash = (value: string) => createHash("sha256").update(value).digest("hex");

/** Match the legacy reception allocation's deterministic reservation key. */
export function legacyGuestRequestReservationKey(organizationId: string, propertyId: string, requestId: string) {
  const requestKey = `guest-request:${hash(JSON.stringify([organizationId, propertyId, requestId]))}`;
  return `manual:${hash(requestKey)}`;
}

export type LoadedPublicTrackingRequest = {
  id: string;
  propertyId: string;
  status: string;
  lines: Array<{ reservation: { status: string } | null }>;
};

/** Resolve the coarse public status for an already-authorized request row. */
export async function resolvePublicTrackingStatusForLoadedRequest(
  db: Pick<typeof prisma, "hotelReservation">,
  organizationId: string,
  request: LoadedPublicTrackingRequest,
): Promise<string | null> {
  if (!publicStatuses.has(request.status)) return null;
  if (request.status === "CLOSED") {
    if (request.lines.length) {
      if (request.lines.every(line => activeConfirmed(line.reservation?.status))) return "CONFIRMED";
    } else {
      const reservation = await db.hotelReservation.findFirst({
        where: { organizationId, propertyId: request.propertyId, idempotencyKey: legacyGuestRequestReservationKey(organizationId, request.propertyId, request.id) },
        select: { status: true },
      });
      if (activeConfirmed(reservation?.status)) return "CONFIRMED";
    }
  }
  return request.status;
}

/** Only coarse request status is public. Both coordination and priced requests are included. */
export async function readPublicTrackingStatus(
  organizationId: string, input: z.infer<typeof publicTrackingStatusInput>,
  db: Pick<typeof prisma, "hotelGuestBookingRequest" | "hotelReservation"> = prisma,
) {
  const request = await db.hotelGuestBookingRequest.findFirst({
    where: {
      organizationId, trackingCode: input.trackingCode,
      property: { slug: input.property, isActive: true, deletedAt: null },
    },
    select: { id: true, propertyId: true, status: true, lines: { select: { reservation: { select: { status: true } } } } },
  });
  if (!request) throw new ApiError(404, "Request not found");
  const status = await resolvePublicTrackingStatusForLoadedRequest(db, organizationId, request);
  if (!status) throw new ApiError(404, "Request not found");
  return { status };
}
