import "server-only";

import { Prisma, type PrismaClient } from "@prisma/client";
import { ApiError } from "@/lib/api-guards";

type PropertyPaymentScope = { organizationId: string; propertyId: string };

function missingInstructionsTable(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2010" && error.meta?.code === "42P01";
}

export async function readHotelTransferInstructions(db: PrismaClient, scope: PropertyPaymentScope): Promise<string | null> {
  try {
    const [row] = await db.$queryRaw<Array<{ instructions: string }>>(Prisma.sql`
      SELECT "instructions" FROM "HotelOfflineTransferInstructions"
      WHERE "organizationId" = ${scope.organizationId} AND "propertyId" = ${scope.propertyId}
    `);
    return row?.instructions ?? null;
  } catch (error) {
    if (missingInstructionsTable(error)) return null;
    throw error;
  }
}

export async function saveHotelTransferInstructions(
  db: PrismaClient,
  scope: PropertyPaymentScope & { organizationSlug: string; userId: string },
  instructions: string | null,
): Promise<void> {
  try {
    await db.$transaction(async (tx) => {
      if (instructions === null) {
        await tx.$executeRaw(Prisma.sql`
          DELETE FROM "HotelOfflineTransferInstructions"
          WHERE "organizationId" = ${scope.organizationId} AND "propertyId" = ${scope.propertyId}
        `);
      } else {
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO "HotelOfflineTransferInstructions" ("organizationId", "propertyId", "instructions")
          VALUES (${scope.organizationId}, ${scope.propertyId}, ${instructions})
          ON CONFLICT ("organizationId", "propertyId") DO UPDATE
          SET "instructions" = EXCLUDED."instructions", "updatedAt" = CURRENT_TIMESTAMP
        `);
      }
      await tx.auditLog.create({
        data: {
          action: "UPDATE",
          entityType: "HotelOfflineTransferInstructions",
          entityId: scope.propertyId,
          userId: scope.userId,
          organizationId: scope.organizationId,
          organizationSlug: scope.organizationSlug,
          description: "Updated Hotel transfer instructions",
          newValue: { configured: instructions !== null },
        },
      });
    });
  } catch (error) {
    if (missingInstructionsTable(error)) throw new ApiError(503, "Hotel transfer instructions storage is not available");
    throw error;
  }
}
