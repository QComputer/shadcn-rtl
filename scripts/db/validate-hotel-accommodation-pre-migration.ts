import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { DraftAccommodationService } from "../../lib/hotel/management/draft-accommodation.service";
import { HotelManagementService } from "../../lib/hotel/management/hotel-management.service";
import { requireAccommodationManagementSchema } from "../../lib/hotel/management/accommodation-management-route-support";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ORGANIZATION_ID = "org_accommodation_compat";
const PROPERTY_ID = "property_accommodation_compat";
const ROOM_TYPE_ID = "type_accommodation_compat";
const DRAFT_ID = "draft_accommodation_compat";
const ADMIN_ID = "user_accommodation_compat";
const PR255_MIGRATION = "20261201120000_hotel_draft_source_field_review";
const PR268_MIGRATION = "20261201150000_hotel_accommodation_management_contract";
const CATEGORY_MIGRATION = "20261202100000_hotel_accommodation_categories";

function connectionUrls() {
  const database = process.env.DATABASE_URL;
  const direct = process.env.DIRECT_URL;
  assert.ok(database && direct, "DATABASE_URL and DIRECT_URL must target the disposable CI database");
  const parsedDatabase = new URL(database);
  const parsedDirect = new URL(direct);
  for (const [label, url] of [["DATABASE_URL", parsedDatabase], ["DIRECT_URL", parsedDirect]] as const) {
    assert.ok(["127.0.0.1", "localhost", "::1"].includes(url.hostname), `${label} must use loopback`);
    assert.equal(url.port, "55439", `${label} must use the isolated migration-gap PostgreSQL service`);
    assert.equal(url.pathname, "/damoon_migration_gap_rehearsal", `${label} must use the disposable migration-gap database`);
    assert.equal(decodeURIComponent(url.username), "hotel_gap_test", `${label} must use the disposable CI principal`);
    assert.equal(url.hash, "");
  }
  assert.equal(parsedDatabase.hostname, parsedDirect.hostname);
  assert.equal(parsedDatabase.port, parsedDirect.port);
  assert.equal(parsedDatabase.pathname, parsedDirect.pathname);
  assert.equal(parsedDatabase.username, parsedDirect.username);
  assert.equal(parsedDatabase.password, parsedDirect.password);
  return { database: parsedDatabase, direct: parsedDirect };
}

