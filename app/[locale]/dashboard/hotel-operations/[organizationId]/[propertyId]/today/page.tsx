import { getHotelWorkspacePageContext } from "@/lib/hotel/dashboard/workspace-page-context.server";
import { HotelPropertyWorkspaceHeader } from "@/components/hotel-operations/hotel-property-workspace";
import { HotelDailyDashboard } from "@/components/hotel-operations/hotel-daily-dashboard";

export default async function HotelTodayPage({ params }: { params: Promise<{ locale: string; organizationId: string; propertyId: string }> }) {
  const context = await getHotelWorkspacePageContext({ ...(await params), surface: "operations" });
  const locale = context.locale === "en" || context.locale === "ar" ? context.locale : "fa";
  return <main className="mx-auto min-w-0 w-full max-w-[1600px] space-y-5 p-3 sm:p-6">
    <HotelPropertyWorkspaceHeader locale={context.locale} organization={context.organization} property={context.properties.find((item) => item.id === context.property.id)!} properties={context.properties} section="today" effectiveRole={context.organization.role} />
    <HotelDailyDashboard key={`today:${context.organization.id}:${context.property.id}`} organizationId={context.organization.id} propertyId={context.property.id} locale={locale} />
  </main>;
}
