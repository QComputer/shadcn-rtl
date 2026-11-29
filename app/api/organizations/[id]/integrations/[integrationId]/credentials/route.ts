import { NextRequest, NextResponse } from "next/server";
import { ApiError, jsonError, requireAuthSession, requireSameOriginMutation } from "@/lib/api-guards";
import { deleteCredential, listCredentialDescriptors, saveCredential } from "@/lib/integrations/credential-vault.server";
import { requireTenantContext } from "@/lib/tenant-context";

type RouteContext = { params: Promise<{ id: string; integrationId: string }> };
const privateHeaders = { "Cache-Control": "private, no-store, max-age=0" };

export async function GET(_request: NextRequest, { params }: RouteContext) {
  try {
    const session = await requireAuthSession();
    const { id, integrationId } = await params;
    await requireTenantContext(session, id, ["ADMIN", "MANAGER"]);
    return NextResponse.json({ credentials: await listCredentialDescriptors({ organizationId: id, integrationId }) }, { headers: privateHeaders });
  } catch (error) { return jsonError(error); }
}

export async function PUT(request: NextRequest, { params }: RouteContext) {
  try {
    requireSameOriginMutation(request);
    const session = await requireAuthSession();
    const { id, integrationId } = await params;
    const tenant = await requireTenantContext(session, id, ["ADMIN", "MANAGER"]);
    const body: unknown = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new ApiError(400, "Credential is invalid.");
    const input = body as Record<string, unknown>;
    if (typeof input.key !== "string" || typeof input.value !== "string") throw new ApiError(400, "Credential is invalid.");
    const credential = await saveCredential({ organizationId: id, integrationId, credentialKey: input.key, value: input.value, audit: { actorUserId: session.user.id, organizationSlug: tenant.organizationSlug, userAgent: request.headers.get("user-agent") } });
    return NextResponse.json({ credential }, { headers: privateHeaders });
  } catch (error) { return jsonError(error); }
}

export async function DELETE(request: NextRequest, { params }: RouteContext) {
  try {
    requireSameOriginMutation(request);
    const session = await requireAuthSession();
    const { id, integrationId } = await params;
    const tenant = await requireTenantContext(session, id, ["ADMIN", "MANAGER"]);
    const key = new URL(request.url).searchParams.get("key");
    if (!key || !/^[A-Za-z][A-Za-z0-9_.:-]{0,79}$/.test(key)) throw new ApiError(400, "Credential name is invalid.");
    await deleteCredential({ organizationId: id, integrationId, credentialKey: key, audit: { actorUserId: session.user.id, organizationSlug: tenant.organizationSlug, userAgent: request.headers.get("user-agent") } });
    return NextResponse.json({ deleted: true }, { headers: privateHeaders });
  } catch (error) { return jsonError(error); }
}
