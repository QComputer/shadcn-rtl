import { NextRequest, NextResponse } from "next/server";
import { jsonError, requireAuthSession } from "@/lib/api-guards";
import { resolveHotelTenantForHost } from "@/lib/hotel/services/hotel-publication.service";
import { assertCustomerHotelDashboardPrincipal, CustomerHotelDashboardService } from "@/lib/hotel/services/customer-hotel-dashboard.service";

const PRIVATE_NO_STORE = { "Cache-Control": "private, no-store" } as const;

export async function GET(request: NextRequest) {
  try {
    const [session, tenant] = await Promise.all([
      requireAuthSession(request),
      resolveHotelTenantForHost(request.headers.get("host")),
    ]);
    if (!tenant) return NextResponse.json({ error: "Hotel is not available" }, { status: 404, headers: PRIVATE_NO_STORE });
    assertCustomerHotelDashboardPrincipal({
      role: session.user.role,
      isTeamMember: session.user.isTeamMember,
      sessionOrganizationId: session.user.organizationId,
      contextOrganizationId: session.customerContext?.organizationId,
      tenantOrganizationId: tenant.organizationId,
    });
    const result = await new CustomerHotelDashboardService().get(tenant.organizationId, session.user.id);
    return NextResponse.json(result, { headers: PRIVATE_NO_STORE });
  } catch (error) {
    const response = jsonError(error);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
}
