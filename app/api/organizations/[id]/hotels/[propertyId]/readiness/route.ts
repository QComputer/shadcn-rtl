import { NextRequest, NextResponse } from "next/server";
import { requireAuthSession } from "@/lib/api-guards";
import { managementError, managementPrincipal } from "@/lib/hotel/management/api-adapter";
import { HotelDashboardSetupReadinessService } from "@/lib/hotel/management/hotel-dashboard-setup-readiness.service";

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string; propertyId: string }> }) {
  try {
    const session = await requireAuthSession();
    const { id: organizationId, propertyId } = await params;
    if (!organizationId || !propertyId) {
      return NextResponse.json({ error: "Organization and property are required" }, { status: 400, headers: { "Cache-Control": "private, no-store" } });
    }
    const result = await new HotelDashboardSetupReadinessService().get({
      actor: managementPrincipal(session),
      organizationId,
      propertyId,
    });
    return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const response = managementError(error);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
}
