import type { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { ApiError } from "@/lib/api-guards";
import { prisma } from "@/lib/db";
import { managementPrincipal } from "./api-adapter";
import { managementAction, managementRequest } from "./route-support";

const requiredColumns = [
  ["HotelDraftAccommodation", "sourceFieldReview"],
  ["HotelDraftAccommodation", "roomTypeId"],
  ["HotelRoomType", "category"],
  ["HotelRoomType", "categoryId"],
  ["HotelRoomType", "version"],
  ["HotelRoom", "version"],
  ["HotelRoom", "sizeSqmOverride"],
  ["HotelAccommodationCategory", "id"],
  ["HotelAccommodationCategory", "organizationId"],
  ["HotelAccommodationCategory", "propertyId"],
  ["HotelAccommodationCategory", "key"],
  ["HotelAccommodationCategory", "kind"],
  ["HotelAccommodationCategory", "labels"],
  ["HotelAccommodationCategory", "sortOrder"],
  ["HotelAccommodationCategory", "isActive"],
  ["HotelAccommodationCategory", "archivedAt"],
  ["HotelAccommodationCategory", "version"],
] as const;

type SchemaQuery = { $queryRaw<T>(query: TemplateStringsArray | Prisma.Sql): Promise<T> };
type ManagementPrincipal = ReturnType<typeof managementPrincipal>;

export async function requireAccommodationManagementSchema(db: SchemaQuery = prisma) {
  const rows = await db.$queryRaw<Array<{ available: boolean }>>(Prisma.sql`
    SELECT NOT EXISTS (
      SELECT 1
      FROM (VALUES
        ${Prisma.join(requiredColumns.map(([tableName, columnName]) => Prisma.sql`(${tableName}, ${columnName})`))}
      ) AS required("tableName", "columnName")
      WHERE NOT EXISTS (
        SELECT 1
        FROM information_schema.columns AS column_record
        WHERE column_record.table_schema = current_schema()
          AND column_record.table_name = required."tableName"
          AND column_record.column_name = required."columnName"
      )
    ) AS available
  `);
  if (rows[0]?.available !== true) {
    throw new ApiError(503, "Accommodation management is unavailable until the required Hotel migrations are applied", undefined, "HOTEL_ACCOMMODATION_MANAGEMENT_MIGRATION_REQUIRED");
  }
}

export async function accommodationManagementRequest<T>(request: NextRequest, organizationId: string, schema: { parse(value: unknown): T }, action: (principal: ManagementPrincipal, body: T) => Promise<unknown>, status = 200, { categoryErrors = false } = {}) {
  return managementRequest(request, organizationId, schema, async (principal, body) => {
    await requireAccommodationManagementSchema();
    return action(principal, body);
  }, status, { accommodation: categoryErrors });
}

export async function accommodationManagementAction(request: NextRequest, organizationId: string, action: (principal: ManagementPrincipal) => Promise<unknown>, status = 200, { categoryErrors = false } = {}) {
  return managementAction(request, organizationId, async (principal) => {
    await requireAccommodationManagementSchema();
    return action(principal);
  }, status, { accommodation: categoryErrors });
}
