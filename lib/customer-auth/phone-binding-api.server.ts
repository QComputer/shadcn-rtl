import "server-only";
import { ApiError, requireAuthSession, type SessionWithUser } from "@/lib/api-guards";
import { prisma } from "@/lib/db";
import { readBoundedJson } from "@/lib/security/bounded-json";
import { secureUssdConfig } from "@/lib/integrations/inoti-ussd/secure-webhook.server";
import {
  CustomerUssdBindingConflictError,
  customerUssdBindDialPath,
  recordedUssdBinding,
  staffBindingSessionId,
  type BindingActor,
} from "./ussd-account-binding.server";
import { checkRateLimit } from "@/lib/rate-limit";
import { resolveCustomerCapabilities } from "./capabilities.server";

type Mode = "customer" | "all";

type BindingInput = { action: string; phone?: unknown; challengeId?: unknown; organizationId?: unknown };

function parseBindingInput(value: unknown): BindingInput | null {
  if (!value || typeof value !== "object" || !("action" in value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.action !== "string") return null;
  return {
    action: record.action,
    phone: record.phone,
    challengeId: record.challengeId,
    organizationId: record.organizationId,
  };
}

const headers = { "Cache-Control": "private, no-store", Vary: "Cookie, Host, Origin" };
const reply = (data: unknown, status: number) => Response.json(data, { status, headers });

function isBindingAvailable() {
  return Boolean(secureUssdConfig() && customerUssdBindDialPath()
    && process.env.INOTI_USSD_ACCOUNT_BINDING_ENABLED === "1" && (process.env.NEXTAUTH_SECRET?.length ?? 0) >= 32);
}

async function isCustomerSession(session: SessionWithUser) {
  if (!session.user.phoneSessionId || !session.customerContext || session.user.isTeamMember) return false;
  const capabilities = await resolveCustomerCapabilities({
    userId: session.user.id,
    organizationId: session.customerContext.organizationId,
    organizationSlug: session.customerContext.slug,
  });
  return capabilities.isCustomer;
}

async function resolveActor(session: SessionWithUser, request: Request, mode: Mode, input: BindingInput): Promise<BindingActor | null> {
  const origin = request.headers.get("origin");
  const customerSession = await isCustomerSession(session);
  if (mode === "customer" || customerSession) {
    if (!customerSession || !origin || !session.customerContext || origin !== session.customerContext.origin || !session.user.phoneSessionId) return null;
    return { kind: "customer", userId: session.user.id, sessionId: session.user.phoneSessionId, organizationId: session.customerContext.organizationId, origin: session.customerContext.origin };
  }
  if (session.user.role !== "SUPER_ADMIN" && !session.user.organizationId) return null;
  if (!origin) return null;
  const requested = typeof input.organizationId === "string" && input.organizationId.length > 0
    ? input.organizationId : null;
  const organizationId = requested ?? (session.user.role === "SUPER_ADMIN" ? null : session.user.organizationId);
  return { kind: "staff", userId: session.user.id, sessionId: staffBindingSessionId(session.user.id, organizationId), organizationId, origin };
}

export async function handlePhoneStatusRequest(request: Request, mode: Mode) {
  try {
    const session = await requireAuthSession(request);
    if (mode === "customer" && !(await isCustomerSession(session))) return reply({ error: "Unauthorized" }, 403);
    const identity = await prisma.userPhoneIdentity.findUnique({
      where: { userId: session.user.id },
      select: { phone: true, verifiedAt: true },
    });
    const verified = Boolean(identity && identity.verifiedAt <= new Date());
    return reply({
      verified,
      maskedPhone: verified && identity ? `••••${identity.phone.slice(-4)}` : null,
      verificationAvailable: isBindingAvailable(),
    }, 200);
  } catch (error) {
    if (error instanceof ApiError) return reply({ error: "Unauthorized" }, error.status === 401 ? 401 : 403);
    return reply({ error: "Unauthorized" }, 401);
  }
}

export async function handlePhoneBindingRequest(request: Request, mode: Mode) {
  try {
    if (!isBindingAvailable()) return reply({ error: "Unavailable" }, 503);
    const session = await requireAuthSession(request);
    const input = parseBindingInput(await readBoundedJson(request, { maxBytes: 1024 }));
    if (!input) return reply({ error: "Invalid request" }, 400);
    const actor = await resolveActor(session, request, mode, input);
    if (!actor) return reply({ error: "Unauthorized" }, 403);
    if (!checkRateLimit({ key: `ussd-bind:${session.user.id}`, limit: 20, windowMs: 60_000 }).allowed) return reply({ error: "Too many requests" }, 429);
    const service = recordedUssdBinding(prisma, process.env.NEXTAUTH_SECRET ?? "");
    if (input.action === "ISSUE") {
      if (typeof input.phone !== "string" || input.phone.length > 32) return reply({ error: "Invalid request" }, 400);
      const challenge = await service.issue(actor, input.phone);
      return reply({ challengeId: challenge.challengeId, dial: `*${customerUssdBindDialPath()}*${challenge.code}#`, expiresAt: challenge.expiresAt }, 201);
    }
    if (input.action === "COMPLETE") {
      if (typeof input.challengeId !== "string") return reply({ error: "Invalid request" }, 400);
      try {
        return reply(await service.complete(actor, input.challengeId), 200);
      } catch (error) {
        if (error instanceof CustomerUssdBindingConflictError) return reply({ error: "Conflict", code: error.code }, 409);
        throw error;
      }
    }
    return reply({ error: "Invalid request" }, 400);
  } catch (error) {
    if (error instanceof ApiError) return reply({ error: "Unauthorized" }, error.status);
    return reply({ error: "Verification unavailable or not completed" }, 409);
  }
}