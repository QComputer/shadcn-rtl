import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { createHash, randomInt, randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { request as httpRequest } from "node:http";
import { spawn, type ChildProcess } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { after, before, it } from "node:test";
import bcrypt from "bcryptjs";
import { Prisma, PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { chromium } from "playwright";
import { PrismaHotelRepositories } from "../../lib/hotel/persistence/prisma-hotel-repositories";
import { searchPublicHotelAvailability } from "../../lib/hotel/services/public-availability.service";
import { priceHotelStay } from "../../lib/hotel/services/booking-quote";
import { propertyCalendarDate, offsetPropertyDate } from "../../lib/hotel/domain/property-calendar";
import { CustomerPhoneAuthService } from "../../lib/customer-auth/core.server";
import { customerAuthDigest, decryptCustomerAuthPayload } from "../../lib/customer-auth/crypto";

// Real local HTTP acceptance for the Hotel operations APIs and their persisted view.
// Only the guarded disposable PostgreSQL fixture is used; external providers are disabled.
const dbUrl = new URL(process.env.DATABASE_URL ?? "https://missing.invalid");
assert.ok(["postgres:", "postgresql:"].includes(dbUrl.protocol));
assert.equal(dbUrl.hostname, "127.0.0.1");
assert.equal(dbUrl.port, "55439");
assert.equal(dbUrl.pathname, "/retail_hero_test");
assert.equal(decodeURIComponent(dbUrl.username), "hero_test");
assert.equal(decodeURIComponent(dbUrl.password), "local_admin_fixture_only");
assert.equal(dbUrl.search, "", "Prisma URL must not carry query parameters");
assert.equal(process.env.DIRECT_URL, dbUrl.toString());
assert.equal(process.env.LOCAL_PRISMA_EXPECTED_PORT, "55439");
assert.equal(process.env.RETAIL_HERO_EXPECTED_DATABASE, "retail_hero_test");
assert.equal(process.env.DATABASE_RUNTIME_ADAPTER, "postgresql");

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: dbUrl.toString(), max: 6 }), log: [] });
const port = "3034";
const loopback = "127.0.0.1";
const baseUrl = `http://${loopback}:${port}`;
const productionSmoke = process.env.HOTEL_PRODUCTION_SMOKE === "1";
const membershipOnly = process.env.HOTEL_BOOKING_MEMBERSHIP_HTTP_ONLY === "1";
const posAcceptance = membershipOnly && process.env.HOTEL_POS_HTTP_ACCEPTANCE === "1";
const pmsLifecycleOptIn = process.env.HOTEL_PMS_LIFECYCLE_HTTP === "1";
const fixtureAuthSecret = `fixture-${randomUUID()}-${randomUUID()}`;
const b003FixturePath = process.env.HOTEL_B003_FIXTURE_PATH ?? "";
const b003OptIn = b003FixturePath.length > 0;
if (b003OptIn) {
  assert.ok(isAbsolute(b003FixturePath), "B003 fixture path must be absolute");
  assert.equal(productionSmoke, false, "B003 acceptance cannot run in production-smoke mode");
  const fixtureRelativePath = relative(resolve(process.cwd()), resolve(b003FixturePath));
  const fixtureIsInsideRepo = fixtureRelativePath === "" || (!isAbsolute(fixtureRelativePath) && fixtureRelativePath !== ".." && !fixtureRelativePath.startsWith(`..${sep}`));
  assert.equal(fixtureIsInsideRepo, false, "B003 fixture must remain outside the repository");
}
const suffix = randomUUID().replaceAll("-", "");
const prefix = `hotel-ops-${suffix}`;
const hostA = `hotel-ops-a-${suffix}.localhost`;
const hostB = `hotel-ops-b-${suffix}.localhost`;
const originA = `http://${hostA}:${port}`;
const password = `HotelFixture-${randomUUID()}-${randomUUID()}`;
const username = `hotel-ops-admin-${suffix}`;
const platformUsername = `hotel-ops-platform-${suffix}`;
const platformPassword = `HotelPlatformFixture-${randomUUID()}-${randomUUID()}`;
const managerUsername = `hotel-ops-manager-${suffix}`;
const managerPassword = `HotelManagerFixture-${randomUUID()}-${randomUUID()}`;
const staffUsername = `hotel-ops-staff-${suffix}`;
const staffPassword = `HotelStaffFixture-${randomUUID()}-${randomUUID()}`;
const ownedOrgIds: string[] = [];
const ownedDomainOrgIds: string[] = [];
let userId = "";
let platformUserId = "";
let managerUserId = "";
let staffUserId = "";
let lifecycleCustomerUserId = "";
const lifecyclePhoneQuotaKeys = new Set<string>();
let propertyAId = "";
let demoPropertyId = "";
let propertyBId = "";
let activationOrgId = "";
let activationPropertyId = "";
let server: ChildProcess | undefined;
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let testPassed = false;
let browserPassed = false;
let browserStopped = true;
let fixtureCleanupPassed = false;
let serverStopped = true;
let stage = "module-load";
let cleanupFailureAt: string | null = null;

const progress = setInterval(() => console.info(`Hotel operations acceptance stage: ${stage}`), 30_000);
progress.unref();

const resultPath = join(process.cwd(), ".tmp", "hotel-operations-p0", "hotel-operations-http.result.json");
process.on("exit", () => {
  clearInterval(progress);
  const exitCode = process.exitCode ?? (testPassed && fixtureCleanupPassed ? 0 : 1);
  const passed = exitCode === 0 && testPassed && fixtureCleanupPassed && serverStopped && browserStopped && browserPassed;
  try {
    mkdirSync(join(process.cwd(), ".tmp", "hotel-operations-p0"), { recursive: true });
    writeFileSync(resultPath, `${JSON.stringify({
      test: "hotel-operations-http.local.test.ts",
      status: passed ? "PASSED" : "FAILED",
      exitCode,
      stage,
      database: { host: "127.0.0.1", port: 55439, database: "retail_hero_test", role: "hero_test" },
      server: { port: Number(port), stopped: serverStopped },
      browser: { channel: "chrome", status: browserPassed ? "PASSED" : "FAILED", stopped: browserStopped },
      cleanup: fixtureCleanupPassed && serverStopped && browserStopped ? "PASSED" : "FAILED",
      cleanupFailureAt,
    }, null, 2)}\n`, "utf8");
  } catch {
    process.exitCode = 1;
  }
});

function isolatedServerEnv(): NodeJS.ProcessEnv {
  const allowed = ["PATH", "PATHEXT", "SystemRoot", "SYSTEMROOT", "windir", "ComSpec", "TEMP", "TMP", "USERPROFILE", "APPDATA", "LOCALAPPDATA"];
  const env = Object.fromEntries(allowed.flatMap((key) => process.env[key] === undefined ? [] : [[key, process.env[key]]])) as NodeJS.ProcessEnv;
  Object.assign(env, {
    DATABASE_URL: dbUrl.toString(),
    DIRECT_URL: dbUrl.toString(),
    LOCAL_PRISMA_EXPECTED_PORT: "55439",
    RETAIL_HERO_EXPECTED_DATABASE: "retail_hero_test",
    DATABASE_RUNTIME_ADAPTER: "postgresql",
    NODE_ENV: productionSmoke ? "production" : "development",
    NEXT_TELEMETRY_DISABLED: "1",
    NEXTAUTH_URL: baseUrl,
    NEXTAUTH_URL_INTERNAL: baseUrl,
    NEXTAUTH_SECRET: fixtureAuthSecret,
    CUSTOMER_SSO_SECRET: `fixture-${randomUUID()}-${randomUUID()}`,
    CUSTOMER_SSO_ENABLED: "1",
    HOTEL_INVENTORY_IDEMPOTENCY_ENABLED: "1",
    HOTEL_MANUAL_ROOM_MANAGEMENT_ENABLED: "1",
    HOTEL_RECEPTION_WAITLIST_ENABLED: "1",
    AUTH_TRUST_HOST: "true",
    NEXT_PUBLIC_APP_URL: baseUrl,
    NEXT_PUBLIC_DEPLOYED_APP_URL: baseUrl,
    BAZAR_BAZ_PLATFORM_HOSTS: "localhost,127.0.0.1",
    SMS_PROVIDER: "DRY_RUN",
    SMS_DRY_RUN: "true",
    SMS_REAL_SEND_ENABLED: "false",
    SMS_GUEST_REAL_SEND_ENABLED: "false",
    EMAIL_PROVIDER: "DRY_RUN",
    EMAIL_REAL_SEND_ENABLED: "false",
    CUSTOM_DOMAIN_PROVIDER_ENABLED: "false",
    CUSTOM_DOMAIN_REAL_MUTATION_ENABLED: "false",
    VERCEL_DOMAIN_AUTOMATION_DRY_RUN: "true",
    RUNFLARE_DOMAIN_AUTOMATION_DRY_RUN: "true",
    WEB_PUSH_ENABLED: "false",
    WEB_PUSH_REAL_SEND_ENABLED: "false",
    BLOB_READ_WRITE_TOKEN: "",
    VERCEL_API_TOKEN: "",
    VERCEL_ACCESS_TOKEN: "",
    STRIPE_SECRET_KEY: "",
    STRIPE_WEBHOOK_SECRET: "",
    NODE_OPTIONS: `--require=${join(process.cwd(), "scripts/dev/isolated-next-env.cjs").replaceAll("\\", "/")}`,
    ...(membershipOnly || pmsLifecycleOptIn ? {
      HOTEL_OPERATIONAL_RESERVATIONS_ENABLED: "1",
      HOTEL_OFFLINE_PAYMENT_OPERATIONAL_ENABLED: "1",
    } : {}),
    ...(pmsLifecycleOptIn ? {
      HOTEL_GUEST_PORTAL_ENABLED: "1",
      CUSTOMER_PHONE_AUTH_ENABLED: "1",
      CUSTOMER_PROGRESSIVE_ENROLLMENT_ENABLED: "1",
      CUSTOMER_AUTH_SMS_WORKER_ENABLED: "0",
      INOTI_ALLOW_LIVE_SMS: "false",
      INOTI_RUNTIME_MUTATIONS_APPROVED: "false",
      INOTI_PLATFORM_SMS_TOKEN: "",
      INOTI_PLATFORM_SMS_LINE_NO: "",
    } : {}),
  });
  return env;
}

type B003SourceRow = { sourceCode: string; category: string; floor: string; sourceSnapshot: Record<string, unknown> };
type B003LegacyRow = { temporaryCode: string; category: string; floor: null };
type B003Fixture = { sourceRows: B003SourceRow[]; legacyRows: B003LegacyRow[] };

function readB003Fixture(): B003Fixture {
  let parsed: unknown;
  try { parsed = JSON.parse(readFileSync(b003FixturePath, "utf8")); }
  catch { throw new Error("B003 fixture could not be read as JSON"); }
  const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
  if (!isRecord(parsed) || Object.keys(parsed).sort().join(",") !== "legacyRows,sourceRows") throw new Error("B003 fixture top-level shape is invalid");
  if (!Array.isArray(parsed.sourceRows) || parsed.sourceRows.length !== 31 || !Array.isArray(parsed.legacyRows) || parsed.legacyRows.length !== 9) throw new Error("B003 fixture must contain exactly 31 source rows and 9 legacy rows");

  const sourceRows: B003SourceRow[] = [];
  const legacyRows: B003LegacyRow[] = [];
  const codes = new Set<string>();
  const addCode = (value: unknown, rowIndex: number) => {
    if (typeof value !== "string" || value.trim() !== value || value.length < 1 || value.length > 80) throw new Error(`B003 fixture code validation failed at row ${rowIndex + 1}`);
    const key = value.toLocaleLowerCase("en-US");
    if (codes.has(key)) throw new Error(`B003 fixture contains a duplicate code at row ${rowIndex + 1}`);
    codes.add(key);
    return value;
  };
  const categoryValue = (value: unknown, rowIndex: number) => {
    if (typeof value !== "string" || value.trim() !== value || value.length < 1 || value.length > 100) throw new Error(`B003 fixture category validation failed at row ${rowIndex + 1}`);
    return value;
  };

  parsed.sourceRows.forEach((value, rowIndex) => {
    if (!isRecord(value) || Object.keys(value).sort().join(",") !== "category,floor,sourceCode,sourceSnapshot") throw new Error(`B003 source row shape is invalid at row ${rowIndex + 1}`);
    if (typeof value.floor !== "string" || value.floor.length > 80 || !isRecord(value.sourceSnapshot)) throw new Error(`B003 source row fields are invalid at row ${rowIndex + 1}`);
    sourceRows.push({ sourceCode: addCode(value.sourceCode, rowIndex), category: categoryValue(value.category, rowIndex), floor: value.floor, sourceSnapshot: value.sourceSnapshot });
  });
  parsed.legacyRows.forEach((value, rowIndex) => {
    if (!isRecord(value) || Object.keys(value).sort().join(",") !== "category,floor,temporaryCode" || value.floor !== null) throw new Error(`B003 legacy row shape is invalid at row ${rowIndex + 1}`);
    legacyRows.push({ temporaryCode: addCode(value.temporaryCode, sourceRows.length + rowIndex), category: categoryValue(value.category, rowIndex), floor: null });
  });
  return { sourceRows, legacyRows };
}

function requireFixtureValue(condition: unknown, rowIndex: number, field: string): asserts condition {
  if (!condition) throw new Error(`B003 manager UI did not preserve ${field} for source row ${rowIndex + 1}`);
}

async function assertPortFree() {
  await new Promise<void>((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(Number(port), loopback, () => probe.close((error) => error ? reject(error) : resolve()));
  });
}

async function waitForServer() {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (server?.exitCode !== null && server?.exitCode !== undefined) throw new Error("isolated Next server exited before readiness");
    try {
      const response = await request("/api/auth/csrf", hostA);
      if (response.status === 200) return;
    } catch { /* wait for Next */ }
    await delay(500);
  }
  throw new Error("isolated Next server did not become ready in 120 seconds");
}

async function request(path: string, host = hostA, origin?: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("host", `${host}:${port}`);
  if (origin) headers.set("origin", origin);
  return new Promise<Response>((resolve, reject) => {
    const outgoing = httpRequest({
      hostname: loopback, port: Number(port), path, method: init.method ?? "GET", headers: Object.fromEntries(headers),
      signal: AbortSignal.timeout(120_000),
    }, incoming => {
      const chunks: Buffer[] = [];
      incoming.on("data", chunk => chunks.push(Buffer.from(chunk)));
      incoming.on("end", () => {
        const responseHeaders = new Headers();
        for (let i = 0; i < incoming.rawHeaders.length; i += 2) responseHeaders.append(incoming.rawHeaders[i]!, incoming.rawHeaders[i + 1]!);
        resolve(new Response(Buffer.concat(chunks), { status: incoming.statusCode, headers: responseHeaders }));
      });
      incoming.on("error", reject);
    });
    outgoing.on("error", reject);
    if (init.body !== undefined && init.body !== null) outgoing.write(String(init.body));
    outgoing.end();
  });
}

function setCookies(response: Response) {
  return (response.headers.getSetCookie?.() ?? [response.headers.get("set-cookie") ?? ""])
    .flatMap((value) => value.split(/,(?=[^;]+=[^;]+)/))
    .map((value) => value.split(";", 1)[0]!)
    .filter(Boolean);
}

function cookieHeader(cookies: string[]) { return cookies.join("; "); }

function mergeCookies(existing: string[], response: Response) {
  const map = new Map(existing.map((cookie) => [cookie.split("=", 1)[0]!, cookie]));
  for (const cookie of setCookies(response)) map.set(cookie.split("=", 1)[0]!, cookie);
  return [...map.values()];
}

