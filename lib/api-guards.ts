import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { resolveCustomerCapabilities } from "./customer-auth/capabilities.server";
import type { UserRole } from "@/lib/types";

export type SessionWithUser = {
  customerContext?: CustomerRequestContext;
  user: {
    id: string;
    role: UserRole;
    name?: string | null;
    email?: string | null;
    locale?: string | null;
    isTeamMember?: boolean | null;
    theme?: string | null;
    organizationId?: string | null;
    organizationRole?: "ADMIN" | "MANAGER" | "STAFF" | "DRIVER";
    phoneSessionId?: string;
    customerOrigin?: string;
  };
};

export type CustomerRequestContext = { organizationId: string; slug: string; origin: string };

export type ApiErrorDiagnostic = {
  path: string;
  mediaId: string;
  reason: "UNAVAILABLE" | "LEGACY_REPLACEMENT_REQUIRED";
};

function safeApiDiagnostics(value: unknown): ApiErrorDiagnostic[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 32).flatMap((candidate): ApiErrorDiagnostic[] => {
    if (!candidate || typeof candidate !== "object") return [];
    const item = candidate as Record<string, unknown>;
    if (typeof item.path !== "string" || item.path.length > 128 || !/^(?:hero\.[A-Za-z][A-Za-z0-9]*|sections\.\d{1,3}\.(?:imageId|imageIds\.\d{1,2}))$/.test(item.path)) return [];
    if (typeof item.mediaId !== "string" || item.mediaId.length > 128 || /[\u0000-\u001f\u007f]/.test(item.mediaId)) return [];
    if (item.reason !== "UNAVAILABLE" && item.reason !== "LEGACY_REPLACEMENT_REQUIRED") return [];
    return [{ path: item.path, mediaId: item.mediaId, reason: item.reason }];
  });
}

export class ApiError extends Error {
  status: number;
  diagnostics: ApiErrorDiagnostic[];
  code?: string;

  constructor(status: number, message: string, diagnostics?: ApiErrorDiagnostic[], code?: string) {
    super(message);
    this.status = status;
    this.diagnostics = safeApiDiagnostics(diagnostics);
    this.code = code;
  }
}

const PRISMA_ERROR_NAMES = new Set([
  "PrismaClientKnownRequestError",
  "PrismaClientUnknownRequestError",
  "PrismaClientInitializationError",
  "PrismaClientValidationError",
  "PrismaClientRustPanicError",
]);
const PRISMA_SCHEMA_CODES = new Set(["P2021", "P2022"]);
const PRISMA_UNAVAILABLE_CODES = new Set([
  "P1000", "P1001", "P1002", "P1003", "P1008", "P1010", "P1011", "P1012", "P1013", "P1014", "P1015", "P1016", "P1017",
  "P2024", "P2028", "P2034",
]);
const NETWORK_OR_TIMEOUT_CODES = new Set([
  "ECONNREFUSED", "ECONNRESET", "ECONNABORTED", "ETIMEDOUT", "ENOTFOUND", "EAI_AGAIN", "EPIPE",
  "EHOSTUNREACH", "ENETUNREACH", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT",
]);
const DATABASE_SCHEMA_SQLSTATE_CODES = new Set(["42P01", "42703", "42883", "42P06", "3F000"]);

type ErrorLike = {
  name?: unknown;
  code?: unknown;
  message?: unknown;
  severity?: unknown;
  detail?: unknown;
  schema?: unknown;
  table?: unknown;
  column?: unknown;
  cause?: unknown;
  constructor?: { name?: unknown };
};

function errorLike(value: unknown): ErrorLike | null {
  return value && typeof value === "object" ? value as ErrorLike : null;
}

function errorNames(record: ErrorLike) {
  return [
    typeof record.name === "string" ? record.name : "",
    typeof record.constructor?.name === "string" ? record.constructor.name : "",
  ].filter(Boolean);
}

function errorCode(record: ErrorLike) {
  return typeof record.code === "string" ? record.code : null;
}

function isPrismaError(error: unknown, record: ErrorLike) {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError ||
    error instanceof Prisma.PrismaClientInitializationError ||
    error instanceof Prisma.PrismaClientUnknownRequestError ||
    error instanceof Prisma.PrismaClientRustPanicError ||
    error instanceof Prisma.PrismaClientValidationError
  ) return true;
  const code = errorCode(record);
  if (errorNames(record).some((name) => PRISMA_ERROR_NAMES.has(name))) return true;
  // Known request errors always carry a P#### code, including structurally
  // mocked errors in unit tests. Never inspect the error message for this.
  return code !== null && /^P\d{4}$/.test(code);
}

