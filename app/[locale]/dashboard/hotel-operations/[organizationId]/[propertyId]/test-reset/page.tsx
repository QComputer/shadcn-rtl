import { notFound } from "next/navigation";
import { getHotelWorkspacePageContext } from "@/lib/hotel/dashboard/workspace-page-context.server";
import { isPrelaunchResetAllowed } from "@/lib/hotel/services/hotel-test-reset.service";
import { HotelTestReset } from "@/components/hotel-operations/hotel-test-reset";

export default async function HotelTestResetPage({ params }: { params: Promise<{ locale: string; organizationId: string; propertyId: string }> }) {
  const context = await getHotelWorkspacePageContext({ ...(await params), surface: "operations" });
  if (!["ADMIN", "SUPER_ADMIN"].includes(context.organization.role) || !isPrelaunchResetAllowed(context.organization.id, context.property.id)) notFound();
  return <main className="mx-auto max-w-3xl p-4 sm:p-6"><HotelTestReset organizationId={context.organization.id} propertyId={context.property.id} locale={context.locale} /></main>;
}
