import { HotelAccommodationSourceReviewDisclosure } from "@/components/hotel-operations/hotel-accommodation-source-review-disclosure";
import { HotelAccommodationUnits } from "@/components/hotel-operations/hotel-accommodation-units";
import { HotelAccommodationUnitTypes } from "@/components/hotel-operations/hotel-accommodation-unit-types";
import { HotelOperationsWorkspace } from "@/components/hotel-operations/hotel-operations-workspace";
import { HotelPropertyWorkspaceHeader } from "@/components/hotel-operations/hotel-property-workspace";
import { getHotelWorkspacePageContext } from "@/lib/hotel/dashboard/workspace-page-context.server";
import type { HotelWorkspaceSection } from "@/lib/hotel/dashboard/workspace-navigation";

const SECTION_CONFIG = {
  types: { workspaceSection: "types", nav: "accommodationTypes" },
  units: { workspaceSection: "units", nav: "accommodationUnits" },
  rates: { workspaceSection: "rates", nav: "accommodationRates" },
  inventory: { workspaceSection: "inventory", nav: "accommodationInventory" },
} as const;

export async function HotelAccommodationSectionPage({
  locale,
  organizationId,
  propertyId,
  section,
}: {
  locale: string;
  organizationId: string;
  propertyId: string;
  section: keyof typeof SECTION_CONFIG;
}) {
  const context = await getHotelWorkspacePageContext({ locale, organizationId, propertyId, surface: "operations" });
  const selectedProperty = context.properties.find((item) => item.id === context.property.id)!;
  const propertyDisplayName = selectedProperty.environment === "TRAINING"
    ? (context.locale === "en" ? "Demo" : context.locale === "ar" ? "تجريبي" : "دمو")
    : context.property.name;
  const config = SECTION_CONFIG[section];
  return <main className="mx-auto min-w-0 w-full max-w-[1600px] space-y-5 p-3 sm:p-6">
    <HotelPropertyWorkspaceHeader
      locale={context.locale}
      organization={context.organization}
      property={selectedProperty}
      properties={context.properties}
      section={config.nav as HotelWorkspaceSection}
      accommodationSection={config.nav}
      effectiveRole={context.organization.role}
    />
    {section === "units" ? <>
      <HotelAccommodationUnits organizationId={context.organization.id} propertyId={context.property.id} locale={context.locale} canManage={String(context.organization.role) !== "STAFF"} />
      <HotelAccommodationSourceReviewDisclosure organizationId={context.organization.id} propertyId={context.property.id} locale={context.locale} />
    </> : null}
    {section === "types" ? <HotelAccommodationUnitTypes
      organizationId={context.organization.id}
      propertyId={context.property.id}
      propertyTimezone={context.property.timezone}
      locale={context.locale}
      canManage={String(context.organization.role) !== "STAFF"}
    /> : null}
    {section === "rates" || section === "inventory" ? <HotelOperationsWorkspace
      key={`${context.organization.id}:${context.property.id}:${section}`}
      organizationId={context.organization.id}
      propertyId={context.property.id}
      propertyName={`${context.organization.name} · ${propertyDisplayName}`}
      propertyTimezone={context.property.timezone}
      locale={context.locale}
      canPreviewAvailability={context.organization.role === "ADMIN" || context.organization.role === "SUPER_ADMIN"}
      workspaceSection={config.workspaceSection}
      role={context.organization.role}
    /> : null}
  </main>;
}
