import { requireAuthSession } from "@/lib/api-guards";
import { prisma } from "@/lib/db";
import { readBoundedJson } from "@/lib/security/bounded-json";
import { secureUssdConfig } from "@/lib/integrations/inoti-ussd/secure-webhook.server";
import { customerUssdBindDialPath, recordedUssdBinding } from "@/lib/customer-auth/ussd-account-binding.server";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie, Host, Origin" };
const reply = (data: unknown, status: number) => Response.json(data, { status, headers });

export async function POST(request: Request) {
  const path = customerUssdBindDialPath();
  const secret = process.env.NEXTAUTH_SECRET ?? "";
  if (!secureUssdConfig() || !path || process.env.INOTI_USSD_ACCOUNT_BINDING_ENABLED !== "1" || secret.length < 32) return reply({ error: "Unavailable" }, 503);
  try {
    const session = await requireAuthSession(request);
    const context = session.customerContext;
    if (session.user.role !== "CUSTOMER" || session.user.isTeamMember || !context || !session.user.phoneSessionId || request.headers.get("origin") !== context.origin) return reply({ error: "Unauthorized" }, 403);
    if (!checkRateLimit({ key: `ussd-bind:${session.user.id}`, limit: 20, windowMs: 60_000 }).allowed) return reply({ error: "Too many requests" }, 429);
    const input = await readBoundedJson(request, { maxBytes: 1024 });
    if (!input || typeof input !== "object" || !("action" in input)) return reply({ error: "Invalid request" }, 400);
    const actor = { userId: session.user.id, sessionId: session.user.phoneSessionId, organizationId: context.organizationId, origin: context.origin };
    const service = recordedUssdBinding(prisma, secret);
    if (input.action === "ISSUE" && "phone" in input && typeof input.phone === "string" && input.phone.length <= 32) {
      const challenge = await service.issue(actor, input.phone);
      return reply({ challengeId: challenge.challengeId, dial: `*${path}*${challenge.code}#`, expiresAt: challenge.expiresAt }, 201);
    }
    if (input.action === "COMPLETE" && "challengeId" in input && typeof input.challengeId === "string") {
      return reply(await service.complete(actor, input.challengeId), 200);
    }
    return reply({ error: "Invalid request" }, 400);
  } catch { return reply({ error: "Verification unavailable or not completed" }, 409); }
}
