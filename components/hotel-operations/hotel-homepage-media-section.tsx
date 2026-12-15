"use client";

import { HotelHomepageMedia } from "./hotel-homepage-media";

/**
 * Homepage media lives on the Hotel Operations overview itself, so an operator manages the
 * hotel's homepage imagery and tours where they already work — never in Website Studio.
 */
export function HotelHomepageMediaSection({ organizationId, propertyId, locale, role }: { organizationId: string; propertyId: string; locale: string; role: string }) {
  return <HotelHomepageMedia organizationId={organizationId} propertyId={propertyId} locale={locale} role={role} />;
}