async function passwordLogin(loginUsername = username, loginPassword = password) {
  const csrf = await request("/api/auth/csrf");
  assert.equal(csrf.status, 200);
  const initialCookies = setCookies(csrf);
  const { csrfToken } = await csrf.json() as { csrfToken: string };
  const callback = await request("/api/auth/callback/credentials?json=true", hostA, originA, {
    method: "POST",
    redirect: "manual",
    headers: { cookie: cookieHeader(initialCookies), "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ csrfToken, callbackUrl: originA, username: loginUsername, password: loginPassword }),
  });
  const cookies = mergeCookies(initialCookies, callback);
  const sessionResponse = await request("/api/auth/session", hostA, undefined, { headers: { cookie: cookieHeader(cookies) } });
  assert.equal(sessionResponse.status, 200);
  const session = await sessionResponse.json() as { user?: { id?: string; role?: string; organizationId?: string | null } } | null;
  return { callback, cookies, session: session ?? {} };
}

async function apiJson<T>(path: string, cookie: string, method = "GET", body?: unknown, extraHeaders: Record<string, string> = {}) {
  const response = await request(path, hostA, method === "GET" ? undefined : originA, {
    method,
    headers: { cookie, ...(body === undefined ? {} : { "content-type": "application/json" }), ...extraHeaders },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  let data: T | null = null;
  if (text) {
    try { data = JSON.parse(text) as T; } catch { /* preserve status for caller */ }
  }
  return { response, data };
}

async function readPreviewMutationSnapshot(organizationId: string) {
  const orderBy = { id: "asc" as const };
  const [inventory, holds, reservations, payments, allocations, adjustments, stayQuotes, stayRequests, guestRequests, holdIdempotency, reservationNights, paymentEvents, inventoryIdempotency] = await Promise.all([
    db.hotelInventory.findMany({ where: { organizationId }, orderBy }),
    db.hotelBookingHold.findMany({ where: { organizationId }, orderBy }),
    db.hotelReservation.findMany({ where: { organizationId }, orderBy }),
    db.hotelOfflinePayment.findMany({ where: { organizationId }, orderBy }),
    db.hotelPaymentAllocation.findMany({ where: { organizationId }, orderBy }),
    db.hotelInventoryAdjustment.findMany({ where: { organizationId }, orderBy }),
    db.hotelStayQuote.findMany({ where: { organizationId }, orderBy }),
    db.hotelStayRequest.findMany({ where: { organizationId }, orderBy }),
    db.hotelGuestBookingRequest.findMany({ where: { organizationId }, orderBy }),
    db.hotelBookingHoldIdempotency.findMany({ where: { organizationId }, orderBy }),
    db.hotelReservationRoom.findMany({ where: { organizationId }, orderBy }),
    db.hotelOfflinePaymentAuditEvent.findMany({ where: { organizationId }, orderBy }),
    db.hotelInventoryIdempotency.findMany({ where: { organizationId }, orderBy }),
  ]);
  return { inventory, holds, reservations, payments, allocations, adjustments, stayQuotes, stayRequests, guestRequests, holdIdempotency, reservationNights, paymentEvents, inventoryIdempotency };
}

before(async () => {
  stage = "database-identity-guard";
  const identity = await db.$queryRaw<Array<{ database: string; role: string }>>`SELECT current_database()::text AS database, current_user::text AS role`;
  assert.deepEqual(identity, [{ database: "retail_hero_test", role: "hero_test" }]);

  stage = "fixture-creation";
  const orgA = await db.organization.create({ data: { name: `${prefix}-a`, slug: "damoon-hotel", type: "SHOP", vertical: "HOTEL", locale: "fa", capabilitiesInitializedAt: new Date() } });
  ownedOrgIds.push(orgA.id);
  const orgB = await db.organization.create({ data: { name: `${prefix}-b`, slug: `${prefix}-b`, type: "SHOP", vertical: "HOTEL", locale: "fa", capabilitiesInitializedAt: new Date() } });
  ownedOrgIds.push(orgB.id);
  const activationOrg = await db.organization.create({ data: { name: `${prefix}-activation`, slug: `${prefix}-activation`, type: "SHOP", vertical: "HOTEL", locale: "fa", capabilitiesInitializedAt: new Date() } });
  activationOrgId = activationOrg.id;
  ownedOrgIds.push(activationOrg.id);
  await db.organizationCapability.create({ data: { organizationId: activationOrg.id, key: "HOTEL_WEBSITE", status: "ACTIVE", enabledAt: new Date() } });
  const activationProperty = await db.hotelProperty.create({ data: { organizationId: activationOrg.id, organizationSlug: activationOrg.slug, slug: `${prefix}-activation-property`, name: `${prefix} activation property` } });
  activationPropertyId = activationProperty.id;
  await db.organizationCapability.createMany({ data: [orgA, orgB].map((organization) => ({ organizationId: organization.id, key: "HOTEL_BOOKING", status: "ACTIVE", enabledAt: new Date() })) });
  await db.organizationDomain.createMany({ data: [
    { organizationId: orgA.id, domain: hostA, normalizedDomain: hostA, status: "ACTIVE", providerVerified: true, dnsConfigured: true, sslReady: true, verifiedAt: new Date() },
    { organizationId: orgB.id, domain: hostB, normalizedDomain: hostB, status: "ACTIVE", providerVerified: true, dnsConfigured: true, sslReady: true, verifiedAt: new Date() },
  ] });
  ownedDomainOrgIds.push(...ownedOrgIds);
  const user = await db.user.create({ data: { name: username, password: await bcrypt.hash(password, 10), role: "ADMIN", isTeamMember: true } });
  userId = user.id;
  await db.organizationMember.create({ data: { organizationId: orgA.id, organizationSlug: orgA.slug, userId, role: "ADMIN", isActive: true } });
  const platformUser = await db.user.create({ data: { name: platformUsername, password: await bcrypt.hash(platformPassword, 10), role: "SUPER_ADMIN", isTeamMember: true } });
  platformUserId = platformUser.id;
  const manager = await db.user.create({ data: { name: managerUsername, password: await bcrypt.hash(managerPassword, 10), role: "MANAGER", isTeamMember: true } });
  managerUserId = manager.id;
  await db.organizationMember.create({ data: { organizationId: orgA.id, organizationSlug: orgA.slug, userId: managerUserId, role: "MANAGER", isActive: true } });
  const staff = await db.user.create({ data: { name: staffUsername, password: await bcrypt.hash(staffPassword, 10), role: membershipOnly ? "CUSTOMER" : "STAFF", isTeamMember: true } });
  staffUserId = staff.id;
  await db.organizationMember.create({ data: { organizationId: orgA.id, organizationSlug: orgA.slug, userId: staffUserId, role: "STAFF", isActive: true } });

  await assertPortFree();
  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", productionSmoke ? "start" : "dev", "--hostname", loopback, "--port", port], {
    cwd: process.cwd(), env: isolatedServerEnv(), stdio: "ignore", windowsHide: true,
  });
  serverStopped = false;
  await waitForServer();
});

after(async () => {
  let cleanupError = false;
  let cleanupStep = "browser-close";
  try {
    if (browser) {
      try { await browser.close(); browserStopped = true; }
      catch { cleanupError = true; browserStopped = false; }
    }
    cleanupStep = "server-shutdown";
    if (server && server.exitCode === null) {
      const serverExit = once(server, "exit").then(() => true);
      server.kill();
      const exited = await Promise.race([serverExit, delay(10_000).then(() => false)]);
      if (!exited) {
        server.kill("SIGKILL");
        const forcedExit = await Promise.race([serverExit, delay(5_000).then(() => false)]);
        if (!forcedExit) throw new Error("isolated Next server did not stop");
      }
    }
    serverStopped = !server || server.exitCode !== null || server.signalCode !== null;
    if (ownedOrgIds.length) {
      cleanupStep = "hotel-transactional-records";
      await db.hotelReservationOwnership.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await db.hotelOfflinePaymentAuditEvent.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await db.hotelOfflinePaymentCommandIdempotency.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await db.hotelOfflinePayment.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await db.hotelPaymentAllocation.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await db.hotelReservationRoom.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await db.hotelReservation.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await db.hotelBookingHold.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await db.hotelStayQuote.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await db.hotelStayRequest.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await db.hotelInventoryAdjustment.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await db.hotelInventory.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await db.hotelInventoryIdempotency.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await db.hotelNightlyRate.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await db.hotelRatePlan.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await db.hotelRoomMaintenanceBlock.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await db.hotelRoom.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await db.hotelReceptionWaitlist.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      cleanupStep = "unified-accommodation-records";
      await db.hotelDraftAccommodation.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await db.hotelDamoonPhysicalUnitImport.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await db.hotelRoomTypeAmenity.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await db.hotelAmenity.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await db.hotelRoomType.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await db.hotelAccommodationCategory.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await db.hotelProperty.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await db.organizationMember.deleteMany({ where: { organizationId: { in: ownedOrgIds }, userId: { in: [userId, managerUserId, staffUserId] } } });
      await db.organizationDomain.deleteMany({ where: { organizationId: { in: ownedDomainOrgIds } } });
      await db.organizationCapability.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await db.auditLog.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      cleanupStep = "organization-and-user-removal";
      if (lifecycleCustomerUserId) {
        await db.customerAccessLink.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
        await db.customerPhoneSession.deleteMany({ where: { userId: lifecycleCustomerUserId } });
        await db.customerPhoneIdentity.deleteMany({ where: { userId: lifecycleCustomerUserId } });
        await db.customerIdentity.deleteMany({ where: { organizationId: { in: ownedOrgIds }, userId: lifecycleCustomerUserId } });
        await db.guestCustomer.deleteMany({ where: { sessionId: `hotel-operational:${ownedOrgIds[0]}:${lifecycleCustomerUserId}` } });
        await db.user.deleteMany({ where: { id: lifecycleCustomerUserId } });
      }
      if (lifecyclePhoneQuotaKeys.size) await db.customerPhoneAuthQuota.deleteMany({ where: { key: { in: [...lifecyclePhoneQuotaKeys] } } });
      await db.organization.deleteMany({ where: { id: { in: ownedOrgIds } } });
      if (userId) await db.user.deleteMany({ where: { id: userId } });
      if (platformUserId) await db.user.deleteMany({ where: { id: platformUserId } });
      if (managerUserId) await db.user.deleteMany({ where: { id: managerUserId } });
      if (staffUserId) await db.user.deleteMany({ where: { id: staffUserId } });
      cleanupStep = "cleanup-verification";
      assert.equal(await db.organization.count({ where: { id: { in: ownedOrgIds } } }), 0);
      assert.equal(await db.hotelInventory.count({ where: { organizationId: { in: ownedOrgIds } } }), 0);
      assert.equal(await db.hotelReservation.count({ where: { organizationId: { in: ownedOrgIds } } }), 0);
      assert.equal(await db.hotelBookingHold.count({ where: { organizationId: { in: ownedOrgIds } } }), 0);
      assert.equal(await db.hotelDraftAccommodation.count({ where: { organizationId: { in: ownedOrgIds } } }), 0);
      assert.equal(await db.hotelDamoonPhysicalUnitImport.count({ where: { organizationId: { in: ownedOrgIds } } }), 0);
      assert.equal(await db.hotelRoomTypeAmenity.count({ where: { organizationId: { in: ownedOrgIds } } }), 0);
      assert.equal(await db.hotelAmenity.count({ where: { organizationId: { in: ownedOrgIds } } }), 0);
      assert.equal(await db.hotelRoomType.count({ where: { organizationId: { in: ownedOrgIds } } }), 0);
      assert.equal(await db.hotelAccommodationCategory.count({ where: { organizationId: { in: ownedOrgIds } } }), 0);
      assert.equal(await db.hotelProperty.count({ where: { organizationId: { in: ownedOrgIds } } }), 0);
      if (userId) assert.equal(await db.user.count({ where: { id: userId } }), 0);
      if (platformUserId) assert.equal(await db.user.count({ where: { id: platformUserId } }), 0);
      if (managerUserId) assert.equal(await db.user.count({ where: { id: managerUserId } }), 0);
      if (staffUserId) assert.equal(await db.user.count({ where: { id: staffUserId } }), 0);
    }
    fixtureCleanupPassed = true;
  } catch {
    cleanupError = true;
    cleanupFailureAt = cleanupStep;
  } finally {
    await db.$disconnect();
    console.log("HOTEL_OPERATIONS_HTTP_SERVER_OUTPUT_SUPPRESSED");
    console.log(`HOTEL_OPERATIONS_HTTP_CLEANUP=${fixtureCleanupPassed && serverStopped ? "PASSED" : "FAILED"}`);
    if (cleanupFailureAt) console.log(`HOTEL_OPERATIONS_HTTP_CLEANUP_FAILURE_AT=${cleanupFailureAt}`);
  }
  if (cleanupError || !fixtureCleanupPassed || !serverStopped) throw new Error("Hotel operations HTTP fixture cleanup failed");
});

it("enforces persisted Hotel membership on signed sessions", { skip: !membershipOnly || pmsLifecycleOptIn, timeout: 5 * 60_000 }, async () => {
  stage = "signed-hotel-membership";
  const [organizationId, foreignOrganizationId] = ownedOrgIds;
  assert.ok(organizationId && foreignOrganizationId);
  const foreignOrganization = await db.organization.findUniqueOrThrow({ where: { id: foreignOrganizationId } });
  const property = await db.hotelProperty.create({
    data: { organizationId, organizationSlug: "damoon-hotel", slug: "membership-property", name: "Membership fixture" },
  });
  const foreignProperty = await db.hotelProperty.create({
    data: { organizationId: foreignOrganizationId, organizationSlug: foreignOrganization.slug, slug: "membership-foreign", name: "Foreign fixture" },
  });
  const roomType = await db.hotelRoomType.create({
    data: { organizationId, propertyId: property.id, slug: "membership-room", name: "Fixture room", maxAdults: 2, maxOccupancy: 2, beds: [{ kind: "double", count: 1 }] },
  });
  const rate = await db.hotelRatePlan.create({
    data: { organizationId, propertyId: property.id, roomTypeId: roomType.id, code: "MEMBERSHIP", name: "Fixture rate", baseNightlyRate: BigInt(100) },
  });
  const reservation = await db.hotelReservation.create({
    data: {
      organizationId, propertyId: property.id, roomTypeId: roomType.id, ratePlanId: rate.id,
      reference: prefix, idempotencyKey: prefix, checkIn: new Date("2099-01-01"), checkOut: new Date("2099-01-02"),
      cancellationPolicyKey: "fixture", cancellationPolicySnapshot: {}, totalAmount: BigInt(100),
    },
  });
  const manager = await passwordLogin(managerUsername, managerPassword);
  const staff = await passwordLogin(staffUsername, staffPassword);
  assert.deepEqual(manager.session.user, { ...manager.session.user, id: managerUserId, role: "MANAGER", organizationId });
  assert.deepEqual(staff.session.user, { ...staff.session.user, id: staffUserId, role: "CUSTOMER", organizationId });
  const managerCookie = cookieHeader(manager.cookies);
  const staffCookie = cookieHeader(staff.cookies);
  const reservationsPath = `/api/organizations/${organizationId}/hotels/${property.id}/reservations`;
  const centerPath = `${reservationsPath}?view=center`;
  const financePath = `${reservationsPath}/${reservation.id}/offline-payments`;
  const targetMembership = { organizationId_userId: { organizationId, userId: managerUserId } };

  const member = await db.organizationMember.findUniqueOrThrow({ where: { organizationId_userId: { organizationId, userId: staffUserId } } });
  const unassignedProperty = await db.hotelProperty.create({
    data: { organizationId, organizationSlug: "damoon-hotel", slug: "membership-unassigned", name: "Unassigned fixture" },
  });
  const assignmentPath = `/api/organizations/${organizationId}/hotels/${property.id}/staff-assignments`;
  const selectorPath = `/api/organizations/${organizationId}/hotels/dashboard-properties`;
  type Selector = { scope: { properties: Array<{ id: string }> } };
  const grant = { memberId: member.id, assigned: true };
  const dashboard = await apiJson<{ userContext: { role: string; platformRole: string | null; organizationId: string } }>("/api/dashboard", staffCookie);
  assert.equal(dashboard.response.status, 200);
  assert.deepEqual(
    [dashboard.data?.userContext.role, dashboard.data?.userContext.platformRole, dashboard.data?.userContext.organizationId],
    ["STAFF", null, organizationId],
  );
  assert.equal((await apiJson(centerPath, staffCookie)).response.status, 403);
  assert.deepEqual((await apiJson<Selector>(selectorPath, staffCookie)).data?.scope.properties, []);
  assert.equal((await apiJson(assignmentPath, staffCookie, "PATCH", grant)).response.status, 403);
  assert.equal((await apiJson(assignmentPath.replace(property.id, foreignProperty.id), managerCookie, "PATCH", grant)).response.status, 403);
  assert.equal((await apiJson(assignmentPath, managerCookie, "PATCH", grant)).response.status, 200);
  const assignments = await apiJson<{ members: Array<{ id: string; assigned: boolean }> }>(assignmentPath, managerCookie);
  assert.equal(assignments.response.status, 200);
  assert.equal(assignments.data?.members.find(({ id }) => id === member.id)?.assigned, true);
  assert.deepEqual((await apiJson<Selector>(selectorPath, staffCookie)).data?.scope.properties.map(({ id }) => id), [property.id]);
  assert.equal((await apiJson(centerPath.replace(property.id, unassignedProperty.id), staffCookie)).response.status, 403);
  assert.equal((await apiJson(centerPath.replace(organizationId, foreignOrganizationId).replace(property.id, foreignProperty.id), staffCookie)).response.status, 403);
  assert.equal((await request(`/fa/dashboard/hotel-operations/${organizationId}/${property.id}/reservations`, hostA, undefined, { headers: { cookie: staffCookie } })).status, 200);

  const ordinaryCustomer = await db.user.create({
    data: { name: `customer-${suffix}`, role: "CUSTOMER", password: await bcrypt.hash(password, 10) },
  });
  lifecycleCustomerUserId = ordinaryCustomer.id;
  const customerLogin = await passwordLogin(ordinaryCustomer.name!, password);
  assert.equal(customerLogin.session.user?.id, ordinaryCustomer.id);
  assert.equal(customerLogin.session.user?.role, "CUSTOMER");
  const customerCookie = cookieHeader(customerLogin.cookies);
  assert.equal((await apiJson(assignmentPath, customerCookie)).response.status, 403);
  assert.equal((await apiJson<Selector>(selectorPath, customerCookie)).response.status, 403);
  const platformLogin = await passwordLogin(platformUsername, platformPassword);
  assert.equal(platformLogin.session.user?.role, "SUPER_ADMIN");

  assert.equal((await apiJson(centerPath, "")).response.status, 401);
  assert.equal((await apiJson(centerPath, managerCookie)).response.status, 200);
  const staffCenter = await apiJson<{ reservations: unknown[]; confirmationPolicy?: unknown }>(centerPath, staffCookie);
  assert.equal(staffCenter.response.status, 200);
  assert.deepEqual(staffCenter.data?.reservations, []);
  assert.equal(staffCenter.data?.confirmationPolicy, undefined);
  assert.equal((await apiJson(centerPath.replace(property.id, foreignProperty.id), managerCookie)).response.status, 403);
  assert.equal((await apiJson(centerPath.replace(organizationId, foreignOrganizationId).replace(property.id, foreignProperty.id), managerCookie)).response.status, 403);

  const verifyTransfer = { action: "VERIFY_BANK_TRANSFER", ledgerEntryId: "absent-fixture-ledger" };
  const headers = { "idempotency-key": `verify-${suffix}` };
  assert.equal((await apiJson(financePath, staffCookie, "POST", verifyTransfer, headers)).response.status, 403);
  await db.organizationMember.update({ where: targetMembership, data: { role: "ADMIN" } });
  const managerFinance = await apiJson<{ totalToman: string }>(financePath, managerCookie);
  assert.equal(managerFinance.response.status, 200);
  assert.equal(managerFinance.data?.totalToman, "100");
  assert.equal((await apiJson(financePath, managerCookie, "POST", verifyTransfer, headers)).response.status, 404, "authorized management reaches the ledger lookup");

  if (posAcceptance) {
    const record = { action: "RECORD_POS", amountToman: "20", terminalReference: "synthetic-terminal" };
    const posHeaders = { "idempotency-key": `pos-${suffix}` };
    assert.equal((await apiJson(financePath, staffCookie, "POST", record, posHeaders)).response.status, 403);
    const accepted = await apiJson<{ outcome: string; entry: { method: string; status: string } }>(financePath, managerCookie, "POST", record, posHeaders);
    assert.equal(accepted.response.status, 200);
    assert.equal(accepted.data?.outcome, "APPLIED");
    assert.equal(accepted.data?.entry.method, "POS");
    assert.equal(accepted.data?.entry.status, "VERIFIED");
    const retry = await apiJson<{ outcome: string }>(financePath, managerCookie, "POST", record, posHeaders);
    assert.equal(retry.response.status, 200);
    assert.equal(retry.data?.outcome, "REPLAY");
    const balance = await apiJson<{ paidToman: string; outstandingToman: string; canRecordPos: boolean; entries: Array<{ terminalReference?: string }> }>(financePath, managerCookie);
    assert.equal(balance.response.status, 200);
    assert.equal(balance.data?.canRecordPos, true);
    assert.deepEqual([balance.data?.paidToman, balance.data?.outstandingToman], ["20", "80"]);
    assert.equal(balance.data?.entries[0]?.terminalReference, "synthetic-terminal");
  }

  await db.organizationMember.update({ where: targetMembership, data: { role: "STAFF" } });
  const unchangedSession = await apiJson<{ user?: { role: string } }>("/api/auth/session", managerCookie);
  assert.equal(unchangedSession.data?.user?.role, "MANAGER", "the original signed session still reflects global role");
  assert.equal((await apiJson(centerPath, managerCookie)).response.status, 403);
  assert.equal((await apiJson(financePath, managerCookie)).response.status, 403);
  assert.equal((await apiJson(financePath, managerCookie, "POST", verifyTransfer, headers)).response.status, 403);
  assert.equal(await db.hotelOfflinePayment.count({ where: { reservationId: reservation.id } }), posAcceptance ? 1 : 0);
  assert.equal((await apiJson(assignmentPath, staffCookie)).response.status, 403);
  await db.organizationMember.update({ where: targetMembership, data: { role: "MANAGER" } });
  assert.equal((await apiJson(assignmentPath, managerCookie, "PATCH", { ...grant, assigned: false })).response.status, 200);
  assert.equal((await apiJson(centerPath, staffCookie)).response.status, 403);
  assert.equal((await apiJson(assignmentPath, managerCookie, "PATCH", grant)).response.status, 200);
  await db.organizationMember.update({ where: { id: member.id }, data: { isActive: false } });
  assert.equal((await apiJson(centerPath, staffCookie)).response.status, 401);
  assert.equal((await passwordLogin(staffUsername, staffPassword)).session.user?.id, undefined);
  await db.organizationMember.delete({ where: { id: member.id } });
  assert.equal((await apiJson("/api/dashboard", staffCookie)).response.status, 401);
  assert.equal(await db.hotelStaffPropertyAssignment.count({ where: { memberId: member.id } }), 0);
  if (posAcceptance) console.log("HOTEL_POS_HTTP_ACCEPTANCE=PASSED staffDenied=PASSED managerRecordAndReplay=PASSED balance=PASSED");
  testPassed = true;
});

it("completes one isolated guest-to-reception PMS lifecycle across inventory and offline ledger", { skip: !pmsLifecycleOptIn, timeout: 12 * 60_000 }, async () => {
  stage = "lifecycle-manager-session";
  const managerLogin = await passwordLogin(managerUsername, managerPassword);
  const managerCookie = cookieHeader(managerLogin.cookies);
  const organizationId = managerLogin.session.user?.organizationId;
  assert.equal(managerLogin.session.user?.role, "MANAGER");
  assert.equal(managerLogin.session.user?.id, managerUserId, "the reservation operations session is a persisted Manager membership");
  assert.ok(organizationId);
  const staffLogin = await passwordLogin(staffUsername, staffPassword);
  assert.equal(staffLogin.session.user?.role, membershipOnly ? "CUSTOMER" : "STAFF");
  assert.equal(staffLogin.session.user?.organizationId, organizationId, "the reception denial uses a separately persisted, same-tenant Staff membership");
  assert.equal(staffLogin.session.user?.id, staffUserId);
  const staffCookie = cookieHeader(staffLogin.cookies);
  await db.organizationCapability.upsert({
    where: { organizationId_key: { organizationId, key: "HOTEL_WEBSITE" } },
    create: { organizationId, key: "HOTEL_WEBSITE", status: "ACTIVE", enabledAt: new Date() },
    update: { status: "ACTIVE", enabledAt: new Date() },
  });
  const property = await db.hotelProperty.create({ data: {
    organizationId, organizationSlug: "damoon-hotel", slug: `${prefix}-lifecycle`, name: `${prefix} Lifecycle property`,
    timezone: "Asia/Tehran", checkInTime: "00:00", checkOutTime: "23:59", operationalMode: "RESERVATION",
    manualConfirmationPolicy: "MINIMUM_VERIFIED_DEPOSIT", minimumVerifiedDepositAmount: BigInt(2500),
    allowedOfflinePaymentMethods: ["BANK_TRANSFER", "CASH"], pendingPaymentMinutes: 60,
  } });
  propertyAId = property.id;
  const lifecycleStaff = await db.organizationMember.findUniqueOrThrow({ where: { organizationId_userId: { organizationId, userId: staffUserId } } });
  await db.hotelStaffPropertyAssignment.create({ data: { organizationId, propertyId: property.id, memberId: lifecycleStaff.id } });
  const propertyRoot = `/api/organizations/${organizationId}/hotels/${property.id}`;
  const reservationPath = `${propertyRoot}/reservations`;
  const offlinePath = (reservationId: string) => `${reservationPath}/${reservationId}/offline-payments`;
  const requestOnlyProperty = await db.hotelProperty.create({ data: {
    organizationId, organizationSlug: "damoon-hotel", slug: `${prefix}-request-only`, name: `${prefix} Request-only property`,
    timezone: "Asia/Tehran", operationalMode: "REQUEST_ONLY",
  } });

  stage = "lifecycle-rate-policy-and-capacity";
  const roomType = await db.hotelRoomType.create({ data: {
    organizationId, propertyId: property.id, slug: `${prefix}-lifecycle-room`, name: "Synthetic lifecycle room",
    maxAdults: 2, maxChildren: 0, maxOccupancy: 2, beds: [{ kind: "queen", count: 1 }], sizeSqm: 24, totalAllotment: 1,
  } });
  const requestOnlyRoomType = await db.hotelRoomType.create({ data: {
    organizationId, propertyId: requestOnlyProperty.id, slug: `${prefix}-request-only-room`, name: "Synthetic request-only room",
    maxAdults: 2, maxChildren: 0, maxOccupancy: 2, beds: [{ kind: "queen", count: 1 }],
  } });
  const wrongPropertyRoom = await db.hotelRoom.create({ data: {
    organizationId, propertyId: requestOnlyProperty.id, roomTypeId: requestOnlyRoomType.id, code: `${suffix.slice(0, 6)}-wrong-property`,
  } });
  const policy = await db.hotelCancellationPolicy.create({ data: {
    organizationId, propertyId: property.id, key: `${suffix}-shared-policy`, name: "Synthetic shared policy",
    freeCancellationCutoffHours: 24, fullCancellationRetention: 0, isActive: true, version: 1,
  } });
  const rate = await db.hotelRatePlan.create({ data: {
    organizationId, propertyId: property.id, roomTypeId: roomType.id, code: `${suffix}-LIFE`, name: "Synthetic lifecycle rate",
    baseNightlyRate: BigInt(10000), cancellationPolicyId: policy.id, isActive: true,
  } });
  const today = propertyCalendarDate(property.timezone);
  const checkOut = offsetPropertyDate(today, 1);
  const inventoryDates = Array.from({ length: 14 }, (_, index) => offsetPropertyDate(today, index));
  await db.hotelInventory.createMany({ data: inventoryDates.map((date) => ({
    organizationId, propertyId: property.id, roomTypeId: roomType.id, date: new Date(`${date}T00:00:00.000Z`), allotment: 1,
  })) });

  stage = "lifecycle-draft-edit-and-finalize";
  const draftCreate = await apiJson<{ item: { id: string; version: number } }>(`${propertyRoot}/units`, managerCookie, "POST", {
    kind: "DRAFT",
    draft: { temporaryCode: `${suffix.slice(0, 6)}-life`, roomTypeId: roomType.id, category: "ROOM", floor: "1", description: "Synthetic lifecycle draft", maxAdults: 2, maxChildren: 0, maxOccupancy: 2, beds: [{ type: "queen", count: 1 }] },
  });
  assert.equal(draftCreate.response.status, 201);
  const draft = draftCreate.data?.item;
  assert.ok(draft?.id);
  const draftEdit = await apiJson<{ item: { id: string; version: number } }>(`${propertyRoot}/units/drafts/${draft.id}`, managerCookie, "PATCH", {
    version: draft.version, floor: "2", description: "Edited synthetic lifecycle draft",
  });
  assert.equal(draftEdit.response.status, 200);
  const finalized = await apiJson<{ unit: { id: string; code: string } }>(`${propertyRoot}/units/drafts/${draft.id}/finalize`, managerCookie, "POST", {
    expectedVersion: draftEdit.data!.item.version, roomTypeId: roomType.id, physicalRoomCode: `${suffix.slice(0, 6)}-101`,
    confirmPhysicalRoomCode: true, confirmFields: ["floor", "description", "maxAdults", "maxChildren", "maxOccupancy", "beds"],
  });
  assert.equal(finalized.response.status, 200);
  const unitId = finalized.data?.unit.id;
  assert.ok(unitId);
  let unit = await db.hotelRoom.findUniqueOrThrow({ where: { id: unitId } });
  assert.equal(unit.isOutOfService, true, "finalized inventory stays out of service until a separate reviewed action");
  const activate = await apiJson(`${propertyRoot}/units/${unitId}/operational-status`, managerCookie, "PATCH", { expectedVersion: unit.version, status: "IN_SERVICE", confirmedOperationalReview: true });
  assert.equal(activate.response.status, 200);
  unit = await db.hotelRoom.findUniqueOrThrow({ where: { id: unitId } });
  assert.equal(unit.isOutOfService, false);

  stage = "lifecycle-private-transfer-instructions";
  const instructionsText = `Synthetic bank instructions ${suffix.slice(0, 8)}`;
  const instructionSave = await apiJson<{ transferInstructions: string }>(`${propertyRoot}/offline-transfer-instructions`, managerCookie, "PATCH", { transferInstructions: instructionsText });
  assert.equal(instructionSave.response.status, 200);
  assert.equal(instructionSave.data?.transferInstructions, instructionsText);

  stage = "lifecycle-verified-customer-session";
  const phone = `09${randomInt(100_000_000, 999_999_999)}`;
  const ip = "2001:db8::44";
  for (const key of [`phone:${customerAuthDigest(phone, fixtureAuthSecret)}`, `ip:${customerAuthDigest(ip, fixtureAuthSecret)}`, `org:${organizationId}`]) lifecyclePhoneQuotaKeys.add(key);
  const issuer = new CustomerPhoneAuthService(db, { enabled: true, secret: fixtureAuthSecret, senderAvailable: () => true });
  const issued = await issuer.requestVerification({ phone, organizationId, origin: originA, ip }, "ACCOUNT_ENROLL");
  const challenge = await db.customerAccessLink.findUniqueOrThrow({ where: { id: issued.challengeId }, include: { smsOutbox: true } });
  assert.ok(challenge.smsOutbox);
  assert.equal(challenge.smsOutbox.status, "PENDING");
  assert.equal(challenge.smsOutbox.attempts, 0, "the synthetic OTP remains in the encrypted local outbox; no SMS worker runs");
  const otp = decryptCustomerAuthPayload(challenge.smsOutbox.encryptedPayload, fixtureAuthSecret, challenge.id).url.slice(4);
  assert.match(otp, /^\d{4}$/);
  const csrf = await request("/api/auth/csrf");
  assert.equal(csrf.status, 200);
  const csrfCookies = setCookies(csrf);
  const csrfToken = (await csrf.json() as { csrfToken: string }).csrfToken;
  const customerLogin = await request("/api/auth/callback/customer-phone", hostA, originA, {
    method: "POST", redirect: "manual",
    headers: { cookie: cookieHeader(csrfCookies), "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ csrfToken, callbackUrl: originA, otp, phone, organization: "damoon-hotel", purpose: "ACCOUNT_ENROLL", challengeId: issued.challengeId, enrollmentConfirmed: "true" }),
  });
  assert.ok([200, 302].includes(customerLogin.status), `synthetic OTP callback must complete; status=${customerLogin.status}`);
  const customerCookies = mergeCookies(csrfCookies, customerLogin);
  const customerCookie = cookieHeader(customerCookies);
  const sessionResponse = await request("/api/auth/session", hostA, undefined, { headers: { cookie: customerCookie } });
  assert.equal(sessionResponse.status, 200);
  const customerSession = await sessionResponse.json() as { user?: { id?: string; role?: string; organizationId?: string } };
  assert.equal(customerSession.user?.role, "CUSTOMER");
  assert.equal(customerSession.user?.organizationId, organizationId);
  assert.ok(customerSession.user?.id);
  lifecycleCustomerUserId = customerSession.user.id;

  browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--no-sandbox", "--no-proxy-server", `--host-resolver-rules=MAP ${hostA} 127.0.0.1`] });
  browserStopped = false;
  const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 844 } });
  await context.route("**/*", (route) => new URL(route.request().url()).origin === originA || new URL(route.request().url()).origin === baseUrl ? route.continue() : route.abort());
  await context.addCookies(customerCookies.map((cookie) => {
    const splitAt = cookie.indexOf("=");
    return { name: cookie.slice(0, splitAt), value: cookie.slice(splitAt + 1), url: originA };
  }));
  const guestPage = await context.newPage();
  guestPage.setDefaultTimeout(30_000);
  guestPage.setDefaultNavigationTimeout(60_000);
  const guestStart = await guestPage.goto(`${originA}/fa/hotel-reservations/start?property=${property.slug}&checkIn=${today}&checkOut=${checkOut}&adults=1&guests=1&children=0`, { waitUntil: "domcontentloaded" });
  assert.equal(guestStart?.status(), 200);
  const browserSession = await guestPage.evaluate(async () => (await fetch("/api/auth/session", { cache: "no-store" })).json()) as { user?: { id?: string; role?: string; organizationId?: string } };
  assert.equal(browserSession.user?.id, lifecycleCustomerUserId);
  assert.equal(browserSession.user?.organizationId, organizationId);

  const guestCommand = async (command: Record<string, unknown>, idempotencyKey: string, propertySlug = property.slug) => {
    const response = await request("/api/hotel/v1/guest-reservations", hostA, originA, {
      method: "POST", headers: { cookie: customerCookie, "content-type": "application/json", "idempotency-key": idempotencyKey },
      body: JSON.stringify({ property: propertySlug, command }),
    });
    return { status: response.status, cache: response.headers.get("cache-control"), body: await response.json() as Record<string, unknown> };
  };

  stage = "lifecycle-search-quote-and-owned-reservation";
  const stayCommand = { roomTypeId: roomType.id, ratePlanId: rate.id, checkIn: today, checkOut, adults: 1, childAges: [] };
  const requestOnlyQuoteCount = await db.hotelStayQuote.count({ where: { organizationId, propertyId: requestOnlyProperty.id, userId: lifecycleCustomerUserId } });
  const requestOnlySearch = await guestCommand({ action: "search", ...stayCommand }, `life-request-only-search-${suffix}`, requestOnlyProperty.slug);
  assert.equal(requestOnlySearch.status, 404, "the reservation engine hides a REQUEST_ONLY property even while global test gates are enabled");
  assert.equal(await db.hotelStayQuote.count({ where: { organizationId, propertyId: requestOnlyProperty.id, userId: lifecycleCustomerUserId } }), requestOnlyQuoteCount, "a rejected REQUEST_ONLY search creates no quote");
  const search = await guestCommand({ action: "search", ...stayCommand }, `life-search-${suffix}`);
  assert.equal(search.status, 200, `server availability search: ${JSON.stringify(search.body)}`);
  assert.equal(search.body.available, true);
  const quote = await guestCommand({ action: "quote", ...stayCommand }, `life-quote-${suffix}`);
  assert.equal(quote.status, 200, `server quote: ${JSON.stringify(quote.body)}`);
  const quoteData = quote.body.quote as { id?: string; policy?: { id?: string }; totalAmount?: string } | undefined;
  const quoteId = quoteData?.id;
  assert.ok(quoteId);
  assert.equal(quoteData?.policy?.id, policy.id, "the approved shared property policy is frozen in the quote terms");
  assert.equal(quoteData?.totalAmount, "10000");
  const hold = await guestCommand({ action: "hold", quoteId }, `life-hold-${suffix}`);
  assert.equal(hold.status, 200, `inventory hold: ${JSON.stringify(hold.body)}`);
  const holdId = (hold.body.hold as { id?: string } | undefined)?.id;
  assert.ok(holdId);
  const reserve = await guestCommand({ action: "reserve", quoteId, holdId, guests: [{ fullName: "Synthetic lifecycle guest", isPrimary: true }] }, `life-reserve-${suffix}`);
  assert.equal(reserve.status, 200, `owned reservation: ${JSON.stringify(reserve.body)}`);
  const reservationId = (reserve.body.reservation as { id?: string } | undefined)?.id;
  assert.ok(reservationId);
  const reservation = await db.hotelReservation.findUniqueOrThrow({ where: { id: reservationId } });
  assert.equal(reservation.status, "PENDING_PAYMENT");
  assert.equal(reservation.cancellationPolicyKey, policy.key);
  assert.equal((reservation.cancellationPolicySnapshot as { id?: string }).id, policy.id);
  assert.equal((await db.hotelReservationOwnership.findUniqueOrThrow({ where: { reservationId } })).userId, lifecycleCustomerUserId);
  const selection = await guestCommand({ action: "select-payment-method", reservationId, method: "BANK_TRANSFER" }, `life-method-${suffix}`);
  assert.equal(selection.status, 200);
  const [guestReservationsResponse] = await Promise.all([
    guestPage.waitForResponse((response) =>
      response.url() === `${originA}${reservationPath}` && response.request().method() === "GET", { timeout: 60_000 }),
    guestPage.goto(`${originA}/fa/hotel-reservations/${organizationId}/${property.id}`, { waitUntil: "domcontentloaded" }),
  ]);
  assert.equal(guestReservationsResponse.status(), 200, "the guest browser loads the owned reservation snapshot");
  const guestReservations = guestPage.getByRole("region", { name: "رزروهای هتل" });
  await guestReservations.waitFor({ state: "visible", timeout: 30_000 });
  const guestReservationItem = guestReservations.getByRole("listitem").filter({ hasText: reservation.reference });
  await guestReservationItem.waitFor({ state: "visible", timeout: 30_000 });
  await guestReservationItem.getByRole("button", { name: /نقدی در هتل/ }).waitFor({ state: "visible" });
  await guestReservationItem.getByRole("button", { name: /واریز بانکی/ }).waitFor({ state: "visible" });
  assert.equal(await guestReservationItem.getByRole("button", { name: /کارت.?خوان|POS|نقطه بيع/ }).count(), 0, "guest payment choices exclude in-person POS while Manager settlement remains available");
  const staffPosDenied = await apiJson(offlinePath(reservationId), staffCookie, "POST", { action: "RECORD_POS", amountToman: "1", terminalReference: `staff-denied-${suffix}` }, { "idempotency-key": `life-staff-pos-${suffix}` });
  assert.equal(staffPosDenied.response.status, 403, "persisted STAFF may not record financial settlement");
  assert.equal(await db.hotelOfflinePayment.count({ where: { organizationId, reservationId } }), 0, "STAFF denial creates no ledger entry");
  const prematureStaffConfirm = await apiJson(reservationPath, staffCookie, "POST", { action: "confirm-reservation", reservationId }, { "idempotency-key": `life-staff-confirm-${suffix}` });
  assert.equal(prematureStaffConfirm.response.status, 403, "persisted STAFF membership cannot confirm a quote-backed reservation");
  assert.equal((await db.hotelReservation.findUniqueOrThrow({ where: { id: reservationId } })).status, "PENDING_PAYMENT");
  const prematureCheckIn = await apiJson(reservationPath, managerCookie, "POST", { action: "check-in", reservationId }, { "idempotency-key": `life-early-checkin-${suffix}` });
  assert.equal(prematureCheckIn.response.status, 409, "a pending-payment reservation cannot be checked in");
  assert.equal((await db.hotelReservation.findUniqueOrThrow({ where: { id: reservationId } })).status, "PENDING_PAYMENT");

  stage = "lifecycle-guest-transfer-submission";
  const guestBalanceResponse = await request(offlinePath(reservationId), hostA, undefined, { headers: { cookie: customerCookie } });
  const guestBalance = { status: guestBalanceResponse.status, cache: guestBalanceResponse.headers.get("cache-control"), body: await guestBalanceResponse.json() as Record<string, unknown> };
  assert.equal(guestBalance.status, 200);
  assert.match(guestBalance.cache ?? "", /private.*no-store|no-store.*private/);
  assert.equal(guestBalance.body.transferInstructions, instructionsText);
  const transferResponse = await request(offlinePath(reservationId), hostA, originA, {
    method: "POST", headers: { cookie: customerCookie, "content-type": "application/json", "idempotency-key": `life-transfer-${suffix}` },
    body: JSON.stringify({ action: "SUBMIT_BANK_TRANSFER", amountToman: "2500", bankReference: `synthetic-transfer-${suffix}` }),
  });
  const transfer = { status: transferResponse.status, body: await transferResponse.json() as Record<string, unknown> };
  assert.equal(transfer.status, 200, `guest transfer submission: ${JSON.stringify(transfer.body)}`);
  const transferEntry = transfer.body.entry as { id?: string; status?: string } | undefined;
  const transferEntryId = transferEntry?.id;
  assert.ok(transferEntryId);
  assert.equal(transferEntry?.status, "SUBMITTED");
  const pending = await db.hotelReservation.findUniqueOrThrow({ where: { id: reservationId } });
  assert.equal(pending.paidAmount, BigInt(0), "a submitted bank transfer does not change paid balance");
  assert.equal(pending.status, "PENDING_PAYMENT", "a submitted transfer does not confirm a reservation");

  const managerContext = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 900 } });
  await managerContext.route("**/*", (route) => new URL(route.request().url()).origin === originA || new URL(route.request().url()).origin === baseUrl ? route.continue() : route.abort());
  await managerContext.addCookies(managerLogin.cookies.map((cookie) => {
    const splitAt = cookie.indexOf("=");
    return { name: cookie.slice(0, splitAt), value: cookie.slice(splitAt + 1), url: baseUrl };
  }));
  const managerPage = await managerContext.newPage();
  managerPage.setDefaultTimeout(30_000);
  managerPage.setDefaultNavigationTimeout(60_000);
  stage = "lifecycle-manager-ui-open-reservation";
  const managerCenterResponse = await managerPage.goto(`${baseUrl}/fa/dashboard/hotel-operations/${organizationId}/${property.id}/reservations`, { waitUntil: "domcontentloaded" });
  assert.equal(managerCenterResponse?.status(), 200);
  await managerPage.getByRole("heading", { name: "مرکز رزرواسیون", exact: true }).waitFor({ state: "visible", timeout: 30_000 });
  const managerCenter = managerPage.getByRole("region", { name: "مرکز رزرواسیون" });
  const managerSearch = managerCenter.getByRole("searchbox", { name: "جست‌وجوی نام مهمان یا همراه، کد رزرو یا اتاق", exact: true });
  await managerSearch.fill(reservation.reference);
  const managerItem = managerCenter.getByRole("listitem").filter({
    hasText: reservation.reference,
    has: managerPage.getByRole("button", { name: "جزئیات", exact: true }),
  });
  await managerItem.waitFor({ state: "visible", timeout: 30_000 });
  await managerItem.getByRole("button", { name: "جزئیات", exact: true }).click();
  const selectedDetails = managerPage.getByRole("complementary", { name: "جزئیات رزرو انتخاب‌شده" });
  await selectedDetails.getByText(reservation.reference, { exact: true }).waitFor({ state: "visible" });
  const paymentWidget = managerItem.getByRole("region", { name: "پرداخت‌های خارج از درگاه" });
  await paymentWidget.getByRole("button", { name: "تأیید و ثبت واریز", exact: true }).waitFor({ state: "visible", timeout: 30_000 });
  const offlineUrl = `${baseUrl}${offlinePath(reservationId)}`;
  const waitForOfflinePost = () => managerPage.waitForResponse((response) => response.url() === offlineUrl && response.request().method() === "POST");
  const normalizeToman = (value: string) => value.replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit))).replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit))).replace(/\D/g, "");
  const readPaymentTotals = async () => Object.fromEntries(await paymentWidget.locator("dl > div").evaluateAll((rows) => rows.map((row): [string, string] => [row.querySelector("dt")?.textContent?.trim() ?? "", row.querySelector("dd")?.textContent?.trim() ?? ""]))) as Record<string, string>;
  const waitForTotals = async (paid: string, outstanding: string) => {
    const deadline = Date.now() + 15_000;
    let totals: Record<string, string> = {};
    while (Date.now() < deadline) {
      totals = await readPaymentTotals();
      if (normalizeToman(totals["پرداخت تأییدشده"] ?? "") === paid && normalizeToman(totals["مانده"] ?? "") === outstanding) return;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    assert.deepEqual({ paid: normalizeToman(totals["پرداخت تأییدشده"] ?? ""), outstanding: normalizeToman(totals["مانده"] ?? "") }, { paid, outstanding }, "Manager payment widget refreshes to the authoritative server ledger");
  };

  stage = "lifecycle-manager-ui-transfer-verification-and-cash";
  const verifyResponse = waitForOfflinePost();
  await paymentWidget.getByRole("button", { name: "تأیید و ثبت واریز", exact: true }).click();
  assert.equal((await verifyResponse).status(), 200, "Manager verifies the submitted transfer through the UI");
  await waitForTotals("2500", "7500");
  await paymentWidget.getByLabel("مبلغ دریافتی (تومان)").fill("2500");
  const cashResponse = waitForOfflinePost();
  await paymentWidget.getByRole("button", { name: "ثبت دریافت نقدی", exact: true }).click();
  assert.equal((await cashResponse).status(), 200, "Manager records cash through the UI");
  await waitForTotals("5000", "5000");

  stage = "lifecycle-manager-ui-pos-deposit-and-confirm";
  await paymentWidget.getByLabel("مبلغ دریافتی (تومان)").fill("2500");
  await paymentWidget.getByLabel("شماره پیگیری کارت‌خوان (اختیاری)").fill(`synthetic-terminal-deposit-${suffix}`);
  const depositPosResponse = waitForOfflinePost();
  await paymentWidget.getByRole("button", { name: "ثبت دریافت کارت‌خوان", exact: true }).click();
  assert.equal((await depositPosResponse).status(), 200, "Manager records a partial POS payment through the UI");
  await waitForTotals("7500", "2500");
  const beforeConfirmation = await db.hotelReservation.findUniqueOrThrow({ where: { id: reservationId } });
  assert.equal(beforeConfirmation.status, "PENDING_PAYMENT", "deposit collection remains separate from reservation confirmation");
  assert.equal(beforeConfirmation.paidAmount, BigInt(7500));
  console.log("HOTEL_POS_HTTP_ACCEPTANCE=PASSED managerUiVerifiedTransfer=PASSED cash=PASSED posDeposit=PASSED guestPosChoice=ABSENT outstanding=2500");

  stage = "lifecycle-confirm-assign-check-in-check-out";
  const runReceptionCommand = async (command: Record<string, unknown>, key: string) => apiJson<{ reservation?: { id: string; status: string }; lifecycle?: unknown }>(reservationPath, managerCookie, "POST", command, { "idempotency-key": key });
  const confirmResponse = managerPage.waitForResponse((response) => response.url() === `${baseUrl}${reservationPath}` && response.request().method() === "POST");
  await managerItem.getByRole("button", { name: "تأیید رزرو", exact: true }).click();
  assert.equal((await confirmResponse).status(), 200, "Manager confirms the sufficiently paid reservation through the UI");
  await selectedDetails.getByText("وضعیت: تأییدشده", { exact: true }).waitFor({ state: "visible", timeout: 30_000 });
  const confirmedRow = await db.hotelReservation.findUniqueOrThrow({ where: { id: reservationId } });
  assert.equal(confirmedRow.status, "CONFIRMED");
  const prematureCheckOut = await runReceptionCommand({ action: "check-out", reservationId, retainBookedNights: true }, `life-early-checkout-${suffix}`);
  assert.equal(prematureCheckOut.response.status, 409, "a confirmed, not checked-in reservation cannot be checked out");
  const wrongPropertyAssignment = await runReceptionCommand({ action: "assign-room", reservationId, roomId: wrongPropertyRoom.id }, `life-wrong-property-room-${suffix}`);
  assert.equal(wrongPropertyAssignment.response.status, 409, `a room from another property is rejected: ${JSON.stringify(wrongPropertyAssignment.data)}`);
  assert.equal(await db.hotelReservationRoom.count({ where: { organizationId, reservationId, roomId: wrongPropertyRoom.id } }), 0);
  await managerItem.getByLabel("اتاق فیزیکی").selectOption(unitId);
  const assignResponse = managerPage.waitForResponse((response) => response.url() === `${baseUrl}${reservationPath}` && response.request().method() === "POST");
  await managerItem.getByRole("button", { name: "تخصیص اتاق", exact: true }).click();
  assert.equal((await assignResponse).status(), 200, "Manager assigns a scoped room through the UI");
  const checkInResponse = managerPage.waitForResponse((response) => response.url() === `${baseUrl}${reservationPath}` && response.request().method() === "POST");
  await managerItem.getByRole("button", { name: "ثبت ورود", exact: true }).click();
  assert.equal((await checkInResponse).status(), 200, "Manager records check-in through the UI");
  await selectedDetails.getByText("وضعیت: ورود ثبت‌شده", { exact: true }).waitFor({ state: "visible", timeout: 30_000 });
  const checkedIn = await db.hotelReservation.findUniqueOrThrow({ where: { id: reservationId } });
  assert.equal(checkedIn.status, "CHECKED_IN");

  stage = "lifecycle-manager-ui-pos-remainder-after-check-in";
  await paymentWidget.getByLabel("مبلغ دریافتی (تومان)").fill("2500");
  await paymentWidget.getByLabel("شماره پیگیری کارت‌خوان (اختیاری)").fill(`synthetic-terminal-remainder-${suffix}`);
  const finalPosResponse = waitForOfflinePost();
  await paymentWidget.getByRole("button", { name: "ثبت دریافت کارت‌خوان", exact: true }).click();
  assert.equal((await finalPosResponse).status(), 200, "Manager settles the remaining POS balance through the UI after check-in");
  await waitForTotals("10000", "0");
  const settledLedger = await apiJson<{ totalToman: string; paidToman: string; outstandingToman: string; entries: Array<{ method: string; status: string }> }>(offlinePath(reservationId), managerCookie);
  assert.equal(settledLedger.response.status, 200);
  assert.deepEqual([settledLedger.data?.totalToman, settledLedger.data?.paidToman, settledLedger.data?.outstandingToman], ["10000", "10000", "0"]);
  assert.deepEqual(settledLedger.data?.entries.map((entry) => [entry.method, entry.status]).sort(), [["BANK_TRANSFER", "VERIFIED"], ["CASH", "VERIFIED"], ["POS", "VERIFIED"], ["POS", "VERIFIED"]]);
  assert.equal((await db.hotelReservation.findUniqueOrThrow({ where: { id: reservationId } })).status, "CHECKED_IN", "post-arrival settlement does not rewrite lifecycle status");

  stage = "lifecycle-manual-amendment";
  const manualStart = offsetPropertyDate(today, 4), manualEnd = offsetPropertyDate(today, 5), extendedEnd = offsetPropertyDate(today, 6);
  const manual = await apiJson<{ reservationId: string; status: string }>(`${reservationPath}/manual`, managerCookie, "POST", {
    roomId: unitId, roomTypeId: roomType.id, ratePlanId: rate.id, checkIn: manualStart, checkOut: manualEnd, adults: 1, childAges: [], source: "RECEPTION",
    guests: [{ fullName: "Synthetic manual amendment guest", isPrimary: true, isChild: false }],
  }, { "idempotency-key": `life-manual-${suffix}` });
  assert.equal(manual.response.status, 200, `manual reservation for the supported amend-stay command: ${JSON.stringify(manual.data)}`);
  const manualReservationId = manual.data?.reservationId;
  assert.ok(manualReservationId);
  await db.hotelInventory.delete({ where: { roomTypeId_date: { roomTypeId: roomType.id, date: new Date(`${manualEnd}T00:00:00.000Z`) } } });
  assert.equal(await db.hotelInventory.findUnique({ where: { roomTypeId_date: { roomTypeId: roomType.id, date: new Date(`${manualEnd}T00:00:00.000Z`) } } }), null, "the extension night intentionally has no persisted inventory row");
  const amendmentPreview = await runReceptionCommand({ action: "preview-amend-stay", reservationId: manualReservationId, checkIn: manualStart, checkOut: extendedEnd }, `life-amend-preview-${suffix}`);
  assert.equal(amendmentPreview.response.status, 200);
  const amendment = (amendmentPreview.data as unknown as { amendment?: { total: string; version: number; added: string[] } }).amendment;
  assert.ok(amendment);
  assert.deepEqual(amendment.added, [manualEnd], "preview resolves the missing night from physical capacity without materializing inventory");
  assert.equal(await db.hotelInventory.findUnique({ where: { roomTypeId_date: { roomTypeId: roomType.id, date: new Date(`${manualEnd}T00:00:00.000Z`) } } }), null, "preview does not write an automatic inventory row");
  const amended = await runReceptionCommand({ action: "amend-stay", reservationId: manualReservationId, checkIn: manualStart, checkOut: extendedEnd, expectedVersion: amendment.version, expectedTotal: amendment.total }, `life-amend-${suffix}`);
  assert.equal(amended.response.status, 200);
  assert.equal((await db.hotelReservation.findUniqueOrThrow({ where: { id: manualReservationId } })).checkOut.toISOString().slice(0, 10), extendedEnd);
  const extensionInventory = await db.hotelInventory.findUniqueOrThrow({ where: { roomTypeId_date: { roomTypeId: roomType.id, date: new Date(`${manualEnd}T00:00:00.000Z`) } } });
  assert.equal(extensionInventory.automatic, true, "apply creates the missing row as automatic inventory");
  assert.equal(extensionInventory.booked, 1, "apply books the newly materialized inventory night atomically");
  assert.ok(await db.hotelReservationRoom.findFirst({ where: { organizationId, reservationId: manualReservationId, date: new Date(`${manualEnd}T00:00:00.000Z`), roomId: unitId } }), "the extended night is assigned to the physical unit");

  stage = "lifecycle-manager-ui-check-out";
  const checkoutButton = managerItem.getByRole("button", { name: "ثبت خروج", exact: true });
  await checkoutButton.waitFor({ state: "visible", timeout: 30_000 });
  const [checkoutResponse] = await Promise.all([
    managerPage.waitForResponse((response) => response.url() === `${baseUrl}${reservationPath}` && response.request().method() === "POST"),
    checkoutButton.click(),
  ]);
  assert.equal(checkoutResponse.status(), 200, "Manager records checkout through the UI");
  await selectedDetails.getByText("وضعیت: خروج ثبت‌شده", { exact: true }).waitFor({ state: "visible", timeout: 30_000 });
  assert.equal((await db.hotelReservation.findUniqueOrThrow({ where: { id: reservationId } })).status, "CHECKED_OUT");
  const finalReservation = await db.hotelReservation.findUniqueOrThrow({ where: { id: reservationId }, include: { nights: true } });
  assert.ok(finalReservation.checkedInAt);
  assert.ok(finalReservation.checkedOutAt);
  assert.equal(finalReservation.nights.length, 1, "checkout records the physical event while retaining the booked night");
  assert.equal(await db.hotelOfflinePaymentAuditEvent.count({ where: { organizationId, ledgerEntryId: transferEntryId } }), 2, "submission and Manager approval are represented in the audit ledger");
  assert.equal(await db.hotelOfflinePayment.count({ where: { organizationId, reservationId } }), 4);
  assert.ok(await db.hotelReservationRoom.findFirst({ where: { organizationId, reservationId, roomId: unitId } }));
  const firstNightInventory = await db.hotelInventory.findUniqueOrThrow({
    where: { roomTypeId_date: { roomTypeId: roomType.id, date: new Date(`${today}T00:00:00.000Z`) } },
  });
  assert.equal(firstNightInventory.booked, 1);
  assert.equal(await db.hotelReservationOwnership.count({ where: { reservationId, organizationId, propertyId: property.id, userId: lifecycleCustomerUserId } }), 1);

  stage = "training-operational-ledger";
  const training = await db.hotelProperty.create({ data: {
    organizationId, organizationSlug: "damoon-hotel", slug: "damoon-demo", name: "Synthetic Training hotel",
    operationalMode: "DISABLED", timezone: property.timezone,
  } });
  const trainingScope = { organizationId, propertyId: training.id };
  const trainingType = await db.hotelRoomType.create({ data: {
    ...trainingScope, slug: "training-single", name: "Synthetic Training room",
    maxAdults: 1, maxChildren: 0, maxOccupancy: 1, totalAllotment: 1, beds: [{ kind: "single", count: 1 }],
  } });
  const trainingRoom = await db.hotelRoom.create({ data: {
    ...trainingScope, roomTypeId: trainingType.id, code: "TRAINING-PMS-TEST", isOutOfService: false,
  } });
  const trainingPolicy = await db.hotelCancellationPolicy.create({ data: {
    ...trainingScope, key: "training-fixture", name: "Synthetic Training policy",
    freeCancellationCutoffHours: 24, fullCancellationRetention: 0,
  } });
  const trainingRate = await db.hotelRatePlan.create({ data: {
    ...trainingScope, roomTypeId: trainingType.id, code: "TRAINING-FIXTURE", name: "Synthetic Training rate",
    baseNightlyRate: BigInt(10000), cancellationPolicyId: trainingPolicy.id,
  } });
  await db.hotelInventory.create({ data: {
    ...trainingScope, roomTypeId: trainingType.id, date: new Date(`${today}T00:00:00.000Z`), allotment: 1,
  } });
  const trainingPath = `/api/organizations/${organizationId}/hotels/${training.id}/reservations`;
  const trainingManual = await apiJson<{ reservationId: string; reference: string }>(`${trainingPath}/manual`, managerCookie, "POST", {
    roomId: trainingRoom.id, roomTypeId: trainingType.id, ratePlanId: trainingRate.id,
    checkIn: today, checkOut, adults: 1, childAges: [], source: "RECEPTION",
    guests: [{ fullName: "Synthetic operational Training guest", isPrimary: true }],
  }, { "idempotency-key": `training-manual-${suffix}` });
  assert.equal(trainingManual.response.status, 200);
  assert.ok(trainingManual.data?.reservationId);
  const trainingLedger = `${trainingPath}/${trainingManual.data.reservationId}/offline-payments`;
  const paid = await apiJson<{ entry: { id: string } }>(trainingLedger, managerCookie, "POST", {
    action: "RECORD_CASH", amountToman: "3000",
  }, { "idempotency-key": `training-cash-${suffix}` });
  assert.equal(paid.response.status, 200);
  assert.ok(paid.data?.entry.id);
  const demo = await db.hotelReservation.create({ data: {
    ...trainingScope, roomTypeId: trainingType.id, ratePlanId: trainingRate.id, reference: "SYNTHETIC-DEMO-CONTROL",
    idempotencyKey: `training-demo-${suffix}`, checkIn: new Date(`${today}T00:00:00.000Z`), checkOut: new Date(`${checkOut}T00:00:00.000Z`),
    cancellationPolicyKey: trainingPolicy.key, cancellationPolicySnapshot: {}, totalAmount: BigInt(10000),
  } });
  const trainingSnapshot = await apiJson<{ reservations: Array<{ id: string; source: string; outstandingAmount: string }> }>(`${trainingPath}?view=center`, managerCookie);
  assert.equal(trainingSnapshot.response.status, 200);
  assert.equal(trainingSnapshot.data?.reservations.find(({ id }) => id === trainingManual.data?.reservationId)?.outstandingAmount, "7000");
  assert.equal(trainingSnapshot.data?.reservations.find(({ id }) => id === demo.id)?.source, "DEMO_BOOKING");
  await managerPage.goto(`${baseUrl}/en/dashboard/hotel-operations/${organizationId}/${training.id}/reservations`, { waitUntil: "domcontentloaded" });
  const trainingCard = managerPage.getByRole("listitem").filter({ hasText: trainingManual.data.reference });
  const demoCard = managerPage.getByRole("listitem").filter({ hasText: demo.reference });
  await trainingCard.getByRole("region", { name: "Offline payments", exact: true }).waitFor({ state: "visible" });
  await demoCard.waitFor({ state: "visible" });
  assert.equal(await demoCard.getByRole("region", { name: "Offline payments", exact: true }).count(), 0);
  const reversed = await apiJson(trainingLedger, managerCookie, "POST", {
    action: "REVERSE_CASH", ledgerEntryId: paid.data?.entry.id, reason: "Synthetic Training correction",
  }, { "idempotency-key": `training-cash-reversal-${suffix}` });
  assert.equal(reversed.response.status, 200);
  const corrected = await apiJson<{ outstandingToman: string }>(trainingLedger, managerCookie);
  assert.equal(corrected.data?.outstandingToman, "10000");
  assert.equal(await db.hotelOfflinePaymentAuditEvent.count({ where: { organizationId, ledgerEntryId: paid.data?.entry.id } }), 2);
  assert.equal((await db.hotelProperty.findUniqueOrThrow({ where: { id: training.id } })).operationalMode, "DISABLED");

  testPassed = true;
  browserPassed = true;
  stage = "pms-lifecycle-acceptance-complete";
  console.log("HOTEL_PMS_MANAGER_UI_ACCEPTANCE=PASSED transferReviewCashPosConfirmAssignCheckInSettleCheckout=PASSED guestPosChoice=ABSENT");
  console.log("HOTEL_PMS_LIFECYCLE_HTTP=PASSED draftEditFinalize=PASSED availabilityQuoteHoldOwnedReservation=PASSED transferReviewCashPreCheckInAndPostCheckInPosLedger=PASSED confirmAssignCheckInAmendCheckOutInventory=PASSED sms=NOT_SENT policy=MINIMUM_VERIFIED_DEPOSIT");
  await context.close();
  await managerContext.close();
});