/** Classify Prisma/database/network failures without trusting error text. */
function statusForInfrastructureError(error: unknown): number | null {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current; depth += 1) {
    const record = errorLike(current);
    if (!record) return null;

    if (current instanceof ApiError) return current.status;

    if (isPrismaError(current, record)) {
      const code = errorCode(record);
      const names = errorNames(record);
      if (code && PRISMA_SCHEMA_CODES.has(code)) return 503;
      if (code && PRISMA_UNAVAILABLE_CODES.has(code)) return 503;
      if (names.includes("PrismaClientInitializationError")) return 503;
      if (names.some((name) => name === "PrismaClientUnknownRequestError" || name === "PrismaClientValidationError" || name === "PrismaClientRustPanicError")) return 500;
      return code ? 500 : 503;
    }

    const code = errorCode(record);
    const names = errorNames(record);
    if (code && NETWORK_OR_TIMEOUT_CODES.has(code)) return 503;
    if (names.some((name) => name === "TimeoutError" || name === "AbortError")) return 503;

    if (code) {
      if (DATABASE_SCHEMA_SQLSTATE_CODES.has(code) || /^(?:08|28|3D|53|57|58)[0-9A-Z]{3}$/.test(code)) return 503;
      // Uncaught SQLSTATE failures should stay sanitized as server errors.
      if (/^(?:22|23|40|42|XX)[0-9A-Z]{3}$/.test(code) && (record.severity || record.detail || record.schema || record.table || record.column)) return 500;
    }

    current = record.cause;
  }
  return null;
}

