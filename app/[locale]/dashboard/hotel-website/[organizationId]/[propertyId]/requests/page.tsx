import { notFound } from "next/navigation";
import { HotelPropertyWorkspaceHeader } from "@/components/hotel-operations/hotel-property-workspace";
import { HotelGuestBookingRequests } from "@/components/hotel-operations/hotel-guest-booking-requests";
import { getHotelWorkspacePageContext } from "@/lib/hotel/dashboard/workspace-page-context.server";

export default async function HotelWebsiteRequestsPage({ params }: { params: Promise<{ locale: string; organizationId: string; propertyId: string }> }) {
  const context = await getHotelWorkspacePageContext({ ...(await params), surface: "website" });
  const selectedProperty = context.properties.find((item) => item.id === context.property.id);
  if (!selectedProperty) notFound();
  return <main className="mx-auto min-w-0 w-full max-w-[1600px] space-y-5 p-3 sm:p-6">
    <HotelPropertyWorkspaceHeader locale={context.locale} organization={context.organization} property={selectedProperty} properties={context.properties} section="websiteRequests" effectiveRole={context.organization.role} />
    <HotelGuestBookingRequests key={`website-requests:${context.organization.id}:${context.property.id}`} organizationId={context.organization.id} propertyId={context.property.id} locale={context.locale} />
  </main>;
}