it("persists Hotel operations changes, reloads the scoped operations view, and denies another tenant", { timeout: 12 * 60_000, skip: membershipOnly || b003OptIn || pmsLifecycleOptIn ? "A focused fixture case is selected" : false }, async () => {
  stage = "admin-password-login";
  const login = await passwordLogin();
  assert.ok([200, 302].includes(login.callback.status));
  assert.equal(login.session.user?.id, userId);
  assert.equal(login.session.user?.role, "ADMIN");
  const orgAId = login.session.user?.organizationId;
  assert.ok(orgAId);
  const cookie = cookieHeader(login.cookies);

  stage = "create-property";
  const propertyResult = await apiJson<{ property: { id: string; slug: string; name: string } }>(`/api/organizations/${orgAId}/hotels`, cookie, "POST", { slug: `${prefix}-property-a`, name: `${prefix} Property A`, timezone: "Asia/Tehran" });
  assert.equal(propertyResult.response.status, 201);
  assert.ok(propertyResult.data?.property.id);
  propertyAId = propertyResult.data!.property.id;
  const demoProperty = await db.hotelProperty.create({ data: { organizationId: orgAId, organizationSlug: "damoon-hotel", slug: "damoon-demo", name: `${prefix} Demo property`, timezone: "Asia/Tehran" } });
  demoPropertyId = demoProperty.id;
  const operationsStaff = await db.organizationMember.findUniqueOrThrow({ where: { organizationId_userId: { organizationId: orgAId, userId: staffUserId } } });
  await db.hotelStaffPropertyAssignment.createMany({ data: [propertyAId, demoPropertyId].map((propertyId) => ({
    organizationId: orgAId, propertyId, memberId: operationsStaff.id,
  })) });
  if (productionSmoke) {
    stage = "production-training-types-smoke";
    const authProbe = await apiJson<{ user?: { id?: string; role?: string } }>("/api/auth/session", cookie);
    const propertyProbe = await apiJson<{
      scope?: {
        organization?: { id?: string; vertical?: string; activeCapabilities?: string[] };
        properties?: Array<{ id?: string; environment?: string }>;
      };
    }>(`/api/organizations/${encodeURIComponent(orgAId)}/hotels/dashboard-properties`, cookie);
    const selectorOrganization = propertyProbe.data?.scope?.organization;
    const trainingProperty = propertyProbe.data?.scope?.properties?.find((item) => item.id === demoPropertyId);
    const authAndPropertyResolution = {
      sessionStatus: authProbe.response.status,
      authenticated: authProbe.response.status === 200 && authProbe.data?.user?.id === userId,
      role: authProbe.data?.user?.role ?? null,
      selectorStatus: propertyProbe.response.status,
      organizationMatches: selectorOrganization?.id === orgAId && selectorOrganization.vertical === "HOTEL",
      propertyResolved: Boolean(trainingProperty),
      environment: trainingProperty?.environment ?? null,
      hotelBookingCapability: selectorOrganization?.activeCapabilities?.includes("HOTEL_BOOKING") ?? false,
    };
    browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--no-sandbox"] });
    browserStopped = false;
    const context = await browser.newContext({ viewport: { width: 1280, height: 850 } });
    await context.addCookies(login.cookies.map((value) => {
      const separator = value.indexOf("=");
      return { name: value.slice(0, separator), value: value.slice(separator + 1), url: baseUrl };
    }).filter((entry) => entry.name && entry.value));
    const page = await context.newPage();
    page.setDefaultTimeout(60_000);
    page.setDefaultNavigationTimeout(60_000);
    const pageErrors: string[] = [];
    const navigationPaths: string[] = [];
    const routeResponses: Array<{ path: string; status: number }> = [];
    const consoleErrors: string[] = [];
    const failedRequests: Array<{ path: string; error: string | null }> = [];
    const redirects: Array<{ from: string; to: string }> = [];
    const sanitizePath = (value: string) => {
      try { return new URL(value).pathname.replace(/^\/en\/dashboard\/hotel-operations\/[^/]+\/[^/]+/, "/en/dashboard/hotel-operations/{org}/{property}"); }
      catch { return "[invalid-url]"; }
    };
    const sanitizeText = (value: string) => value
      .replaceAll(orgAId, "[org]")
      .replaceAll(demoPropertyId, "[property]")
      .replaceAll(prefix, "[fixture]")
      .replaceAll(username, "[user]")
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
      .replace(/\b(?:\+?\d[\d\s().-]{7,}\d)\b/g, "[phone]")
      .replace(/([?&](?:token|code|secret|key|state)=)[^&\s]*/gi, "$1[redacted]");
    page.on("pageerror", (error) => pageErrors.push(error.name));
    page.on("framenavigated", (frame) => { if (frame === page.mainFrame()) navigationPaths.push(sanitizePath(frame.url())); });
    page.on("response", (response) => { if (response.url().includes("/accommodations/types") && routeResponses.length < 200) routeResponses.push({ path: sanitizePath(response.url()), status: response.status() }); });
    page.on("console", (message) => { if (message.type() === "error" && consoleErrors.length < 12) consoleErrors.push(sanitizeText(message.text())); });
    page.on("requestfailed", (request) => { if (failedRequests.length < 12) failedRequests.push({ path: sanitizePath(request.url()), error: request.failure()?.errorText ? sanitizeText(request.failure()!.errorText!) : null }); });
    page.on("request", (request) => { const source = request.redirectedFrom(); if (source && redirects.length < 12) redirects.push({ from: sanitizePath(source.url()), to: sanitizePath(request.url()) }); });
    const route = `${baseUrl}/en/dashboard/hotel-operations/${encodeURIComponent(orgAId)}/${encodeURIComponent(demoPropertyId)}/accommodations/types`;
    const startedAt = Date.now();
    let responseStatus: number | null = null;
    let h1Visible = false;
    let failureName: string | null = null;
    try {
      const response = await page.goto(route, { waitUntil: "domcontentloaded", timeout: 60_000 });
      responseStatus = response?.status() ?? null;
      await page.getByRole("heading", { name: "Accommodation Unit Types", level: 1 }).waitFor({ state: "visible", timeout: 60_000 });
      h1Visible = true;
    } catch (error) {
      failureName = error instanceof Error ? error.name : "unknown";
    }
    const bodyExcerpt = sanitizeText((await page.locator("body").innerText().catch(() => "")).slice(0, 600));
    const smokeReport = {
      mode: "production",
      route: "/en/dashboard/hotel-operations/{org}/{property}/accommodations/types",
      status: responseStatus,
      finalPath: sanitizePath(page.url()),
      elapsedMs: Date.now() - startedAt,
      navigationCount: navigationPaths.length,
      firstNavigationPath: navigationPaths[0] ?? null,
      lastNavigationPath: navigationPaths.at(-1) ?? null,
      redirects,
      routeResponseCount: routeResponses.length,
      firstRouteResponses: routeResponses.slice(0, 3),
      lastRouteResponses: routeResponses.slice(-3),
      pageErrors,
      consoleErrors,
      failedRequests,
      authAndPropertyResolution,
      h1Visible,
      failureName,
      bodyExcerpt,
    };
    mkdirSync(join(process.cwd(), ".tmp", "hotel-operations-p0"), { recursive: true });
    writeFileSync(join(process.cwd(), ".tmp", "hotel-operations-p0", "hotel-training-production-smoke.json"), `${JSON.stringify(smokeReport, null, 2)}\n`);
    console.log("HOTEL_TRAINING_TYPES_PRODUCTION_SMOKE", JSON.stringify(smokeReport));
    if (!h1Visible) throw new Error("Production Hotel accommodation types page did not render");
    assert.equal(authAndPropertyResolution.authenticated, true, "production smoke cookie resolves to the seeded synthetic admin");
    assert.equal(authAndPropertyResolution.organizationMatches, true, "selector resolves the expected Hotel organization");
    assert.equal(authAndPropertyResolution.propertyResolved, true, "selector resolves the seeded Training property");
    assert.equal(authAndPropertyResolution.environment, "TRAINING");
    assert.equal(authAndPropertyResolution.hotelBookingCapability, true);
    assert.deepEqual(pageErrors, [], "production Hotel route has no browser runtime errors");
    browserPassed = true;
    testPassed = true;
    stage = "production-training-types-smoke-passed";
    await context.close();
    return;
  }
  const propertyB = await db.hotelProperty.create({ data: { organizationId: ownedOrgIds[1]!, organizationSlug: `${prefix}-b`, slug: `${prefix}-property-b`, name: `${prefix} Property B` } });
  propertyBId = propertyB.id;

  stage = "create-room-type";
  const roomTypeResult = await apiJson<{ roomType: { id: string; slug: string; name: string } }>(`/api/organizations/${orgAId}/hotels/${propertyAId}/room-types`, cookie, "POST", {
    slug: `${prefix}-standard`, name: `${prefix} Standard`, description: "HTTP fixture room type", maxAdults: 2, maxChildren: 1, maxOccupancy: 3, beds: [{ kind: "queen", count: 1 }],
  });
  assert.equal(roomTypeResult.response.status, 201);
  assert.ok(roomTypeResult.data?.roomType.id);
  const roomTypeId = roomTypeResult.data!.roomType.id;

  stage = "create-physical-room";
  const roomResult = await apiJson<{ room: { id: string; code: string } }>(`/api/organizations/${orgAId}/hotels/${propertyAId}/rooms`, cookie, "POST", { roomTypeId, code: `${suffix.slice(0, 5)}-101`, floor: "1" });
  assert.equal(roomResult.response.status, 201);
  assert.ok(roomResult.data?.room.id);
  const secondRoomResult = await apiJson<{ room: { id: string; code: string } }>(`/api/organizations/${orgAId}/hotels/${propertyAId}/rooms`, cookie, "POST", { roomTypeId, code: `${suffix.slice(0, 5)}-102`, floor: "1" });
  assert.equal(secondRoomResult.response.status, 201);
  assert.ok(secondRoomResult.data?.room.id);
  const roomPath = `/api/organizations/${orgAId}/hotels/${propertyAId}/rooms`;
  const roomIds = [roomResult.data!.room.id, secondRoomResult.data!.room.id];
  const setRoomOutOfService = async (roomId: string, isOutOfService: boolean) => {
    const current = await db.hotelRoom.findUnique({ where: { id: roomId }, select: { version: true } });
    assert.ok(current, "physical room fixture must exist before a reviewed status change");
    return apiJson(`${roomPath}/${roomId}`, cookie, "PATCH", { expectedVersion: current.version, isOutOfService, confirmedOperationalReview: true });
  };
  for (const roomId of roomIds) {
    const activate = await setRoomOutOfService(roomId, false);
    assert.equal(activate.response.status, 200, "new physical rooms require an explicit reviewed action before entering service");
  }
  await db.hotelRoomMaintenanceBlock.create({ data: {
    organizationId: orgAId, propertyId: propertyAId, roomId: roomResult.data!.room.id,
    from: new Date("2027-08-08T00:00:00.000Z"), to: new Date("2027-08-10T00:00:00.000Z"),
    reason: "Synthetic browser acceptance maintenance", idempotencyKey: `browser-maintenance-${suffix}`,
    requestFingerprint: `browser-maintenance-fingerprint-${suffix}`, createdBy: managerUserId,
  } });

  stage = "create-cancellation-policy";
  const policyResult = await apiJson<{ policy: { id: string; key: string } }>(`/api/organizations/${orgAId}/hotels/${propertyAId}/cancellation-policies`, cookie, "POST", { key: `${suffix.slice(0, 8)}-preview`, name: `${prefix} Preview cancellation`, freeCancellationCutoffHours: 48, fullCancellationRetention: 0 });
  assert.equal(policyResult.response.status, 201);
  assert.ok(policyResult.data?.policy.id);

  stage = "create-rate-plan-and-nightly-rate";
  const ratePlanResult = await apiJson<{ ratePlan: { id: string; code: string; baseNightlyRate: string } }>(`/api/organizations/${orgAId}/hotels/${propertyAId}/rate-plans`, cookie, "POST", {
    roomTypeId, code: `${suffix.slice(0, 6)}-FLEX`, name: `${prefix} Flexible`, baseNightlyRate: "250000", minNights: 1, isRefundable: true, cancellationPolicyId: policyResult.data!.policy.id,
  });
  assert.equal(ratePlanResult.response.status, 201);
  assert.ok(ratePlanResult.data?.ratePlan.id);
  const ratePlanId = ratePlanResult.data!.ratePlan.id;
  stage = "update-rate-plan-base-nightly-rate";
  const updatedRatePlan = await apiJson<{ ratePlan: { id: string; baseNightlyRate: string } }>(`/api/organizations/${orgAId}/hotels/${propertyAId}/rate-plans/${ratePlanId}`, cookie, "PATCH", {
    baseNightlyRate: "260000",
  });
  assert.equal(updatedRatePlan.response.status, 200);
  assert.equal(updatedRatePlan.data?.ratePlan.id, ratePlanId);
  assert.equal(updatedRatePlan.data?.ratePlan.baseNightlyRate, "260000");
  const from = "2027-06-10";
  const to = "2027-06-12";
  const rateResult = await apiJson<{ nightlyRate: { id: string; nightlyRate: string } }>(`/api/organizations/${orgAId}/hotels/${propertyAId}/rate-plans/${ratePlanId}/nightly-rates`, cookie, "PUT", { from, to, nightlyRate: "275000", minNights: 1 });
  assert.equal(rateResult.response.status, 200);
  assert.ok(rateResult.data?.nightlyRate.id);

  stage = "initialize-inventory-idempotently";
  const initializePath = `/api/organizations/${orgAId}/hotels/${propertyAId}/inventory/initialize`;
  const initBody = { roomTypeId, from, to, allotment: 3, reason: "local HTTP acceptance fixture" };
  const idempotencyKey = `hotel-operations-${suffix}`;
  const initialized = await apiJson<{ inventoryInitialization: { createdCount: number; skippedExistingCount: number; requestedNights: number } }>(initializePath, cookie, "POST", initBody, { "idempotency-key": idempotencyKey });
  assert.equal(initialized.response.status, 201);
  assert.equal(initialized.data?.inventoryInitialization.createdCount, 2);
  assert.equal(initialized.data?.inventoryInitialization.requestedNights, 2);
  const replay = await apiJson<{ inventoryInitialization: { createdCount: number; skippedExistingCount: number } }>(initializePath, cookie, "POST", initBody, { "idempotency-key": idempotencyKey });
  assert.equal(replay.response.status, 201);
  assert.deepEqual(replay.data, initialized.data);

  stage = "operations-reload-and-tenant-isolation";
  const operationsPath = `/api/organizations/${orgAId}/hotels/${propertyAId}/operations?from=${from}&to=${to}`;
  const operations = await apiJson<{ property: { id: string }; range: { nights: number }; roomTypes: Array<{ id: string; rooms: Array<{ id: string }>; physicalCapacity: { configuredRooms: number; sellableRooms: number } }>; ratePlans: Array<{ id: string; baseNightlyRate: string; nightlyRates: Array<{ nightlyRate: string }> }>; inventory: Array<{ roomTypeId: string; allotment: number; available: number }>; cancellationPolicies: Array<{ id: string; isActive: boolean }> }>(operationsPath, cookie);
  assert.equal(operations.response.status, 200);
  assert.equal(operations.data?.property.id, propertyAId);
  assert.equal(operations.data?.range.nights, 2);
  assert.ok(operations.data?.roomTypes.some((roomType) => roomType.id === roomTypeId && roomType.rooms.length === 2), "operations reload includes both configured physical rooms");
  assert.deepEqual(operations.data?.roomTypes.find((roomType) => roomType.id === roomTypeId)?.physicalCapacity, { configuredRooms: 2, sellableRooms: 2 });
  assert.ok(operations.data?.ratePlans.some((plan) => plan.id === ratePlanId && plan.baseNightlyRate === "260000" && plan.nightlyRates.some((rate) => rate.nightlyRate === "275000")));
  assert.equal(operations.data?.inventory.length, 2);
  assert.ok(operations.data?.inventory.every((night) => night.roomTypeId === roomTypeId && night.allotment === 3 && night.available === 2));
  assert.ok(operations.data?.cancellationPolicies.some((policy) => policy.id === policyResult.data!.policy.id && policy.isActive));
  const reloaded = await apiJson<typeof operations.data>(operationsPath, cookie);
  assert.equal(reloaded.response.status, 200);
  assert.deepEqual(reloaded.data, operations.data);

  stage = "manager-configuration-drives-guest-availability-and-quote";
  const repository = new PrismaHotelRepositories(db);
  const guestSearch = await searchPublicHotelAvailability({ scope: { organizationId: orgAId }, propertySlug: `${prefix}-property-a`, query: { propertyId: propertyAId, window: { checkIn: from, checkOut: to }, occupancy: { adults: 2, children: 0, childAges: [] } } }, repository);
  const guestOption = guestSearch?.options.find((option) => option.roomType.id === roomTypeId && option.ratePlan.id === ratePlanId);
  assert.ok(guestOption?.isAvailable, "manager-created inventory and rate must appear in guest availability");
  assert.deepEqual(guestOption.nightlyRates, [275000, 275000], "guest search uses the manager's dated nightly rate, not a silent example price");
  assert.equal(guestOption.availableRoomCount, 2);

  stage = "owner-only-read-only-availability-preview";
  const previewPath = `/api/organizations/${orgAId}/hotels/${propertyAId}/availability-preview?checkIn=${from}&checkOut=${to}&adults=2&children=0`;
  const beforePreview = await readPreviewMutationSnapshot(orgAId);
  const anonymousPreview = await apiJson(previewPath, "");
  assert.equal(anonymousPreview.response.status, 401, "availability preview requires an authenticated owner");
  const invalidDatePreview = await apiJson(`/api/organizations/${orgAId}/hotels/${propertyAId}/availability-preview?checkIn=${from}&checkOut=${from}&adults=2&children=0`, cookie);
  assert.equal(invalidDatePreview.response.status, 422, "same-day check-in and check-out follows the established Hotel validation contract");
  const invalidChildrenPreview = await apiJson(`/api/organizations/${orgAId}/hotels/${propertyAId}/availability-preview?checkIn=${from}&checkOut=${to}&adults=2&children=1&childAges=`, cookie);
  assert.equal(invalidChildrenPreview.response.status, 400, "child occupancy requires one valid age per child");
  assert.equal(invalidChildrenPreview.response.headers.get("cache-control"), "private, no-store", "invalid private preview responses are not cached");
  const crossTenantPreview = await apiJson(`/api/organizations/${ownedOrgIds[1]}/hotels/${propertyBId}/availability-preview?checkIn=${from}&checkOut=${to}&adults=2&children=0`, cookie);
  assert.equal(crossTenantPreview.response.status, 403, "owner authority is scoped to the active tenant and property");
  const managerLogin = await passwordLogin(managerUsername, managerPassword);
  assert.equal(managerLogin.session.user?.role, "MANAGER");
  const managerCookie = cookieHeader(managerLogin.cookies);
  const managerOperations = await apiJson(operationsPath, managerCookie);
  assert.equal(managerOperations.response.status, 200, "manager's existing operational access remains unchanged");
  const managerPreview = await apiJson(previewPath, managerCookie);
  assert.equal(managerPreview.response.status, 403, "a manager may use operations but cannot access owner-only preview");
  const staffLogin = await passwordLogin(staffUsername, staffPassword);
  assert.equal(staffLogin.session.user?.role, membershipOnly ? "CUSTOMER" : "STAFF");
  const staffPreview = await apiJson(previewPath, cookieHeader(staffLogin.cookies));
  assert.equal(staffPreview.response.status, 403, "staff membership cannot access owner-only preview");
  const ownerPreview = await apiJson<{ inventoryReserved: false; nights: string[]; options: Array<{ roomType: { id: string }; ratePlan: { id: string }; nightlyRates: string[]; totalRate: string; availableRoomCount: number; isAvailable: boolean }> }>(previewPath, cookie);
  assert.equal(ownerPreview.response.status, 200);
  assert.equal(ownerPreview.response.headers.get("cache-control"), "private, no-store");
  assert.equal(ownerPreview.data?.inventoryReserved, false);
  assert.deepEqual(ownerPreview.data?.nights, guestSearch?.nights);
  const ownerOption = ownerPreview.data?.options.find((option) => option.roomType.id === roomTypeId && option.ratePlan.id === ratePlanId);
  assert.ok(ownerOption?.isAvailable);
  assert.equal(ownerOption.availableRoomCount, guestOption.availableRoomCount);
  assert.deepEqual(ownerOption.nightlyRates, guestOption.nightlyRates.map(String));
  assert.equal(ownerOption.totalRate, String(guestOption.totalRate));
  const platformLogin = await passwordLogin(platformUsername, platformPassword);
  assert.ok([200, 302].includes(platformLogin.callback.status));
  assert.equal(platformLogin.session.user?.role, "SUPER_ADMIN");
  const platformPreview = await apiJson<typeof ownerPreview.data>(previewPath, cookieHeader(platformLogin.cookies));
  assert.equal(platformPreview.response.status, 200, "verified active platform super-admin may preview an authorized tenant property");

  stage = "audited-additive-hotel-booking-capability-activation";
  const activationPath = `/api/platform/hotel-organizations/${activationOrgId}/booking-capability`;
  const platformCookie = cookieHeader(platformLogin.cookies);
  const activationBeforeRejectedRequests = await db.organizationCapability.findMany({ where: { organizationId: activationOrgId }, orderBy: { key: "asc" } });
  const adminActivation = await apiJson(activationPath, cookie, "POST", { organizationSlug: `${prefix}-activation`, propertyId: activationPropertyId });
  assert.equal(adminActivation.response.status, 403, "organization ADMIN cannot grant platform capabilities");
  const wrongSlugActivation = await apiJson(activationPath, platformCookie, "POST", { organizationSlug: `${prefix}-wrong`, propertyId: activationPropertyId });
  assert.equal(wrongSlugActivation.response.status, 409, "activation fails closed when the confirmed tenant slug differs");
  const wrongPropertyActivation = await apiJson(activationPath, platformCookie, "POST", { organizationSlug: `${prefix}-activation`, propertyId: propertyAId });
  assert.equal(wrongPropertyActivation.response.status, 409, "activation fails closed for a property belonging to another tenant");
  assert.deepEqual(await db.organizationCapability.findMany({ where: { organizationId: activationOrgId }, orderBy: { key: "asc" } }), activationBeforeRejectedRequests, "rejected activation attempts do not mutate capabilities");
  const activationBefore = await db.organizationCapability.findMany({ where: { organizationId: activationOrgId }, orderBy: { key: "asc" } });
  assert.deepEqual(activationBefore.map((row) => row.key), ["HOTEL_WEBSITE"], "fixture begins with the unrelated capability active and HOTEL_BOOKING missing");
  const capabilityResult = await apiJson<{ changed: boolean; auditId: string | null; capabilityId: string; status: string; disabledAt: string | null }>(activationPath, platformCookie, "POST", { organizationSlug: `${prefix}-activation`, propertyId: activationPropertyId });
  assert.equal(capabilityResult.response.status, 200);
  assert.equal(capabilityResult.data?.changed, true);
  assert.equal(capabilityResult.data?.status, "ACTIVE");
  assert.equal(capabilityResult.data?.disabledAt, null);
  assert.ok(capabilityResult.data?.auditId);
  const activationAfter = await db.organizationCapability.findMany({ where: { organizationId: activationOrgId }, orderBy: { key: "asc" } });
  assert.deepEqual(activationAfter.map((row) => row.key), ["HOTEL_BOOKING", "HOTEL_WEBSITE"], "additive activation preserves HOTEL_WEBSITE");
  assert.equal(activationAfter.find((row) => row.key === "HOTEL_WEBSITE")?.status, "ACTIVE");
  assert.equal((await db.organization.findUniqueOrThrow({ where: { id: activationOrgId } })).type, "SHOP", "legacy organization type is unchanged");
  const activationAudit = await db.auditLog.findUniqueOrThrow({ where: { id: capabilityResult.data!.auditId } });
  assert.equal(activationAudit.userId, platformUserId);
  assert.equal(activationAudit.organizationId, activationOrgId);
  const auditCount = await db.auditLog.count({ where: { organizationId: activationOrgId } });
  const idempotentActivation = await apiJson<typeof capabilityResult.data>(activationPath, platformCookie, "POST", { organizationSlug: `${prefix}-activation`, propertyId: activationPropertyId });
  assert.equal(idempotentActivation.response.status, 200);
  assert.equal(idempotentActivation.data?.changed, false);
  assert.equal(await db.auditLog.count({ where: { organizationId: activationOrgId } }), auditCount, "idempotent retry does not duplicate the audit event");

  const publicSearchResponse = await request("/api/hotel/v1/availability/search", hostA, originA, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ property: `${prefix}-property-a`, checkIn: from, checkOut: to, occupancy: { adults: 2, children: 0, childAges: [] } }) });
  assert.notEqual(publicSearchResponse.status, 200, "the owner preview does not bypass the separate public publication/booking gate");
  assert.deepEqual(await readPreviewMutationSnapshot(orgAId), beforePreview, "owner preview performs no inventory, hold, reservation, payment, quote, request, idempotency, allocation, or audit mutations");

  const quoteProperty = await db.hotelProperty.findUniqueOrThrow({ where: { id: propertyAId } });
  const quoteResult = await db.$transaction((tx) => priceHotelStay(tx, quoteProperty, userId, { action: "quote", roomTypeId, ratePlanId, checkIn: from, checkOut: to, adults: 2, childAges: [] }, new Date("2027-01-01T00:00:00.000Z")));
  assert.equal(quoteResult.quote?.totalAmount, "550000", "quote matches the visible nightly rates");
  assert.deepEqual(quoteResult.quote?.nightlyRates, [275000, 275000]);

  stage = "nightly-inventory-difference-across-stay";
  const adjustmentPath = `/api/organizations/${orgAId}/hotels/${propertyAId}/inventory/adjustments`;
  const adjustment = await apiJson(adjustmentPath, cookie, "POST", { roomTypeId, date: "2027-06-11", outOfServiceDelta: 2, reason: "test a single constrained night" }, { "idempotency-key": `hotel-oos-${suffix}` });
  assert.equal(adjustment.response.status, 200, `isolated inventory adjustment should succeed: ${JSON.stringify(adjustment.data)}`);
  const constrainedSearch = await searchPublicHotelAvailability({ scope: { organizationId: orgAId }, propertySlug: `${prefix}-property-a`, query: { propertyId: propertyAId, window: { checkIn: from, checkOut: to }, occupancy: { adults: 2, children: 0, childAges: [] } } }, repository);
  const constrainedOption = constrainedSearch?.options.find((option) => option.roomType.id === roomTypeId && option.ratePlan.id === ratePlanId);
  assert.equal(constrainedOption?.availableRoomCount, 1, "the stay uses the lowest per-night capacity across consecutive nights");
  const constrainedPreview = await apiJson<typeof ownerPreview.data>(previewPath, cookie);
  assert.equal(constrainedPreview.response.status, 200);
  assert.equal(constrainedPreview.data?.options.find((option) => option.roomType.id === roomTypeId && option.ratePlan.id === ratePlanId)?.availableRoomCount, 1, "preview enforces the same multi-night physical capacity minimum as guest search");
  const constrainedQuote = await db.$transaction((tx) => priceHotelStay(tx, quoteProperty, userId, { action: "quote", roomTypeId, ratePlanId, checkIn: from, checkOut: to, adults: 2, childAges: [] }, new Date("2027-01-01T00:00:00.000Z")));
  assert.equal(constrainedQuote.quote?.totalAmount, "550000");

  stage = "physical-out-of-service-and-disabled-room-capacity";
  const disableSecond = await setRoomOutOfService(roomIds[1], true);
  assert.equal(disableSecond.response.status, 200);
  const partialPhysical = await searchPublicHotelAvailability({ scope: { organizationId: orgAId }, propertySlug: `${prefix}-property-a`, query: { propertyId: propertyAId, window: { checkIn: from, checkOut: "2027-06-11" }, occupancy: { adults: 2, children: 0, childAges: [] } } }, repository);
  const partialOption = partialPhysical?.options.find((option) => option.roomType.id === roomTypeId);
  assert.equal(partialOption?.availableRoomCount, 1, "inactive physical capacity constrains the higher aggregate inventory");

  const disableFirst = await setRoomOutOfService(roomIds[0], true);
  assert.equal(disableFirst.response.status, 200);
  const noRooms = await searchPublicHotelAvailability({ scope: { organizationId: orgAId }, propertySlug: `${prefix}-property-a`, query: { propertyId: propertyAId, window: { checkIn: from, checkOut: "2027-06-11" }, occupancy: { adults: 2, children: 0, childAges: [] } } }, repository);
  assert.equal(noRooms?.options.find((option) => option.roomType.id === roomTypeId)?.availableRoomCount, 0, "configured but disabled physical rooms are not treated as legacy unconfigured inventory");
  await assert.rejects(() => db.$transaction((tx) => priceHotelStay(tx, quoteProperty, userId, { action: "quote", roomTypeId, ratePlanId, checkIn: from, checkOut: "2027-06-11", adults: 2, childAges: [] }, new Date("2027-01-01T00:00:00.000Z"))), /No inventory/i);

  const restoreFirst = await setRoomOutOfService(roomIds[0], false);
  assert.equal(restoreFirst.response.status, 200);
  const tenantLeak = await repository.getPhysicalRoomCapacities({ organizationId: ownedOrgIds[1]! }, propertyAId, [roomTypeId]);
  assert.deepEqual(tenantLeak, [], "physical capacity reads remain property and tenant scoped");

  stage = "concurrent-holds-and-room-capacity-serialization";
  const attemptHold = (index: number) => {
    const id = randomUUID(), now = new Date("2027-01-01T00:00:00.000Z");
    return repository.claimInventoryAndCreateHold({ scope: { organizationId: orgAId }, propertyId: propertyAId, roomTypeId, nights: [from], quantity: 1, now, hold: { id, organizationId: orgAId, propertyId: propertyAId, roomTypeId, reference: `H-${index}-${id}`, checkIn: from, checkOut: "2027-06-11", nights: [from], quantity: 1, expiresAt: new Date("2027-01-01T00:15:00.000Z"), status: "ACTIVE", createdAt: now } });
  };
  const racingHolds = await Promise.all([attemptHold(0), attemptHold(1)]);
  assert.equal(racingHolds.filter((result) => result.isClaimed).length, 1, "only one concurrent hold may claim the final physical room");
  const claimedHold = racingHolds.find((result) => result.isClaimed);
  assert.ok(claimedHold?.hold?.id);
  const cannotDisableCommittedRoom = await setRoomOutOfService(roomIds[0], true);
  assert.equal(cannotDisableCommittedRoom.response.status, 422, "manager cannot remove capacity beneath an active hold");
  const released = await repository.releaseHold({ organizationId: orgAId }, claimedHold!.hold!.id, new Date("2027-01-01T00:01:00.000Z"));
  assert.equal(released.isReleased, true);

  const [racingHold, racingRoomDeactivation] = await Promise.all([
    attemptHold(2),
    setRoomOutOfService(roomIds[0], true),
  ]);
  assert.ok(
    (racingHold.isClaimed && racingRoomDeactivation.response.status === 422) ||
      (!racingHold.isClaimed && racingHold.reason === "NO_INVENTORY" && racingRoomDeactivation.response.status === 200),
    "a final-room hold and physical-room deactivation serialize under READ COMMITTED without overselling",
  );
  if (racingHold.isClaimed && racingHold.hold?.id) {
    assert.equal((await repository.releaseHold({ organizationId: orgAId }, racingHold.hold.id, new Date("2027-01-01T00:02:00.000Z"))).isReleased, true);
  } else {
    assert.equal((await setRoomOutOfService(roomIds[0], false)).response.status, 200);
  }

  stage = "missing-inventory-is-not-synthesized";
  const restoreSecondForAutomaticCapacity = await setRoomOutOfService(roomIds[1], false);
  assert.equal(restoreSecondForAutomaticCapacity.response.status, 200);
  const maintenanceRateRange = await apiJson(`/api/organizations/${orgAId}/hotels/${propertyAId}/rate-plans/${ratePlanId}/nightly-rates`, cookie, "PUT", { from: "2027-06-12", to: "2027-06-18", nightlyRate: "275000", minNights: 1 });
  assert.equal(maintenanceRateRange.response.status, 200);
  assert.deepEqual(await db.hotelInventory.findMany({ where: { organizationId: orgAId, propertyId: propertyAId, roomTypeId, date: { gte: new Date("2027-06-12T00:00:00.000Z"), lt: new Date("2027-06-18T00:00:00.000Z") } } }), [], "the automatic-capacity fixture starts without any persisted inventory nights");
  const missingInventoryRange = await searchPublicHotelAvailability({ scope: { organizationId: orgAId }, propertySlug: `${prefix}-property-a`, query: { propertyId: propertyAId, window: { checkIn: "2027-06-12", checkOut: "2027-06-13" }, occupancy: { adults: 2, children: 0, childAges: [] } } }, repository);
  const missingNightOption = missingInventoryRange?.options.find((option) => option.roomType.id === roomTypeId && option.ratePlan.id === ratePlanId);
  assert.equal(missingNightOption?.isAvailable, true, "active physical rooms provide automatic capacity when no inventory row exists");
  assert.equal(missingNightOption?.availableRoomCount, 2);
  const noInventoryQuote = await db.$transaction((tx) => priceHotelStay(tx, quoteProperty, userId, { action: "quote", roomTypeId, ratePlanId, checkIn: "2027-06-12", checkOut: "2027-06-13", adults: 2, childAges: [] }, new Date("2027-01-01T00:00:00.000Z")));
  assert.equal(noInventoryQuote.quote?.totalAmount, "275000", "quote shares automatic physical capacity without requiring an inventory row");

  stage = "automatic-capacity-hold-and-tenant-isolation";
  const automaticHoldDate = "2027-06-13";
  const attemptAutomaticHold = (index: number) => {
    const id = randomUUID(), now = new Date("2027-01-01T00:00:00.000Z");
    return repository.claimInventoryAndCreateHold({ scope: { organizationId: orgAId }, propertyId: propertyAId, roomTypeId, nights: [automaticHoldDate], quantity: 1, now, hold: { id, organizationId: orgAId, propertyId: propertyAId, roomTypeId, reference: `AUTO-${index}-${id}`, checkIn: automaticHoldDate, checkOut: "2027-06-14", nights: [automaticHoldDate], quantity: 1, expiresAt: new Date("2027-01-01T00:15:00.000Z"), status: "ACTIVE", createdAt: now } });
  };
  const automaticHolds = await Promise.all([attemptAutomaticHold(0), attemptAutomaticHold(1), attemptAutomaticHold(2)]);
  assert.equal(automaticHolds.filter((result) => result.isClaimed).length, 2, "concurrent holds on an uninitialized night cannot exceed the two active physical rooms");
  assert.ok(automaticHolds.some((result) => !result.isClaimed && result.reason === "NO_INVENTORY"));
  for (const result of automaticHolds.filter((entry) => entry.isClaimed)) assert.equal((await repository.releaseHold({ organizationId: orgAId }, result.hold!.id, new Date("2027-01-01T00:01:00.000Z"))).isReleased, true);
  const foreignAutomaticHold = await repository.claimInventoryAndCreateHold({ scope: { organizationId: ownedOrgIds[1]! }, propertyId: propertyAId, roomTypeId, nights: [automaticHoldDate], quantity: 1, now: new Date("2027-01-01T00:00:00.000Z"), hold: { id: randomUUID(), organizationId: ownedOrgIds[1]!, propertyId: propertyAId, roomTypeId, reference: `FOREIGN-${suffix}`, checkIn: automaticHoldDate, checkOut: "2027-06-14", nights: [automaticHoldDate], quantity: 1, expiresAt: new Date("2027-01-01T00:15:00.000Z"), status: "ACTIVE", createdAt: new Date("2027-01-01T00:00:00.000Z") } });
  assert.equal(foreignAutomaticHold.isClaimed, false, "automatic capacity never crosses the owning tenant boundary");
  assert.equal(foreignAutomaticHold.reason, "TENANT_MISMATCH");
  assert.deepEqual(await repository.getPhysicalRoomCapacities({ organizationId: ownedOrgIds[1]! }, propertyAId, [roomTypeId]), []);

  stage = "date-scoped-maintenance-capacity";
  const maintenancePath = `/api/organizations/${orgAId}/hotels/${propertyAId}/maintenance`;
  await db.hotelInventory.create({ data: { organizationId: orgAId, propertyId: propertyAId, roomTypeId, date: new Date("2027-06-14T00:00:00.000Z"), allotment: 3, outOfService: 1 } });
  const maintenanceResponse = await apiJson<{ maintenanceBlock: { id: string } }>(maintenancePath, cookie, "POST", { roomId: roomIds[0], from: "2027-06-14", to: "2027-06-15", reason: "Synthetic one-night maintenance capacity check", idempotencyKey: `capacity-maintenance-${suffix}` });
  assert.equal(maintenanceResponse.response.status, 201, `date-scoped maintenance fixture should be created: ${JSON.stringify(maintenanceResponse.data)}`);
  const duringMaintenance = await searchPublicHotelAvailability({ scope: { organizationId: orgAId }, propertySlug: `${prefix}-property-a`, query: { propertyId: propertyAId, window: { checkIn: "2027-06-14", checkOut: "2027-06-16" }, occupancy: { adults: 2, children: 0, childAges: [] } } }, repository);
  const duringMaintenanceOption = duringMaintenance?.options.find((option) => option.roomType.id === roomTypeId && option.ratePlan.id === ratePlanId);
  assert.equal(duringMaintenanceOption?.availableRoomCount, 1, "the stay uses the one-room bottleneck on its first night");
  const outsideMaintenance = await searchPublicHotelAvailability({ scope: { organizationId: orgAId }, propertySlug: `${prefix}-property-a`, query: { propertyId: propertyAId, window: { checkIn: "2027-06-15", checkOut: "2027-06-16" }, occupancy: { adults: 2, children: 0, childAges: [] } } }, repository);
  assert.equal(outsideMaintenance?.options.find((option) => option.roomType.id === roomTypeId)?.availableRoomCount, 2, "the exclusive maintenance end date restores the room on the next night");
  const maintenanceNightSearch = await searchPublicHotelAvailability({ scope: { organizationId: orgAId }, propertySlug: `${prefix}-property-a`, query: { propertyId: propertyAId, window: { checkIn: "2027-06-14", checkOut: "2027-06-15" }, occupancy: { adults: 2, children: 0, childAges: [] } } }, repository);
  const maintenanceNightOption = maintenanceNightSearch?.options.find((option) => option.roomType.id === roomTypeId && option.ratePlan.id === ratePlanId);
  assert.equal(maintenanceNightOption?.availableRoomCount, 1, "maintenance and the corresponding aggregate out-of-service unit count only once on the overlapping night");
  const maintenanceNightQuote = await db.$transaction((tx) => priceHotelStay(tx, quoteProperty, userId, { action: "quote", roomTypeId, ratePlanId, checkIn: "2027-06-14", checkOut: "2027-06-15", adults: 2, childAges: [] }, new Date("2027-01-01T00:00:00.000Z")));
  assert.equal(maintenanceNightQuote.quote?.totalAmount, "275000", "quote remains available within the one remaining physical unit");
  const maintenanceNightHolds = await Promise.all([0, 1].map((index) => {
    const id = randomUUID(), now = new Date("2027-01-01T00:00:00.000Z");
    return repository.claimInventoryAndCreateHold({ scope: { organizationId: orgAId }, propertyId: propertyAId, roomTypeId, nights: ["2027-06-14"], quantity: 1, now, hold: { id, organizationId: orgAId, propertyId: propertyAId, roomTypeId, reference: `MAINT-${index}-${id}`, checkIn: "2027-06-14", checkOut: "2027-06-15", nights: ["2027-06-14"], quantity: 1, expiresAt: new Date("2027-01-01T00:15:00.000Z"), status: "ACTIVE", createdAt: now } });
  }));
  assert.equal(maintenanceNightHolds.filter((result) => result.isClaimed).length, 1, "one-night maintenance constrains concurrent holds to one remaining room");
  for (const result of maintenanceNightHolds.filter((entry) => entry.isClaimed)) assert.equal((await repository.releaseHold({ organizationId: orgAId }, result.hold!.id, new Date("2027-01-01T00:01:00.000Z"))).isReleased, true);
  const releaseMaintenance = await apiJson(`/api/organizations/${orgAId}/hotels/${propertyAId}/maintenance/${maintenanceResponse.data!.maintenanceBlock.id}/release`, cookie, "POST");
  assert.equal(releaseMaintenance.response.status, 200);
  const afterMaintenanceRelease = await searchPublicHotelAvailability({ scope: { organizationId: orgAId }, propertySlug: `${prefix}-property-a`, query: { propertyId: propertyAId, window: { checkIn: "2027-06-14", checkOut: "2027-06-15" }, occupancy: { adults: 2, children: 0, childAges: [] } } }, repository);
  assert.equal(afterMaintenanceRelease?.options.find((option) => option.roomType.id === roomTypeId)?.availableRoomCount, 2, "releasing maintenance restores capacity on the affected night");

  stage = "concurrent-maintenance-and-hold-capacity-serialization";
  const maintenanceRace = apiJson<{ maintenanceBlock: { id: string } }>(maintenancePath, cookie, "POST", { roomId: roomIds[1], from: "2027-06-15", to: "2027-06-16", reason: "Synthetic concurrent maintenance race", idempotencyKey: `maintenance-race-${suffix}` });
  const raceHoldsPromise = Promise.all([0, 1].map((index) => {
    const id = randomUUID(), now = new Date("2027-01-01T00:00:00.000Z");
    return repository.claimInventoryAndCreateHold({ scope: { organizationId: orgAId }, propertyId: propertyAId, roomTypeId, nights: ["2027-06-15"], quantity: 1, now, hold: { id, organizationId: orgAId, propertyId: propertyAId, roomTypeId, reference: `RACE-${index}-${id}`, checkIn: "2027-06-15", checkOut: "2027-06-16", nights: ["2027-06-15"], quantity: 1, expiresAt: new Date("2027-01-01T00:15:00.000Z"), status: "ACTIVE", createdAt: now } });
  }));
  const [raceMaintenanceResult, raceHolds] = await Promise.all([maintenanceRace, raceHoldsPromise]);
  const raceMaintenanceCreated = raceMaintenanceResult.response.status === 201;
  assert.ok(raceMaintenanceCreated || raceMaintenanceResult.response.status === 409, `maintenance race must either reserve the room or conflict: ${raceMaintenanceResult.response.status}`);
  const claimedRaceHolds = raceHolds.filter((result) => result.isClaimed);
  assert.ok(claimedRaceHolds.length + Number(raceMaintenanceCreated) <= 2, "concurrent maintenance and holds never consume more than the two physical rooms");
  if (raceMaintenanceCreated) assert.ok(claimedRaceHolds.length <= 1, "when maintenance wins one room, at most one concurrent hold can claim the other");
  for (const result of claimedRaceHolds) assert.equal((await repository.releaseHold({ organizationId: orgAId }, result.hold!.id, new Date("2027-01-01T00:01:00.000Z"))).isReleased, true);
  if (raceMaintenanceCreated) {
    const raceBlockId = raceMaintenanceResult.data?.maintenanceBlock.id;
    assert.ok(raceBlockId);
    assert.equal((await apiJson(`${maintenancePath}/${raceBlockId}/release`, cookie, "POST")).response.status, 200);
  }

  stage = "maintenance-reservation-conflict-and-tenant-scope";
  const allocatedReservation = await db.hotelReservation.create({ data: {
    organizationId: orgAId, propertyId: propertyAId, roomTypeId, ratePlanId, reference: `MAINT-RES-${suffix}`, idempotencyKey: `maintenance-reservation-${suffix}`, status: "CONFIRMED",
    checkIn: new Date("2027-06-16T00:00:00.000Z"), checkOut: new Date("2027-06-17T00:00:00.000Z"), cancellationPolicyKey: "fixture", cancellationPolicySnapshot: {}, totalAmount: BigInt(275000),
  } });
  await db.hotelReservationRoom.create({ data: { organizationId: orgAId, reservationId: allocatedReservation.id, date: new Date("2027-06-16T00:00:00.000Z"), roomTypeId, roomId: roomIds[0], rate: BigInt(275000) } });
  await db.hotelInventory.create({ data: { organizationId: orgAId, propertyId: propertyAId, roomTypeId, date: new Date("2027-06-16T00:00:00.000Z"), allotment: 3, booked: 1 } });
  const occupiedCapacity = await searchPublicHotelAvailability({ scope: { organizationId: orgAId }, propertySlug: `${prefix}-property-a`, query: { propertyId: propertyAId, window: { checkIn: "2027-06-16", checkOut: "2027-06-17" }, occupancy: { adults: 2, children: 0, childAges: [] } } }, repository);
  assert.equal(occupiedCapacity?.options.find((option) => option.roomType.id === roomTypeId)?.availableRoomCount, 1, "the booked reservation consumes one unit under the physical-room ceiling");
  const blockedMaintenance = await apiJson(maintenancePath, cookie, "POST", { roomId: roomIds[0], from: "2027-06-16", to: "2027-06-17", reason: "Must not overlap an assigned reservation", idempotencyKey: `reservation-conflict-${suffix}` });
  assert.equal(blockedMaintenance.response.status, 409, "maintenance cannot overlap a physical-room reservation");
  const foreignMaintenance = await apiJson(`/api/organizations/${ownedOrgIds[1]}/hotels/${propertyBId}/maintenance`, cookie, "POST", { roomId: roomIds[0], from: "2027-06-16", to: "2027-06-17", reason: "Cross-tenant attempt", idempotencyKey: `foreign-maintenance-${suffix}` });
  assert.equal(foreignMaintenance.response.status, 403, "maintenance writes cannot cross tenant and property scope");

  const crossTenantOperations = await apiJson(`/api/organizations/${ownedOrgIds[1]}/hotels/${propertyBId}/operations?from=${from}&to=${to}`, cookie);
  assert.equal(crossTenantOperations.response.status, 403);
  const crossTenantCreate = await apiJson(`/api/organizations/${ownedOrgIds[1]}/hotels/${propertyBId}/room-types`, cookie, "POST", {
    slug: `${prefix}-foreign`, name: `${prefix} Foreign`, description: "must be denied", maxAdults: 2, maxChildren: 0, maxOccupancy: 2, beds: [{ kind: "queen", count: 1 }],
  });
  assert.equal(crossTenantCreate.response.status, 403);

  stage = "browser-room-type-create-and-reload";
  browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--no-sandbox"] });
  browserStopped = false;
  const context = await browser.newContext({ viewport: { width: 1280, height: 850 } });
  const browserCookies = login.cookies.map((value) => {
    const separator = value.indexOf("=");
    return { name: value.slice(0, separator), value: value.slice(separator + 1), url: baseUrl };
  }).filter((entry) => entry.name && entry.value);
  await context.addCookies(browserCookies);
  const page = await context.newPage();
  page.setDefaultTimeout(60_000); // The first dedicated workspace route compiles after the lightweight overview.
  page.setDefaultNavigationTimeout(120_000); // First dashboard compile is cold in the isolated Next server.
  const pageErrors: string[] = [];
  const pageNavigations: string[] = [];
  const sectionResponses: Array<{ url: string; status: number }> = [];
  const consoleErrors: string[] = [];
  const failedRequests: Array<{ path: string; error: string | null }> = [];
  const redirects: Array<{ from: string; to: string }> = [];
  page.on("pageerror", (error) => pageErrors.push(error.name));
  page.on("framenavigated", (frame) => { if (frame === page.mainFrame()) pageNavigations.push(frame.url()); });
  page.on("response", (response) => { if (response.url().includes("/accommodations/types")) sectionResponses.push({ url: response.url(), status: response.status() }); });
  page.on("console", (message) => { if (message.type() === "error" && consoleErrors.length < 12) consoleErrors.push(message.text()); });
  page.on("requestfailed", (request) => { if (failedRequests.length < 12) failedRequests.push({ path: request.url(), error: request.failure()?.errorText ?? null }); });
  page.on("request", (request) => { const source = request.redirectedFrom(); if (source && redirects.length < 12) redirects.push({ from: source.url(), to: request.url() }); });
  const operationsOverview = await page.goto(`${baseUrl}/en/dashboard/hotel-operations/${orgAId}/${propertyAId}`, { waitUntil: "domcontentloaded" });
  try {
    assert.equal(operationsOverview?.status(), 200);
    await page.getByRole("heading", { name: "Hotel operations" }).waitFor({ state: "visible", timeout: 30_000 });
  } catch (error) {
    console.error("HOTEL_OPERATIONS_OVERVIEW_DIAGNOSTIC", JSON.stringify({
      status: operationsOverview?.status() ?? null,
      route: new URL(page.url()).pathname.replace(orgAId, "{org}").replace(propertyAId, "{property}"),
      headings: await page.getByRole("heading").allTextContents(),
      errors: pageErrors,
    }));
    throw error;
  }
  const propertyTabs = page.getByRole("navigation", { name: "Choose property" });
  assert.equal(await propertyTabs.count(), 0, "Training properties are not exposed in the property selector when only one Operations property is visible");
  assert.equal(await page.getByRole("link", { name: "Demo", exact: true }).count(), 0, "the Training property has no Demo selector link");
  await page.goto(`${baseUrl}/en/dashboard/hotel-operations/${encodeURIComponent(orgAId)}/${encodeURIComponent(demoPropertyId)}`, { waitUntil: "domcontentloaded" });
  await page.waitForURL((url) => url.pathname === `/en/dashboard/hotel-operations/${orgAId}/${demoPropertyId}`, { timeout: 30_000 });
  await page.getByRole("status").filter({ hasText: "This training workspace is separate from real Hotel operations." }).waitFor({ state: "visible", timeout: 30_000 });
  stage = "browser-training-category-management-and-unit-type-create-edit-archive";
  const categoryApiPath = `/api/organizations/${encodeURIComponent(orgAId)}/hotels/${encodeURIComponent(demoPropertyId)}/accommodation-categories?includeArchived=true`;
  const trainingTypesUrl = `${baseUrl}/en/dashboard/hotel-operations/${encodeURIComponent(orgAId)}/${encodeURIComponent(demoPropertyId)}/accommodations/types`;
  const sanitizeTrainingPath = (value: string) => {
    try { return new URL(value).pathname.replace(/^\/en\/dashboard\/hotel-operations\/[^/]+\/[^/]+/, "/en/dashboard/hotel-operations/{org}/{property}"); }
    catch { return "[invalid-url]"; }
  };
  const sanitizeTrainingText = (value: string) => value
    .replaceAll(orgAId, "[org]")
    .replaceAll(demoPropertyId, "[property]")
    .replaceAll(prefix, "[fixture]")
    .replaceAll(username, "[user]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .replace(/\b(?:\+?\d[\d\s().-]{7,}\d)\b/g, "[phone]");
  const trainingNavigationOffset = pageNavigations.length;
  const trainingResponseOffset = sectionResponses.length;
  const trainingPageErrorOffset = pageErrors.length;
  const trainingStartedAt = Date.now();
  stage = "training-auth-and-property-probes";
  const authProbe = await apiJson<{ user?: { id?: string; role?: string } }>("/api/auth/session", cookie);
  const propertyProbe = await apiJson<{
    contractVersion?: number;
    scope?: {
      organization?: { id?: string; vertical?: string; effectiveRole?: string; activeCapabilities?: string[] };
      properties?: Array<{ id?: string; environment?: string }>;
    };
  }>(`/api/organizations/${encodeURIComponent(orgAId)}/hotels/dashboard-properties`, cookie);
  const propertyProbeOrganization = propertyProbe.data?.scope?.organization;
  const resolvedTrainingProperty = propertyProbe.data?.scope?.properties?.find((item) => item.id === demoPropertyId);
  const trainingAuthResolution = {
    sessionStatus: authProbe.response.status,
    authenticated: authProbe.response.status === 200 && authProbe.data?.user?.id === userId,
    role: authProbe.data?.user?.role ?? null,
    selectorStatus: propertyProbe.response.status,
    organizationMatches: propertyProbeOrganization?.id === orgAId && propertyProbeOrganization.vertical === "HOTEL",
    propertyResolved: Boolean(resolvedTrainingProperty),
    environment: resolvedTrainingProperty?.environment ?? null,
    hotelBookingCapability: propertyProbeOrganization?.activeCapabilities?.includes("HOTEL_BOOKING") ?? false,
  };
  stage = "training-unit-types-navigation";
  let trainingPageStatus: number | null = null;
  try {
    const trainingPageResponse = await page.goto(trainingTypesUrl, { waitUntil: "domcontentloaded", timeout: 60_000 });
    trainingPageStatus = trainingPageResponse?.status() ?? null;
    await page.getByRole("heading", { name: "Accommodation Unit Types", level: 1 }).waitFor({ state: "visible", timeout: 60_000 });
  } catch (error) {
    const trainingBodyExcerpt = sanitizeTrainingText((await page.locator("body").innerText().catch(() => "")).slice(0, 600));
    const sanitizedNavigations = pageNavigations.slice(trainingNavigationOffset).map(sanitizeTrainingPath);
    const sanitizedResponses = sectionResponses.slice(trainingResponseOffset).map((response) => ({ path: sanitizeTrainingPath(response.url), status: response.status }));
    console.error("HOTEL_TRAINING_TYPES_RENDER_DIAGNOSTIC", JSON.stringify({
      route: "/en/dashboard/hotel-operations/{org}/{property}/accommodations/types",
      mode: productionSmoke ? "production" : "development",
      status: trainingPageStatus,
      elapsedMs: Date.now() - trainingStartedAt,
      currentPath: sanitizeTrainingPath(page.url()),
      navigationCount: sanitizedNavigations.length,
      firstNavigationPath: sanitizedNavigations[0] ?? null,
      lastNavigationPath: sanitizedNavigations.at(-1) ?? null,
      pageErrors: pageErrors.slice(trainingPageErrorOffset),
      sectionResponseCount: sanitizedResponses.length,
      firstSectionResponses: sanitizedResponses.slice(0, 3),
      lastSectionResponses: sanitizedResponses.slice(-3),
      consoleErrors: consoleErrors.map(sanitizeTrainingText),
      requestFailures: failedRequests.map((item) => ({ path: sanitizeTrainingPath(item.path), error: item.error ? sanitizeTrainingText(item.error) : null })),
      redirects: redirects.map((item) => ({ from: sanitizeTrainingPath(item.from), to: sanitizeTrainingPath(item.to) })),
      authAndPropertyResolution: trainingAuthResolution,
      failureName: error instanceof Error ? error.name : "unknown",
      bodyExcerpt: trainingBodyExcerpt,
    }));
    throw new Error("Training accommodation types route did not render within the 60-second allowance");
  }
  stage = "training-category-list-and-create";
  const trainingCatalog = await apiJson<{ items: Array<{ id: string; key: string | null; kind: "STANDARD" | "CUSTOM"; labels: { fa: string; en: string; ar: string }; version: number; sortOrder: number }> }>(categoryApiPath, cookie);
  assert.equal(trainingCatalog.response.status, 200, "Training can read its property-scoped category catalog");
  const standardRoomCategory = trainingCatalog.data?.items.find((item) => item.key === "ROOM" && item.kind === "STANDARD");
  assert.ok(standardRoomCategory, "a localized standard room category is available as a default");
  await page.getByRole("button", { name: "Manage categories" }).click();
  await page.getByRole("button", { name: "Add custom category" }).click();
  const categoryForm = page.locator("form").filter({ has: page.getByLabel("Category name (FA)") });
  await categoryForm.getByLabel("Category name (FA)").fill(`رده آزمایشی ${suffix.slice(0, 6)}`);
  const trainingCategoryName = `Training category ${suffix.slice(0, 6)}`;
  await categoryForm.getByLabel("Category name (EN)").fill(trainingCategoryName);
  await categoryForm.getByLabel("Category name (AR)").fill(`فئة تدريب ${suffix.slice(0, 6)}`);
  await categoryForm.getByLabel("Display order").fill("90");
  const [categoryCreatedResponse] = await Promise.all([
    page.waitForResponse((response) => response.url().endsWith("/accommodation-categories") && response.request().method() === "POST"),
    categoryForm.getByRole("button", { name: "Save category" }).click(),
  ]);
  assert.equal(categoryCreatedResponse.status(), 201, "Training custom category create succeeds through the scoped UI");
  stage = "training-category-persistence";
  // Verify persistence through the scoped read API after observing the browser write.
  const createdTrainingCatalog = await apiJson<typeof trainingCatalog.data>(categoryApiPath, cookie);
  assert.equal(createdTrainingCatalog.response.status, 200);
  const createdTrainingCategory = createdTrainingCatalog.data?.items.find((item) => item.labels.en === trainingCategoryName);
  assert.ok(createdTrainingCategory?.id);
  const trainingCategoryId = createdTrainingCategory.id;
  assert.equal(createdTrainingCategory.key, null, "custom category identity is its stable id, with no mutable standard key");
  assert.equal(createdTrainingCategory.kind, "CUSTOM");
  const trainingCategoryRow = page.locator(`[data-category-id="${trainingCategoryId}"]`);
  stage = "training-category-edit";
  await trainingCategoryRow.waitFor({ state: "visible" });
  await trainingCategoryRow.getByRole("button", { name: "Edit category" }).click();
  const categoryEditForm = page.locator("form").filter({ has: page.getByLabel("Category name (FA)") });
  await categoryEditForm.getByLabel("Category name (FA)").fill(`رده بازنام‌گذاری‌شده ${suffix.slice(0, 6)}`);
  await categoryEditForm.getByLabel("Category name (EN)").fill(`Renamed training category ${suffix.slice(0, 6)}`);
  await categoryEditForm.getByLabel("Category name (AR)").fill(`فئة تدريب معدلة ${suffix.slice(0, 6)}`);
  await categoryEditForm.getByLabel("Display order").fill("91");
  const renameCategoryResponse = page.waitForResponse((response) => response.url().endsWith(`/accommodation-categories/${trainingCategoryId}`) && response.request().method() === "PATCH");
  await categoryEditForm.getByRole("button", { name: "Save category" }).click();
  assert.equal((await renameCategoryResponse).status(), 200, "category rename and ordering update use its stable id and version");
  const renamedCatalog = await apiJson<{ items: Array<{ id: string; labels: { fa: string; en: string; ar: string }; sortOrder: number; version: number }> }>(categoryApiPath, cookie);
  const renamedCategory = renamedCatalog.data?.items.find((item) => item.id === trainingCategoryId);
  assert.deepEqual(renamedCategory?.labels, { fa: `رده بازنام‌گذاری‌شده ${suffix.slice(0, 6)}`, en: `Renamed training category ${suffix.slice(0, 6)}`, ar: `فئة تدريب معدلة ${suffix.slice(0, 6)}` });
  assert.equal(renamedCategory?.sortOrder, 91);
  const categoryOtherTenantRead = await apiJson(`/api/organizations/${encodeURIComponent(ownedOrgIds[1]!)}/hotels/${encodeURIComponent(demoPropertyId)}/accommodation-categories`, cookie);
  assert.equal(categoryOtherTenantRead.response.status, 403, "the category catalog cannot be read in another tenant scope");
  const categoryOtherTenantWrite = await apiJson(`/api/organizations/${encodeURIComponent(ownedOrgIds[1]!)}/hotels/${encodeURIComponent(demoPropertyId)}/accommodation-categories/${encodeURIComponent(trainingCategoryId)}`, cookie, "PATCH", { expectedVersion: renamedCategory!.version, labels: { fa: "دستکاری", en: "Wrong tenant", ar: "تغيير خاطئ" } });
  assert.equal(categoryOtherTenantWrite.response.status, 403, "the same category id cannot be renamed through another tenant scope");
  const crossPropertyTypeSlug = `${prefix}-cross-property-category`;
  const crossPropertyCategoryAssignment = await apiJson(`/api/organizations/${encodeURIComponent(orgAId)}/hotels/${encodeURIComponent(propertyAId)}/unit-types`, cookie, "POST", {
    slug: crossPropertyTypeSlug, categoryId: trainingCategoryId, name: `${prefix} Cross Property Type`, maxAdults: 1, maxChildren: 0, maxOccupancy: 1,
    beds: [{ kind: "single", count: 1 }], localizedContent: { fa: "نوع آزمایشی", en: "Synthetic type", ar: "نوع تجريبي" },
  });
  assert.ok([403, 404, 422].includes(crossPropertyCategoryAssignment.response.status), "a category id from Training cannot be assigned to an Operations property type");
  assert.equal(await db.hotelRoomType.count({ where: { organizationId: orgAId, propertyId: propertyAId, slug: crossPropertyTypeSlug } }), 0, "cross-property category assignment creates no Operations type");

  const trainingTypeName = `${prefix} Training Suite`;
  const trainingTypeSlug = `${prefix}-training-suite`;
  await page.getByRole("button", { name: "Create unit type" }).click();
  const trainingTypeForm = page.locator("form").filter({ has: page.getByLabel("Short identifier") });
  await trainingTypeForm.getByLabel("Type name").fill(trainingTypeName);
  assert.equal(await trainingTypeForm.getByLabel("Short identifier").inputValue(), trainingTypeSlug, "the suggested Training slug is unique in the current property and editable");
  await trainingTypeForm.getByLabel("Category").selectOption(standardRoomCategory.id);
  await trainingTypeForm.getByLabel("Description", { exact: true }).fill("Synthetic Training unit type");
  await trainingTypeForm.getByLabel("Adult capacity").fill("2");
  await trainingTypeForm.getByLabel(/Child capacity/).fill("1");
  await trainingTypeForm.getByLabel("Total capacity").fill("3");
  await trainingTypeForm.getByLabel("Area (m²)").fill("28");
  await trainingTypeForm.getByRole("button", { name: "Add bed", exact: true }).click();
  await trainingTypeForm.getByLabel("Bed type").last().selectOption("queen");
  await trainingTypeForm.getByLabel("Count", { exact: true }).first().fill("1");
  stage = "training-unit-type-create";
  const [trainingTypeCreate] = await Promise.all([
    page.waitForResponse((response) => response.url().endsWith("/unit-types") && response.request().method() === "POST"),
    trainingTypeForm.getByRole("button", { name: "Save unit type" }).click(),
  ]);
  assert.equal(trainingTypeCreate.status(), 201, "Training type create persists through the UI");
  const trainingTypeList = await apiJson<{ items: Array<{ id: string; slug: string; categoryId: string | null; legacyCategoryValue: string | null }> }>(
    `/api/organizations/${orgAId}/hotels/${demoPropertyId}/unit-types`, cookie,
  );
  assert.equal(trainingTypeList.response.status, 200);
  const trainingType = trainingTypeList.data?.items.find((item) => item.slug === trainingTypeSlug);
  assert.ok(trainingType?.id);
  const trainingTypeId = trainingType.id;
  assert.equal(trainingType.categoryId, standardRoomCategory.id, "standard category assignment uses its stable category id");
  assert.equal(trainingType.legacyCategoryValue, null, "new managed category assignment does not synthesize a legacy string");
  await page.locator(`[data-unit-type-id="${trainingTypeId}"]`).getByRole("button", { name: "Edit type" }).click();
  const trainingTypeEditForm = page.locator("form").filter({ has: page.getByLabel("Type name") });
  await trainingTypeEditForm.getByLabel("Category").selectOption(trainingCategoryId);
  stage = "training-unit-type-reassign";
  const assignTrainingCategoryResponse = page.waitForResponse((response) => response.url().endsWith(`/unit-types/${trainingTypeId}`) && response.request().method() === "PATCH");
  await trainingTypeEditForm.getByRole("button", { name: "Save unit type" }).click();
  assert.equal((await assignTrainingCategoryResponse).status(), 200, "the unit type can be reassigned to the tenant custom category by stable id");
  const trainingTypeAssignment = await db.$queryRaw<Array<{ categoryId: string | null; category: string | null }>>`SELECT "categoryId", "category" FROM "HotelRoomType" WHERE "id"=${trainingTypeId} AND "organizationId"=${orgAId} AND "propertyId"=${demoPropertyId}`;
  assert.equal(trainingTypeAssignment[0]?.categoryId, trainingCategoryId);
  assert.equal(trainingTypeAssignment[0]?.category, null, "category assignment leaves the legacy string unchanged");

  stage = "training-legacy-unit-type-edit";
  const legacyCategoryValue = `Legacy training classification ${suffix.slice(0, 6)}`;
  const legacyTrainingType = await db.hotelRoomType.create({ data: { organizationId: orgAId!, propertyId: demoPropertyId, slug: `${prefix}-legacy-training`, name: `${prefix} Legacy Training Type`, category: legacyCategoryValue, maxAdults: 1, maxChildren: 0, maxOccupancy: 1, beds: [{ kind: "single", count: 1 }] } });
  await page.reload({ waitUntil: "domcontentloaded" });
  const legacyTrainingCard = page.locator(`[data-unit-type-id="${legacyTrainingType.id}"]`);
  await legacyTrainingCard.waitFor({ state: "visible" });
  await legacyTrainingCard.getByRole("button", { name: "Edit type" }).click();
  const legacyEditForm = page.locator("form").filter({ has: page.getByLabel("Type name") });
  assert.match(await legacyEditForm.getByLabel("Category").inputValue(), /__hotel_legacy_category__/);
  await legacyEditForm.getByLabel("Type name").fill(`${prefix} Legacy Training Type Preserved`);
  const legacyEditResponse = page.waitForResponse((response) => response.url().endsWith(`/unit-types/${legacyTrainingType.id}`) && response.request().method() === "PATCH");
  await legacyEditForm.getByRole("button", { name: "Save unit type" }).click();
  assert.equal((await legacyEditResponse).status(), 200, "editing a legacy type does not force a managed category mapping");
  const preservedLegacyType = await db.hotelRoomType.findUnique({ where: { id: legacyTrainingType.id } });
  assert.equal(preservedLegacyType?.category, legacyCategoryValue, "existing legacy category text remains unchanged after a non-category edit");

  stage = "training-physical-unit-create";
  const trainingUnitsUrl = `${baseUrl}/en/dashboard/hotel-operations/${encodeURIComponent(orgAId)}/${encodeURIComponent(demoPropertyId)}/accommodations/units`;
  await page.goto(trainingUnitsUrl, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Accommodation Units", level: 1 }).waitFor({ state: "visible", timeout: 30_000 });
  const trainingUnitCode = `${suffix.slice(0, 5)}-training-unit`;
  const trainingUnitPanel = page.locator("details").filter({ hasText: "Add physical unit" }).first();
  await trainingUnitPanel.locator("summary").click();
  const trainingUnitForm = trainingUnitPanel.locator("form");
  await trainingUnitForm.getByLabel("Unit code").fill(trainingUnitCode);
  await trainingUnitForm.getByLabel("Unit type").selectOption(trainingTypeId);
  const trainingPhysicalUnitResponse = page.waitForResponse((response) => response.url().endsWith("/units") && response.request().method() === "POST");
  await trainingUnitForm.getByRole("button", { name: "Save", exact: true }).click();
  assert.equal((await trainingPhysicalUnitResponse).status(), 201, "Training physical unit can use its assigned managed unit type");
  const trainingUnitCard = page.getByRole("listitem").filter({ hasText: trainingUnitCode });
  await trainingUnitCard.getByText("2 Adults · 1 Children · 3 total").waitFor({ state: "visible" });
  await trainingUnitCard.getByText("28 m² · Inherited from type").waitFor({ state: "visible" });
  await trainingUnitCard.getByText("Beds: 1 × queen", { exact: true }).waitFor({ state: "visible" });
  await page.goto(trainingTypesUrl, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Accommodation Unit Types", level: 1 }).waitFor({ state: "visible", timeout: 30_000 });
  await page.getByRole("button", { name: "Manage categories" }).click();
  stage = "training-category-archive";
  const trainingCategoryBeforeArchive = await apiJson<{ items: Array<{ id: string; version: number; isActive: boolean; archivedAt: string | null; assignedUnitTypeCount: number }> }>(categoryApiPath, cookie);
  const trainingCategoryAssigned = trainingCategoryBeforeArchive.data?.items.find((item) => item.id === trainingCategoryId);
  assert.ok(trainingCategoryAssigned && trainingCategoryAssigned.assignedUnitTypeCount >= 1, "Training category reports its current assignment before archive");
  const trainingCategoryRowForArchive = page.locator(`[data-category-id="${trainingCategoryId}"]`);
  page.once("dialog", (dialog) => void dialog.accept());
  const archiveTrainingCategoryResponse = page.waitForResponse((response) => response.url().endsWith(`/accommodation-categories/${trainingCategoryId}`) && response.request().method() === "DELETE");
  await trainingCategoryRowForArchive.getByRole("button", { name: "Archive" }).click();
  assert.equal((await archiveTrainingCategoryResponse).status(), 200, "assigned Training category archives without deleting its assignments");
  const trainingCategoryAfterArchive = await apiJson<{ items: Array<{ id: string; isActive: boolean; archivedAt: string | null }> }>(categoryApiPath, cookie);
  const archivedTrainingCategory = trainingCategoryAfterArchive.data?.items.find((item) => item.id === trainingCategoryId);
  assert.equal(archivedTrainingCategory?.isActive, false);
  assert.ok(archivedTrainingCategory?.archivedAt);
  const trainingTypeAfterCategoryArchive = await db.$queryRaw<Array<{ categoryId: string | null; category: string | null }>>`SELECT "categoryId", "category" FROM "HotelRoomType" WHERE "id"=${trainingTypeId} AND "organizationId"=${orgAId} AND "propertyId"=${demoPropertyId}`;
  assert.equal(trainingTypeAfterCategoryArchive[0]?.categoryId, trainingCategoryId, "category archive retains the Training unit type relationship");
  assert.equal(trainingTypeAfterCategoryArchive[0]?.category, null, "category archive does not rewrite the legacy category string");
  const trainingCardAfterCategoryArchive = page.locator(`[data-unit-type-id="${trainingTypeId}"]`);
  await trainingCardAfterCategoryArchive.getByText(new RegExp(`Renamed training category.*Archived`)).waitFor({ state: "visible" });
  await page.getByRole("button", { name: "Create unit type" }).click();
  const archivedAssignmentForm = page.locator("form").filter({ has: page.getByLabel("Short identifier") });
  assert.equal(await archivedAssignmentForm.getByLabel("Category").locator(`option[value="${trainingCategoryId}"]`).count(), 0, "archived Training category cannot be newly assigned");
  await archivedAssignmentForm.getByRole("button", { name: "Cancel" }).click();
  page.once("dialog", (dialog) => void dialog.accept());
  stage = "training-unit-type-archive";
  const archiveTrainingTypeResponse = page.waitForResponse((response) => response.url().endsWith(`/unit-types/${legacyTrainingType.id}`) && response.request().method() === "DELETE");
  await page.locator(`[data-unit-type-id="${legacyTrainingType.id}"]`).getByRole("button", { name: "Archive" }).click();
  assert.equal((await archiveTrainingTypeResponse).status(), 200, "Training can archive a legacy unit type without deleting its classification value");
  const archivedLegacyType = await db.hotelRoomType.findUnique({ where: { id: legacyTrainingType.id } });
  assert.equal(archivedLegacyType?.category, legacyCategoryValue);
  assert.ok(archivedLegacyType?.deletedAt);

  stage = "operations-workspace-return";
  const propertySelector = page.getByRole("navigation", { name: "Choose property" });
  assert.equal(await propertySelector.count(), 0, "the Training workspace does not expose a property selector back to Operations");
  const operationalOverviewPath = `/en/dashboard/hotel-operations/${orgAId}/${propertyAId}`;
  const operationalTypePath = `${operationalOverviewPath}/accommodations/types`;
  await page.goto(`${baseUrl}${operationalTypePath}`, { waitUntil: "domcontentloaded" });
  await page.waitForURL((url) => url.pathname === operationalTypePath, { timeout: 30_000 });
  await page.getByRole("heading", { name: "Accommodation Unit Types", level: 1 }).waitFor({ state: "visible", timeout: 30_000 });
  await page.getByRole("link", { name: "Hotel operations", exact: true }).click();
  await page.waitForURL((url) => url.pathname === operationalOverviewPath, { timeout: 30_000 });
  await page.getByRole("heading", { name: "Hotel operations" }).waitFor({ state: "visible", timeout: 30_000 });
  assert.equal(await page.getByRole("link", { name: "Open guest request page" }).getAttribute("href"), `/en/hotel/${orgAId}/${propertyAId}`, "ordinary operational property keeps its existing guest link");
  const uiAmenityKey = `ui-amenity-${suffix.slice(0, 8)}`;
  const uiAmenityLabel = `${prefix} UI verified amenity`;
  const amenitiesPath = `/api/organizations/${orgAId}/hotels/${propertyAId}/amenities`;
  const amenityCreate = await apiJson<{ amenity: { id: string } }>(amenitiesPath, cookie, "POST", { key: uiAmenityKey, label: uiAmenityLabel });
  assert.equal(amenityCreate.response.status, 201, `property amenity fixture should be created before loading Unit Types: ${JSON.stringify(amenityCreate.data)}`);
  const persistedAmenity = await db.hotelAmenity.findFirst({ where: { organizationId: orgAId, propertyId: propertyAId, key: uiAmenityKey } });
  assert.ok(persistedAmenity, "test amenity remains property-scoped");
  const accommodationTypesLink = page.getByRole("link", { name: "Accommodation Unit Types", exact: true });
  assert.equal(await accommodationTypesLink.getAttribute("href"), `/en/dashboard/hotel-operations/${encodeURIComponent(orgAId)}/${encodeURIComponent(propertyAId)}/accommodations/types`, "Hotel sidebar preserves locale, organization and property scope in the unified type workspace link");
  await accommodationTypesLink.click();
  await page.waitForURL((url) => url.pathname.endsWith(`/hotel-operations/${orgAId}/${propertyAId}/accommodations/types`), { timeout: 30_000 });
  try {
    await page.getByRole("heading", { name: "Accommodation Unit Types", level: 1 }).waitFor({ state: "visible", timeout: 60_000 });
  } catch (error) {
    const bodyText = (await page.locator("body").innerText()).slice(0, 1800);
    throw new Error(`Unified Accommodation Unit Types page did not render at ${page.url()}; cause=${error instanceof Error ? error.message : String(error)}; pageErrors=${JSON.stringify(pageErrors)}; navigations=${JSON.stringify(pageNavigations)}; sectionResponses=${JSON.stringify(sectionResponses)}; body=${bodyText}`);
  }
  stage = "operations-category-crud";
  const operationsCategoryApiPath = `/api/organizations/${encodeURIComponent(orgAId)}/hotels/${encodeURIComponent(propertyAId)}/accommodation-categories?includeArchived=true`;
  const operationsCatalogBefore = await apiJson<{ items: Array<{ id: string; key: string | null; kind: string; labels: { fa: string; en: string; ar: string } }> }>(operationsCategoryApiPath, cookie);
  assert.equal(operationsCatalogBefore.response.status, 200);
  assert.equal(operationsCatalogBefore.data?.items.some((item) => item.id === trainingCategoryId), false, "Training custom categories do not appear in the Operations catalog");
  const operationsStandardRoomCategory = operationsCatalogBefore.data?.items.find((item) => item.key === "ROOM" && item.kind === "STANDARD");
  assert.ok(operationsStandardRoomCategory, "Operations has its own property-scoped standard category ID");
  await page.getByRole("button", { name: "Manage categories" }).click();
  await page.getByRole("button", { name: "Add custom category" }).click();
  const operationsCategoryForm = page.locator("form").filter({ has: page.getByLabel("Category name (FA)") });
  await operationsCategoryForm.getByLabel("Category name (FA)").fill(`رده عملیاتی ${suffix.slice(0, 6)}`);
  const operationsCategoryName = `Operations category ${suffix.slice(0, 6)}`;
  await operationsCategoryForm.getByLabel("Category name (EN)").fill(operationsCategoryName);
  await operationsCategoryForm.getByLabel("Category name (AR)").fill(`فئة تشغيل ${suffix.slice(0, 6)}`);
  await operationsCategoryForm.getByLabel("Display order").fill("90");
  const [operationsCategoryCreated] = await Promise.all([
    page.waitForResponse((response) => response.url().endsWith(`/hotels/${encodeURIComponent(propertyAId)}/accommodation-categories`) && response.request().method() === "POST"),
    operationsCategoryForm.getByRole("button", { name: "Save category" }).click(),
  ]);
  assert.equal(operationsCategoryCreated.status(), 201, "Operations creates its own custom category through the same shared workspace");
  const createdOperationsCatalog = await apiJson<typeof operationsCatalogBefore.data>(operationsCategoryApiPath, cookie);
  assert.equal(createdOperationsCatalog.response.status, 200);
  const createdOperationsCategory = createdOperationsCatalog.data?.items.find((item) => item.labels.en === operationsCategoryName);
  assert.ok(createdOperationsCategory?.id);
  const operationsCategoryId = createdOperationsCategory.id;
  assert.notEqual(operationsCategoryId, trainingCategoryId, "custom category identity is property-scoped");
  const operationsCategoryRow = page.locator(`[data-category-id="${operationsCategoryId}"]`);
  await operationsCategoryRow.getByRole("button", { name: "Edit category" }).click();
  const operationsCategoryEditForm = page.locator("form").filter({ has: page.getByLabel("Category name (FA)") });
  await operationsCategoryEditForm.getByLabel("Category name (FA)").fill(`رده عملیاتی ویرایش‌شده ${suffix.slice(0, 6)}`);
  await operationsCategoryEditForm.getByLabel("Category name (EN)").fill(`Updated Operations category ${suffix.slice(0, 6)}`);
  await operationsCategoryEditForm.getByLabel("Category name (AR)").fill(`فئة تشغيل معدلة ${suffix.slice(0, 6)}`);
  await operationsCategoryEditForm.getByLabel("Display order").fill("91");
  const renameOperationsCategoryResponse = page.waitForResponse((response) => response.url().endsWith(`/accommodation-categories/${operationsCategoryId}`) && response.request().method() === "PATCH");
  await operationsCategoryEditForm.getByRole("button", { name: "Save category" }).click();
  assert.equal((await renameOperationsCategoryResponse).status(), 200, "Operations category can be renamed and reordered without changing its id");
  const uiSlug = `${prefix}-ui-deluxe`;
  const uiName = `${prefix} UI Deluxe`;
  await page.getByRole("button", { name: "Create unit type" }).click();
  const roomTypeForm = page.locator("form").filter({ has: page.getByLabel("Short identifier") });
  await roomTypeForm.getByLabel("Short identifier").fill(uiSlug);
  await roomTypeForm.getByLabel("Type name").fill(uiName);
  await roomTypeForm.getByLabel("Category").selectOption(operationsCategoryId);
  await roomTypeForm.getByLabel("Description", { exact: true }).fill("Created through authenticated Hotel operations UI");
  await roomTypeForm.getByLabel("Adult capacity").fill("2");
  await roomTypeForm.getByLabel(/Child capacity/).fill("1");
  await roomTypeForm.getByLabel("Total capacity").fill("3");
  await roomTypeForm.getByLabel("Area (m²)").fill("30");
  const addBed = roomTypeForm.getByRole("button", { name: "Add bed", exact: true });
  await addBed.click();
  await roomTypeForm.getByLabel("Bed type").last().selectOption("queen");
  await roomTypeForm.getByLabel("Count", { exact: true }).first().fill("1");
  await roomTypeForm.getByRole("button", { name: "Save unit type" }).click();
  await page.getByRole("heading", { name: uiName, exact: true }).waitFor({ state: "visible", timeout: 30_000 });
  const persistedUiType = await db.hotelRoomType.findFirst({ where: { organizationId: orgAId, propertyId: propertyAId, slug: uiSlug } });
  assert.ok(persistedUiType, "unified type workspace submission must create a persisted room type");
  assert.equal(persistedUiType.name, uiName);
  assert.equal(persistedUiType.maxOccupancy, 3);
  assert.equal(persistedUiType.sizeSqm, 30);
  assert.deepEqual(persistedUiType.beds, [{ kind: "queen", count: 1 }]);
  const operationsTypeCategory = await db.$queryRaw<Array<{ categoryId: string | null; category: string | null }>>`SELECT "categoryId", "category" FROM "HotelRoomType" WHERE "id"=${persistedUiType.id} AND "organizationId"=${orgAId} AND "propertyId"=${propertyAId}`;
  assert.equal(operationsTypeCategory[0]?.categoryId, operationsCategoryId, "the Operations property assigns only its own stable category id");
  assert.equal(operationsTypeCategory[0]?.category, null, "managed assignment preserves the legacy category field");

  const archiveOpsTypeName = `${prefix} Operations Archive Type`;
  await page.getByRole("button", { name: "Create unit type" }).click();
  const archiveOpsForm = page.locator("form").filter({ has: page.getByLabel("Short identifier") });
  await archiveOpsForm.getByLabel("Type name").fill(archiveOpsTypeName);
  await archiveOpsForm.getByLabel("Adult capacity").fill("1");
  await archiveOpsForm.getByLabel(/Child capacity/).fill("0");
  await archiveOpsForm.getByLabel("Total capacity").fill("1");
  await archiveOpsForm.getByRole("button", { name: "Add bed", exact: true }).click();
  await archiveOpsForm.getByLabel("Bed type").last().selectOption("single");
  const archiveOpsCreateResponse = page.waitForResponse((response) => response.url().endsWith("/unit-types") && response.request().method() === "POST");
  await archiveOpsForm.getByRole("button", { name: "Save unit type" }).click();
  assert.equal((await archiveOpsCreateResponse).status(), 201, "Operations archive fixture unit type is created through the UI");
  await page.getByRole("heading", { name: archiveOpsTypeName, exact: true }).waitFor({ state: "visible" });
  const archiveOpsType = await db.hotelRoomType.findFirst({ where: { organizationId: orgAId, propertyId: propertyAId, name: archiveOpsTypeName } });
  assert.ok(archiveOpsType);
  const archiveOpsCard = page.locator(`[data-unit-type-id="${archiveOpsType.id}"]`);
  page.once("dialog", (dialog) => void dialog.accept());
  const archiveOpsResponse = page.waitForResponse((response) => response.url().endsWith(`/unit-types/${archiveOpsType.id}`) && response.request().method() === "DELETE");
  await archiveOpsCard.getByRole("button", { name: "Archive" }).click();
  assert.equal((await archiveOpsResponse).status(), 200, "Operations can archive a unit type without commitments");
  assert.ok((await db.hotelRoomType.findUnique({ where: { id: archiveOpsType.id } }))?.deletedAt);

  stage = "browser-attach-amenity-to-type-in-unified-types-workspace";
  const uiTypeItem = page.getByRole("listitem").filter({ hasText: uiName });
  await uiTypeItem.getByRole("button", { name: "Edit type" }).click();
  const typeEditor = page.locator("form").filter({ has: page.getByLabel("Type name") });
  const amenityCheckbox = typeEditor.getByLabel(uiAmenityLabel);
  await amenityCheckbox.check();
  assert.equal(await amenityCheckbox.isChecked(), true, "selected amenity checkbox reflects manager input");
  const unexpectedTypePatches: string[] = [];
  const captureTypePatch = (request: import("playwright").Request) => {
    if (request.method() === "PATCH" && request.url().endsWith(`/unit-types/${persistedUiType.id}`)) unexpectedTypePatches.push(request.postData() ?? "");
  };
  page.on("request", captureTypePatch);
  const amenityLinkResponse = page.waitForResponse((response) => response.url().includes(`/room-types/${persistedUiType.id}/amenities`) && response.request().method() === "PUT");
  await typeEditor.getByRole("button", { name: "Save unit type" }).click();
  const amenityLinkResult = await amenityLinkResponse;
  page.off("request", captureTypePatch);
  assert.equal(amenityLinkResult.status(), 200, "room-type amenity association should succeed");
  assert.deepEqual(unexpectedTypePatches, [], "an amenity-only edit does not resend unchanged type fields to the guarded type PATCH");
  const persistedAmenityLink = await db.hotelRoomTypeAmenity.findFirst({ where: { organizationId: orgAId, roomTypeId: persistedUiType.id, amenityId: persistedAmenity.id } });
  assert.ok(persistedAmenityLink, "room-type amenity assignment persists through the management UI");
  const operationsAmenities = await apiJson<{ roomTypes: Array<{ id: string; amenities: Array<{ id: string; label: string }> }> }>(operationsPath, cookie);
  assert.equal(operationsAmenities.response.status, 200);
  assert.ok(operationsAmenities.data?.roomTypes.find((roomType) => roomType.id === persistedUiType.id)?.amenities.some((amenity) => amenity.id === persistedAmenity.id && amenity.label === uiAmenityLabel), "authorized operations reload includes the scoped amenity assignment");

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Accommodation Unit Types", level: 1 }).waitFor({ state: "visible", timeout: 30_000 });
  await page.getByRole("heading", { name: uiName, exact: true }).waitFor({ state: "visible", timeout: 30_000 });
  const persistedAfterReload = await db.hotelRoomType.findFirst({ where: { id: persistedUiType.id, organizationId: orgAId, propertyId: propertyAId } });
  assert.ok(persistedAfterReload, "UI-created room type must survive a full browser reload");
  assert.deepEqual(persistedAfterReload.beds, persistedUiType.beds, "editing amenities preserves the complete bed configuration");
  assert.deepEqual(pageErrors, [], "Hotel operations page must not raise browser runtime errors");

  stage = "browser-unified-unit-create-draft-edit-and-finalize";
  const unitsPath = `/en/dashboard/hotel-operations/${encodeURIComponent(orgAId)}/${encodeURIComponent(propertyAId)}/accommodations/units`;
  await page.goto(`${baseUrl}${unitsPath}`, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Accommodation Units", level: 1 }).waitFor({ state: "visible", timeout: 30_000 });

  const directUnitCode = `${suffix.slice(0, 5)}-ui-direct`;
  const directUnitPanel = page.locator("details").filter({ hasText: "Add physical unit" }).first();
  await directUnitPanel.locator("summary").click();
  const directUnitForm = directUnitPanel.locator("form");
  await directUnitForm.getByLabel("Unit code").fill(directUnitCode);
  await directUnitForm.getByLabel("Unit type").selectOption(persistedUiType.id);
  const directUnitCreateResponse = page.waitForResponse((response) => response.url().endsWith("/units") && response.request().method() === "POST");
  await directUnitForm.getByRole("button", { name: "Save", exact: true }).click();
  assert.equal((await directUnitCreateResponse).status(), 201, "direct physical-unit creation succeeds through the unified UI");
  const directUnit = await db.hotelRoom.findFirst({ where: { organizationId: orgAId, propertyId: propertyAId, code: directUnitCode } });
  assert.ok(directUnit, "direct physical unit persists in the selected property");
  assert.equal(directUnit.isOutOfService, true, "directly created physical units start out of service");
  const directUnitCard = page.getByRole("listitem").filter({ hasText: directUnitCode });
  await directUnitCard.getByText("2 Adults · 1 Children · 3 total").waitFor({ state: "visible" });
  await directUnitCard.getByText("30 m² · Inherited from type").waitFor({ state: "visible" });
  await directUnitCard.getByText("Beds: 1 × queen", { exact: true }).waitFor({ state: "visible" });
  await directUnitCard.getByText(`Unit type amenities: ${uiAmenityLabel}`, { exact: true }).waitFor({ state: "visible" });

  stage = "browser-operations-category-archive-keeps-assignment-and-inheritance";
  await page.goto(`${baseUrl}/en/dashboard/hotel-operations/${encodeURIComponent(orgAId)}/${encodeURIComponent(propertyAId)}/accommodations/types`, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Accommodation Unit Types", level: 1 }).waitFor({ state: "visible", timeout: 30_000 });
  await page.getByRole("button", { name: "Manage categories" }).click();
  const operationsCategoryBeforeArchive = await apiJson<{ items: Array<{ id: string; isActive: boolean; version: number; assignedUnitTypeCount: number }> }>(operationsCategoryApiPath, cookie);
  const assignedOperationsCategory = operationsCategoryBeforeArchive.data?.items.find((item) => item.id === operationsCategoryId);
  assert.ok(assignedOperationsCategory && assignedOperationsCategory.assignedUnitTypeCount >= 1, "Operations category reports its assignment before archive");
  page.once("dialog", (dialog) => void dialog.accept());
  const archiveOperationsCategoryResponse = page.waitForResponse((response) => response.url().endsWith(`/accommodation-categories/${operationsCategoryId}`) && response.request().method() === "DELETE");
  await page.locator(`[data-category-id="${operationsCategoryId}"]`).getByRole("button", { name: "Archive" }).click();
  assert.equal((await archiveOperationsCategoryResponse).status(), 200, "Operations can archive a category while preserving existing assignments");
  const operationsCategoryAfterArchive = await apiJson<{ items: Array<{ id: string; isActive: boolean; archivedAt: string | null }> }>(operationsCategoryApiPath, cookie);
  const archivedOperationsCategory = operationsCategoryAfterArchive.data?.items.find((item) => item.id === operationsCategoryId);
  assert.equal(archivedOperationsCategory?.isActive, false);
  assert.ok(archivedOperationsCategory?.archivedAt);
  const operationsTypeAfterCategoryArchive = await db.$queryRaw<Array<{ categoryId: string | null; category: string | null }>>`SELECT "categoryId", "category" FROM "HotelRoomType" WHERE "id"=${persistedUiType.id} AND "organizationId"=${orgAId} AND "propertyId"=${propertyAId}`;
  assert.equal(operationsTypeAfterCategoryArchive[0]?.categoryId, operationsCategoryId, "Operations category archive keeps the unit type assignment");
  assert.equal(operationsTypeAfterCategoryArchive[0]?.category, null, "Operations category archive leaves legacy classification untouched");
  const operationsTypeCardAfterCategoryArchive = page.locator(`[data-unit-type-id="${persistedUiType.id}"]`);
  await operationsTypeCardAfterCategoryArchive.getByText(new RegExp(`Updated Operations category.*Archived`)).waitFor({ state: "visible" });
  await page.goto(`${baseUrl}${unitsPath}`, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Accommodation Units", level: 1 }).waitFor({ state: "visible", timeout: 30_000 });
  const inheritedUnitAfterCategoryArchive = page.getByRole("listitem").filter({ hasText: directUnitCode });
  await inheritedUnitAfterCategoryArchive.getByText("2 Adults · 1 Children · 3 total").waitFor({ state: "visible" });
  await inheritedUnitAfterCategoryArchive.getByText("30 m² · Inherited from type").waitFor({ state: "visible" });
  await inheritedUnitAfterCategoryArchive.getByText("Beds: 1 × queen", { exact: true }).waitFor({ state: "visible" });

  const manualDraftCode = `${suffix.slice(0, 5)}-ui-draft`;
  const draftPanel = page.locator("details").filter({ hasText: "Create unit draft" }).first();
  await draftPanel.locator("summary").click();
  const draftForm = draftPanel.locator("form");
  await draftForm.getByLabel("Temporary code").fill(manualDraftCode);
  assert.equal(await draftForm.getByLabel("Category").count(), 0, "draft category is inherited from the unit type");
  await draftForm.getByLabel("Unit type").selectOption(persistedUiType.id);
  await draftForm.getByLabel("Floor").fill("1");
  await draftForm.getByLabel("Supplementary description").fill("Initial draft description");
  const draftCreateResponse = page.waitForResponse((response) => response.url().endsWith("/units") && response.request().method() === "POST");
  await draftForm.getByRole("button", { name: "Save", exact: true }).click();
  assert.equal((await draftCreateResponse).status(), 201, "manual unit draft is created through the unified UI");
  let manualDraft = await db.hotelDraftAccommodation.findFirst({ where: { organizationId: orgAId, propertyId: propertyAId, temporaryCode: manualDraftCode } });
  assert.ok(manualDraft, "manual draft persists in the selected property");
  assert.equal(manualDraft.category, persistedUiType.name, "draft category is derived from the selected type when no legacy category is set");
  let manualDraftCard = page.getByRole("listitem").filter({ hasText: manualDraftCode });
  await manualDraftCard.locator("details").locator("summary").click();
  const draftEditForm = manualDraftCard.locator("form").first();
  await draftEditForm.getByLabel("Floor").fill("2");
  await draftEditForm.getByLabel("Supplementary description").fill("Edited draft description");
  const draftEditResponse = page.waitForResponse((response) => response.url().endsWith(`/units/drafts/${manualDraft!.id}`) && response.request().method() === "PATCH");
  await draftEditForm.getByRole("button", { name: "Save changes" }).click();
  assert.equal((await draftEditResponse).status(), 200, "manual draft edits save through the versioned workflow");
  manualDraft = await db.hotelDraftAccommodation.findUnique({ where: { id: manualDraft!.id } });
  assert.equal(manualDraft?.floor, "2");
  assert.equal(manualDraft?.description, "Edited draft description");
  manualDraftCard = page.getByRole("listitem").filter({ hasText: manualDraftCode });
  await manualDraftCard.getByText("Floor: 2").waitFor({ state: "visible" });
  await manualDraftCard.getByText("Edited draft description", { exact: true }).waitFor({ state: "visible" });
  await manualDraftCard.locator("details").locator("summary").click();
  assert.equal(await manualDraftCard.locator("details").evaluate((node) => (node as HTMLDetailsElement).open), true, "draft actions disclosure opens before finalization");
  const finalizeForm = manualDraftCard.locator("form").filter({ has: page.getByRole("heading", { name: "Finalize unit" }) });
  await finalizeForm.waitFor({ state: "visible" });
  await finalizeForm.locator("select").first().waitFor({ state: "visible" });
  const finalizedUnitCode = `${suffix.slice(0, 5)}-ui-final`;
  await finalizeForm.locator("select").first().selectOption(persistedUiType.id);
  await finalizeForm.locator(`input[id="physical-code-${manualDraft!.id}"]`).fill(finalizedUnitCode);
  await finalizeForm.getByLabel("I confirm this physical unit code").check();
  await finalizeForm.getByLabel("Floor").check();
  await finalizeForm.getByLabel("Description").check();
  const finalizeResponse = page.waitForResponse((response) => response.url().endsWith(`/units/drafts/${manualDraft!.id}/finalize`) && response.request().method() === "POST");
  await finalizeForm.getByRole("button", { name: "Finalize unit" }).click();
  assert.equal((await finalizeResponse).status(), 200, "edited manual draft finalizes through the unified UI");
  const finalizedUnit = await db.hotelRoom.findFirst({ where: { organizationId: orgAId, propertyId: propertyAId, code: finalizedUnitCode } });
  assert.ok(finalizedUnit, "finalized draft creates one physical unit");
  assert.equal(finalizedUnit.isOutOfService, true, "finalized drafts start out of service");
  assert.equal(finalizedUnit.floor, "2", "confirmed floor transfers during finalization");
  assert.equal(finalizedUnit.description, "Edited draft description", "confirmed description transfers during finalization");
  manualDraft = await db.hotelDraftAccommodation.findUnique({ where: { id: manualDraft!.id } });
  assert.ok(manualDraft?.promotedRoomId === finalizedUnit.id, "source draft links to its single finalized unit");
  const finalizedUnitCard = page.getByRole("listitem").filter({ hasText: finalizedUnitCode });
  await finalizedUnitCard.getByText("2 Adults · 1 Children · 3 total").waitFor({ state: "visible" });
  await finalizedUnitCard.getByText("30 m² · Inherited from type").waitFor({ state: "visible" });
  await finalizedUnitCard.getByText("Beds: 1 × queen", { exact: true }).waitFor({ state: "visible" });

  await finalizedUnitCard.locator("details").locator("summary").click();
  const finalizedEditForm = finalizedUnitCard.locator("form").first();
  const areaInput = finalizedEditForm.getByLabel("Unit-specific area (m²)");
  await areaInput.fill("42");
  const areaOverrideResponse = page.waitForResponse((response) => response.url().endsWith(`/units/${finalizedUnit!.id}`) && response.request().method() === "PATCH");
  await finalizedEditForm.getByRole("button", { name: "Save changes" }).click();
  assert.equal((await areaOverrideResponse).status(), 200, "unit-specific area override saves independently of type capacity and beds");
  let finalizedUnitRow = await db.hotelRoom.findUnique({ where: { id: finalizedUnit.id } });
  assert.equal(finalizedUnitRow?.sizeSqmOverride, 42);
  const overriddenUnitCard = page.getByRole("listitem").filter({ hasText: finalizedUnitCode });
  await overriddenUnitCard.getByText("42 m² · Set for this unit").waitFor({ state: "visible" });
  await overriddenUnitCard.locator("details").locator("summary").click();
  const resetForm = overriddenUnitCard.locator("form").first();
  await resetForm.getByRole("button", { name: "Reset to type value" }).click();
  const areaResetResponse = page.waitForResponse((response) => response.url().endsWith(`/units/${finalizedUnit.id}`) && response.request().method() === "PATCH");
  await resetForm.getByRole("button", { name: "Save changes" }).click();
  assert.equal((await areaResetResponse).status(), 200, "unit area can reset to inherited type value");
  finalizedUnitRow = await db.hotelRoom.findUnique({ where: { id: finalizedUnit.id } });
  assert.equal(finalizedUnitRow?.sizeSqmOverride, null);
  const resetUnitCard = page.getByRole("listitem").filter({ hasText: finalizedUnitCode });
  await resetUnitCard.getByText("30 m² · Inherited from type").waitFor({ state: "visible" });

  await resetUnitCard.locator("details").locator("summary").click();
  const activationBlock = resetUnitCard.getByLabel("I confirm this unit has been operationally reviewed");
  const activateButton = resetUnitCard.getByRole("button", { name: "Set in service" });
  assert.equal(await activateButton.isDisabled(), true, "activation requires an explicit operational review acknowledgement");
  await activationBlock.check();
  const activationResponse = page.waitForResponse((response) => response.url().endsWith(`/units/${finalizedUnit.id}/operational-status`) && response.request().method() === "PATCH");
  await activateButton.click();
  assert.equal((await activationResponse).status(), 200, "reviewed activation succeeds through its separate action");
  finalizedUnitRow = await db.hotelRoom.findUnique({ where: { id: finalizedUnit.id } });
  assert.equal(finalizedUnitRow?.isOutOfService, false, "explicit activation changes operational status only");

  stage = "browser-source-review-on-demand";
  const sourceDraftCode = `${suffix.slice(0, 5)}-source-draft`;
  const sourceSnapshot = {};
  const sourceDigest = createHash("sha256").update(JSON.stringify(sourceSnapshot)).digest("hex");
  await db.hotelDamoonPhysicalUnitImport.create({ data: {
    id: `source-${suffix.slice(0, 24)}`, organizationId: orgAId, propertyId: propertyAId, sourceCode: sourceDraftCode,
    sourceDigest, category: "Suite", sourceSnapshot, verificationState: "SOURCE_REVIEWED", publicationState: "NOT_PUBLISHED", bookable: false,
  } });
  const sourceDraftPanel = page.locator("details").filter({ hasText: "Create unit draft" }).first();
  if ((await sourceDraftPanel.getAttribute("open")) === null) {
    await sourceDraftPanel.locator("summary").click();
  }
  const sourceDraftForm = sourceDraftPanel.locator("form");
  await sourceDraftForm.getByLabel("Temporary code").waitFor({ state: "visible" });
  await sourceDraftForm.getByLabel("Temporary code").fill(sourceDraftCode);
  assert.equal(await sourceDraftForm.getByLabel("Category").count(), 0, "source-backed draft category is inherited from the unit type");
  await sourceDraftForm.getByLabel("Unit type").selectOption(persistedUiType.id);
  const sourceDraftResponse = page.waitForResponse((response) => response.url().endsWith("/units") && response.request().method() === "POST");
  await sourceDraftForm.getByRole("button", { name: "Save", exact: true }).click();
  assert.equal((await sourceDraftResponse).status(), 201, "eligible source-backed draft can be created through the UI");
  const sourceDraft = await db.hotelDraftAccommodation.findFirst({ where: { organizationId: orgAId, propertyId: propertyAId, temporaryCode: sourceDraftCode } });
  assert.ok(sourceDraft, "source-backed draft is persisted");
  assert.equal(sourceDraft.category, persistedUiType.name, "source-backed draft inherits the selected type category");
  const sourcePrefill = await apiJson<{ draft?: { version?: number } }>(
    `/api/organizations/${orgAId}/hotels/${propertyAId}/draft-accommodations/${sourceDraft.id}/source-prefill`,
    cookie,
    "POST",
    { version: sourceDraft.version },
  );
  assert.equal(sourcePrefill.response.status, 200, "verified source import is bound to the draft before accommodation review");
  const linkedSourceDraft = await db.hotelDraftAccommodation.findUnique({ where: { id: sourceDraft.id } });
  const linkedSourceState = linkedSourceDraft?.sourceFieldReview as { sourceImportId?: string; sourceDigest?: string } | null;
  assert.equal(linkedSourceState?.sourceDigest, sourceDigest, "source prefill records the digest used by the manager review");
  assert.ok(linkedSourceState?.sourceImportId, "source prefill binds the reviewed import record");
  const refreshedSourceList = await apiJson<{ items?: Array<{ kind: string; id: string; maxOccupancy: number | null; source?: { reviewState: string; requiredFields: string[]; pendingFields: string[] } | null }> }>(
    `/api/organizations/${orgAId}/hotels/${propertyAId}/units?kind=ALL&includeArchived=false&active=ALL&operationalStatus=ALL&limit=50`, cookie,
  );
  assert.equal(refreshedSourceList.response.status, 200, "source review state is readable from the scoped unified list");
  const sourceDraftListItem = refreshedSourceList.data?.items?.find((item) => item.kind === "DRAFT" && item.id === sourceDraft.id);
  assert.ok(sourceDraftListItem?.source, "unified list includes the source review state");
  assert.equal(sourceDraftListItem.maxOccupancy, null, "empty source fixture does not invent a draft occupancy");
  assert.equal(sourceDraftListItem.source.reviewState, "REQUIRED");
  assert.deepEqual(sourceDraftListItem.source.requiredFields, ["unitType"], "empty source evidence requires only the selected type confirmation");
  assert.deepEqual(sourceDraftListItem.source.pendingFields, ["unitType"]);
  const unitsReload = page.waitForResponse((response) => new URL(response.url()).pathname.endsWith("/units") && response.request().method() === "GET");
  await page.getByRole("button", { name: "Reload", exact: true }).click();
  assert.equal((await unitsReload).status(), 200, "unified unit list reloads after source prefill");
  const sourceDraftCard = page.getByRole("listitem").filter({ hasText: sourceDraftCode });
  await sourceDraftCard.getByText("Review required", { exact: true }).waitFor({ state: "visible" });
  await sourceDraftCard.locator("details").locator("summary").click();
  const sourceReviewForm = sourceDraftCard.locator("form").filter({ has: page.getByRole("heading", { name: "Review source and type" }) });
  await sourceReviewForm.waitFor({ state: "visible" });
  await sourceReviewForm.locator("select").first().selectOption(persistedUiType.id);
  const sourceReviewResponse = page.waitForResponse((response) => response.url().endsWith(`/units/drafts/${sourceDraft!.id}/review`) && response.request().method() === "POST");
  const saveReview = sourceReviewForm.getByRole("button", { name: "Save review" });
  const sourceReviewConfirmations = sourceReviewForm.locator('fieldset input[type="checkbox"]:not([disabled])');
  for (let index = 0; index < await sourceReviewConfirmations.count(); index++) {
    const confirmation = sourceReviewConfirmations.nth(index);
    if (!await confirmation.isChecked()) await confirmation.check();
  }
  const sourceReviewSelectValue = await sourceReviewForm.locator("select").first().inputValue();
  assert.equal(await saveReview.isEnabled(), true, `manager must be able to save the visible source review; api=${JSON.stringify(sourceDraftListItem.source)}; selectedType=${sourceReviewSelectValue}; reviewForm=${await sourceReviewForm.innerText()}`);
  await saveReview.click();
  const sourceReviewResult = await sourceReviewResponse;
  assert.equal(sourceReviewResult.status(), 200, "manager can explicitly resolve a source-backed type review");
  const reviewedSourceDraft = await db.hotelDraftAccommodation.findUnique({ where: { id: sourceDraft!.id } });
  const reviewRecord = reviewedSourceDraft?.sourceFieldReview as { accommodationReview?: { sourceDigest?: string; roomTypeId?: string; confirmedFields?: string[] } } | null;
  assert.equal(reviewRecord?.accommodationReview?.sourceDigest, sourceDigest);
  assert.equal(reviewRecord?.accommodationReview?.roomTypeId, persistedUiType.id);
  assert.deepEqual(reviewRecord?.accommodationReview?.confirmedFields, ["unitType"]);
  await sourceDraftCard.getByText("Source review complete", { exact: true }).waitFor({ state: "visible" });

  stage = "browser-policy-and-rate-plan-configuration";
  await page.goto(`${baseUrl}/en/dashboard/hotel-operations/${encodeURIComponent(orgAId)}/${encodeURIComponent(propertyAId)}/accommodations/rates`, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Rates and Tariffs", level: 1 }).waitFor({ state: "visible", timeout: 30_000 });
  const policyForm = page.locator("form").filter({ has: page.getByLabel("Cancellation policy key") });
  const uiPolicyKey = `ui-policy-${suffix.slice(0, 8)}`;
  await policyForm.getByLabel("Cancellation policy key").fill(uiPolicyKey);
  await policyForm.getByLabel("Cancellation policy name").fill(`${prefix} UI cancellation`);
  await policyForm.getByLabel("Free cancellation cutoff (hours)").fill("36");
  await policyForm.getByLabel("Late cancellation retention (0 to 1)").fill("0.25");
  await policyForm.getByRole("button", { name: "Create cancellation policy" }).click();
  await page.locator("ul li").filter({ hasText: new RegExp(`${prefix} UI cancellation`) }).waitFor({ state: "visible", timeout: 30_000 });
  const persistedPolicy = await db.hotelCancellationPolicy.findFirst({ where: { organizationId: orgAId, propertyId: propertyAId, key: uiPolicyKey } });
  assert.ok(persistedPolicy, "manager-created cancellation policy persists");
  assert.equal(persistedPolicy.fullCancellationRetention, 2500);
  const uiRateForm = page.locator("form").filter({ has: page.getByLabel("Rate plan code") });
  await uiRateForm.getByLabel("Room type").selectOption({ label: uiName });
  await uiRateForm.getByLabel("Rate plan code").fill(`ui-rate-${suffix.slice(0, 8)}`);
  await uiRateForm.getByLabel("Rate plan name").fill(`${prefix} UI flexible`);
  await uiRateForm.getByLabel("Base nightly rate (Toman)").fill("325000");
  await uiRateForm.getByLabel("Cancellation policies").selectOption(persistedPolicy.id);
  await uiRateForm.getByRole("button", { name: "Create rate plan" }).click();
  await page.locator("ul li").filter({ hasText: new RegExp(`${prefix} UI flexible`) }).waitFor({ state: "visible", timeout: 30_000 });
  const persistedUiRate = await db.hotelRatePlan.findFirst({ where: { organizationId: orgAId, propertyId: propertyAId, code: `ui-rate-${suffix.slice(0, 8)}` } });
  assert.ok(persistedUiRate, "manager-created rate plan persists");
  assert.equal(persistedUiRate.cancellationPolicyId, persistedPolicy.id, "the rate cannot become guest-reservable without an explicitly selected active policy");

  stage = "browser-owner-availability-preview-is-read-only";
  await page.goto(`${baseUrl}/en/dashboard/hotel-operations/${encodeURIComponent(orgAId)}/${encodeURIComponent(propertyAId)}/accommodations/inventory`, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Inventory and Availability", level: 1 }).waitFor({ state: "visible", timeout: 30_000 });
  const rangeSection = page.getByRole("heading", { name: "Date range" }).locator("xpath=ancestor::section[1]");
  const rangeDates = rangeSection.locator('input[type="date"]');
  await rangeDates.nth(0).fill(from);
  await rangeDates.nth(1).fill(to);
  await rangeSection.getByRole("button", { name: "Load range" }).click();
  await page.getByRole("heading", { name: "Guest availability preview (owner only)" }).waitFor({ state: "visible" });
  const beforeBrowserPreview = await readPreviewMutationSnapshot(orgAId);
  await page.getByRole("button", { name: "Check availability and rates" }).click();
  const previewPanel = page.getByRole("region", { name: "Guest availability preview (owner only)" });
  await previewPanel.getByText(`${prefix} Standard`, { exact: true }).waitFor({ state: "visible", timeout: 30_000 });
  const nightlyPriceLines = previewPanel.getByText("Nightly rates: 275000 TOMAN", { exact: true });
  await nightlyPriceLines.first().waitFor({ state: "visible" });
  assert.equal(await nightlyPriceLines.count(), 2, "each stay night shows the actual configured rate");
  await previewPanel.getByText("Stay total: 550000 TOMAN", { exact: true }).waitFor({ state: "visible" });

  let occupancyRequestUrl = "";
  const capturePreviewRequest = (request: import("playwright").Request) => { if (request.url().includes("/availability-preview?")) occupancyRequestUrl = request.url(); };
  page.on("request", capturePreviewRequest);
  await previewPanel.getByLabel("Adults").fill("1");
  await previewPanel.getByLabel("Children").fill("1");
  await previewPanel.getByLabel("Child age 1").fill("7");
  const childOccupancyResponse = page.waitForResponse((response) => response.url().includes("/availability-preview?") && response.status() === 200);
  await page.getByRole("button", { name: "Check availability and rates" }).click();
  await childOccupancyResponse;
  assert.equal(new URL(occupancyRequestUrl).searchParams.get("adults"), "1");
  assert.equal(new URL(occupancyRequestUrl).searchParams.get("children"), "1");
  assert.equal(new URL(occupancyRequestUrl).searchParams.get("childAges"), "7");
  await page.getByText(/Guests: 1 Adults, 1 Children/).waitFor({ state: "visible" });
  page.off("request", capturePreviewRequest);
  await previewPanel.getByLabel("Adults").fill("2");
  await previewPanel.getByLabel("Children").fill("0");
  assert.deepEqual(await readPreviewMutationSnapshot(orgAId), beforeBrowserPreview, "multi-occupancy preview requests remain read-only");

  let signalDelayedResponse: (() => void) | undefined;
  let releaseDelayedResponse: (() => void) | undefined;
  const delayedResponseStarted = new Promise<void>((resolve) => { signalDelayedResponse = resolve; });
  const delayedResponseRelease = new Promise<void>((resolve) => { releaseDelayedResponse = resolve; });
  await page.route("**/availability-preview?*", async (route) => {
    const response = await route.fetch();
    signalDelayedResponse?.();
    await delayedResponseRelease;
    await route.fulfill({ response });
  });
  const delayedPreviewResponse = page.waitForResponse(
    (response) => response.url().includes("/availability-preview?") && response.status() === 200,
  );
  try {
    await Promise.all([
      page.getByRole("button", { name: "Check availability and rates" }).click(),
      Promise.race([
        delayedResponseStarted,
        delayedPreviewResponse.then(() => assert.fail("preview response arrived before the test released it")),
      ]),
    ]);
    await previewPanel.getByLabel("Adults").fill("1");
  } finally {
    releaseDelayedResponse?.();
  }
  await delayedPreviewResponse;
  await page.waitForFunction(() => Array.from(document.querySelectorAll("button")).some((button) => button.textContent?.trim() === "Check availability and rates" && !(button as HTMLButtonElement).disabled));
  assert.equal(await page.getByRole("status", { name: "Result for current configuration" }).count(), 0, "a delayed response for the prior occupancy cannot appear under changed guest inputs");
  await page.unroute("**/availability-preview?*");
  await page.getByRole("button", { name: "Check availability and rates" }).click();
  await previewPanel.getByText(`${prefix} Standard`, { exact: true }).waitFor({ state: "visible", timeout: 30_000 });
  assert.equal(await page.getByRole("status", { name: "Result for current configuration" }).count(), 1, "the new occupancy request renders its matching response");
  await previewPanel.getByLabel("Adults").fill("2");

  let failPreviewOnce = true;
  await page.route("**/availability-preview?*", async (route) => {
    if (failPreviewOnce) {
      failPreviewOnce = false;
      await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "controlled test failure" }) });
      return;
    }
    await route.continue();
  });
  const failedPreviewResponse = page.waitForResponse((response) => response.url().includes("/availability-preview?") && response.status() === 503);
  await page.getByRole("button", { name: "Check availability and rates" }).click();
  await failedPreviewResponse;
  await page.getByRole("alert").filter({ hasText: "Could not load the preview" }).waitFor({ state: "visible" });
  const retriedPreviewResponse = page.waitForResponse((response) => response.url().includes("/availability-preview?") && response.status() === 200);
  await previewPanel.getByRole("button", { name: "Retry preview" }).click();
  await retriedPreviewResponse;
  await previewPanel.getByText(`${prefix} Standard`, { exact: true }).waitFor({ state: "visible", timeout: 30_000 });
  await page.unroute("**/availability-preview?*");
  assert.deepEqual(await readPreviewMutationSnapshot(orgAId), beforeBrowserPreview, "successful, failed, delayed, and retry preview UI requests do not create holds, reservations, payments, or inventory changes");
  const desktopLayout = await page.evaluate(() => ({
    documentFits: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    workspaceDirection: document.querySelector("main")?.getAttribute("dir") ?? document.documentElement.getAttribute("dir"),
  }));
  assert.equal(desktopLayout.documentFits, true, "desktop owner preview has no horizontal overflow");
  assert.equal(desktopLayout.workspaceDirection, "ltr", "English desktop workspace follows its locale direction");

  stage = "browser-fa-manual-reception-reservation-with-public-gates-off";
  await page.goto(`${baseUrl}/fa/hotel-reservations/${orgAId}/${propertyAId}`, { waitUntil: "domcontentloaded" });
  const manualSection = page.getByRole("region", { name: "رزروهای هتل" });
  await manualSection.waitFor({ state: "visible", timeout: 30_000 });
  assert.equal(await manualSection.getAttribute("dir"), "rtl", "manual reception form is Persian-first and RTL");
  const manualProperty = await db.hotelProperty.findUniqueOrThrow({ where: { id: propertyAId }, select: { timezone: true } });
  const arrivalDay = propertyCalendarDate(manualProperty.timezone);
  const nextDay = offsetPropertyDate(arrivalDay, 1);
  const departureDay = offsetPropertyDate(arrivalDay, 2);
  await db.hotelInventory.createMany({ data: [arrivalDay, nextDay].map(date => ({ organizationId: orgAId, propertyId: propertyAId, roomTypeId, date: new Date(date + "T00:00:00Z"), allotment: 2 })), skipDuplicates: true });
  // Wait for client hydration with the real calendar control before interacting
  // with these controlled date fields; a server-rendered input can appear first.
  const datePickers = manualSection.getByRole("button", { name: "تقویم شمسی" });
  await datePickers.nth(0).click();
  const arrivalDialog = manualSection.locator("dialog[open]");
  await arrivalDialog.waitFor({ state: "visible" });
  await arrivalDialog.locator(`button[data-date="${arrivalDay}"]`).click();
  await datePickers.nth(1).click();
  const departureDialog = manualSection.locator("dialog[open]");
  await departureDialog.waitFor({ state: "visible" });
  await departureDialog.locator(`button[data-date="${departureDay}"]`).click();
  await manualSection.getByLabel("نوع اتاق").selectOption(roomTypeId);
  await manualSection.getByLabel("طرح نرخ").selectOption(ratePlanId);
  await manualSection.getByLabel("بزرگسالان").fill("1");
  await manualSection.getByLabel("کودکان").fill("0");
  const manualRoom = await db.hotelRoom.findFirstOrThrow({ where: { id: roomIds[0], organizationId: orgAId, propertyId: propertyAId } });
  await manualSection.getByLabel("اتاق فیزیکی").selectOption(manualRoom.id);
  await manualSection.getByLabel("روش دریافت").selectOption("PHONE");
  await manualSection.getByLabel("نام کامل مهمان 1").fill(`Manual Guest ${suffix.slice(0, 8)}`);
  const manualCreateButton = manualSection.getByRole("button", { name: "ثبت رزرو و تخصیص اتاق" });
  const manualFormState = {
    checkIn: await manualSection.getByLabel("تاریخ ورود").inputValue(),
    checkOut: await manualSection.getByLabel("تاریخ خروج").inputValue(),
    roomType: await manualSection.getByLabel("نوع اتاق").inputValue(),
    ratePlan: await manualSection.getByLabel("طرح نرخ").inputValue(),
    adults: await manualSection.getByLabel("بزرگسالان").inputValue(),
    children: await manualSection.getByLabel("کودکان").inputValue(),
    physicalRoom: await manualSection.getByLabel("اتاق فیزیکی").inputValue(),
    guestName: await manualSection.getByLabel("نام کامل مهمان 1").inputValue(),
    submitDisabled: await manualCreateButton.isDisabled(),
  };
  assert.equal(manualFormState.submitDisabled, false, `valid manual reception form must be enabled: ${JSON.stringify(manualFormState)}`);
  const manualCreateResponse = page.waitForResponse((response) => response.url().includes("/reservations/manual") && response.request().method() === "POST");
  await manualCreateButton.click();
  const manualResponse = await manualCreateResponse;
  assert.equal(manualResponse.status(), 200, "manual reception entry must succeed while public booking gates remain unset");
  await manualSection.getByRole("status").filter({ hasText: "رزرو پذیرش ثبت شد و اتاق تخصیص یافت." }).waitFor({ state: "visible", timeout: 30_000 });
  const manualDbRow = await db.hotelReservation.findFirstOrThrow({ where: { organizationId: orgAId, propertyId: propertyAId, guests: { some: { fullName: `Manual Guest ${suffix.slice(0, 8)}` } } }, include: { nights: true } });
  assert.equal(manualDbRow.status, "CONFIRMED"); assert.equal(manualDbRow.paidAmount, BigInt(0), "manual reception entry never records a payment");
  assert.ok(manualDbRow.nights.every((night) => night.roomId === manualRoom.id), "the selected physical room is assigned on every occupied night");
  const manualAudit = await db.hotelInventoryIdempotency.findFirstOrThrow({ where: { organizationId: orgAId, operationScope: "HOTEL_MANUAL_RESERVATION", resultJson: { path: ["reservationId"], equals: manualDbRow.id } } });
  assert.equal((manualAudit.resultJson as { source?: string }).source, "PHONE", "reservation source is retained in staff-only history");
  const manualItem = manualSection.getByRole("listitem").filter({ hasText: manualDbRow.reference });
  await manualItem.getByRole("button", { name: "ثبت ورود" }).click();
  await manualItem.getByText("ورود ثبت‌شده").waitFor({ state: "visible", timeout: 30_000 });
  await manualItem.getByRole("button", { name: "پیش‌نمایش مبلغ خروج زودهنگام", exact: true }).click();
  await manualItem.getByRole("button", { name: "تأیید مبلغ و ثبت خروج", exact: true }).click();
  await manualItem.getByText("خروج ثبت‌شده").waitFor({ state: "visible", timeout: 30_000 });
  const departedManual = await db.hotelReservation.findUniqueOrThrow({ where: { id: manualDbRow.id }, include: { nights: true } });
  assert.equal(departedManual.checkOut.toISOString().slice(0,10), nextDay);
  assert.equal(departedManual.nights.length, 1);
  assert.ok(departedManual.checkedInAt && departedManual.checkedOutAt);

  stage = "browser-reservation-center-search-details-and-calendar";
  await page.goto(`${baseUrl}/fa/dashboard/hotel-operations/${orgAId}/${propertyAId}/reservations`, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "مرکز رزرواسیون", exact: true }).waitFor({ state: "visible", timeout: 30_000 });
  const center = page.getByRole("region", { name: "مرکز رزرواسیون" });
  const receptionSearch = center.getByRole("searchbox", { name: "جست‌وجوی نام مهمان یا همراه، کد رزرو یا اتاق", exact: true });
  await receptionSearch.fill(`Manual Guest ${suffix.slice(0, 8)}`);
  assert.equal(await receptionSearch.inputValue(), `Manual Guest ${suffix.slice(0, 8)}`);
  const centerItem = center.getByRole("listitem").filter({ hasText: manualDbRow.reference });
  await centerItem.getByRole("button", { name: "جزئیات" }).click();
  const details = page.getByRole("complementary", { name: "جزئیات رزرو انتخاب‌شده" });
  await details.getByRole("heading", { name: "پرونده مهمانان این رزرو", exact: true }).waitFor({ state: "visible" });
  const primaryGuest = details.getByRole("listitem").filter({ hasText: "مهمان اصلی" }).getByText(`Manual Guest ${suffix.slice(0, 8)}`, { exact: true });
  await primaryGuest.waitFor({ state: "visible" });
  await center.getByLabel("فیلتر وضعیت").selectOption("CHECKED_OUT");
  await centerItem.getByText("خروج ثبت‌شده").waitFor({ state: "visible" });

  stage = "property-wide-reception-directory";
  const directoryPath = `/api/organizations/${orgAId}/hotels/${propertyAId}/reservations/directory`;
  const directoryGuestName = `رضا كريمي ${suffix.slice(0, 8)}`;
  const old = await db.hotelReservation.create({ data: {
    organizationId: orgAId, propertyId: propertyAId, roomTypeId, ratePlanId,
    reference: `DIR-OLD-${suffix}`, idempotencyKey: `DIR-OLD-${suffix}`, status: "CHECKED_OUT",
    checkIn: new Date("2020-01-01T00:00:00Z"), checkOut: new Date("2020-01-02T00:00:00Z"),
    totalAmount: BigInt(0), cancellationPolicyKey: "fixture", cancellationPolicySnapshot: {}, createdAt: new Date("2020-01-01T00:00:00Z"),
  } });
  try {
    await db.hotelReservationGuest.create({ data: { organizationId: orgAId, reservationId: old.id, fullName: directoryGuestName, isPrimary: true } });
    const fillers = Array.from({ length: 201 }, (_, i) => ({ organizationId: orgAId, propertyId: propertyAId, roomTypeId, ratePlanId, reference: `DIR-FILL-${suffix}-${i}`, idempotencyKey: `DIR-FILL-${suffix}-${i}`, status: "CHECKED_OUT", checkIn: new Date("2020-02-01T00:00:00Z"), checkOut: new Date("2020-02-02T00:00:00Z"), totalAmount: BigInt(0), cancellationPolicyKey: "fixture", cancellationPolicySnapshot: {}, createdAt: new Date("2020-02-01T00:00:00Z") }));
    await db.hotelReservation.createMany({ data: fillers });
    const contacts = await db.hotelReservation.findMany({ where: { organizationId: orgAId, propertyId: propertyAId, reference: { in: [fillers[0].reference, fillers[1].reference] } }, select: { id: true } });
    assert.equal(contacts.length, 2);
    const fixturePhone = "09123456789";
    const phoneHash = createHash("sha256").update(`${orgAId}:${fixturePhone}`).digest("hex");
    await db.hotelReservationGuest.createMany({ data: contacts.map((row, index) => ({ organizationId: orgAId, reservationId: row.id, fullName: `Contact fixture ${index}`, isPrimary: true, phoneHash })) });
    const before = await readPreviewMutationSnapshot(orgAId);
    type DirectoryResponse = { rows: Array<{ id: string; reference: string; guests: Array<{ fullName: string }> }>; hasMore: boolean; basis?: string };
    const found = await apiJson<DirectoryResponse>(directoryPath, cookie, "POST", { action: "search", query: `کریمی ${suffix.slice(0, 8)}`, page: 1 });
    assert.equal(found.response.status, 200); assert.deepEqual(found.data?.rows.map(row => row.id), [old.id]);
    assert.equal(found.response.headers.get("cache-control"), "private, no-store");
    assert.equal(JSON.stringify(found.data).includes("phoneHash"), false);
    const literal = await apiJson<DirectoryResponse>(directoryPath, cookie, "POST", { action: "search", query: "%_", page: 1 });
    assert.equal(literal.response.status, 200); assert.deepEqual(literal.data?.rows, []);
    const first = await apiJson<DirectoryResponse>(directoryPath, cookie, "POST", { action: "search", query: `DIR-FILL-${suffix}`, page: 1 });
    const second = await apiJson<DirectoryResponse>(directoryPath, cookie, "POST", { action: "search", query: `DIR-FILL-${suffix}`, page: 2 });
    assert.equal(first.data?.rows.length, 25); assert.equal(first.data?.hasMore, true); assert.equal(second.data?.rows.length, 25);
    assert.ok(first.data?.rows.every(row => !second.data?.rows.some(other => other.id === row.id)));
    const history = await apiJson<DirectoryResponse>(directoryPath, cookie, "POST", { action: "history", reservationId: old.id, page: 1 });
    assert.equal(history.data?.basis, "RESERVATION_ONLY"); assert.deepEqual(history.data?.rows.map(row => row.id), [old.id]);
    const phoneResult = await apiJson<DirectoryResponse>(directoryPath, cookie, "POST", { action: "phone", query: "۰۹۱۲۳۴۵۶۷۸۹" });
    assert.equal(phoneResult.response.status, 200); assert.deepEqual(new Set(phoneResult.data?.rows.map(row => row.id)), new Set(contacts.map(row => row.id)));
    assert.equal(JSON.stringify(phoneResult.data).includes(phoneHash), false);
    const contactHistory = await apiJson<DirectoryResponse>(directoryPath, cookie, "POST", { action: "history", reservationId: contacts[0].id });
    assert.equal(contactHistory.response.status, 200); assert.equal(contactHistory.data?.basis, "CONTACT");
    assert.deepEqual(new Set(contactHistory.data?.rows.map(row => row.id)), new Set(contacts.map(row => row.id)));
    const invalid = await apiJson(directoryPath, cookie, "POST", { action: "search", query: "a", page: 401 });
    assert.equal(invalid.response.status, 400);
    const denied = await apiJson(`/api/organizations/${ownedOrgIds[1]}/hotels/${propertyBId}/reservations/directory`, cookie, "POST", { action: "search", query: "DIR" });
    assert.equal(denied.response.status, 403);
    const deniedAnchor = await apiJson(`/api/organizations/${orgAId}/hotels/${demoPropertyId}/reservations/directory`, cookie, "POST", { action: "history", reservationId: old.id });
    assert.equal(deniedAnchor.response.status, 404);
    const directory = center.getByRole("region", { name: "جست‌وجوی کل سوابق هتل" });
    await directory.getByRole("searchbox", { name: "نام، همراه، کد رزرو یا اتاق در کل سوابق" }).fill(old.reference);
    await directory.getByRole("button", { name: "جست‌وجوی سوابق" }).click();
    await directory.getByText(directoryGuestName, { exact: false }).waitFor({ state: "visible" });
    await directory.getByRole("button", { name: "سوابق مرتبط" }).click();
    await directory.getByText("پیوند هویتی قابل اتکا ثبت نشده است؛ فقط همین رزرو نمایش داده می‌شود.", { exact: true }).waitFor({ state: "visible" });
    assert.deepEqual(await readPreviewMutationSnapshot(orgAId), before, "directory requests are read-only");

    stage = "individual-guest-profiles";
    const profilesPath = `/api/organizations/${orgAId}/hotels/${propertyAId}/reservations/guest-profiles`;
    const anchor = await db.hotelReservationGuest.findFirstOrThrow({ where: { organizationId: orgAId, reservationId: old.id, isPrimary: true } });
    const companion = await db.hotelReservationGuest.create({ data: { organizationId: orgAId, reservationId: old.id, fullName: "Independent companion" } });
    const contactGuests = await db.hotelReservationGuest.findMany({ where: { organizationId: orgAId, reservationId: { in: contacts.map(row => row.id) } }, orderBy: { id: "asc" } });
    assert.equal(contactGuests.length, 2);
    type Profile = { id: string; displayName: string; version: number };
    type ProfileResult = { kind: string; profile?: Profile | null; canManage?: boolean; items?: Profile[]; stays?: Array<{ guestId: string; reference: string }> };
    const call = (body: Record<string, unknown>, auth = managerCookie, path = profilesPath) => apiJson<ProfileResult>(path, auth, "POST", body);
    const initial = await call({ action: "guest", guestId: anchor.id });
    assert.equal(initial.response.status, 200); assert.equal(initial.data?.profile, null);
    const missingConsent = await call({ action: "create", guestId: anchor.id, displayName: directoryGuestName });
    assert.equal(missingConsent.response.status, 400);
    const staffDenied = await call({ action: "create", guestId: anchor.id, displayName: directoryGuestName, confirmed: true }, cookieHeader(staffLogin.cookies));
    assert.equal(staffDenied.response.status, 403);
    const staffRead = await call({ action: "guest", guestId: anchor.id }, cookieHeader(staffLogin.cookies));
    assert.equal(staffRead.response.status, 200); assert.equal(staffRead.data?.canManage, false);
    const created = await call({ action: "create", guestId: anchor.id, displayName: directoryGuestName, confirmed: true });
    assert.equal(created.response.status, 200); assert.equal(created.response.headers.get("cache-control"), "private, no-store");
    const profile = created.data?.profile; assert.ok(profile); assert.equal(profile.version, 0);
    const repeated = await call({ action: "create", guestId: anchor.id, displayName: directoryGuestName, confirmed: true });
    assert.equal(repeated.response.status, 409);
    const sameStay = await call({ action: "link", guestId: companion.id, profileId: profile.id, confirmed: true });
    assert.equal(sameStay.response.status, 409);
    const linked = await call({ action: "link", guestId: contactGuests[0].id, profileId: profile.id, confirmed: true });
    assert.equal(linked.response.status, 200);
    const unrelated = await call({ action: "guest", guestId: contactGuests[1].id });
    assert.equal(unrelated.response.status, 200); assert.equal(unrelated.data?.profile, null, "shared phone must not auto-link people");
    const detail = await call({ action: "detail", profileId: profile.id });
    assert.equal(detail.response.status, 200); assert.deepEqual(new Set(detail.data?.stays?.map(row => row.guestId)), new Set([anchor.id, contactGuests[0].id]));
    const crossProperty = await call({ action: "detail", profileId: profile.id }, cookie, `/api/organizations/${orgAId}/hotels/${demoPropertyId}/reservations/guest-profiles`);
    assert.ok([403, 404].includes(crossProperty.response.status));
    const crossTenant = await call({ action: "detail", profileId: profile.id }, cookie, `/api/organizations/${ownedOrgIds[1]}/hotels/${propertyBId}/reservations/guest-profiles`);
    assert.equal(crossTenant.response.status, 403);
    const renamed = await call({ action: "rename", profileId: profile.id, displayName: `Corrected ${suffix}`, expectedVersion: 0, confirmed: true });
    assert.equal(renamed.response.status, 200); assert.equal(renamed.data?.profile?.version, 1);
    const stale = await call({ action: "rename", profileId: profile.id, displayName: "Stale", expectedVersion: 0, confirmed: true });
    assert.equal(stale.response.status, 409);
    const listed = await call({ action: "list", query: `Corrected ${suffix}` });
    assert.equal(listed.response.status, 200); assert.deepEqual(listed.data?.items?.map(item => item.id), [profile.id]);
    const unlinked = await call({ action: "unlink", guestId: contactGuests[0].id, profileId: profile.id, confirmed: true });
    assert.equal(unlinked.response.status, 200);
    const afterUnlink = await call({ action: "detail", profileId: profile.id });
    assert.deepEqual(afterUnlink.data?.stays?.map(row => row.guestId), [anchor.id]);
    assert.equal((await db.hotelReservationGuest.findUniqueOrThrow({ where: { id: anchor.id } })).fullName, directoryGuestName);
    assert.equal(await db.auditLog.count({ where: { organizationId: orgAId, entityType: "HotelGuestProfile", entityId: profile.id } }), 4);
    assert.deepEqual(await readPreviewMutationSnapshot(orgAId), before, "profile commands must not mutate reservations, capacity or payments");
    await directory.getByRole("button", { name: "پرونده فردی", exact: true }).click();
    const profilePanel = directory.getByRole("region", { name: "پرونده مستقل مهمان" });
    await profilePanel.getByRole("button", { name: "بررسی پرونده این مهمان" }).click();
    await profilePanel.getByText(`Corrected ${suffix}`, { exact: false }).waitFor({ state: "visible" });
    await profilePanel.getByRole("button", { name: "مشاهده پرونده" }).click();
    await profilePanel.getByText("اقامت‌های متصل به این فرد", { exact: true }).waitFor({ state: "visible" });
    await profilePanel.getByRole("button", { name: "بستن پرونده" }).click();

  } finally {
    await db.hotelGuestProfile.deleteMany({ where: { organizationId: orgAId, propertyId: propertyAId } });
    await db.hotelReservation.deleteMany({ where: { organizationId: orgAId, propertyId: propertyAId, reference: { startsWith: `DIR-FILL-${suffix}-` } } });
    await db.hotelReservation.deleteMany({ where: { organizationId: orgAId, propertyId: propertyAId, id: old.id } });
  }

  const calendar = page.getByRole("region", { name: "تقویم اشغال اتاق‌ها" });
  await calendar.getByLabel("تاریخ شروع").fill("2027-08-08");
  await calendar.getByRole("button", { name: "تقویم شمسی", exact: true }).click();
  const jalaliDialog = page.getByRole("dialog", { name: "تقویم شمسی", exact: true });
  await jalaliDialog.waitFor({ state: "visible" });
  assert.equal(await jalaliDialog.locator('button[data-date="2027-08-08"]').getAttribute("aria-pressed"), "true");
  await jalaliDialog.locator('button[data-date="2027-08-07"]').click();
  assert.equal(await calendar.getByLabel("تاریخ شروع").inputValue(), "2027-08-07", "Jalali selection preserves Gregorian ISO date");
  await calendar.getByRole("button", { name: "تقویم شمسی", exact: true }).click();
  await jalaliDialog.locator('button[data-date="2027-08-08"]').click();
  assert.equal(await calendar.getByLabel("تاریخ شروع").inputValue(), "2027-08-08");
  await calendar.getByRole("cell").filter({ hasText: "تعمیرات" }).first().waitFor({ state: "visible", timeout: 30_000 });
  await calendar.getByRole("row").filter({ hasText: manualRoom.code }).waitFor({ state: "visible" });
  assert.equal(await calendar.getAttribute("dir"), "rtl", "the reservation calendar uses Persian RTL presentation");
  for (const locale of ["en", "ar"] as const) {
    const dashboardResponsePromise = page.waitForResponse((response) => response.url().endsWith(`/api/organizations/${orgAId}/hotels/${propertyAId}/dashboard`) && response.request().method() === "GET");
    const initialArrivalsQueueResponsePromise = page.waitForResponse((response) => response.url().includes(`/api/organizations/${orgAId}/hotels/${propertyAId}/reservations/daily-queue?`) && new URL(response.url()).searchParams.get("queue") === "ARRIVALS" && response.request().method() === "GET");
    await page.goto(`${baseUrl}/${locale}/dashboard/hotel-operations/${orgAId}/${propertyAId}/reservations`, { waitUntil: "domcontentloaded" });
    const dashboardResponse = await dashboardResponsePromise;
    assert.equal(dashboardResponse.status(), 200, `${locale} reservation center loads the authorized daily metrics API`);
    const dashboardRead = await apiJson<{ metrics: Record<string, { state: "AVAILABLE" | "UNAVAILABLE"; value?: number; unit: string }> }>(
      new URL(dashboardResponse.url()).pathname, cookie,
    );
    assert.equal(dashboardRead.response.status, 200);
    const dashboard = dashboardRead.data;
    assert.ok(dashboard);
    await page.locator("main > div").first().getByRole("heading", { name: locale === "en" ? "Reservation center" : "مركز الحجوزات", exact: true }).waitFor({ state: "visible", timeout: 30_000 });
    const localizedCenter = page.getByRole("region", { name: locale === "en" ? "Reservation center" : "مركز الحجوزات" });
    assert.equal(await localizedCenter.getAttribute("dir"), locale === "en" ? "ltr" : "rtl", `${locale} reservation center uses the expected direction`);
    const dailyLabels = locale === "en"
      ? { arrivals: "Arrivals today", departures: "Departures today", inHouse: "In-house guests", outOfService: "Out-of-service rooms" }
      : { arrivals: "وصول اليوم", departures: "مغادرة اليوم", inHouse: "الضيوف المقيمون", outOfService: "الغرف خارج الخدمة" };
    for (const key of ["arrivals", "departures", "inHouse", "outOfService"] as const) {
      const metricLabel = dailyLabels[key];
      const metricCard = page.getByText(metricLabel, { exact: true }).locator("..");
      const displayedMetric = await metricCard.locator("dd").innerText();
      const apiMetric = dashboard.metrics[key];
      if (apiMetric.state === "AVAILABLE") {
        assert.ok(displayedMetric.includes(new Intl.NumberFormat(locale).format(apiMetric.value!)), `${locale} ${key} matches its property-scoped API value`);
      } else {
        assert.ok(displayedMetric.includes(locale === "en" ? "Unavailable" : "غير متاح"), `${locale} ${key} remains unavailable instead of being displayed as zero`);
      }
    }
    const queueTitle = locale === "en" ? "Today’s reception queues" : "قوائم الاستقبال اليوم";
    const queueRegion = page.getByRole("region", { name: queueTitle, exact: true });
    const queueTabLabels = locale === "en"
      ? { ARRIVALS: "Arrivals today", DEPARTURES: "Departures today", IN_HOUSE: "In-house guests" }
      : { ARRIVALS: "وصول اليوم", DEPARTURES: "مغادرة اليوم", IN_HOUSE: "الضيوف المقيمون" };
    const assertQueueResponse = async (response: Awaited<ReturnType<typeof page.waitForResponse>>, queue: "ARRIVALS" | "DEPARTURES" | "IN_HOUSE") => {
      assert.equal(response.status(), 200, `${locale} ${queue} queue is available for the selected property`);
      const { pathname, search } = new URL(response.url());
      const queueRead = await apiJson<{
        contractVersion: number; queue: string; businessDate: string; timezone: string;
        items: Array<{ status: string; checkIn: string; checkOut: string }>;
        nextCursor: string | null;
      }>(`${pathname}${search}`, cookie);
      assert.equal(queueRead.response.status, 200);
      const body = queueRead.data;
      assert.ok(body);
      assert.equal(body.contractVersion, 1);
      assert.equal(body.queue, queue);
      assert.match(body.businessDate, /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(body.timezone.length > 0);
      assert.ok(body.items.length <= 50, "daily queues remain bounded");
      for (const item of body.items) {
        if (queue === "ARRIVALS") assert.equal(item.status, "CONFIRMED");
        if (queue === "DEPARTURES") assert.equal(item.status, "CHECKED_IN");
        if (queue === "IN_HOUSE") assert.equal(item.status, "CHECKED_IN");
        if (queue === "ARRIVALS") assert.equal(item.checkIn, body.businessDate);
        if (queue === "DEPARTURES") assert.equal(item.checkOut, body.businessDate);
        if (queue === "IN_HOUSE") assert.ok(item.checkIn <= body.businessDate && item.checkOut > body.businessDate);
      }
      return body;
    };
    const arrivalsBodyPromise = initialArrivalsQueueResponsePromise.then((response) => assertQueueResponse(response, "ARRIVALS"));
    await queueRegion.waitFor({ state: "visible", timeout: 30_000 });
    await queueRegion.getByRole("tab", { name: queueTabLabels.ARRIVALS, exact: true }).waitFor({ state: "visible" });
    const arrivalsBody = await arrivalsBodyPromise;
    assert.ok(arrivalsBody.timezone.length > 0);
    for (const queue of ["DEPARTURES", "IN_HOUSE"] as const) {
      const responsePromise = page.waitForResponse((response) => response.url().includes(`/api/organizations/${orgAId}/hotels/${propertyAId}/reservations/daily-queue?`) && new URL(response.url()).searchParams.get("queue") === queue && response.request().method() === "GET");
      await queueRegion.getByRole("tab", { name: queueTabLabels[queue], exact: true }).click();
      const queueBody = await assertQueueResponse(await responsePromise, queue);
      assert.equal(await queueRegion.getByRole("tab", { name: queueTabLabels[queue], exact: true }).getAttribute("aria-selected"), "true");
      assert.equal(queueBody.queue, queue);
    }
    await queueRegion.getByRole("tab", { name: queueTabLabels.ARRIVALS, exact: true }).click();
    if (arrivalsBody.nextCursor) {
      const nextPagePromise = page.waitForResponse((response) => response.url().includes(`/api/organizations/${orgAId}/hotels/${propertyAId}/reservations/daily-queue?`) && new URL(response.url()).searchParams.get("queue") === "ARRIVALS" && new URL(response.url()).searchParams.has("cursor") && response.request().method() === "GET");
      await queueRegion.getByRole("button", { name: locale === "en" ? "Load more" : "تحميل المزيد", exact: true }).click();
      const nextPage = await assertQueueResponse(await nextPagePromise, "ARRIVALS");
      assert.equal(nextPage.businessDate, arrivalsBody.businessDate, "cursor pages retain the same property business date");
      assert.equal(nextPage.timezone, arrivalsBody.timezone, "cursor pages retain the same property timezone");
    }
    const dashboardPanelTitle = locale === "en" ? "Today’s operations" : "عمليات اليوم";
    const dashboardPanel = page.locator("#hotel-daily-operations");
    await dashboardPanel.getByRole("heading", { name: dashboardPanelTitle, exact: true }).waitFor({ state: "visible" });
    const refreshLabel = locale === "en" ? "Refresh" : "تحديث";
    const dashboardRefresh = page.waitForResponse((response) => response.url().endsWith(`/api/organizations/${orgAId}/hotels/${propertyAId}/dashboard`) && response.request().method() === "GET");
    await dashboardPanel.getByRole("button", { name: refreshLabel, exact: true }).click();
    assert.equal((await dashboardRefresh).status(), 200, `${locale} daily metrics can be refreshed independently`);
    await page.waitForFunction(() => {
      const refreshButton = document.querySelector<HTMLButtonElement>("#hotel-daily-operations button");
      return refreshButton !== null && !refreshButton.disabled;
    });
    const receptionRefresh = page.waitForResponse((response) => response.url().endsWith(`/api/organizations/${orgAId}/hotels/${propertyAId}/dashboard`) && response.request().method() === "GET");
    await page.evaluate(([organizationId, propertyId]) => window.dispatchEvent(new CustomEvent("hotel:reservation-center:refresh", { detail: { organizationId, propertyId } })), [orgAId, propertyAId]);
    assert.equal((await receptionRefresh).status(), 200, `${locale} reception workflow refresh events update daily metrics for their property`);
    const localizedSearchName = locale === "en" ? "Search guest, companion, reference or room" : "البحث عن الضيف أو المرافق أو المرجع أو الغرفة";
    await localizedCenter.getByRole("searchbox", { name: localizedSearchName, exact: true }).waitFor({ state: "visible" });
    await page.getByRole("region", { name: locale === "en" ? "Room occupancy calendar" : "تقويم إشغال الغرف" }).waitFor({ state: "visible", timeout: 30_000 });
  }
  stage = "group-reservation-atomic-creation-replay-and-isolation";
  // The earlier physical-capacity scenario deliberately leaves the second room out of service.
  // Restore it only here, after all single-room scenarios, before taking the group mutation baseline.
  const restoreSecondForGroup = await setRoomOutOfService(roomIds[1], false);
  assert.equal(restoreSecondForGroup.response.status, 200, `restore second group fixture room: ${JSON.stringify(restoreSecondForGroup.data)}`);
  assert.equal(await db.hotelRoom.count({ where: { id: { in: roomIds }, organizationId: orgAId, propertyId: propertyAId, roomTypeId, isActive: true, deletedAt: null, isOutOfService: false } }), 2, "both group fixture rooms must be sellable");
  const groupPath = `/api/organizations/${orgAId}/hotels/${propertyAId}/reservations/groups`;
  const groupDay = offsetPropertyDate(propertyCalendarDate(manualProperty.timezone), 45);
  const groupEnd = offsetPropertyDate(groupDay, 1);
  await db.hotelInventory.createMany({ data: [{ organizationId: orgAId, propertyId: propertyAId, roomTypeId, date: new Date(groupDay + "T00:00:00Z"), allotment: 2 }], skipDuplicates: true });
  const groupRooms = [...roomIds].sort().map((roomId, index) => ({ roomId, roomTypeId, ratePlanId, source: "RECEPTION", adults: 1, childAges: [], guests: [{ fullName: `Group Guest ${suffix} ${index}`, isPrimary: true }] }));
  const groupBody = { name: `Group ${suffix}`, checkIn: groupDay, checkOut: groupEnd, rooms: groupRooms };
  const groupKey = `group-${suffix}`;
  const beforeGroup = await readPreviewMutationSnapshot(orgAId);
  const duplicate = await apiJson(groupPath, cookie, "POST", { ...groupBody, rooms: [groupRooms[0], groupRooms[0]] }, { "idempotency-key": `duplicate-${suffix}` });
  assert.equal(duplicate.response.status, 422);
  const badGroup = await apiJson(groupPath, cookie, "POST", { ...groupBody, rooms: [groupRooms[0], { ...groupRooms[1], ratePlanId: `missing-${suffix}` }] }, { "idempotency-key": `rollback-${suffix}` });
  assert.equal(badGroup.response.status, 422, "second room failure must reject the entire group");
  assert.deepEqual(badGroup.data, { error: "Room, rate plan or currency not available" }, "the second room must fail for the intended invalid rate plan");
  assert.deepEqual(await readPreviewMutationSnapshot(orgAId), beforeGroup, "partial groups leave no holds, reservations, allocations, audit rows or inventory writes");
  type GroupReceipt = { groupReference: string; members: Array<{ reservationId: string; reference: string; totalAmount: string }> };
  const bookedGroup = await apiJson<GroupReceipt>(groupPath, cookie, "POST", groupBody, { "idempotency-key": groupKey });
  assert.equal(bookedGroup.response.status, 200, `group booking failed: ${JSON.stringify(bookedGroup.data)}`); assert.equal(bookedGroup.data?.members.length, 2);
  const afterGroup = await readPreviewMutationSnapshot(orgAId);
  const replayGroup = await apiJson<GroupReceipt>(groupPath, cookie, "POST", groupBody, { "idempotency-key": groupKey });
  assert.equal(replayGroup.response.status, 200); assert.deepEqual(replayGroup.data, bookedGroup.data);
  assert.deepEqual(await readPreviewMutationSnapshot(orgAId), afterGroup, "replay is read-only");
  const changedGroup = await apiJson(groupPath, cookie, "POST", { ...groupBody, name: "Changed" }, { "idempotency-key": groupKey });
  assert.equal(changedGroup.response.status, 409);
  const overbookGroup = await apiJson(groupPath, cookie, "POST", groupBody, { "idempotency-key": `overbook-${suffix}` });
  assert.equal(overbookGroup.response.status, 409);
  assert.deepEqual(await readPreviewMutationSnapshot(orgAId), afterGroup, "a second group cannot oversell booked rooms");
  const groupRows = await db.hotelReservation.findMany({ where: { organizationId: orgAId, propertyId: propertyAId, id: { in: bookedGroup.data!.members.map(member => member.reservationId) } }, include: { nights: true } });
  assert.equal(groupRows.length, 2); assert.ok(groupRows.every(row => row.status === "CONFIRMED" && row.paidAmount === BigInt(0) && row.nights.length === 1));
  assert.deepEqual(new Set(groupRows.map(row => row.nights[0].roomId)), new Set(roomIds));
  const groupInventory = await db.hotelInventory.findFirstOrThrow({ where: { organizationId: orgAId, propertyId: propertyAId, roomTypeId, date: new Date(groupDay + "T00:00:00Z") } });
  assert.equal(groupInventory.booked, 2); assert.equal(groupInventory.held, 0);
  const groupRead = await apiJson<{ groups: Array<Omit<GroupReceipt, "members"> & { members: Array<{ current: { status: string } | null }> }> }>(`${groupPath}?reference=${bookedGroup.data!.groupReference}`, cookie);
  assert.equal(groupRead.response.status, 200); assert.equal(groupRead.response.headers.get("cache-control"), "private, no-store");
  assert.equal(groupRead.data?.groups.length, 1); assert.ok(groupRead.data?.groups[0].members.every(member => member.current?.status === "CONFIRMED"));
  const foreignGroup = await apiJson(`/api/organizations/${ownedOrgIds[1]}/hotels/${propertyBId}/reservations/groups?reference=${bookedGroup.data!.groupReference}`, cookie);
  assert.equal(foreignGroup.response.status, 403);
  await page.goto(`${baseUrl}/fa/dashboard/hotel-operations/${orgAId}/${propertyAId}/reservations`, { waitUntil: "domcontentloaded" });
  const groupPanel = page.getByRole("region", { name: "رزرو گروهی", exact: true });
  await groupPanel.getByRole("button", { name: "رزرو گروهی", exact: true }).click();
  await groupPanel.getByText(bookedGroup.data!.groupReference, { exact: true }).waitFor({ state: "visible", timeout: 30_000 });
  for (const member of bookedGroup.data!.members) await groupPanel.getByText(member.reference, { exact: true }).waitFor({ state: "visible" });
  await groupPanel.getByRole("button", { name: "رزرو گروهی", exact: true }).click();

  stage = "reception-waitlist-isolation-and-manual-fulfillment";
  const waitPath = `/api/organizations/${orgAId}/hotels/${propertyAId}/reservations/waitlist`;
  type WaitEntry = { id: string; guestName: string; status: string; version: number; reservationReference: string | null };
  const waitBody = { action: "create", requestKey: `wait-${suffix}`, guestName: groupRooms[0].guests[0].fullName, phone: "09123456789", roomTypeId, checkIn: groupDay, checkOut: groupEnd, adults: 1, childAges: [] };
  const waitBaseline = await readPreviewMutationSnapshot(orgAId);
  const waitCreated = await apiJson<WaitEntry>(waitPath, cookie, "POST", waitBody);
  assert.equal(waitCreated.response.status, 200, `waitlist create: ${JSON.stringify(waitCreated.data)}`);
  assert.equal(waitCreated.data?.status, "WAITING");
  const waitId = waitCreated.data!.id;
  const waitReplay = await apiJson<WaitEntry>(waitPath, cookie, "POST", waitBody);
  assert.equal(waitReplay.response.status, 200); assert.equal(waitReplay.data?.id, waitId);
  assert.equal((await apiJson(waitPath, cookie, "POST", { ...waitBody, guestName: "Different" })).response.status, 409);
  const waitForeign = `/api/organizations/${ownedOrgIds[1]}/hotels/${propertyBId}/reservations/waitlist`;
  assert.equal((await apiJson(waitForeign, cookie, "POST", { action: "list" })).response.status, 403);
  const waitList = await apiJson<{ items: WaitEntry[] }>(waitPath, cookie, "POST", { action: "list" });
  assert.equal(waitList.response.status, 200); assert.equal(waitList.response.headers.get("cache-control"), "private, no-store");
  assert.ok(waitList.data?.items.some(item => item.id === waitId));
  assert.equal((await apiJson(waitPath, cookie, "POST", { action: "transition", id: waitId, expectedVersion: 0, status: "BOOKED", confirmed: true, reservationReference: `missing-${suffix}` })).response.status, 422);
  const contacted = await apiJson<WaitEntry>(waitPath, cookie, "POST", { action: "transition", id: waitId, expectedVersion: 0, status: "CONTACTED" });
  assert.equal(contacted.response.status, 200); assert.equal(contacted.data?.version, 1);
  assert.equal((await apiJson(waitPath, cookie, "POST", { action: "transition", id: waitId, expectedVersion: 0, status: "CANCELLED" })).response.status, 409);
  const waitBooked = await apiJson<WaitEntry>(waitPath, cookie, "POST", { action: "transition", id: waitId, expectedVersion: 1, status: "BOOKED", confirmed: true, reservationReference: bookedGroup.data!.members[0].reference });
  assert.equal(waitBooked.response.status, 200, `waitlist completion: ${JSON.stringify(waitBooked.data)}`); assert.equal(waitBooked.data?.status, "BOOKED");
  assert.equal(waitBooked.data?.reservationReference, bookedGroup.data!.members[0].reference);
  assert.equal((await apiJson(waitPath, cookie, "POST", { action: "transition", id: waitId, expectedVersion: 2, status: "WAITING" })).response.status, 409);
  assert.deepEqual(await readPreviewMutationSnapshot(orgAId), waitBaseline, "waitlist does not change capacity, reservations or payments");
  const waitPanel = page.getByRole("region", { name: "لیست انتظار", exact: true });
  await waitPanel.getByRole("button", { name: "لیست انتظار", exact: true }).click();
  await waitPanel.getByLabel("درخواست‌های باز", { exact: true }).selectOption("BOOKED");
  await waitPanel.getByText(groupRooms[0].guests[0].fullName, { exact: false }).waitFor({ state: "visible", timeout: 30_000 });

  stage = "browser-demo-guest-link-training-workspace-fa-en-ar";
  for (const locale of ["fa", "en", "ar"] as const) {
    await page.goto(`${baseUrl}/${locale}/dashboard/hotel-operations/${orgAId}/${demoPropertyId}/request-settings`, { waitUntil: "domcontentloaded" });
    const label = locale === "fa" ? "مشاهده رزرو آزمایشی مهمان" : locale === "en" ? "Open the guest booking demo" : "فتح عرض الحجز للضيف";
    const demoLink = page.getByRole("link", { name: label, exact: true });
    await demoLink.waitFor({ state: "visible", timeout: 30_000 });
    assert.equal(await demoLink.getAttribute("href"), `https://damoon-hotel.ir/${locale}/hotel-reservations/start?mode=DEMO_BOOKING`, `${locale} demo link uses the approved booking route`);
    assert.equal(await demoLink.getAttribute("target"), "_blank");
  }
  stage = "browser-center-explains-empty-operational-setup";
  const reservationSnapshotPath = `/api/organizations/${orgAId}/hotels/${propertyAId}/reservations`;
  await page.route((url) => url.pathname === reservationSnapshotPath, async (route) => {
    if (route.request().method() !== "GET") { await route.continue(); return; }
    const response = await route.fetch();
    const snapshot = await response.json() as Record<string, unknown>;
    await route.fulfill({ response, json: { ...snapshot, roomTypes: [], ratePlans: [], rooms: [], manualRoomManagementEnabled: false } });
  });
  await page.goto(`${baseUrl}/fa/dashboard/hotel-operations/${orgAId}/${propertyAId}/reservations`, { waitUntil: "domcontentloaded" });
  const readiness = page.getByRole("status", { name: "آمادگی ثبت رزرو دستی" });
  await readiness.getByText("نوع اتاقی برای رزرو تنظیم نشده است؛ لطفاً با پذیرش تماس بگیرید.").waitFor({ state: "visible", timeout: 30_000 });
  await readiness.getByText("ثبت رزرو تلفنی و حضوری برای این ملک غیرفعال است. از مدیر مجاز بخواهید تنظیم موجود را بررسی کند.").waitFor({ state: "visible" });
  assert.equal(await page.getByLabel("تاریخ ورود").count(), 0, "the center hides inactive reservation-entry fields when manual intake is disabled");
  await page.unrouteAll({ behavior: "wait" });
  stage = "browser-staff-reception-permissions";
  const staffContext = await browser.newContext({ viewport: { width: 1280, height: 850 } });
  await staffContext.addCookies(staffLogin.cookies.map((value) => {
    const separator = value.indexOf("=");
    return { name: value.slice(0, separator), value: value.slice(separator + 1), url: baseUrl };
  }).filter((entry) => entry.name && entry.value));
  const staffPage = await staffContext.newPage();
  const staffArrivalsResponsePromise = staffPage.waitForResponse((response) => response.url().includes(`/api/organizations/${orgAId}/hotels/${propertyAId}/reservations/daily-queue?`) && new URL(response.url()).searchParams.get("queue") === "ARRIVALS" && response.request().method() === "GET");
  await staffPage.goto(`${baseUrl}/fa/dashboard/hotel-operations/${orgAId}/${propertyAId}/reservations`, { waitUntil: "domcontentloaded" });
  await staffPage.getByRole("heading", { name: "مرکز رزرواسیون", exact: true }).waitFor({ state: "visible", timeout: 30_000 });
  await staffPage.getByRole("region", { name: "تقویم اشغال اتاق‌ها" }).waitFor({ state: "visible", timeout: 30_000 });
  assert.equal((await staffArrivalsResponsePromise).status(), 200, "STAFF can read the property-scoped arrivals queue");
  const staffQueue = staffPage.getByRole("region", { name: "صف‌های پذیرش امروز", exact: true });
  await staffQueue.getByRole("tab", { name: "ورودهای امروز", exact: true }).waitFor({ state: "visible", timeout: 30_000 });
  const staffSnapshot = await staffPage.evaluate(async (url) => {
    const response = await fetch(url, { cache: "no-store", headers: { accept: "application/json" } });
    return { status: response.status, data: await response.json() as { receptionActions?: Record<string, boolean>; reservations?: unknown[]; ratePlans?: unknown[]; receptionHistory?: unknown[]; confirmationPolicy?: unknown } };
  }, `${baseUrl}/api/organizations/${orgAId}/hotels/${propertyAId}/reservations?view=center`);
  assert.equal(staffSnapshot.status, 200);
  assert.deepEqual(staffSnapshot.data.receptionActions, { assignRoom: true, checkIn: true, checkOut: true, moveRoom: false, manageReservations: false }, "authorized STAFF receives only property-scoped room assignment and standard arrival/departure permissions");
  assert.deepEqual(staffSnapshot.data.reservations, [], "STAFF snapshot does not disclose reservation financial details");
  assert.deepEqual(staffSnapshot.data.ratePlans, [], "STAFF snapshot does not disclose rate plans");
  assert.deepEqual(staffSnapshot.data.receptionHistory, [], "STAFF snapshot omits manager reception history");
  assert.equal("confirmationPolicy" in staffSnapshot.data, false, "STAFF snapshot omits payment policy details");
  const staffSnapshotUrl = `${baseUrl}/api/organizations/${orgAId}/hotels/${propertyAId}/reservations`;
  const generalSnapshot = await staffPage.evaluate(async (url) => (await fetch(url, { cache: "no-store" })).status, staffSnapshotUrl);
  assert.equal(generalSnapshot, 403, "STAFF cannot query the non-reception reservations snapshot");
  const staffDeparturesResponsePromise = staffPage.waitForResponse((response) => response.url().includes(`/api/organizations/${orgAId}/hotels/${propertyAId}/reservations/daily-queue?`) && new URL(response.url()).searchParams.get("queue") === "DEPARTURES" && response.request().method() === "GET");
  await staffQueue.getByRole("tab", { name: "خروج‌های امروز", exact: true }).click();
  assert.equal((await staffDeparturesResponsePromise).status(), 200, "STAFF can read the property-scoped departures queue");
  assert.equal(await staffPage.getByLabel("تاریخ ورود").count(), 0, "STAFF cannot access manual reservation entry");
  assert.equal(await staffPage.getByRole("link", { name: "نمای اتاق‌ها و موجودی", exact: true }).count(), 0, "STAFF cannot open room management from the reception metrics");
  assert.equal(await staffPage.getByRole("button", { name: "ساخت گروه رزرو", exact: true }).count(), 0, "STAFF cannot create group reservations");
  assert.equal(await staffPage.getByRole("button", { name: "ثبت پرداخت نقدی", exact: true }).count(), 0, "STAFF does not receive payment controls in the reservation center");
  const staffEndpoint = `/api/organizations/${orgAId}/hotels/${propertyAId}/reservations`;
  const staffCookie = cookieHeader(staffLogin.cookies);
  const missingReservationId = "missing-staff-acceptance-reservation";
  const staffCommandChecks = [
    ["assign-room", { action: "assign-room", reservationId: missingReservationId, roomId: "missing-staff-acceptance-room" }, 404],
    ["check-in", { action: "check-in", reservationId: missingReservationId }, 404],
    ["check-out", { action: "check-out", reservationId: missingReservationId }, 404],
    ["cancel", { action: "cancel", reservationId: missingReservationId }, 403],
    ["move-room", { action: "move-room", reservationId: missingReservationId, roomId: "room-b", expectedRoomId: "room-a" }, 403],
    ["early-departure", { action: "check-out", reservationId: missingReservationId, earlyDeparture: { checkOut: "2026-12-04", expectedVersion: 1, expectedTotal: "100" } }, 403],
  ] as const;
  for (const [label, command, status] of staffCommandChecks) {
    const response = await apiJson(staffEndpoint, staffCookie, "POST", command, { "idempotency-key": `staff-${label}-acceptance` });
    assert.equal(response.response.status, status, status === 404
      ? `STAFF ${label} reaches the property-scoped reservation lookup`
      : `STAFF ${label} remains manager-only`);
  }
  for (const section of ["manual", "groups"]) {
    const response = await apiJson(`${staffEndpoint}/${section}`, staffCookie, "POST", {}, { "idempotency-key": `staff-${section}-acceptance` });
    assert.equal(response.response.status, 403, `STAFF cannot create ${section} reservations`);
  }
  assert.equal((await apiJson(`${staffEndpoint}/groups`, staffCookie)).response.status, 403, "STAFF cannot list groups");
  const foreignStaffPaths = [
    `/api/organizations/${ownedOrgIds[1]}/hotels/${propertyBId}/reservations`,
    `/api/organizations/${orgAId}/hotels/${propertyBId}/reservations`,
  ];
  const staffReservation = groupRows[0];
  const staffAssignment = { action: "assign-room", reservationId: staffReservation.id, roomId: staffReservation.nights[0].roomId };
  const assignmentHeaders = { "idempotency-key": `staff-assignment-${suffix}` };
  for (const foreignPath of foreignStaffPaths) {
    assert.equal((await apiJson(`${foreignPath}?view=center`, staffCookie)).response.status, 403, "STAFF cannot read another property's reception snapshot");
    assert.equal((await apiJson(foreignPath, staffCookie, "POST", staffAssignment, assignmentHeaders)).response.status, 403, "STAFF cannot assign a room through another property's endpoint");
  }
  const assignment = await apiJson(staffEndpoint, staffCookie, "POST", staffAssignment, assignmentHeaders);
  assert.equal(assignment.response.status, 200, `STAFF can assign a scoped reservation: ${JSON.stringify(assignment.data)}`);
  assert.deepEqual(assignment.data, { reservation: { id: staffReservation.id, reference: staffReservation.reference, status: "CONFIRMED" } }, "successful STAFF commands expose only the reception receipt");
  const assignmentReplay = await apiJson(staffEndpoint, staffCookie, "POST", staffAssignment, assignmentHeaders);
  assert.equal(assignmentReplay.response.status, 200);
  assert.deepEqual(assignmentReplay.data, assignment.data, "STAFF retries retain the same restricted response");
  const assignedReservation = await db.hotelReservation.findUniqueOrThrow({ where: { id: staffReservation.id }, include: { nights: true } });
  assert.equal(assignedReservation.version, staffReservation.version + 1);
  assert.equal(assignedReservation.nights[0].roomId, staffAssignment.roomId);
  assert.equal(assignedReservation.totalAmount, staffReservation.totalAmount);
  assert.equal(assignedReservation.paidAmount, staffReservation.paidAmount);

  const staffArrivalDay = propertyCalendarDate(manualProperty.timezone);
  const staffDepartureDay = offsetPropertyDate(staffArrivalDay, 1);
  await db.hotelInventory.createMany({ data: [{
    organizationId: orgAId, propertyId: propertyAId, roomTypeId,
    date: new Date(staffArrivalDay + "T00:00:00Z"), allotment: 2,
  }], skipDuplicates: true });
  const staffStay = await apiJson<{ reservationId: string; reference: string }>(`${staffEndpoint}/manual`, cookie, "POST", {
    checkIn: staffArrivalDay, checkOut: staffDepartureDay, roomId: roomIds[1], roomTypeId, ratePlanId,
    source: "RECEPTION", adults: 1, childAges: [], guests: [{ fullName: `Staff Acceptance ${suffix.slice(0, 8)}`, isPrimary: true }],
  }, { "idempotency-key": `staff-fixture-${suffix}` });
  assert.equal(staffStay.response.status, 200, `manager prepares the STAFF lifecycle fixture: ${JSON.stringify(staffStay.data)}`);
  assert.ok(staffStay.data?.reservationId);
  const { reservationId, reference } = staffStay.data;
  const beforeStaffLifecycle = await db.hotelReservation.findUniqueOrThrow({ where: { id: reservationId } });
  for (const [command, status] of [
    [{ action: "check-in", reservationId, allowEarlyArrival: true }, "CHECKED_IN"],
    [{ action: "check-out", reservationId, retainBookedNights: true }, "CHECKED_OUT"],
  ] as const) {
    const response = await apiJson(staffEndpoint, staffCookie, "POST", command, { "idempotency-key": `staff-${command.action}-${suffix}` });
    assert.equal(response.response.status, 200, `STAFF can record ${command.action}: ${JSON.stringify(response.data)}`);
    assert.deepEqual(response.data, { reservation: { id: reservationId, reference, status } });
  }
  const afterStaffLifecycle = await db.hotelReservation.findUniqueOrThrow({ where: { id: reservationId } });
  assert.equal(afterStaffLifecycle.status, "CHECKED_OUT");
  assert.ok(afterStaffLifecycle.checkedInAt && afterStaffLifecycle.checkedOutAt);
  assert.deepEqual(
    [afterStaffLifecycle.totalAmount, afterStaffLifecycle.paidAmount, afterStaffLifecycle.refundedAmount, afterStaffLifecycle.checkOut],
    [beforeStaffLifecycle.totalAmount, beforeStaffLifecycle.paidAmount, beforeStaffLifecycle.refundedAmount, beforeStaffLifecycle.checkOut],
    "standard STAFF departure preserves pricing, payment, and booked dates",
  );

  await staffContext.close();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${baseUrl}/fa/dashboard/hotel-operations/${orgAId}/${propertyAId}/reservations`, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "مرکز رزرواسیون", exact: true }).waitFor({ state: "visible", timeout: 30_000 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, "reservation center avoids page-level horizontal overflow on mobile");
  const mockedBusinessDate = "2026-12-01";
  const makeQueueItem = (index: number) => ({ id: `queue-fixture-${index}`, reference: `QUEUE-PAGE-${index}`, status: "CONFIRMED", checkIn: mockedBusinessDate, checkOut: "2026-12-02", checkedInAt: null, checkedOutAt: null, primaryGuest: { fullName: `Queue Guest ${index}` }, roomType: null, assigned: false, currentRoom: null });
  const queueRequests: string[] = [];
  await page.route((url) => url.pathname === `/api/organizations/${orgAId}/hotels/${propertyAId}/reservations/daily-queue`, async (route) => {
    const url = new URL(route.request().url());
    queueRequests.push(url.searchParams.get("cursor") ?? "first");
    const pageItems = url.searchParams.has("cursor") ? [makeQueueItem(51)] : Array.from({ length: 50 }, (_, index) => makeQueueItem(index + 1));
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ contractVersion: 1, queue: "ARRIVALS", businessDate: mockedBusinessDate, timezone: manualProperty.timezone, items: pageItems, nextCursor: url.searchParams.has("cursor") ? null : "fixture-cursor-2" }) });
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  const mobileQueue = page.getByRole("region", { name: "صف‌های پذیرش امروز", exact: true });
  await mobileQueue.getByText("QUEUE-PAGE-1", { exact: true }).waitFor({ state: "visible", timeout: 30_000 });
  await mobileQueue.getByRole("button", { name: "نمایش موارد بعدی", exact: true }).click();
  await mobileQueue.getByText("QUEUE-PAGE-51", { exact: true }).waitFor({ state: "visible", timeout: 30_000 });
  assert.ok(queueRequests.filter((cursor) => cursor === "first").length >= 1, "the reception queue loads its first page");
  assert.equal(queueRequests.at(-1), "fixture-cursor-2", "the reception queue sends its opaque cursor to the next page request");
  assert.equal(await mobileQueue.locator("ul > li").count(), 51, "the next queue page is appended without dropping the first page");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, "the paged mobile reception queue remains within the viewport");

  stage = "browser-mobile-fa-ar-layout";
  await page.setViewportSize({ width: 390, height: 844 });
  for (const locale of ["fa", "ar"] as const) {
    await page.goto(`${baseUrl}/${locale}/dashboard/hotel-operations/${orgAId}/${propertyAId}/accommodations/units`, { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: locale === "fa" ? "واحدهای اقامتی" : "وحدات الإقامة", level: 1, exact: true }).waitFor({ state: "visible", timeout: 30_000 });
    const mobileUnit = page.getByRole("listitem").filter({ hasText: directUnitCode });
    await mobileUnit.locator("p").filter({ hasText: uiName }).waitFor({ state: "visible", timeout: 30_000 });
    const layout = await page.evaluate(() => ({
      documentFits: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      workspaceDirection: document.querySelector("main [dir]")?.getAttribute("dir") ?? document.querySelector("main")?.getAttribute("dir") ?? document.documentElement.getAttribute("dir"),
      overflowing: Array.from(document.querySelectorAll("main *")).filter((element) => element.getBoundingClientRect().width > innerWidth).slice(0, 12).map((element) => ({ tag: element.tagName, classes: element.className, width: Math.round(element.getBoundingClientRect().width) })),
    }));
    assert.equal(layout.documentFits, true, `${locale} mobile page has no horizontal document overflow: ${JSON.stringify(layout.overflowing)}`);
    assert.equal(layout.workspaceDirection, "rtl", `${locale} Hotel workspace uses RTL direction`);
  }
  await context.close();
  browserPassed = true;

  stage = "complete";
  testPassed = true;
});

it("opens all B003 source-backed drafts in the manager UI and safely finalizes an independent synthetic draft", { timeout: 8 * 60_000, skip: !b003OptIn || pmsLifecycleOptIn ? "A focused fixture case is selected" : false }, async () => {
  stage = "b003-fixture-validation";
  const fixture = readB003Fixture();
  const adminLogin = await passwordLogin();
  const managerLogin = await passwordLogin(managerUsername, managerPassword);
  const organizationId = adminLogin.session.user?.organizationId;
  if (!organizationId || managerLogin.session.user?.role !== "MANAGER") throw new Error("B003 manager session did not resolve the synthetic Hotel organization");
  const property = await db.hotelProperty.create({ data: {
    organizationId,
    organizationSlug: "damoon-hotel",
    slug: `${prefix}-b003-${suffix.slice(0, 8)}`,
    name: `${prefix} B003 browser fixture`,
    timezone: "Asia/Tehran",
  } });

  stage = "b003-source-and-legacy-seed";
  for (const [index, row] of fixture.sourceRows.entries()) {
    const sourceDigest = createHash("sha256").update(JSON.stringify(row.sourceSnapshot)).digest("hex");
    const sourceImportId = `b003-source-${randomUUID()}`;
    await db.hotelDamoonPhysicalUnitImport.create({ data: {
      id: sourceImportId, organizationId, propertyId: property.id, sourceCode: row.sourceCode,
      sourceDigest, category: row.category, sourceSnapshot: row.sourceSnapshot as Prisma.InputJsonValue,
      verificationState: "SOURCE_REVIEWED", publicationState: "NOT_PUBLISHED", bookable: false,
    } });
    await db.hotelDraftAccommodation.create({ data: {
      organizationId, propertyId: property.id, temporaryCode: row.sourceCode, category: row.category, floor: row.floor,
      sourceFieldReview: null, roomTypeId: null,
    } });
    if (index % 10 === 9) stage = `b003-source-seed-${index + 1}`;
  }
  for (const row of fixture.legacyRows) {
    await db.hotelDraftAccommodation.create({ data: {
      organizationId, propertyId: property.id, temporaryCode: row.temporaryCode, category: row.category, floor: row.floor,
      sourceFieldReview: null, roomTypeId: null,
    } });
  }
  const readyType = await db.hotelRoomType.create({ data: {
    organizationId, propertyId: property.id, slug: `${prefix}-b003-ready`, name: `${prefix} Synthetic Ready Type`,
    category: "Suite", maxAdults: 2, maxChildren: 1, maxOccupancy: 3,
    beds: [{ kind: "queen", count: 1 }], sizeSqm: 30, totalAllotment: 0,
  } });
  const readyDraftCode = `${prefix}-b003-ready-draft`;
  const readyDraft = await db.hotelDraftAccommodation.create({ data: {
    organizationId, propertyId: property.id, temporaryCode: readyDraftCode, category: "Suite", floor: "9",
    description: "Synthetic finalization readiness case", roomTypeId: readyType.id,
  } });

  const sourceIds = await db.hotelDraftAccommodation.findMany({
    where: { organizationId, propertyId: property.id, temporaryCode: { in: fixture.sourceRows.map((row) => row.sourceCode) } },
    select: { id: true, temporaryCode: true, roomTypeId: true, sourceFieldReview: true, promotedRoomId: true },
  });
  if (sourceIds.length !== 31 || sourceIds.some((row) => row.roomTypeId !== null || row.sourceFieldReview !== null || row.promotedRoomId !== null)) throw new Error("B003 source fixture did not seed as unassigned, unreviewed drafts");
  if (await db.hotelDamoonPhysicalUnitImport.count({ where: { organizationId, propertyId: property.id } }) !== 31) throw new Error("B003 source fixture import count is invalid");
  if (await db.hotelDraftAccommodation.count({ where: { organizationId, propertyId: property.id } }) !== 41) throw new Error("B003 synthetic property draft count is invalid");
  if (await db.hotelRoom.count({ where: { organizationId, propertyId: property.id } }) !== 0) throw new Error("B003 property unexpectedly has physical inventory before finalization");
  const legacyRows = await db.hotelDraftAccommodation.findMany({
    where: { organizationId, propertyId: property.id, temporaryCode: { in: fixture.legacyRows.map((row) => row.temporaryCode) } },
    select: { id: true, temporaryCode: true, category: true, floor: true, roomTypeId: true, sourceFieldReview: true, promotedRoomId: true },
  });
  if (legacyRows.length !== 9 || legacyRows.some((row) => row.roomTypeId !== null || row.sourceFieldReview !== null || row.promotedRoomId !== null)) throw new Error("B003 synthetic legacy placeholder count or state is invalid");

  stage = "b003-manager-browser-login-and-unit-list";
  browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--no-sandbox"] });
  browserStopped = false;
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await context.addCookies(managerLogin.cookies.map((value) => {
    const separator = value.indexOf("=");
    return { name: value.slice(0, separator), value: value.slice(separator + 1), url: baseUrl };
  }).filter((entry) => entry.name && entry.value));
  const browserSessionResponse = await context.request.get(`${baseUrl}/api/auth/session`);
  const browserSession = await browserSessionResponse.json() as { user?: { id?: string; role?: string; organizationId?: string | null } };
  if (browserSessionResponse.status() !== 200 || browserSession.user?.id !== managerUserId || browserSession.user.role !== "MANAGER" || browserSession.user.organizationId !== organizationId) throw new Error("B003 browser session did not retain the synthetic manager tenant context");
  const browserMembershipResponse = await context.request.get(`${baseUrl}/api/users/me/membership`);
  const browserMembership = await browserMembershipResponse.json() as { membership?: { organizationId?: string; role?: string; organizationCapabilities?: string[] } | null };
  if (browserMembershipResponse.status() !== 200 || browserMembership.membership?.organizationId !== organizationId || browserMembership.membership.role !== "MANAGER" || !browserMembership.membership.organizationCapabilities?.includes("HOTEL_BOOKING")) throw new Error("B003 browser manager membership did not resolve Hotel operations authority");
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  page.setDefaultNavigationTimeout(30_000);
  const pageErrors: string[] = [];
  const documentStatuses: number[] = [];
  const navigationCount = { value: 0 };
  const navigationKinds = { target: 0, login: 0, other: 0 };
  const consoleErrorKinds = { count: 0, hydration: false, fastRefresh: false };
  page.on("pageerror", (error) => pageErrors.push(error.name));
  page.on("framenavigated", (frame) => {
    if (frame !== page.mainFrame()) return;
    navigationCount.value++;
    const pathname = new URL(frame.url()).pathname;
    if (/^\/en\/dashboard\/hotel-operations\/[^/]+\/[^/]+\/accommodations\/units$/.test(pathname)) navigationKinds.target++;
    else if (pathname.endsWith("/login")) navigationKinds.login++;
    else navigationKinds.other++;
  });
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    consoleErrorKinds.count++;
    consoleErrorKinds.hydration ||= /hydration/i.test(message.text());
    consoleErrorKinds.fastRefresh ||= /fast refresh/i.test(message.text());
  });
  page.on("response", (response) => {
    const url = new URL(response.url());
    if (response.request().resourceType() === "document" && /^\/en\/dashboard\/hotel-operations\/[^/]+\/[^/]+\/accommodations\/units$/.test(url.pathname)) documentStatuses.push(response.status());
  });
  const unitsPath = `/en/dashboard/hotel-operations/${encodeURIComponent(organizationId)}/${encodeURIComponent(property.id)}/accommodations/units`;
  const initialUnitsList = page.waitForResponse((response) => new URL(response.url()).pathname.endsWith("/units") && response.request().method() === "GET");
  const unitsResponse = await page.goto(`${baseUrl}${unitsPath}`, { waitUntil: "domcontentloaded" });
  if (unitsResponse?.status() !== 200) throw new Error("B003 manager accommodation page did not return HTTP 200");
  try { await page.getByRole("heading", { name: "Accommodation Units", level: 1 }).waitFor({ state: "visible" }); }
  catch {
    const body = await page.locator("body").innerText().catch(() => "");
    throw new Error(`B003 manager page diagnosis: ${JSON.stringify({ targetDocumentCount: documentStatuses.length, targetDocumentStatus: documentStatuses.at(-1) ?? null, finalTargetPath: page.url().endsWith(unitsPath), navigationCount: navigationCount.value, navigationKinds, pageErrorNames: pageErrors, consoleErrorKinds, notFoundText: /could not be found|page not found|not found/i.test(body), loginText: /sign in|log in/i.test(body), accessLimitedText: /not enabled for your current role|access limited/i.test(body), applicationErrorText: /application error|internal server error/i.test(body) })}`);
  }
  if ((await initialUnitsList).status() !== 200) throw new Error("B003 initial scoped manager unit list failed");
  const cards = page.locator("main ul > li");
  await cards.first().waitFor({ state: "visible" });
  for (let pageIndex = 0; await cards.count() < 41 && pageIndex < 3; pageIndex++) {
    const countBeforeLoad = await cards.count();
    const loadMore = page.getByRole("button", { name: "Load more", exact: true });
    if (await loadMore.count() !== 1) throw new Error("B003 manager list stopped before all fixture rows loaded");
    const listResponse = page.waitForResponse((response) => new URL(response.url()).pathname.endsWith("/units") && response.request().method() === "GET");
    await loadMore.click();
    if ((await listResponse).status() !== 200) throw new Error("B003 manager list pagination failed");
    await cards.nth(countBeforeLoad).waitFor({ state: "visible" });
  }
  if (await cards.count() !== 41) throw new Error("B003 manager list did not display the 31 source rows, 9 legacy placeholders and 1 synthetic-ready draft");
  const cardIndexByCode = async (code: string) => cards.evaluateAll((elements, expectedCode) => elements.findIndex((element) => element.querySelector("h3")?.textContent?.trim() === expectedCode), code);
  const loadUntilCardVisible = async (code: string) => {
    let index = await cardIndexByCode(code);
    for (let pageIndex = 0; index < 0 && pageIndex < 3; pageIndex++) {
      const countBeforeLoad = await cards.count();
      const loadMore = page.getByRole("button", { name: "Load more", exact: true });
      if (await loadMore.count() !== 1) break;
      const listResponse = page.waitForResponse((response) => new URL(response.url()).pathname.endsWith("/units") && response.request().method() === "GET");
      await loadMore.click();
      if ((await listResponse).status() !== 200) throw new Error("B003 manager list pagination failed while locating a fixture row");
      await cards.nth(countBeforeLoad).waitFor({ state: "visible" });
      index = await cardIndexByCode(code);
    }
    return index;
  };

  stage = "b003-manager-opens-each-source-row";
  const sourceDrafts = await db.hotelDraftAccommodation.findMany({
    where: { organizationId, propertyId: property.id, temporaryCode: { in: fixture.sourceRows.map((row) => row.sourceCode) } },
    select: { id: true, temporaryCode: true },
  });
  const sourceDraftIds = new Map(sourceDrafts.map((row) => [row.temporaryCode, row.id]));
  for (const [index, row] of fixture.sourceRows.entries()) {
    const draftId = sourceDraftIds.get(row.sourceCode);
    if (!draftId) throw new Error(`B003 source row lookup failed at row ${index + 1}`);
    const cardIndex = await cardIndexByCode(row.sourceCode);
    if (cardIndex < 0) throw new Error(`B003 manager list omitted source row ${index + 1}`);
    const card = cards.nth(cardIndex);
    const cardText = await card.innerText();
    requireFixtureValue(cardText.includes(row.category) && cardText.includes(`Floor: ${row.floor}`), index, "displayed category/floor");
    await card.locator("details").locator("summary").click();
    const codeInput = card.locator(`#unit-code-${draftId}`);
    const categoryInput = card.locator(`#draft-category-${draftId}`);
    const floorInput = card.locator(`#unit-floor-${draftId}`);
    requireFixtureValue(await codeInput.inputValue() === row.sourceCode, index, "editable code");
    requireFixtureValue(await categoryInput.inputValue() === row.category, index, "editable category");
    requireFixtureValue(await floorInput.inputValue() === row.floor, index, "editable floor");
    const saveButton = card.getByRole("button", { name: "Save changes", exact: true });
    requireFixtureValue(await saveButton.isVisible() && await saveButton.isEnabled(), index, "manager editor usability");
    await card.locator("details").locator("summary").click();
  }
  for (const [index, row] of fixture.legacyRows.entries()) {
    const cardIndex = await cardIndexByCode(row.temporaryCode);
    if (cardIndex < 0) throw new Error(`B003 manager list omitted legacy placeholder ${index + 1}`);
    const card = cards.nth(cardIndex);
    const legacyDraft = legacyRows.find((candidate) => candidate.temporaryCode === row.temporaryCode);
    if (!legacyDraft) throw new Error(`B003 legacy row lookup failed at row ${index + 1}`);
    await card.locator("details").locator("summary").click();
    requireFixtureValue(await card.locator(`#unit-code-${legacyDraft.id}`).inputValue() === row.temporaryCode, fixture.sourceRows.length + index, "preserved legacy code");
    requireFixtureValue(await card.locator(`#draft-category-${legacyDraft.id}`).inputValue() === row.category, fixture.sourceRows.length + index, "preserved legacy category");
    requireFixtureValue(await card.locator(`#unit-floor-${legacyDraft.id}`).inputValue() === "", fixture.sourceRows.length + index, "preserved legacy floor");
    await card.locator("details").locator("summary").click();
  }

  stage = "b003-reversible-source-row-edit";
  const reversibleRow = fixture.sourceRows[0]!;
  const reversibleDraftId = sourceDraftIds.get(reversibleRow.sourceCode)!;
  const reversibleCardIndex = await cardIndexByCode(reversibleRow.sourceCode);
  if (reversibleCardIndex < 0) throw new Error("B003 reversible source row disappeared from the manager list");
  const reversibleCard = cards.nth(reversibleCardIndex);
  await reversibleCard.locator("details").locator("summary").click();
  const descriptionInput = reversibleCard.locator(`#unit-description-${reversibleDraftId}`);
  await descriptionInput.fill("B003 reversible synthetic edit");
  const syntheticEditResponse = page.waitForResponse((response) => new URL(response.url()).pathname.endsWith(`/units/drafts/${reversibleDraftId}`) && response.request().method() === "PATCH");
  await reversibleCard.getByRole("button", { name: "Save changes", exact: true }).click();
  if ((await syntheticEditResponse).status() !== 200) throw new Error("B003 reversible synthetic edit did not save");
  const editedDraft = await db.hotelDraftAccommodation.findUnique({ where: { id: reversibleDraftId }, select: { description: true, version: true } });
  if (editedDraft?.description !== "B003 reversible synthetic edit") throw new Error("B003 reversible synthetic edit was not persisted");
  await reversibleCard.locator("details").locator("summary").click();
  await reversibleCard.locator(`#unit-description-${reversibleDraftId}`).fill("");
  const restoreResponse = page.waitForResponse((response) => new URL(response.url()).pathname.endsWith(`/units/drafts/${reversibleDraftId}`) && response.request().method() === "PATCH");
  await reversibleCard.getByRole("button", { name: "Save changes", exact: true }).click();
  if ((await restoreResponse).status() !== 200) throw new Error("B003 source draft restoration did not save");
  const restoredDraft = await db.hotelDraftAccommodation.findUnique({ where: { id: reversibleDraftId }, select: { description: true, version: true } });
  if (restoredDraft?.description !== null) throw new Error("B003 source draft synthetic edit did not restore its original description");
  for (const [index, expected] of fixture.legacyRows.entries()) {
    const actual = await db.hotelDraftAccommodation.findFirst({ where: { organizationId, propertyId: property.id, temporaryCode: expected.temporaryCode }, select: { category: true, floor: true, roomTypeId: true, sourceFieldReview: true, promotedRoomId: true } });
    requireFixtureValue(Boolean(actual && actual.category === expected.category && actual.floor === null && actual.roomTypeId === null && actual.sourceFieldReview === null && actual.promotedRoomId === null), fixture.sourceRows.length + index, "preserved legacy record");
  }

  stage = "b003-independent-synthetic-finalization";
  await cards.first().waitFor({ state: "visible" });
  const readyCardIndex = await loadUntilCardVisible(readyDraftCode);
  if (readyCardIndex < 0) throw new Error("B003 manager list omitted the separate synthetic-ready draft after refreshing");
  const readyCard = cards.nth(readyCardIndex);
  await readyCard.locator("details").locator("summary").click();
  const finalizeForm = readyCard.locator("form").filter({ has: page.getByRole("heading", { name: "Finalize unit" }) });
  await finalizeForm.waitFor({ state: "visible" });
  const physicalUnitCode = `${prefix}-b003-finalized`;
  await finalizeForm.locator("select").first().selectOption(readyType.id);
  await finalizeForm.locator(`#physical-code-${readyDraft.id}`).fill(physicalUnitCode);
  await finalizeForm.getByLabel("I confirm this physical unit code").check();
  await finalizeForm.getByLabel("Floor").check();
  await finalizeForm.getByLabel("Description").check();
  const finalizeResponse = page.waitForResponse((response) => new URL(response.url()).pathname.endsWith(`/units/drafts/${readyDraft.id}/finalize`) && response.request().method() === "POST");
  const finalizedListRefresh = page.waitForResponse((response) => new URL(response.url()).pathname.endsWith("/units") && response.request().method() === "GET");
  await finalizeForm.getByRole("button", { name: "Finalize unit", exact: true }).click();
  if ((await finalizeResponse).status() !== 200) throw new Error("B003 independent synthetic-ready draft did not finalize");
  if ((await finalizedListRefresh).status() !== 200) throw new Error("B003 manager list did not refresh after independent finalization");
  await page.getByRole("button", { name: "Load more", exact: true }).waitFor({ state: "visible" });
  const finalizedUnit = await db.hotelRoom.findFirst({ where: { organizationId, propertyId: property.id, code: physicalUnitCode } });
  if (!finalizedUnit || !finalizedUnit.isOutOfService || finalizedUnit.floor !== "9") throw new Error("B003 synthetic finalization did not create an out-of-service unit with the confirmed floor");
  if (finalizedUnit.description !== "Synthetic finalization readiness case") throw new Error("B003 synthetic finalization did not preserve the synthetic description");
  if (await db.hotelDraftAccommodation.count({ where: { organizationId, propertyId: property.id, temporaryCode: { in: fixture.sourceRows.map((row) => row.sourceCode) }, promotedRoomId: { not: null } } }) !== 0) throw new Error("B003 source-backed rows were unexpectedly finalized");
  const finalizedCardIndex = await loadUntilCardVisible(physicalUnitCode);
  if (finalizedCardIndex < 0) throw new Error("B003 paged manager list omitted the independently finalized unit");
  const finalizedCard = cards.nth(finalizedCardIndex);
  await finalizedCard.getByText("2 Adults · 1 Children · 3 total").waitFor({ state: "visible" });
  await finalizedCard.getByText("30 m² · Inherited from type").waitFor({ state: "visible" });
  await finalizedCard.getByText("Beds: 1 × queen", { exact: true }).waitFor({ state: "visible" });
  await finalizedCard.locator("details").locator("summary").click();
  const finalizedEditForm = finalizedCard.locator("form").first();
  const areaInput = finalizedEditForm.getByLabel("Unit-specific area (m²)");
  await areaInput.fill("35");
  const areaEditResponse = page.waitForResponse((response) => new URL(response.url()).pathname.endsWith(`/units/${finalizedUnit.id}`) && response.request().method() === "PATCH");
  const areaEditRefresh = page.waitForResponse((response) => new URL(response.url()).pathname.endsWith("/units") && response.request().method() === "GET");
  await finalizedEditForm.getByRole("button", { name: "Save changes", exact: true }).click();
  if ((await areaEditResponse).status() !== 200) throw new Error("B003 finalized synthetic unit edit did not save");
  if ((await areaEditRefresh).status() !== 200) throw new Error("B003 manager list did not refresh after physical-unit edit");
  if ((await db.hotelRoom.findUnique({ where: { id: finalizedUnit.id }, select: { sizeSqmOverride: true } }))?.sizeSqmOverride !== 35) throw new Error("B003 finalized synthetic unit override was not persisted");
  await cards.first().waitFor({ state: "visible" });
  const editedUnitCardIndex = await loadUntilCardVisible(physicalUnitCode);
  if (editedUnitCardIndex < 0) throw new Error("B003 refreshed manager list omitted the edited synthetic unit");
  const editedUnitCard = cards.nth(editedUnitCardIndex);
  await editedUnitCard.locator("details").locator("summary").click();
  const resetForm = editedUnitCard.locator("form").first();
  await resetForm.getByRole("button", { name: "Reset to type value" }).click();
  const resetResponse = page.waitForResponse((response) => new URL(response.url()).pathname.endsWith(`/units/${finalizedUnit.id}`) && response.request().method() === "PATCH");
  await resetForm.getByRole("button", { name: "Save changes", exact: true }).click();
  if ((await resetResponse).status() !== 200) throw new Error("B003 inherited physical-unit attributes could not be restored");
  if ((await db.hotelRoom.findUnique({ where: { id: finalizedUnit.id }, select: { sizeSqmOverride: true } }))?.sizeSqmOverride !== null) throw new Error("B003 physical-unit area did not return to its inherited type value");
  assert.deepEqual(pageErrors, [], "B003 manager pages have no browser runtime errors");
  await context.close();
  browserPassed = true;
  testPassed = true;
  stage = "b003-acceptance-complete";
  console.log("HOTEL_B003_BROWSER_ACCEPTANCE=PASSED sourceRows=31 legacyRows=9 reversibleSourceEdit=PASSED independentFinalizeAndInheritance=PASSED");
});
