import { resolveCustomerAuthContext } from "@/lib/customer-auth/context.server";
import { CustomerPhoneAuthError, customerPhoneAuthService } from "@/lib/customer-auth/core.server";
import { readBoundedJson } from "@/lib/security/bounded-json";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store, private", Vary: "Host, Origin, Cookie" };

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return Response.json({ ok: false }, { status: 403, headers });
  let body: unknown;
  try { body = await readBoundedJson(request, { maxBytes: 4096 }); } catch { return Response.json({ ok: false }, { status: 400, headers }); }
  const input = body as Record<string, unknown>;
  if (typeof input.phone !== "string" || typeof input.otp !== "string" || typeof input.organization !== "string") {
    return Response.json({ ok: false }, { status: 400, headers });
  }
  const context = await resolveCustomerAuthContext(request, input.organization);
  if (!context || origin !== context.origin) return Response.json({ ok: false }, { status: 403, headers });
  try {
    const result = await customerPhoneAuthService.consume({
      phone: input.phone,
      otp: input.otp,
      organizationId: context.organizationId,
      origin: context.origin,
    });
    return Response.json({ ok: true, userId: result.id, phoneSessionId: result.phoneSessionId }, { status: 200, headers });
  } catch (error) {
    if (error instanceof CustomerPhoneAuthError) return Response.json({ ok: false }, { status: 401, headers });
    return Response.json({ ok: false }, { status: 500, headers });
  }
}
