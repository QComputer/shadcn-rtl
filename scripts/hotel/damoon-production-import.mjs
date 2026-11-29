#!/usr/bin/env node
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { PrismaClient } from "@prisma/client";
import { validateSources } from "./damoon-real-data-import.mjs";

const sourceDir = process.env.DAMOON_SOURCE_DIR || "C:/Users/disso/damoon-real-data";
const scope = {
  organizationId: process.env.DAMOON_PRODUCTION_ORGANIZATION_ID,
  propertyId: process.env.DAMOON_PRODUCTION_PROPERTY_ID,
};
const flags = new Set(process.argv.slice(2));
const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

export function requireProductionAcknowledgement(args) {
  assert.ok(args.has("--production"), "Refusing import without explicit --production acknowledgement");
  assert.ok(args.has("--import-reviewed-source"), "Refusing import without explicit --import-reviewed-source acknowledgement");
  assert.ok(args.has("--apply") || args.has("--dry-run"), "Choose --apply or --dry-run");
  assert.notEqual(args.has("--apply"), args.has("--dry-run"), "Choose exactly one of --apply or --dry-run");
}

export async function acquireImportLock(tx, organizationId, propertyId) {
  const lockKey = `damoon-real-import:${organizationId}:${propertyId}`;
  // Prisma cannot deserialize PostgreSQL's `void` result from the lock function.
  // Return a supported scalar while still acquiring the transaction-scoped lock.
  return tx.$queryRaw`SELECT 'locked'::text AS "result" FROM (SELECT pg_advisory_xact_lock(hashtext(${lockKey})::bigint)) AS advisory_lock`;
}

async function run() {
  requireProductionAcknowledgement(flags);
  assert.ok(scope.organizationId && scope.propertyId, "Explicit Production organization and property IDs are required");
  const source = validateSources(sourceDir);
  const prisma = new PrismaClient();
  try {
    const [identity] = await prisma.$queryRaw`SELECT current_database() AS "database", current_user AS "user", current_setting('server_version_num')::int AS "version"`;
    assert.ok(identity.database && identity.user && identity.version >= 170000 && identity.version < 180000, "Expected PostgreSQL 17 Production database identity");
    const property = await prisma.hotelProperty.findFirst({
      where: { id: scope.propertyId, organizationId: scope.organizationId, slug: "damoon-hotel", deletedAt: null },
      select: { id: true, organizationId: true, organization: { select: { slug: true } } },
    });
    assert.equal(property?.organizationId, scope.organizationId, "Explicit property is outside the selected organization");
    assert.equal(property?.organization.slug, "damoon-hotel", "Explicit organization is not the real Damoon organization");

    const units = source.units.units;
    const tariffs = source.tariffs.tariffs;
    const snapshotDigest = digest({ units, tariffs });
    if (flags.has("--dry-run")) {
      const [unitCount, tariffCount] = await Promise.all([
        prisma.hotelDamoonPhysicalUnitImport.count({ where: { ...scope } }),
        prisma.hotelDamoonTariffImport.count({ where: { ...scope } }),
      ]);
      console.log(JSON.stringify({ mode: "PRODUCTION_DRY_RUN", database: identity.database, organizationSlug: property.organization.slug, propertyId: property.id,
        sourceUnits: units.length, sourceTariffs: tariffs.length, existingImportedUnits: unitCount, existingImportedTariffs: tariffCount,
        sourceDigest: snapshotDigest, transactionEligible: false, publicContentChanged: false }, null, 2));
      return;
    }

    const result = await prisma.$transaction(async (tx) => {
      await acquireImportLock(tx, scope.organizationId, scope.propertyId);
      await tx.$queryRaw`SELECT "id" FROM "HotelProperty" WHERE "id"=${scope.propertyId} AND "organizationId"=${scope.organizationId} FOR UPDATE`;
      const existingUnits = await tx.hotelDamoonPhysicalUnitImport.findMany({ where: { ...scope, sourceCode: { in: units.map((unit) => unit.unit_code) } }, select: { sourceCode: true } });
      const existingTariffs = await tx.hotelDamoonTariffImport.findMany({ where: { ...scope, sourceCategory: { in: tariffs.map((tariff) => tariff.category) } }, select: { sourceCategory: true } });
      const existingUnitCodes = new Set(existingUnits.map((row) => row.sourceCode));
      const existingTariffCodes = new Set(existingTariffs.map((row) => row.sourceCategory));

      for (const unit of units) {
        const sourceDigest = digest(unit);
        await tx.hotelDamoonPhysicalUnitImport.upsert({
          where: { propertyId_sourceCode: { propertyId: scope.propertyId, sourceCode: unit.unit_code } },
          create: { id: `damoon-unit-${scope.propertyId}-${unit.unit_code}`, ...scope, sourceCode: unit.unit_code, sourceDigest, category: unit.category, sourceSnapshot: unit, verificationState: "SOURCE_IDENTIFIERS_VERIFIED" },
          update: { sourceDigest, category: unit.category, sourceSnapshot: unit },
        });
      }
      for (const tariff of tariffs) {
        const sourceDigest = digest(tariff);
        await tx.hotelDamoonTariffImport.upsert({
          where: { propertyId_sourceCategory: { propertyId: scope.propertyId, sourceCategory: tariff.category } },
          create: { id: `damoon-tariff-${scope.propertyId}-${tariff.category}`, ...scope, sourceCategory: tariff.category, amountIrr: BigInt(tariff.amount_irr), sourceDigest, sourceSnapshot: tariff, verificationState: "SOURCE_TRANSCRIBED", pricingUnitState: "UNCONFIRMED", transactionEligible: false },
          update: { amountIrr: BigInt(tariff.amount_irr), sourceDigest, sourceSnapshot: tariff },
        });
      }
      return { createdUnits: units.length - existingUnitCodes.size, updatedUnits: existingUnitCodes.size,
        createdTariffs: tariffs.length - existingTariffCodes.size, updatedTariffs: existingTariffCodes.size };
    }, { isolationLevel: "Serializable", maxWait: 10000, timeout: 60000 });

    console.log(JSON.stringify({ mode: "PRODUCTION_IMPORT_APPLIED", database: identity.database, organizationSlug: property.organization.slug,
      propertyId: property.id, ...result, totalUnits: units.length, totalTariffs: tariffs.length, sourceDigest: snapshotDigest,
      allBookable: false, tariffTransactionEligible: false, publicationChanged: false }, null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  run().catch((error) => { console.error(`Damoon production import refused: ${error.message}`); process.exitCode = 1; });
}
