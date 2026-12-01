import { notFound } from "next/navigation";
import { HotelAccommodationSectionPage } from "@/components/hotel-operations/hotel-accommodation-section-page";

export default async function AccommodationSectionPage({ params }: {
  params: Promise<{ locale: string; organizationId: string; propertyId: string; accommodationSection: string }>;
}) {
  const resolved = await params;
  if (!(["types", "units", "rates", "inventory"] as const).includes(resolved.accommodationSection as "types" | "units" | "rates" | "inventory")) notFound();
  return <HotelAccommodationSectionPage {...resolved} section={resolved.accommodationSection as "types" | "units" | "rates" | "inventory"} />;
}
