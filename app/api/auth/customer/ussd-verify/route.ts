import { resolveCustomerAuthContext } from "@/lib/customer-auth/context.server";
import { CustomerPhoneAuthError, customerPhoneAuthService } from "@/lib/customer-auth/core.server";
import { customerAuthDigest } from "@/lib/customer-auth/crypto";
import { prisma } from "@/lib/db";
import { readBoundedJson } from "@/lib/security/bounded-json";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store, private", Vary: "Host, Origin, Cookie" };

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return Response.json({ ok: false }, { status: 403, headers });
  let body: unknown;
  try { body = await readBoundedJson(request, { maxBytes: 4096 }); } catch { return Response.json({ ok: false }, { status: 400, headers }); }
  const input = body as Record<string, unknown>;
  if (typeof input.otp !== "string" || typeof input.organization !== "string") {
    return Response.json({ ok: false }, { status: 400, headers });
  }
  const phone = typeof input.phone === "string" ? input.phone : null;
  const context = await resolveCustomerAuthContext(request, input.organization);
  if (!context || origin !== context.origin) return Response.json({ ok: false }, { status: 403, headers });
  const secret = process.env.NEXTAUTH_SECRET ?? "";
  let resolvedPhone = phone;
  if (!resolvedPhone) {
    const hash = customerAuthDigest(`otp:${input.otp.replace(/\s/g, "")}`, secret);
    const link = await prisma.customerAccessLink.findFirst({
      where: { otpCodeHash: hash, organizationId: context.organizationId, origin: context.origin, consumedAt: null, otpExpiresAt: { gt: new Date() } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { phone: true },
    });
    if (!link) return Response.json({ ok: false }, { status: 401, headers });
    resolvedPhone = link.phone;
  }
  try {
    const result = await customerPhoneAuthService.consume({
      phone: resolvedPhone,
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
