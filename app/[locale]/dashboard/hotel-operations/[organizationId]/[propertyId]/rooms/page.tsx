import { getHotelWorkspacePageContext } from "@/lib/hotel/dashboard/workspace-page-context.server";
import { HotelPropertyWorkspaceHeader } from "@/components/hotel-operations/hotel-property-workspace";
import { HotelOperationsWorkspace } from "@/components/hotel-operations/hotel-operations-workspace";

export default async function HotelRoomsWorkspacePage({ params }: { params: Promise<{ locale: string; organizationId: string; propertyId: string }> }) {
  const context = await getHotelWorkspacePageContext({ ...(await params), surface: "operations" });
  const selectedProperty = context.properties.find((item) => item.id === context.property.id)!;
  const propertyDisplayName = selectedProperty.environment === "TRAINING"
    ? (context.locale === "en" ? "Demo" : context.locale === "ar" ? "تجريبي" : "دمو")
    : context.property.name;
  return <main className="mx-auto min-w-0 w-full max-w-[1600px] space-y-5 p-3 sm:p-6">
    <HotelPropertyWorkspaceHeader locale={context.locale} organization={context.organization} property={selectedProperty} properties={context.properties} section="rooms" effectiveRole={context.organization.role} />
    <HotelOperationsWorkspace key={`${context.organization.id}:${context.property.id}`} organizationId={context.organization.id} propertyId={context.property.id} propertyName={`${context.organization.name} · ${propertyDisplayName}`} propertyTimezone={context.property.timezone} locale={context.locale} canPreviewAvailability={context.organization.role === "ADMIN" || context.organization.role === "SUPER_ADMIN"} role={context.organization.role} />
  </main>;
}
