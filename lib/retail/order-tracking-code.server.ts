import "server-only";

import type { Prisma } from "@prisma/client";
import { createTrackingDisplayCode, normalizeTrackingDisplayCode } from "@/lib/hotel/tracking-display-code";

export function normalizeRetailOrderTrackingCode(value: string) {
  return normalizeTrackingDisplayCode(value);
}

/** Allocates a six-digit code that is free within the organization. */
export async function generateUniqueRetailOrderTrackingCode(
  db: Pick<Prisma.TransactionClient, "order">,
  organizationSlug: string,
) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const trackingCode = createTrackingDisplayCode();
    const existing = await db.order.findUnique({
      where: { organizationSlug_trackingCode: { organizationSlug, trackingCode } },
      select: { id: true },
    });
    if (!existing) return trackingCode;
  }
  throw new Error("Unable to generate unique order tracking code");
}
