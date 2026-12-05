import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { ApiError, jsonError } from "@/lib/api-guards";
import type { SessionWithUser } from "@/lib/api-guards";
import { ZodError } from "zod";
import {
  HotelManagementAuthorizationError,
  HotelManagementConflictError,
  HotelManagementValidationError,
} from "@/lib/hotel/management/hotel-management.service";

export function managementPrincipal(session: SessionWithUser) {
  const { user, customerContext } = session;
  return {
    userId: user.id,
    globalRole: user.role,
    role: (user.organizationRole ?? user.role) as "SUPER_ADMIN" | "ADMIN" | "MANAGER" | "STAFF" | "CUSTOMER" | "GUEST",
    organizationId: user.organizationId,
    customerContextVerified: Boolean(customerContext && customerContext.organizationId === user.organizationId),
  } as const;
}

const privateHeaders = { "cache-control": "private, no-store, max-age=0", vary: "cookie" };

export function managementError(error: unknown, accommodation = false) {
  function response(message: string, status: number, code: string) {
    return NextResponse.json(accommodation ? { error: message, code } : { error: message }, {
      status,
      ...(accommodation ? { headers: privateHeaders } : {}),
    });
  }

  if (accommodation && error instanceof ZodError) {
    return response("Invalid hotel management input", 422, "HOTEL_MANAGEMENT_VALIDATION_FAILED");
  }
  if (error instanceof HotelManagementValidationError) {
    return response("Invalid hotel management input", 422, error.code);
  }
  if (error instanceof HotelManagementAuthorizationError) {
    return response("Forbidden", 403, "HOTEL_MANAGEMENT_FORBIDDEN");
  }
  if (error instanceof HotelManagementConflictError) {
    const message = error.message === "ROOM_MAINTENANCE_CONFLICT" ? "ROOM_MAINTENANCE_CONFLICT" : "Request conflict";
    return response(message, 409, "HOTEL_MANAGEMENT_CONFLICT");
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") return response("Resource conflict", 409, "HOTEL_RESOURCE_CONFLICT");
    if (error.code === "P2025") return response("Resource not found", 404, "HOTEL_RESOURCE_NOT_FOUND");
  }
  const fallback = jsonError(error);
  if (accommodation) {
    for (const [name, value] of Object.entries(privateHeaders)) fallback.headers.set(name, value);
  }
  return fallback;
}

export function parseJsonObject(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ApiError(400, "Request body must be an object");
  }
  return value;
}
