import { getHotelWorkspacePageContext } from "@/lib/hotel/dashboard/workspace-page-context.server";
import { HotelPropertyWorkspaceHeader } from "@/components/hotel-operations/hotel-property-workspace";
import { HotelOperationsOverview } from "@/components/hotel-operations/hotel-operations-overview";
import { HotelDailyDashboard } from "@/components/hotel-operations/hotel-daily-dashboard";
import { HotelSetupReadiness } from "@/components/hotel-operations/hotel-setup-readiness";
import { HotelStaffPropertyAccess } from "@/components/hotel-operations/hotel-staff-property-access";
import { HotelHomepageMediaSection } from "@/components/hotel-operations/hotel-homepage-media-section";
import { HotelVirtualTourHeroMediaSection } from "@/components/hotel-operations/hotel-virtual-tour-hero-media-section";
import { HotelPropertyGallerySection } from "@/components/hotel-operations/hotel-property-gallery-section";
import Link from "next/link";
import { isPrelaunchResetAllowed } from "@/lib/hotel/services/hotel-test-reset.service";

export default async function HotelOperationsPropertyPage({ params }: { params: Promise<{ locale: string; organizationId: string; propertyId: string }> }) {
  const context = await getHotelWorkspacePageContext({ ...(await params), surface: "operations" });
  const selectedProperty = context.properties.find((item) => item.id === context.property.id)!;
  const propertyLabel = selectedProperty.environment === "TRAINING"
    ? (context.locale === "en" ? "Demo" : context.locale === "ar" ? "تجريبي" : "دمو")
    : context.property.name;
  const dashboardLocale = context.locale === "en" || context.locale === "ar" ? context.locale : "fa";
  return <main className="mx-auto min-w-0 w-full max-w-[1600px] space-y-5 p-3 sm:p-6">
    <HotelPropertyWorkspaceHeader locale={context.locale} organization={context.organization} property={selectedProperty} properties={context.properties} section="operations" effectiveRole={context.organization.role} />
    {["ADMIN", "SUPER_ADMIN"].includes(context.organization.role) && isPrelaunchResetAllowed(context.organization.id, context.property.id) && <Link className="inline-flex rounded border border-destructive px-3 py-2" href={`/${context.locale}/dashboard/hotel-operations/${encodeURIComponent(context.organization.id)}/${encodeURIComponent(context.property.id)}/test-reset`}>{context.locale === "fa" ? "بازنشانی آزمایشی پیش از راه‌اندازی" : context.locale === "ar" ? "إعادة ضبط بيانات الاختبار" : "Prelaunch test reset"}</Link>}
    <HotelOperationsOverview locale={context.locale} organizationId={context.organization.id} propertyId={context.property.id} propertyName={propertyLabel} />
    <HotelDailyDashboard key={`overview:${context.organization.id}:${context.property.id}`} organizationId={context.organization.id} propertyId={context.property.id} locale={dashboardLocale} canAccessRooms />
    <HotelHomepageMediaSection key={`homepage-media:${context.organization.id}:${context.property.id}`} organizationId={context.organization.id} propertyId={context.property.id} locale={dashboardLocale} role={context.organization.role} />
    <HotelVirtualTourHeroMediaSection key={`virtual-tour-hero:${context.organization.id}:${context.property.id}`} organizationId={context.organization.id} propertyId={context.property.id} locale={dashboardLocale} role={context.organization.role} />
    <HotelPropertyGallerySection key={`hotel-gallery:${context.organization.id}:${context.property.id}`} organizationId={context.organization.id} propertyId={context.property.id} locale={dashboardLocale} role={context.organization.role} />
    <HotelSetupReadiness key={`setup:${context.organization.id}:${context.property.id}`} locale={context.locale} organizationId={context.organization.id} propertyId={context.property.id} />
    <HotelStaffPropertyAccess key={`staff:${context.organization.id}:${context.property.id}`} locale={dashboardLocale} organizationId={context.organization.id} propertyId={context.property.id} />
  </main>;
}
