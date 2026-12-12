"use client";

import { useEffect, useState } from "react";
import { HotelRoomTypeMedia } from "./hotel-room-type-media";

type RoomType = { id: string; slug: string; name: string };
type Props = { organizationId: string; propertyId: string; locale: string; role: string };

const copy = {
  fa: { loading: "در حال بارگذاری انواع واحد…", failed: "بارگذاری انواع واحد انجام نشد." },
  en: { loading: "Loading unit types…", failed: "Unit types could not be loaded." },
  ar: { loading: "جارٍ تحميل أنواع الوحدات…", failed: "تعذر تحميل أنواع الوحدات." },
};

export function HotelRoomTypeMediaPageContent({ organizationId, propertyId, locale, role }: Props) {
  const [roomTypes, setRoomTypes] = useState<RoomType[] | null>(null);
  const [failed, setFailed] = useState(false);
  const text = copy[locale === "en" || locale === "ar" ? locale : "fa"];

  useEffect(() => {
    const controller = new AbortController();
    const endpoint = `/api/organizations/${encodeURIComponent(organizationId)}/hotels/${encodeURIComponent(propertyId)}/unit-types`;
    fetch(endpoint, { cache: "no-store", credentials: "same-origin", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Unit type catalog unavailable");
        const catalog = await response.json() as { contractVersion?: number; scope?: { organizationId: string; propertyId: string }; items?: RoomType[] };
        if (catalog.contractVersion !== 1 || catalog.scope?.organizationId !== organizationId ||
            catalog.scope?.propertyId !== propertyId || !Array.isArray(catalog.items)) {
          throw new Error("Invalid unit type catalog");
        }
        if (!controller.signal.aborted) setRoomTypes(catalog.items.map(({ id, slug, name }) => ({ id, slug, name })));
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [organizationId, propertyId]);

  if (failed) return <p role="alert">{text.failed}</p>;
  if (!roomTypes) return <p role="status">{text.loading}</p>;
  return <HotelRoomTypeMedia organizationId={organizationId} propertyId={propertyId} roomTypes={roomTypes} locale={locale} role={role} />;
}
