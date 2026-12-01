"use client";

import { useState } from "react";
import { HotelDraftAccommodations } from "@/components/hotel-operations/hotel-draft-accommodations";

export function HotelAccommodationSourceReviewDisclosure({ organizationId, propertyId, locale }: { organizationId: string; propertyId: string; locale: string }) {
  const [loaded, setLoaded] = useState(false);
  const title = locale === "en" ? "Source facts and draft review" : locale === "ar" ? "بيانات المصدر ومراجعة المسودات" : "اطلاعات منبع و بازبینی پیش‌نویس‌ها";
  return <details className="rounded-lg border bg-card p-4" onToggle={(event) => { if (event.currentTarget.open) setLoaded(true); }}>
    <summary className="cursor-pointer font-medium">{title}</summary>
    {loaded ? <div className="mt-4"><HotelDraftAccommodations key={`source-review:${organizationId}:${propertyId}`} organizationId={organizationId} propertyId={propertyId} locale={locale} sourceReviewOnly /></div> : null}
  </details>;
}
