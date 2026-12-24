import { resolveCustomerAuthContext } from "@/lib/customer-auth/context.server";
import { CustomerPhoneAuthError, customerPhoneAuthService } from "@/lib/customer-auth/core.server";
import { readBoundedJson } from "@/lib/security/bounded-json";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store, private", Vary: "Host, Origin, Cookie" };

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return Response.json({ ok: false, reason: "no-origin" }, { status: 403, headers });
  let body: unknown;
  try { body = await readBoundedJson(request, { maxBytes: 4096 }); } catch { return Response.json({ ok: false, reason: "bad-json" }, { status: 400, headers }); }
  const input = body as Record<string, unknown>;
  if (typeof input.phone !== "string" || typeof input.otp !== "string" || typeof input.organization !== "string") {
    return Response.json({ ok: false, reason: "bad-input" }, { status: 400, headers });
  }
  const context = await resolveCustomerAuthContext(request, input.organization);
  if (!context) return Response.json({ ok: false, reason: "no-context" }, { status: 403, headers });
  if (origin !== context.origin) return Response.json({ ok: false, reason: "origin-mismatch", ctxOrigin: context.origin }, { status: 403, headers });
  try {
    const result = await customerPhoneAuthService.consume({
      phone: input.phone,
      otp: input.otp,
      organizationId: context.organizationId,
      origin: context.origin,
    });
    return Response.json({ ok: true, userId: result.id, phoneSessionId: result.phoneSessionId }, { status: 200, headers });
  } catch (error) {
    if (error instanceof CustomerPhoneAuthError) return Response.json({ ok: false, reason: "auth-error", orgId: context.organizationId }, { status: 401, headers });
    return Response.json({ ok: false, reason: "server-error" }, { status: 500, headers });
  }
}
