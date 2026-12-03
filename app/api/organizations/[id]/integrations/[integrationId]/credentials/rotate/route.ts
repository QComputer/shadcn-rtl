import { NextRequest, NextResponse } from "next/server";
import { jsonError, requireAuthSession, requireSameOriginMutation } from "@/lib/api-guards";
import { rotateCredentials } from "@/lib/integrations/credential-vault.server";
import { requireTenantContext } from "@/lib/tenant-context";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string; integrationId: string }> }) {
  try {
    requireSameOriginMutation(request);
    const session = await requireAuthSession();
    const { id, integrationId } = await params;
    const tenant = await requireTenantContext(session, id, ["ADMIN", "MANAGER"]);
    return NextResponse.json({ credentials: await rotateCredentials({ organizationId: id, integrationId, audit: { actorUserId: session.user.id, organizationSlug: tenant.organizationSlug, userAgent: request.headers.get("user-agent") } }) }, { headers: { "Cache-Control": "private, no-store, max-age=0" } });
  } catch (error) { return jsonError(error); }
}
