import { resolveCustomerAuthContext } from "@/lib/customer-auth/context.server";
import { CustomerPhoneAuthError, customerPhoneAuthService } from "@/lib/customer-auth/core.server";
import { customerAuthDigest } from "@/lib/customer-auth/crypto";
import { prisma } from "@/lib/db";
import { readBoundedJson } from "@/lib/security/bounded-json";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store, private", Vary: "Host, Origin, Cookie" };

const rateLimitMap = new Map<string, { count: number; resetAt: number }>();
function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = rateLimitMap.get(ip);
  if (!entry || now > entry.resetAt) {
    rateLimitMap.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= 10) return false;
  entry.count++;
  return true;
}

export async function POST(request: Request) {
  const ip = (request.headers.get("x-forwarded-for")?.split(",", 1)[0]?.trim() || request.headers.get("x-real-ip")?.trim() || "unknown").slice(0, 256);
  if (!checkRateLimit(ip)) return Response.json({ ok: false }, { status: 429, headers });
  const origin = request.headers.get("origin");
  if (!origin) return Response.json({ ok: false }, { status: 403, headers });
  let body: unknown;
  try { body = await readBoundedJson(request, { maxBytes: 4096 }); } catch { return Response.json({ ok: false }, { status: 400, headers }); }
  const input = body as Record<string, unknown>;
  if (typeof input.otp !== "string") {
    return Response.json({ ok: false }, { status: 400, headers });
  }
  const phone = typeof input.phone === "string" ? input.phone : null;
  const organizationSlug = typeof input.organization === "string" ? input.organization : null;
  const context = organizationSlug ? await resolveCustomerAuthContext(request, organizationSlug) : null;
  let resolvedOrigin = context?.origin ?? origin;
  let organizationId = context?.organizationId ?? undefined;
  if (organizationSlug && (!context || origin !== context.origin)) return Response.json({ ok: false }, { status: 403, headers });
  const secret = process.env.NEXTAUTH_SECRET ?? "";
  let resolvedPhone = phone;
  if (!resolvedPhone) {
  const hash = customerAuthDigest(`otp:${input.otp.replace(/\s/g, "")}`, secret);
  const link = await prisma.customerAccessLink.findFirst({
    where: { otpCodeHash: hash, consumedAt: null, otpExpiresAt: { gt: new Date() } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { phone: true, origin: true, organizationId: true },
  });
  if (!link) return Response.json({ ok: false }, { status: 401, headers });
  resolvedPhone = link.phone;
  if (!organizationId) organizationId = link.organizationId ?? undefined;
  resolvedOrigin = link.origin;
  }
  try {
    const result = await customerPhoneAuthService.consume({
      phone: resolvedPhone,
      otp: input.otp,
      organizationId,
      origin: resolvedOrigin,
    });
    return Response.json({ ok: true, userId: result.id, phoneSessionId: result.phoneSessionId }, { status: 200, headers });
  } catch (error) {
    if (error instanceof CustomerPhoneAuthError) return Response.json({ ok: false }, { status: 401, headers });
    return Response.json({ ok: false }, { status: 500, headers });
  }
}