function runPrismaMigrateDeploy(schemaPath: string, databaseUrl: URL, directUrl: URL) {
  const prismaCli = path.join(REPO_ROOT, "node_modules", "prisma", "build", "index.js");
  const result = spawnSync(process.execPath, [prismaCli, "migrate", "deploy", `--schema=${schemaPath}`], {
    cwd: path.dirname(schemaPath),
    env: { ...process.env, DATABASE_URL: databaseUrl.toString(), DIRECT_URL: directUrl.toString(), NODE_ENV: "test" },
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, "Hotel accommodation migration compatibility deployment failed on disposable schema");
}

async function seedExistingAccommodation(db: PrismaClient) {
  await db.user.create({ data: { id: ADMIN_ID, name: "Accommodation compatibility test manager", password: "disposable-test-only", role: "ADMIN" }, select: { id: true } });
  await db.$executeRawUnsafe(
    `INSERT INTO "Organization" ("id", "type", "locale", "timezone", "name", "slug", "isActive", "isOpen", "isPlatformOwner", "createdAt", "updatedAt", "vertical")
     VALUES ($1, 'SHOP', 'fa', 'Asia/Tehran', 'Accommodation compatibility', 'accommodation-compat', true, true, false, NOW(), NOW(), 'HOTEL')`,
    ORGANIZATION_ID,
  );
  await db.$executeRawUnsafe(
    `INSERT INTO "HotelProperty" ("id", "organizationId", "organizationSlug", "slug", "name", "description", "localizedContent", "timezone", "currency", "checkInTime", "checkOutTime", "minStayNights", "maxStayNights", "isActive", "createdAt", "updatedAt")
     VALUES ($1, $2, 'accommodation-compat', 'compat-property', 'Compatibility Property', 'Retained test property', '{}'::jsonb, 'Asia/Tehran', 'TOMAN', '14:00', '11:00', 1, 30, true, NOW(), NOW())`,
    PROPERTY_ID,
    ORGANIZATION_ID,
  );
  await db.$executeRawUnsafe(
    `INSERT INTO "HotelRoomType" ("id", "organizationId", "propertyId", "slug", "name", "description", "localizedContent", "maxAdults", "maxChildren", "maxOccupancy", "beds", "sizeSqm", "totalAllotment", "isActive", "sortOrder", "createdAt", "updatedAt")
     VALUES ($1, $2, $3, 'double', 'Double room', 'Existing type description', '{}'::jsonb, 2, 0, 2, '[{"kind":"queen","count":1}]'::jsonb, 24, 1, true, 0, NOW(), NOW())`,
    ROOM_TYPE_ID,
    ORGANIZATION_ID,
    PROPERTY_ID,
  );
  await db.$executeRawUnsafe(
    `INSERT INTO "HotelDraftAccommodation" ("id", "organizationId", "propertyId", "temporaryCode", "category", "floor", "description", "estimatedMinGuests", "estimatedMaxGuests", "maxAdults", "maxChildren", "maxOccupancy", "beds", "promotedRoomId", "promotedAt", "archivedAt", "createdAt", "updatedAt")
     VALUES ($1, $2, $3, 'DRAFT-COMPAT-1', 'Double', '1', 'Existing manual draft', 1, 2, 2, 0, 2, '[{"kind":"queen","count":1}]'::jsonb, NULL, NULL, NULL, NOW(), NOW())`,
    DRAFT_ID,
    ORGANIZATION_ID,
    PROPERTY_ID,
  );
}

async function main() {
  const { database, direct } = connectionUrls();
  const admin = new PrismaClient({ datasourceUrl: database.toString() });
  const compatDatabaseUrl = new URL(database);
  const compatDirectUrl = new URL(direct);
  // Several historical migrations explicitly qualify public.*; use the clean
  // CI database's public schema rather than a custom schema search path.
  compatDatabaseUrl.searchParams.set("schema", "public");
  compatDirectUrl.searchParams.set("schema", "public");
  const temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), "hotel-accommodation-compat-"));
  const schemaPath = path.join(temporaryDirectory, "schema.prisma");
  const migrationsPath = path.join(temporaryDirectory, "migrations");
  let preMigration: PrismaClient | undefined;
  let postMigration: PrismaClient | undefined;
  let ownsPublicSchema = false;
  try {
    const existing = await admin.$queryRaw<Array<{ occupied: boolean }>>`
      SELECT to_regclass('public._prisma_migrations') IS NOT NULL
        OR to_regclass('public."Organization"') IS NOT NULL AS occupied
    `;
    assert.equal(existing[0]?.occupied, false, "compatibility rehearsal requires a fresh disposable CI database");
    ownsPublicSchema = true;

    const prismaPath = path.join(REPO_ROOT, "prisma");
    await cp(path.join(prismaPath, "schema.prisma"), schemaPath);
    await cp(path.join(prismaPath, "migrations"), migrationsPath, { recursive: true });
    for (const migrationName of [PR255_MIGRATION, PR268_MIGRATION, CATEGORY_MIGRATION]) {
      const migrationPath = path.join(migrationsPath, migrationName);
      assert.ok((await readdir(migrationsPath)).includes(migrationName), `${migrationName} must exist in the source`);
      await rm(migrationPath, { recursive: true, force: true });
    }

    console.log("Applying all existing Hotel migrations except the three accommodation migrations to the clean public schema of the disposable CI database.");
    runPrismaMigrateDeploy(schemaPath, compatDatabaseUrl, compatDirectUrl);
    preMigration = new PrismaClient({ datasourceUrl: compatDatabaseUrl.toString() });
    await seedExistingAccommodation(preMigration);

    const missingAccommodationColumns = await preMigration.$queryRaw<Array<{ table_name: string; column_name: string }>>`
      SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = 'public'
        AND ((table_name = 'HotelRoomType' AND column_name IN ('category', 'categoryId', 'version'))
          OR (table_name = 'HotelRoom' AND column_name IN ('version', 'sizeSqmOverride'))
          OR (table_name = 'HotelDraftAccommodation' AND column_name IN ('sourceFieldReview', 'roomTypeId')))
      ORDER BY table_name, column_name
    `;
    assert.deepEqual(missingAccommodationColumns, [], "the pre-migration schema must omit every new accommodation column");

    const legacyManagement = new HotelManagementService(preMigration);
    (legacyManagement as unknown as { authorizeOperations: () => Promise<void> }).authorizeOperations = async () => undefined;
    const createdRoom = await legacyManagement.createPhysicalRoom(
      { userId: ADMIN_ID, role: "ADMIN", organizationId: ORGANIZATION_ID },
      { organizationId: ORGANIZATION_ID },
      { propertyId: PROPERTY_ID, roomTypeId: ROOM_TYPE_ID, code: "COMPAT-101", floor: "1", description: "Legacy compatible direct creation" },
      { legacySchemaCompatible: true },
    );
    assert.equal(createdRoom.code, "COMPAT-101");
    assert.equal(createdRoom.roomTypeId, ROOM_TYPE_ID);
    assert.equal(createdRoom.isOutOfService, true, "direct creation stays non-sellable before review");
    assert.equal((createdRoom as { version?: number }).version, undefined, "legacy response does not select the new version column");

    const operations = new HotelManagementService(preMigration);
    (operations as unknown as { authorizeOperations: () => Promise<void> }).authorizeOperations = async () => undefined;
    const snapshot = await operations.getOperations(
      { userId: ADMIN_ID, role: "ADMIN", organizationId: ORGANIZATION_ID },
      { organizationId: ORGANIZATION_ID },
      PROPERTY_ID,
      { from: new Date("2030-01-01T00:00:00.000Z"), to: new Date("2030-01-02T00:00:00.000Z") },
    );
    assert.equal(snapshot.roomTypes.length, 1, "the date-bounded legacy operations projection remains readable");
    assert.equal(snapshot.roomTypes[0]?.rooms[0]?.code, "COMPAT-101");

    await assert.rejects(requireAccommodationManagementSchema(preMigration), (error: unknown) => {
      const candidate = error as { status?: number; code?: string };
      return candidate.status === 503 && candidate.code === "HOTEL_ACCOMMODATION_MANAGEMENT_MIGRATION_REQUIRED";
    }, "new versioned management endpoints fail closed with a typed 503 before the accommodation migrations");
    console.log("PASS: legacy direct room creation and operations reads work against the pre-migration schema; versioned management APIs return the typed migration-required 503.");

    await preMigration.$disconnect();
    preMigration = undefined;
    console.log("Applying the three accommodation migrations to the same existing-data schema.");
    runPrismaMigrateDeploy(path.join(REPO_ROOT, "prisma", "schema.prisma"), compatDatabaseUrl, compatDirectUrl);

    postMigration = new PrismaClient({ datasourceUrl: compatDatabaseUrl.toString() });
    await requireAccommodationManagementSchema(postMigration);
    const [persistedRoom, persistedType, persistedDraft, draftList, standardCategories] = await Promise.all([
      postMigration.hotelRoom.findFirst({ where: { id: createdRoom.id }, select: { id: true, version: true, sizeSqmOverride: true, isOutOfService: true } }),
      postMigration.hotelRoomType.findFirst({ where: { id: ROOM_TYPE_ID }, select: { id: true, category: true, categoryId: true, version: true } }),
      postMigration.hotelDraftAccommodation.findFirst({ where: { id: DRAFT_ID }, select: { id: true, sourceFieldReview: true, roomTypeId: true, version: true } }),
      (async () => {
        const service = new DraftAccommodationService(postMigration!);
        (service as unknown as { authorizeOperations: () => Promise<void> }).authorizeOperations = async () => undefined;
        return service.list({ userId: ADMIN_ID, role: "ADMIN", organizationId: ORGANIZATION_ID }, { organizationId: ORGANIZATION_ID, propertyId: PROPERTY_ID });
      })(),
      postMigration.hotelAccommodationCategory.findMany({ where: { organizationId: ORGANIZATION_ID, propertyId: PROPERTY_ID }, select: { key: true }, orderBy: { sortOrder: "asc" } }),
    ]);
    assert.deepEqual(persistedRoom, { id: createdRoom.id, version: 1, sizeSqmOverride: null, isOutOfService: true });
    assert.deepEqual(persistedType, { id: ROOM_TYPE_ID, category: null, categoryId: null, version: 1 });
    assert.deepEqual(persistedDraft, { id: DRAFT_ID, sourceFieldReview: null, roomTypeId: null, version: 1 });
    assert.deepEqual(standardCategories.map(({ key }) => key), ["ROOM", "SUITE", "APARTMENT", "VILLA", "COTTAGE", "DORMITORY", "OTHER"]);
    assert.equal(draftList.length, 1);
    assert.equal(draftList[0]?.version, 1, "existing drafts receive only the migration's default version metadata");
    assert.equal(draftList[0]?.temporaryCode, "DRAFT-COMPAT-1");
    console.log("PASS: the upgrade preserves existing physical units and drafts, seeds property category defaults without assigning types, and enables the unified management schema gate.");
  } finally {
    if (preMigration) await preMigration.$disconnect();
    if (postMigration) await postMigration.$disconnect();
    if (ownsPublicSchema) {
      await admin.$executeRawUnsafe('DROP SCHEMA "public" CASCADE');
      await admin.$executeRawUnsafe('CREATE SCHEMA "public"');
    }
    await admin.$disconnect();
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
