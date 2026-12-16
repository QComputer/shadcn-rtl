"use client";

import { HotelVirtualTourHeroMedia } from "./hotel-virtual-tour-hero-media";

/**
 * Virtual-tour hero media lives on the Hotel Operations overview itself, so an operator manages
 * the hotel's virtual-tour page hero imagery and tours where they already work — never in Website Studio.
 */
export function HotelVirtualTourHeroMediaSection({ organizationId, propertyId, locale, role }: { organizationId: string; propertyId: string; locale: string; role: string }) {
  return <HotelVirtualTourHeroMedia organizationId={organizationId} propertyId={propertyId} locale={locale} role={role} />;
}
