import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { ApiError, jsonError } from "@/lib/api-guards";
import { ZodError } from "zod";
import {
  HotelManagementAuthorizationError,
  HotelManagementConflictError,
  HotelManagementValidationError,
} from "@/lib/hotel/management/hotel-management.service";

export function managementPrincipal(session: { user: { id: string; role: string; organizationId?: string | null } }) {
  return {
    userId: session.user.id,
    role: session.user.role as "SUPER_ADMIN" | "ADMIN" | "MANAGER" | "STAFF" | "CUSTOMER" | "GUEST",
    organizationId: session.user.organizationId,
  } as const;
}

export function managementError(error: unknown) {
  if (error instanceof ZodError) {
    return NextResponse.json({ error: "Invalid hotel management input", code: "HOTEL_MANAGEMENT_VALIDATION_FAILED" }, { status: 422, headers: { "cache-control": "private, no-store, max-age=0", vary: "cookie" } });
  }
  if (error instanceof HotelManagementValidationError) {
    return NextResponse.json({ error: "Invalid hotel management input", code: "HOTEL_MANAGEMENT_VALIDATION_FAILED" }, { status: 422, headers: { "cache-control": "private, no-store, max-age=0", vary: "cookie" } });
  }
  if (error instanceof HotelManagementAuthorizationError) {
    return NextResponse.json({ error: "Forbidden", code: "HOTEL_MANAGEMENT_FORBIDDEN" }, { status: 403, headers: { "cache-control": "private, no-store, max-age=0", vary: "cookie" } });
  }
  if (error instanceof HotelManagementConflictError) {
    return NextResponse.json({ error: error.message === "ROOM_MAINTENANCE_CONFLICT" ? "ROOM_MAINTENANCE_CONFLICT" : "Request conflict", code: "HOTEL_MANAGEMENT_CONFLICT" }, { status: 409, headers: { "cache-control": "private, no-store, max-age=0", vary: "cookie" } });
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") return NextResponse.json({ error: "Resource conflict", code: "HOTEL_RESOURCE_CONFLICT" }, { status: 409, headers: { "cache-control": "private, no-store, max-age=0", vary: "cookie" } });
    if (error.code === "P2025") return NextResponse.json({ error: "Resource not found", code: "HOTEL_RESOURCE_NOT_FOUND" }, { status: 404, headers: { "cache-control": "private, no-store, max-age=0", vary: "cookie" } });
  }
  const response = jsonError(error);
  response.headers.set("cache-control", "private, no-store, max-age=0");
  response.headers.set("vary", "cookie");
  return response;
}

export function parseJsonObject(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ApiError(400, "Request body must be an object");
  }
  return value;
}
