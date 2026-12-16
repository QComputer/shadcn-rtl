"use client";

import { HotelPropertyGallery } from "./hotel-property-gallery";

/**
 * Hotel gallery lives on the Hotel Operations overview itself, so an operator manages the
 * hotel's unified gallery where they already work — never in Website Studio.
 */
export function HotelPropertyGallerySection({ organizationId, propertyId, locale, role }: { organizationId: string; propertyId: string; locale: string; role: string }) {
  return <HotelPropertyGallery organizationId={organizationId} propertyId={propertyId} locale={locale} role={role} />;
}
