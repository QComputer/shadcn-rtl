import { getHotelWorkspacePageContext } from "@/lib/hotel/dashboard/workspace-page-context.server";
import { HotelPropertyWorkspaceHeader } from "@/components/hotel-operations/hotel-property-workspace";
import { HotelRequestReception } from "@/components/hotel-operations/hotel-request-reception";
import { DAMOON_DEMO_BOOKING, damoonDemoBookingUrl, isDamoonDemoOrganizationSlug } from "@/lib/hotel/services/damoon-demo-booking";

export default async function HotelRequestSettingsPage({ params }: { params: Promise<{ locale: string; organizationId: string; propertyId: string }> }) {
  const context = await getHotelWorkspacePageContext({ ...(await params), surface: "operations" });
  const demoGuestUrl = isDamoonDemoOrganizationSlug(context.organization.slug) && context.property.slug === DAMOON_DEMO_BOOKING.propertySlug
    ? damoonDemoBookingUrl(context.locale)
    : null;
  return <main className="mx-auto min-w-0 w-full max-w-[1600px] space-y-5 p-3 sm:p-6">
    <HotelPropertyWorkspaceHeader locale={context.locale} organization={context.organization} property={context.properties.find((item) => item.id === context.property.id)!} properties={context.properties} section="requestSettings" effectiveRole={context.organization.role} />
    <HotelRequestReception key={`request-settings:${context.organization.id}:${context.property.id}`} organizationId={context.organization.id} propertyId={context.property.id} locale={context.locale} canConfigure={context.organization.role === "ADMIN" || context.organization.role === "SUPER_ADMIN"} showGuestPortal={false} demoGuestUrl={demoGuestUrl} />
  </main>;
}
