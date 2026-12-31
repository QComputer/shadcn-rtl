import "server-only";

import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db-runtime";
import { resolveHotelTenantForHost } from "./hotel-publication.service";

type PropertyScope = { organizationId: string; propertyId: string };
type Db = PrismaClient | Prisma.TransactionClient;

// Configuration is server-only and must contain exact, resolved database IDs.
// A malformed entry closes the entire rollout.
export function isScopedMultiRoomRolloutEnabled(scope: PropertyScope, configured = process.env.HOTEL_SCOPED_MULTI_ROOM_ROLLOUT): boolean {
  if (!configured || !scope.organizationId || !scope.propertyId) return false;
  try {
    const entries: unknown = JSON.parse(configured);
    if (!Array.isArray(entries) || entries.length === 0 || entries.length > 32) return false;
    const validId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{1,200}$/.test(value);
    if (!entries.every((entry: unknown) => entry !== null && typeof entry === "object" &&
      Object.keys(entry).length === 2 && validId((entry as PropertyScope).organizationId) && validId((entry as PropertyScope).propertyId))) return false;
    return entries.some((entry: PropertyScope) => entry.organizationId === scope.organizationId && entry.propertyId === scope.propertyId);
  } catch {
    return false;
  }
}

// Resolve the host and active property on the server before consulting the list.
// Callers must still check current resource approvals and inventory.
export async function resolveScopedMultiRoomProperty(host: string | null, slug: string, db: Db = prisma): Promise<PropertyScope | null> {
  if (!process.env.HOTEL_SCOPED_MULTI_ROOM_ROLLOUT) return null;
  const tenant = await resolveHotelTenantForHost(host, db);
  if (!tenant) return null;
  const property = await db.hotelProperty.findFirst({
    where: { organizationId: tenant.organizationId, slug, isActive: true, deletedAt: null, operationalMode: "RESERVATION" },
    select: { id: true },
  });
  if (!property) return null;
  const scope = { organizationId: tenant.organizationId, propertyId: property.id };
  return isScopedMultiRoomRolloutEnabled(scope) ? scope : null;
}
