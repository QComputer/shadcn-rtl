import { getHotelWorkspacePageContext } from "@/lib/hotel/dashboard/workspace-page-context.server";
import { HotelPropertyWorkspaceHeader } from "@/components/hotel-operations/hotel-property-workspace";
import { HotelDraftAccommodations } from "@/components/hotel-operations/hotel-draft-accommodations";

export default async function HotelAccommodationDraftsPage({ params }: { params: Promise<{ locale: string; organizationId: string; propertyId: string }> }) {
  const context = await getHotelWorkspacePageContext({ ...(await params), surface: "operations" });
  return <main className="mx-auto min-w-0 w-full max-w-[1600px] space-y-5 p-3 sm:p-6">
    <HotelPropertyWorkspaceHeader locale={context.locale} organization={context.organization} property={context.properties.find((item) => item.id === context.property.id)!} properties={context.properties} section="drafts" effectiveRole={context.organization.role} />
    <HotelDraftAccommodations key={`drafts:${context.organization.id}:${context.property.id}`} organizationId={context.organization.id} propertyId={context.property.id} locale={context.locale} />
  </main>;
}