function redactDiagnosticMessage(message: string) {
  return message
    .replace(/\b(?:postgres(?:ql)?|mysql|redis|mongodb(?:\+srv)?):\/\/[^\s"'`]+/gi, "[redacted-connection-url]")
    .replace(/\b(PGPASSWORD|PASSWORD|PASSWD|PWD|SECRET|TOKEN|PGSERVICE|DATABASE_URL|DIRECT_URL)\s*[=:]\s*[^\s,;]+/gi, "$1=[redacted]")
    .slice(0, 1200);
}

function logServerError(error: unknown, status: number) {
  const record = errorLike(error);
  const safe = {
    status,
    name: record ? (errorNames(record)[0] || typeof error) : typeof error,
    code: record ? errorCode(record) : null,
    message: error instanceof Error
      ? redactDiagnosticMessage(error.message)
      : redactDiagnosticMessage(typeof error === "string" ? error : "non-error value"),
  };
  console.error("[api-error]", JSON.stringify(safe));
}

export function jsonError(error: unknown, fallback = "Internal server error") {
  if (error instanceof ApiError) {
    return NextResponse.json(
      { error: error.message, ...(error.code ? { code: error.code } : {}), ...(error.diagnostics.length ? { diagnostics: error.diagnostics } : {}) },
      { status: error.status },
    );
  }

  const status = statusForApiError(error);
  if (status >= 500) logServerError(error, status);
  const safeMessage =
    status >= 500
      ? fallback
      : error instanceof Error && error.message
        ? error.message
        : fallback;

  return NextResponse.json({ error: safeMessage }, { status });
}

/**
 * Cookie-authenticated state changes must not be callable cross-origin.
 * The expected origin is derived from the request URL, never from a forwarded
 * host supplied by the client.
 */
export function requireSameOriginMutation(request: Request) {
  const origin = request.headers.get("origin");
  const requestUrl = new URL(request.url);
  const requestHost = request.headers.get("host");
  const forwardedProtocol = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const protocol = forwardedProtocol ? `${forwardedProtocol}:` : requestUrl.protocol;
  let expectedOrigin = requestUrl.origin;
  if (requestHost) {
    try {
      expectedOrigin = new URL(`${protocol}//${requestHost}`).origin;
    } catch {
      throw new ApiError(403, "Cross-origin request rejected");
    }
  }
  const fetchSite = request.headers.get("sec-fetch-site");

  if (!origin || origin !== expectedOrigin) {
    throw new ApiError(403, "Cross-origin request rejected");
  }
  if (fetchSite && !["same-origin", "same-site", "none"].includes(fetchSite)) {
    throw new ApiError(403, "Cross-origin request rejected");
  }
}

export async function requireAuthSession(request?: Request, { allowTeam = false } = {}): Promise<SessionWithUser> {
  const session = await auth();
  const user = session?.user;

  if (!user?.id || !user.role) {
    throw new ApiError(401, "Unauthorized");
  }

  const current = await prisma.user.findFirst({ where: { id: user.id, isActive: true, deletedAt: null }, select: { role: true, isTeamMember: true } });
  if (!current) throw new ApiError(401, "Unauthorized");
  let organizationRole: SessionWithUser["user"]["organizationRole"];
  if (current.isTeamMember && current.role !== "SUPER_ADMIN") {
    if (!user.isTeamMember || !user.organizationId) throw new ApiError(401, "Unauthorized");
    const membership = await prisma.organizationMember.findFirst({
      where: { userId: user.id, organizationId: user.organizationId, isActive: true,
        role: { in: ["ADMIN", "MANAGER", "STAFF", "DRIVER"] },
        organization: { isActive: true, deletedAt: null } },
      select: { role: true },
    });
    if (!membership) throw new ApiError(401, "Unauthorized");
    organizationRole = membership.role as SessionWithUser["user"]["organizationRole"];
  }
  const result: SessionWithUser = {
    user: {
      id: user.id,
      role: current.role as UserRole,
      name: user.name ?? null,
      email: user.email ?? null,
      locale: user.locale ?? null,
      isTeamMember: current.isTeamMember,
      theme: user.theme ?? null,
      organizationId: user.organizationId ?? null,
      organizationRole,
      phoneSessionId: typeof user.phoneSessionId === "string" ? user.phoneSessionId : undefined,
      customerOrigin: typeof user.customerOrigin === "string" ? user.customerOrigin : undefined,
    },
  };
  if (result.user.role === "CUSTOMER") {
    // Preserve existing non-domain customer flows. Routes that access tenant-owned
    // customer data must pass their Request and bind it through this check.
    if (request && !(allowTeam && organizationRole)) await requireCustomerRequestContext(request, result);
  }
  return result;
}

/** A global identity or another tenant's valid session is never customer authority here. */
export async function requireCustomerRequestContext(request: Request, session: SessionWithUser): Promise<CustomerRequestContext> {
  if (session.user.isTeamMember || !session.user.phoneSessionId || !session.user.organizationId) {
    throw new ApiError(403, "Domain-bound customer session required");
  }
  const capabilities = await resolveCustomerCapabilities({
    userId: session.user.id,
    organizationId: session.user.organizationId,
  });
  if (!capabilities.isCustomer) throw new ApiError(403, "Customer profile required");
  const [{ resolveCustomerAuthContext }, { validateCustomerPhoneSession }] = await Promise.all([
    import("@/lib/customer-auth/context.server"), import("@/lib/customer-auth/core.server"),
  ]);
  const context = await resolveCustomerAuthContext(request);
  if (!context || context.origin !== session.user.customerOrigin || context.organizationId !== session.user.organizationId ||
    !await validateCustomerPhoneSession({ sessionId: session.user.phoneSessionId, userId: session.user.id, organizationId: context.organizationId })) {
    throw new ApiError(403, "Customer tenant context mismatch");
  }
  if (!["GET", "HEAD", "OPTIONS"].includes(request.method.toUpperCase()) && request.headers.get("origin") !== context.origin) {
    throw new ApiError(403, "Cross-origin customer request rejected");
  }
  const bound = { organizationId: context.organizationId, slug: context.slug, origin: context.origin };
  session.customerContext = bound;
  return bound;
}

export function requireRole(session: SessionWithUser, roles: UserRole[]) {
  const role = session?.user?.role as UserRole | undefined;

  if (!role || !roles.includes(role)) {
    throw new ApiError(403, "Forbidden");
  }
}

export function isPrivilegedOrgRole(role?: string | null) {
  return role === "SUPER_ADMIN" || role === "ADMIN" || role === "MANAGER";
}

export function getMembershipRole(membership: { role?: UserRole | null; user?: { role?: UserRole | null } } | null | undefined): UserRole | undefined {
  return (membership?.role || undefined) as UserRole | undefined;
}

export async function getActiveMembership(
  userId: string,
  organizationId?: string | null,
) {
  return prisma.organizationMember.findFirst({
    where: {
      userId,
      isActive: true,
      ...(organizationId ? { organizationId } : {}),
    },
    orderBy: [{ joinedAt: "asc" }, { id: "asc" }],
    include: {
      organization: {
        select: {
          id: true,
          slug: true,
          type: true,
          name: true,
          isActive: true,
          deletedAt: true,
        },
      },
      user: {
        select: {
          id: true,
          role: true,
          isActive: true,
          deletedAt: true,
        },
      },
    },
  });
}

async function assertPersistedPlatformAdmin(session: SessionWithUser) {
  const user = await prisma.user.findFirst({ where: { id: session.user.id, role: "SUPER_ADMIN", isActive: true, deletedAt: null }, select: { id: true } });
  if (!user) throw new ApiError(403, "Active platform administrator required");
}

export async function requireOrgAccess(
  session: SessionWithUser,
  organizationId: string,
  allowedRoles: UserRole[] = ["ADMIN", "MANAGER"],
) {
  const userId = session?.user?.id;

  if (!userId) {
    throw new ApiError(401, "Unauthorized");
  }

  if (session.user.role === "SUPER_ADMIN") {
    await assertPersistedPlatformAdmin(session);
    return null;
  }

  if (session.user.organizationId && session.user.organizationId !== organizationId) {
    throw new ApiError(403, "Tenant context mismatch");
  }

  const membership = await getActiveMembership(userId, organizationId);
  const membershipRole = getMembershipRole(membership);
  if (
    !membership ||
    !membership.organization?.isActive ||
    membership.organization.deletedAt ||
    !membership.user?.isActive ||
    membership.user.deletedAt ||
    !membershipRole
  ) {
    throw new ApiError(403, "Forbidden");
  }

  if (!allowedRoles.includes(membershipRole)) {
    throw new ApiError(403, "Forbidden");
  }

  return membership;
}

export async function requireCurrentOrgAdminOrManager(
  session: SessionWithUser,
) {
  const userId = session?.user?.id;

  if (!userId) {
    throw new ApiError(401, "Unauthorized");
  }

  if (session.user.role === "SUPER_ADMIN") {
    await assertPersistedPlatformAdmin(session);
    return null;
  }

  if (!session.user.organizationId) throw new ApiError(403, "Explicit tenant context required");
  const membership = await getActiveMembership(userId, session.user.organizationId);
  const membershipRole = getMembershipRole(membership);
  if (
    !membership ||
    !membership.organization?.isActive ||
    membership.organization.deletedAt ||
    !membership.user?.isActive ||
    membership.user.deletedAt ||
    !membershipRole
  ) {
    throw new ApiError(403, "Forbidden");
  }

  if (membershipRole !== "ADMIN" && membershipRole !== "MANAGER") {
    throw new ApiError(403, "Forbidden");
  }

  return membership;
}

export async function resolveManageableOrganizationId(
  session: SessionWithUser,
  requestedId: string,
) {
  const role = session?.user?.role as UserRole | undefined;

  if (role === "SUPER_ADMIN") {
    await assertPersistedPlatformAdmin(session);
    return requestedId;
  }

  const membership = await requireCurrentOrgAdminOrManager(session);
  if (!membership) {
    throw new ApiError(403, "Forbidden");
  }

  if (requestedId !== membership.organizationId) throw new ApiError(403, "Tenant context mismatch");
  return membership.organizationId;
}

export function safeUploadFilename(
  originalName: string,
  fallbackExtension = "bin",
) {
  const name = originalName || `upload.${fallbackExtension}`;
  const extension = name.includes(".")
    ? name.split(".").pop() || fallbackExtension
    : fallbackExtension;
  const safeExtension =
    extension
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "")
      .slice(0, 12) || fallbackExtension;
  return `${Date.now()}-${crypto.randomUUID()}.${safeExtension}`;
}

export function statusForApiError(error: unknown) {
  if (error instanceof ApiError) return error.status;
  const infrastructureStatus = statusForInfrastructureError(error);
  if (infrastructureStatus !== null) return infrastructureStatus;
  if (error instanceof Error) {
    const message = error.message.toLowerCase();
    if (message.includes("not found")) return 404;
    if (message.includes("unauthorized")) return 401;
    if (message.includes("forbidden")) return 403;
    if (message.includes("already exists") || message.includes("already a member")) return 409;
    if (message.includes("version conflict") || message.includes("stale update")) return 409;
    if (message.includes("not available") || message.includes("no longer available")) return 409;
    if (
      message.includes("insufficient") ||
      message.includes("cannot") ||
      message.includes("invalid") ||
      message.includes("validation") ||
      message.includes("required")
    )
      return 400;
  }
  return 500;
}

export async function requireOrgManageAccessById(
  session: SessionWithUser,
  organizationId: string,
  allowedRoles: UserRole[] = ["ADMIN", "MANAGER"],
) {
  await requireOrgAccess(session, organizationId, allowedRoles);
}

export async function requireOrgManageAccessBySlug(
  session: SessionWithUser,
  organizationSlug: string,
  allowedRoles: UserRole[] = ["ADMIN", "MANAGER"],
) {
  const organization = await prisma.organization.findUnique({
    where: { slug: organizationSlug },
    select: { id: true, isActive: true },
  });

  if (!organization || !organization.isActive) {
    throw new ApiError(404, "Organization not found");
  }

  await requireOrgAccess(session, organization.id, allowedRoles);
  return organization;
}

export async function requireCurrentOrganizationId(
  session: SessionWithUser,
  requestedOrganizationId?: string | null,
) {
  const role = session?.user?.role as UserRole | undefined;
  const userId = session?.user?.id;

  if (!role || !userId) throw new ApiError(401, "Unauthorized");

  if (role === "SUPER_ADMIN") {
    if (!requestedOrganizationId)
      throw new ApiError(400, "Organization ID is required");
    return requestedOrganizationId;
  }

  const membership = await requireCurrentOrgAdminOrManager(session);
  if (!membership) throw new ApiError(403, "Forbidden");

  if (
    requestedOrganizationId &&
    requestedOrganizationId !== membership.organizationId
  ) {
    throw new ApiError(403, "Forbidden");
  }

  return membership.organizationId;
}


export async function resolveOptionalUploadOrganizationId(
  session: SessionWithUser,
  requestedOrganizationId?: string | null,
  requestedOrganizationSlug?: string | null,
) {
  if (session.user.role === "SUPER_ADMIN") {
    if (requestedOrganizationId) {
      const organization = await prisma.organization.findFirst({
        where: { id: requestedOrganizationId, deletedAt: null },
        select: { id: true },
      });
      if (!organization) throw new ApiError(404, "Organization not found");
      return organization.id;
    }

    if (requestedOrganizationSlug) {
      const organization = await prisma.organization.findFirst({
        where: { slug: requestedOrganizationSlug, deletedAt: null },
        select: { id: true },
      });
      if (!organization) throw new ApiError(404, "Organization not found");
      return organization.id;
    }

    return null;
  }

  if (requestedOrganizationSlug) {
    const organization = await prisma.organization.findFirst({
      where: { slug: requestedOrganizationSlug, deletedAt: null, isActive: true },
      select: { id: true },
    });
    if (!organization) throw new ApiError(404, "Organization not found");
    await requireOrgAccess(session, organization.id, ["ADMIN", "MANAGER", "STAFF"]);
    return organization.id;
  }

  const organizationId = await requireCurrentOrganizationId(
    session,
    requestedOrganizationId || session.user.organizationId || undefined,
  );
  await requireOrgAccess(session, organizationId, ["ADMIN", "MANAGER", "STAFF"]);
  return organizationId;
}

export async function requireImageManageAccess(
  session: SessionWithUser,
  imageId: string,
) {
  const image = await prisma.image.findUnique({
    where: { id: imageId },
    select: {
      id: true,
      filename: true,
      url: true,
      uploadedByUserId: true,
      organizationId: true,
    },
  });

  if (!image) throw new ApiError(404, "Image not found");

  if (session.user.role === "SUPER_ADMIN") {
    return image;
  }

  if (image.organizationId) {
    await requireOrgAccess(session, image.organizationId, ["ADMIN", "MANAGER"]);
    return image;
  }

  if (image.uploadedByUserId && image.uploadedByUserId === session.user.id) {
    requireRole(session, ["ADMIN", "MANAGER", "STAFF"]);
    return image;
  }

  throw new ApiError(403, "Forbidden");
}

export async function requireProductAccess(
  session: SessionWithUser,
  productId: string,
  allowedRoles: UserRole[] = ["ADMIN", "MANAGER"],
) {
  const product = await prisma.product.findFirst({
    where: { id: productId, deletedAt: null },
    select: { id: true, organizationId: true },
  });

  if (!product) throw new ApiError(404, "Product not found");
  await requireOrgAccess(session, product.organizationId, allowedRoles);
  return product;
}

export async function requireProductCategoryAccess(
  session: SessionWithUser,
  categoryId: string,
  allowedRoles: UserRole[] = ["ADMIN", "MANAGER"],
) {
  const category = await prisma.productCategory.findFirst({
    where: { id: categoryId, deletedAt: null },
    select: { id: true, organizationId: true },
  });

  if (!category) throw new ApiError(404, "Product category not found");
  await requireOrgAccess(session, category.organizationId, allowedRoles);
  return category;
}

export async function requireServiceAccess(
  session: SessionWithUser,
  serviceId: string,
  allowedRoles: UserRole[] = ["ADMIN", "MANAGER", "STAFF"],
) {
  const service = await prisma.service.findFirst({
    where: { id: serviceId, deletedAt: null },
    select: { id: true, organizationId: true, serviceProviderId: true },
  });

  if (!service) throw new ApiError(404, "Service not found");
  if (
    session?.user?.role === "STAFF" &&
    service.serviceProviderId !== session.user.id
  ) {
    throw new ApiError(403, "Forbidden");
  }
  await requireOrgAccess(session, service.organizationId, allowedRoles);
  return service;
}

export async function requireServiceCategoryAccess(
  session: SessionWithUser,
  categoryId: string,
  allowedRoles: UserRole[] = ["ADMIN", "MANAGER", "STAFF"],
) {
  const category = await prisma.serviceCategory.findFirst({
    where: { id: categoryId, deletedAt: null },
    select: { id: true, organizationId: true },
  });

  if (!category) throw new ApiError(404, "Service category not found");
  await requireOrgAccess(session, category.organizationId, allowedRoles);
  return category;
}

export async function requireOrderAccess(
  session: SessionWithUser,
  orderId: string,
  allowedRoles: UserRole[] = ["ADMIN", "MANAGER", "STAFF", "DRIVER"],
) {
  const order = await prisma.order.findFirst({
    where: { id: orderId, deletedAt: null },
    select: {
      id: true,
      organizationSlug: true,
      customerId: true,
      driverId: true,
    },
  });

  if (!order) throw new ApiError(404, "Order not found");

  const role = session.user.organizationRole ?? session.user.role;
  if (role === "CUSTOMER") {
    if (!allowedRoles.includes("CUSTOMER") || order.customerId !== session.user.id ||
      (session.customerContext !== undefined && order.organizationSlug !== session.customerContext.slug))
      throw new ApiError(403, "Forbidden");
    return order;
  }

  if (
    role === "DRIVER" &&
    order.driverId &&
    order.driverId !== session.user.id
  ) {
    throw new ApiError(403, "Forbidden");
  }

  await requireOrgManageAccessBySlug(
    session,
    order.organizationSlug,
    allowedRoles,
  );
  return order;
}

export async function requireAppointmentAccess(
  session: SessionWithUser,
  appointmentId: string,
  allowedRoles: UserRole[] = ["ADMIN", "MANAGER", "STAFF"],
) {
  const appointment = await prisma.appointment.findFirst({
    where: { id: appointmentId, deletedAt: null },
    select: {
      id: true,
      customerId: true,
      service: { select: { organizationId: true, serviceProviderId: true } },
    },
  });

  if (!appointment) throw new ApiError(404, "Appointment not found");

  if (session.user.role === "CUSTOMER" && !session.user.organizationRole) {
    if (!allowedRoles.includes("CUSTOMER") || appointment.customerId !== session.user.id ||
      (session.customerContext !== undefined && appointment.service.organizationId !== session.customerContext.organizationId))
      throw new ApiError(403, "Forbidden");
    return appointment;
  }

  const membership = await requireOrgAccess(session, appointment.service.organizationId, allowedRoles);
  if (membership?.role === "STAFF" && appointment.service.serviceProviderId !== session.user.id) {
    throw new ApiError(403, "Forbidden");
  }

  return appointment;
}
