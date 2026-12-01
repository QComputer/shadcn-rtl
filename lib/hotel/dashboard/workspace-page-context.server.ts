import "server-only";

import type { Session } from "next-auth";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getHotelOperationsOrganization } from "@/lib/hotel/management/hotel-operations-dashboard-context.server";
import type { HotelOperationsOrganization } from "@/lib/hotel/management/hotel-operations-dashboard-context.server";
import { getHotelCmsDashboardOrganization } from "@/lib/hotel-cms/hotel-cms-dashboard-context.server";
import type { HotelCmsDashboardOrganization } from "@/lib/hotel-cms/hotel-cms-dashboard-context.server";
import { hotelWorkspacePropertiesFromAuthorizedContext } from "@/lib/hotel/dashboard/workspace-properties";

export type HotelWorkspacePageScope = { locale: string; organizationId: string; propertyId: string };

export function getHotelWorkspacePageContext(input: HotelWorkspacePageScope & { surface: "operations" }): Promise<{
  locale: string;
  session: Session;
  organization: HotelOperationsOrganization;
  property: HotelOperationsOrganization["properties"][number];
  properties: ReturnType<typeof hotelWorkspacePropertiesFromAuthorizedContext>;
}>;
export function getHotelWorkspacePageContext(input: HotelWorkspacePageScope & { surface: "website" }): Promise<{
  locale: string;
  session: Session;
  organization: HotelCmsDashboardOrganization;
  property: HotelCmsDashboardOrganization["properties"][number];
  properties: ReturnType<typeof hotelWorkspacePropertiesFromAuthorizedContext>;
}>;
export async function getHotelWorkspacePageContext(input: HotelWorkspacePageScope & { surface: "operations" | "website" }): Promise<{
  locale: string;
  session: Session;
  organization: HotelOperationsOrganization | HotelCmsDashboardOrganization;
  property: HotelOperationsOrganization["properties"][number] | HotelCmsDashboardOrganization["properties"][number];
  properties: ReturnType<typeof hotelWorkspacePropertiesFromAuthorizedContext>;
}> {
  const session = await auth();
  const basePath = input.surface === "operations" ? "hotel-operations" : "hotel-website";
  if (!session?.user?.id || !session.user.role) {
    const target = "/" + input.locale + "/dashboard/" + basePath + "/" + input.organizationId + "/" + input.propertyId;
    redirect("/" + input.locale + "/login?callbackUrl=" + encodeURIComponent(target));
  }
  const organization = input.surface === "operations"
    ? await getHotelOperationsOrganization({ userId: session.user.id, sessionOrganizationId: session.user.organizationId, sessionRole: session.user.role, organizationId: input.organizationId })
    : await getHotelCmsDashboardOrganization({ userId: session.user.id, sessionOrganizationId: session.user.organizationId, sessionRole: session.user.role, organizationId: input.organizationId });
  const property = organization?.properties.find((candidate) => candidate.id === input.propertyId);
  if (!organization || !property) notFound();
  return { locale: input.locale, session, organization, property, properties: hotelWorkspacePropertiesFromAuthorizedContext(organization.slug, organization.properties) };
}
