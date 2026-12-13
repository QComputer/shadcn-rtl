import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { listHotelOperationsOrganizations } from "@/lib/hotel/management/hotel-operations-dashboard-context.server";
import { hotelWorkspacePropertiesFromAuthorizedContext } from "@/lib/hotel/dashboard/workspace-properties";
import DashboardClient from "./dashboard-client";

export default async function DashboardPage({ params }: { params: Promise<{ locale: string }> }) {
  const [session, { locale }] = await Promise.all([auth(), params]);
  if (session?.user?.id && session.user.role && session.user.organizationId) {
    const organizations = await listHotelOperationsOrganizations({ userId: session.user.id, sessionRole: session.user.role, sessionOrganizationId: session.user.organizationId, requestedOrganizationId: session.user.organizationId });
    const properties = organizations.flatMap((organization) => hotelWorkspacePropertiesFromAuthorizedContext(organization.slug, organization.properties)
      .filter((property) => property.environment === "OPERATIONS")
      .map((property) => ({ organizationId: organization.id, propertyId: property.id })));
    if (properties.length === 1) {
      const { organizationId, propertyId } = properties[0]!;
      redirect(`/${locale}/dashboard/hotel-operations/${encodeURIComponent(organizationId)}/${encodeURIComponent(propertyId)}`);
    }
  }
  return <DashboardClient params={params} />;
}
