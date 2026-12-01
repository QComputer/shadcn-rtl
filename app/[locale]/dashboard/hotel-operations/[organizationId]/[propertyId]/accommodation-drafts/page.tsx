import { redirect } from "next/navigation";
import { getHotelWorkspacePageContext } from "@/lib/hotel/dashboard/workspace-page-context.server";

export default async function HotelAccommodationDraftsPage({ params }: { params: Promise<{ locale: string; organizationId: string; propertyId: string }> }) {
  const context = await getHotelWorkspacePageContext({ ...(await params), surface: "operations" });
  redirect(`/${context.locale}/dashboard/hotel-operations/${encodeURIComponent(context.organization.id)}/${encodeURIComponent(context.property.id)}/accommodations/units`);
}
