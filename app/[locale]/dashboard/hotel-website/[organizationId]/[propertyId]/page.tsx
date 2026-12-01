import { HotelCmsWorkspace } from "@/components/hotel-cms/hotel-cms-workspace";
import { HotelPropertyWorkspaceHeader } from "@/components/hotel-operations/hotel-property-workspace";
import { getHotelWorkspacePageContext } from "@/lib/hotel/dashboard/workspace-page-context.server";

export default async function HotelWebsitePropertyDashboardPage({ params }: { params: Promise<{ locale: string; organizationId: string; propertyId: string }> }) {
  const context = await getHotelWorkspacePageContext({ ...(await params), surface: "website" });
  const selectedProperty = context.properties.find((item) => item.id === context.property.id);
  if (!selectedProperty) return null;
  const propertyDisplayName = selectedProperty.environment === "TRAINING"
    ? (context.locale === "en" ? "Demo" : context.locale === "ar" ? "تجريبي" : "دمو")
    : context.property.name;

  return <main className="mx-auto min-w-0 w-full max-w-[1600px] space-y-5 p-2 sm:p-4">
    <HotelPropertyWorkspaceHeader locale={context.locale} organization={context.organization} property={selectedProperty} properties={context.properties} section="website" effectiveRole={context.organization.role} />
    <HotelCmsWorkspace
      key={`${context.organization.id}:${context.property.id}`}
      scope={{ organizationId: context.organization.id, propertyId: context.property.id }}
      siteScope={{ organizationSlug: context.organization.slug, propertySlug: context.property.slug }}
      role={context.organization.role}
      propertyLabel={`${context.organization.name} · ${propertyDisplayName}`}
    />
  </main>;
}
