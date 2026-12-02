import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { request as httpRequest } from "node:http";
import { createServer } from "node:net";
import { test } from "node:test";
import { chromium, type Browser, type BrowserContext } from "playwright";
import { PrismaClient, type Organization } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { CustomerPhoneAuthService } from "../../lib/customer-auth/core.server";
import { customerAuthDigest, decryptCustomerAuthPayload } from "../../lib/customer-auth/crypto";

const enabled = process.env.HOTEL_CUSTOMER_DASHBOARD_HTTP_ACCEPTANCE === "1";
const loopback = "127.0.0.1";
const expectedDbPort = process.env.LOCAL_PRISMA_EXPECTED_PORT ?? "";
const appPort = 3047;
const baseUrl = `http://${loopback}:${appPort}`;
const suffix = randomUUID().replaceAll("-", "").slice(0, 14);
const prefix = `hotel-dashboard-${suffix}`;
const tenantHostA = `hotel-dashboard-a-${suffix}.localhost`;
const tenantHostB = `hotel-dashboard-b-${suffix}.localhost`;
const originA = `http://${tenantHostA}:${appPort}`;
const originB = `http://${tenantHostB}:${appPort}`;
const secret = `dashboard-fixture-${randomUUID()}-${randomUUID()}`;
const dbUrl = enabled ? new URL(process.env.DATABASE_URL ?? "https://missing.invalid") : null;

if (enabled) {
  assert.notEqual(process.env.NODE_ENV, "production");
  assert.notEqual(process.env.VERCEL_ENV, "production");
  assert.ok(!process.env.VERCEL, "hosted execution is forbidden");
  assert.match(expectedDbPort, /^\d{1,5}$/);
  assert.equal(process.env.DATABASE_RUNTIME_ADAPTER, "postgresql");
  assert.equal(process.env.RETAIL_HERO_EXPECTED_DATABASE, "retail_hero_test");
  assert.ok(["postgres:", "postgresql:"].includes(dbUrl!.protocol));
  assert.equal(dbUrl!.hostname, loopback);
  assert.equal(dbUrl!.port, expectedDbPort);
  assert.equal(dbUrl!.pathname, "/retail_hero_test");
  assert.equal(decodeURIComponent(dbUrl!.username), "hero_test");
  assert.equal(decodeURIComponent(dbUrl!.password), "local_admin_fixture_only");
  assert.equal(dbUrl!.search, "");
  assert.equal(dbUrl!.hash, "");
  assert.equal(process.env.DIRECT_URL, dbUrl!.toString());
}

const db = enabled ? new PrismaClient({ adapter: new PrismaPg({ connectionString: dbUrl!.toString(), max: 6 }), log: [] }) : null;

async function request(path: string, host: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("host", `${host}:${appPort}`);
  return new Promise<Response>((resolve, reject) => {
    const outgoing = httpRequest({ hostname: loopback, port: appPort, path, method: init.method ?? "GET", headers: Object.fromEntries(headers) }, incoming => {
      const chunks: Buffer[] = [];
      incoming.on("data", chunk => chunks.push(Buffer.from(chunk)));
      incoming.on("end", () => {
        const responseHeaders = new Headers();
        for (let index = 0; index < incoming.rawHeaders.length; index += 2) responseHeaders.append(incoming.rawHeaders[index]!, incoming.rawHeaders[index + 1]!);
        resolve(new Response(Buffer.concat(chunks), { status: incoming.statusCode, headers: responseHeaders }));
      });
      incoming.on("error", reject);
    });
    outgoing.on("error", reject);
    if (typeof init.body === "string") outgoing.write(init.body);
    outgoing.end();
  });
}

async function assertPortFree(port: number) {
  await new Promise<void>((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(port, loopback, () => probe.close(error => error ? reject(error) : resolve()));
  });
}

function isolatedServerEnv(databaseUrl: string): NodeJS.ProcessEnv {
  const allowed = ["PATH", "PATHEXT", "SystemRoot", "SYSTEMROOT", "windir", "ComSpec", "TEMP", "TMP", "USERPROFILE", "APPDATA", "LOCALAPPDATA"];
  const env = Object.fromEntries(allowed.flatMap(key => process.env[key] === undefined ? [] : [[key, process.env[key]]])) as NodeJS.ProcessEnv;
  Object.assign(env, {
    DATABASE_URL: databaseUrl, DIRECT_URL: databaseUrl,
    LOCAL_PRISMA_EXPECTED_PORT: expectedDbPort, RETAIL_HERO_EXPECTED_DATABASE: "retail_hero_test", DATABASE_RUNTIME_ADAPTER: "postgresql",
    NODE_ENV: "development", NEXT_TELEMETRY_DISABLED: "1", PORT: String(appPort),
    NEXTAUTH_URL: baseUrl, NEXTAUTH_URL_INTERNAL: baseUrl, NEXTAUTH_SECRET: secret, AUTH_TRUST_HOST: "true",
    NEXT_PUBLIC_APP_URL: baseUrl, NEXT_PUBLIC_DEPLOYED_APP_URL: baseUrl, BAZAR_BAZ_PLATFORM_HOSTS: "localhost,127.0.0.1",
    CUSTOMER_PHONE_AUTH_ENABLED: "1", CUSTOMER_PROGRESSIVE_ENROLLMENT_ENABLED: "1", CUSTOMER_AUTH_SMS_WORKER_ENABLED: "1",
    INOTI_ALLOW_LIVE_SMS: "true", INOTI_RUNTIME_MUTATIONS_APPROVED: "true", INOTI_PLATFORM_SMS_TOKEN: "synthetic-fixture-token", INOTI_PLATFORM_SMS_LINE_NO: "1000",
    HOTEL_GUEST_PORTAL_ENABLED: "1", HOTEL_GUEST_RESERVATION_CLAIM_ENABLED: "0", CUSTOMER_GUEST_CLAIM_ENABLED: "0",
    HOTEL_OPERATIONAL_RESERVATIONS_ENABLED: "0", HOTEL_ANONYMOUS_HOLD_OPERATIONAL_ENABLED: "0", HOTEL_BOOKING_OPERATIONAL_ENABLED: "0",
    HOTEL_CRON_SCHEDULER_ENABLED: "0", SMS_PROVIDER: "DRY_RUN", SMS_DRY_RUN: "true", SMS_REAL_SEND_ENABLED: "false", SMS_GUEST_REAL_SEND_ENABLED: "false",
    EMAIL_PROVIDER: "DRY_RUN", EMAIL_REAL_SEND_ENABLED: "false", EMAIL_REAL_SEND_APPROVED: "false",
    CUSTOM_DOMAIN_PROVIDER_ENABLED: "false", CUSTOM_DOMAIN_REAL_MUTATION_ENABLED: "false", WEB_PUSH_ENABLED: "false", WEB_PUSH_REAL_SEND_ENABLED: "false",
    BLOB_READ_WRITE_TOKEN: "", VERCEL_API_TOKEN: "", VERCEL_ACCESS_TOKEN: "", STRIPE_SECRET_KEY: "", STRIPE_WEBHOOK_SECRET: "",
    NODE_OPTIONS: `--require=${`${process.cwd()}/scripts/e2e/hotel-dashboard-isolated-env.cjs`.replaceAll("\\", "/")}`,
  });
  return env;
}

async function localBusinessDate(timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  return `${parts.find(part => part.type === "year")!.value}-${parts.find(part => part.type === "month")!.value}-${parts.find(part => part.type === "day")!.value}`;
}
function shiftDate(value: string, days: number) {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

test("Hotel customer dashboard guest journey in an isolated tenant fixture", { skip: !enabled }, async () => {
  const database = db!;
  const ownedOrgIds: string[] = [];
  const ownedUserIds: string[] = [];
  const ownedPhoneQuotaKeys = new Set<string>();
  let browser: Browser | undefined;
  let context: BrowserContext | undefined;
  let server: ChildProcess | undefined;
  let organizationA: Organization | undefined;
  let organizationB: Organization | undefined;
  let propertyId = "";
  let serverLogs = "";
  let otp = "";
  let syntheticPhone = "";
  try {
    const identity = await database.$queryRaw<Array<{ database: string; role: string }>>`SELECT current_database()::text AS database, current_user::text AS role`;
    assert.deepEqual(identity, [{ database: "retail_hero_test", role: "hero_test" }]);
    await assertPortFree(appPort);

    organizationA = await database.organization.create({ data: { name: `${prefix} tenant`, slug: `${prefix}-a`, type: "SHOP", vertical: "HOTEL", capabilitiesInitializedAt: new Date(), locale: "fa" } });
    organizationB = await database.organization.create({ data: { name: `${prefix} other tenant`, slug: `${prefix}-b`, type: "SHOP", vertical: "HOTEL", capabilitiesInitializedAt: new Date(), locale: "fa" } });
    ownedOrgIds.push(organizationA.id, organizationB.id);
    for (const [organization, host] of [[organizationA, tenantHostA], [organizationB, tenantHostB]] as const) {
      await database.organizationCapability.createMany({ data: (["HOTEL_BOOKING", "HOTEL_WEBSITE"] as const).map(key => ({ organizationId: organization.id, key, status: "ACTIVE" as const, enabledAt: new Date() })) });
      await database.organizationDomain.create({ data: { organizationId: organization.id, domain: host, normalizedDomain: host, status: "ACTIVE", providerVerified: true, dnsConfigured: true, sslReady: true, verifiedAt: new Date() } });
    }
    const property = await database.hotelProperty.create({ data: { organizationId: organizationA.id, organizationSlug: organizationA.slug, slug: `${prefix}-property`, name: "Dashboard acceptance hotel", timezone: "Asia/Tehran", operationalMode: "REQUEST_ONLY" } });
    propertyId = property.id;
    const reservationProperty = await database.hotelProperty.create({ data: { organizationId: organizationA.id, organizationSlug: organizationA.slug, slug: `${prefix}-reservation`, name: "Dashboard reservation acceptance hotel", timezone: "Asia/Tehran", operationalMode: "RESERVATION" } });
    const resumeRoom = await database.hotelRoomType.create({ data: { organizationId: organizationA.id, propertyId: reservationProperty.id, slug: `${prefix}-resume-room`, name: "Resume room", maxAdults: 2, maxChildren: 1, maxOccupancy: 3, beds: [{ kind: "queen", count: 1 }], totalAllotment: 2 } });
    const resumePolicy = await database.hotelCancellationPolicy.create({ data: { organizationId: organizationA.id, propertyId: reservationProperty.id, key: `${prefix}-resume-policy`, name: "Resume flexible", freeCancellationCutoffHours: 24, fullCancellationRetention: 0, version: 1 } });
    await database.hotelRatePlan.create({ data: { organizationId: organizationA.id, propertyId: reservationProperty.id, roomTypeId: resumeRoom.id, code: `${suffix}-RESUME`, name: "Resume flexible", baseNightlyRate: BigInt(125000), cancellationPolicyId: resumePolicy.id } });
    const room = await database.hotelRoomType.create({ data: { organizationId: organizationA.id, propertyId, slug: `${prefix}-room`, name: "Request room", maxAdults: 2, maxChildren: 1, maxOccupancy: 3, beds: [{ kind: "queen", count: 1 }], totalAllotment: 2 } });
    const policy = await database.hotelCancellationPolicy.create({ data: { organizationId: organizationA.id, propertyId, key: `${prefix}-policy`, name: "Fixture flexible", freeCancellationCutoffHours: 24, fullCancellationRetention: 0, version: 1 } });
    const ratePlan = await database.hotelRatePlan.create({ data: { organizationId: organizationA.id, propertyId, roomTypeId: room.id, code: `${suffix}-FLEX`, name: "Fixture flexible", baseNightlyRate: BigInt(125000), cancellationPolicyId: policy.id } });
    const today = await localBusinessDate(property.timezone);
    await database.hotelInventory.createMany({ data: [shiftDate(today, 10), shiftDate(today, 11)].map(date => ({ organizationId: organizationA!.id, propertyId, roomTypeId: room.id, date: new Date(`${date}T00:00:00.000Z`), allotment: 2 })) });
    await database.hotelInventory.createMany({ data: [shiftDate(today, 10), shiftDate(today, 11)].map(date => ({ organizationId: organizationA!.id, propertyId: reservationProperty.id, roomTypeId: resumeRoom.id, date: new Date(`${date}T00:00:00.000Z`), allotment: 2 })) });

    const databaseUrl = dbUrl!.toString();
    server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "--webpack", "--hostname", loopback, "--port", String(appPort)], { cwd: process.cwd(), env: isolatedServerEnv(databaseUrl), stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    server.stdout?.on("data", chunk => { serverLogs = (serverLogs + String(chunk)).slice(-20_000); });
    server.stderr?.on("data", chunk => { serverLogs = (serverLogs + String(chunk)).slice(-20_000); });
    const readyBy = Date.now() + 120_000;
    while (Date.now() < readyBy) {
      if (server.exitCode !== null) throw new Error(`isolated Next exited early: ${serverLogs.slice(-3000)}`);
      try { if ((await fetch(`${baseUrl}/api/auth/csrf`)).ok) break; } catch { /* cold start */ }
      await delay(500);
    }
    assert.ok(Date.now() < readyBy, `isolated Next did not become ready: ${serverLogs.slice(-3000)}`);

    const anonymous = await request("/api/hotel/v1/customer/dashboard", tenantHostA);
    assert.equal(anonymous.status, 401);
    assert.match(anonymous.headers.get("cache-control") ?? "", /private.*no-store|no-store.*private/);
    const anonymousPage = await request("/en/hotel-reservations/guest", tenantHostA);
    const anonymousHtml = await anonymousPage.text();
    const safeServerLogs = serverLogs.replaceAll(dbUrl!.toString(), "[fixture-db]").replaceAll(secret, "[fixture-secret]");
    assert.equal(anonymousPage.status, 200, `${anonymousHtml.slice(0, 300)}\n${safeServerLogs.slice(-5000)}`);
    assert.match(anonymousHtml, /Secure customer access/);

    browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--no-sandbox", `--host-resolver-rules=MAP ${tenantHostA} 127.0.0.1,MAP ${tenantHostB} 127.0.0.1`] });
    context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 844 } });
    await context.route("**/*", route => [originA, originB, baseUrl].includes(new URL(route.request().url()).origin) ? route.continue() : route.abort());
    const phone = syntheticPhone = `09${randomInt(100_000_000, 999_999_999)}`;
    const issuer = new CustomerPhoneAuthService(database, { enabled: true, secret, senderAvailable: () => true });
    const ip = "2001:db8::30";
    for (const key of [`phone:${customerAuthDigest(phone, secret)}`, `ip:${customerAuthDigest(ip, secret)}`, `org:${organizationA.id}`]) ownedPhoneQuotaKeys.add(key);
    const issued = await issuer.requestVerification({ phone, organizationId: organizationA.id, origin: originA, ip }, "ACCOUNT_ENROLL");
    const outbox = await database.customerAccessLink.findUniqueOrThrow({ where: { id: issued.challengeId }, include: { smsOutbox: true } });
    assert.ok(outbox.smsOutbox);
    assert.equal(outbox.smsOutbox.status, "PENDING");
    assert.equal(outbox.smsOutbox.attempts, 0, "acceptance uses the encrypted synthetic OTP outbox and starts no real SMS delivery");
    assert.equal(outbox.smsOutbox.sentAt, null);
    const decoded = decryptCustomerAuthPayload(outbox.smsOutbox.encryptedPayload, secret, outbox.id);
    assert.match(decoded.url, /^OTP:\d{4}$/);
    otp = decoded.url.slice(4);
    const login = await context.newPage();
    const reservationCommands: Array<{ method: string; path: string }> = [];
    let dashboardGetCount = 0;
    login.on("request", request => {
      const url = new URL(request.url());
      if (request.method() === "GET" && url.pathname === "/api/hotel/v1/customer/dashboard") dashboardGetCount++;
      if (request.method() === "POST" && (
        url.pathname === "/api/hotel/v1/guest-reservations"
        || url.pathname === "/api/hotel/v1/quotes"
        || url.pathname === "/api/hotel/v1/holds"
        || url.pathname === "/api/hotel/v1/reservations"
        || url.pathname.startsWith("/api/organizations/") && /\/hotels\/[^/]+\/(?:holds|reservations)$/.test(url.pathname)
      )) reservationCommands.push({ method: request.method(), path: url.pathname });
    });
    await login.route("**/api/auth/customer/progressive/request", async route => route.fulfill({ status: 202, json: { accepted: true, challengeId: issued.challengeId } }));
    const resumeDates = { checkIn: shiftDate(today, 10), checkOut: shiftDate(today, 12) };
    const resumePath = `/fa/hotel-reservations/start?${new URLSearchParams({ property: reservationProperty.slug, ...resumeDates, adults: "2", guests: "2", children: "0" }).toString()}`;
    const loginResponse = await login.goto(`${originA}/fa/login/phone?organization=${encodeURIComponent(organizationA.slug)}&callbackUrl=${encodeURIComponent(resumePath)}`, { waitUntil: "domcontentloaded", timeout: 120_000 });
    assert.equal(loginResponse?.status(), 200, `phone login page response; ${serverLogs.slice(-2500)}`);
    try { await login.getByTestId("progressive-enroll").waitFor({ timeout: 20_000 }); }
    catch (error) {
      const safeServerLogs = serverLogs.replaceAll(dbUrl!.toString(), "[fixture-db]").replaceAll(secret, "[fixture-secret]");
      throw new Error(`phone enrollment form did not render: ${String(error)}\n${(await login.locator("body").innerText().catch(() => "")).slice(0, 1000)}\n${safeServerLogs.slice(-5000)}`);
    }
    await login.getByTestId("progressive-phone").fill(phone);
    await login.getByTestId("progressive-enroll").check();
    await login.getByTestId("progressive-consent").check();
    await login.getByTestId("progressive-request").click();
    await login.getByTestId("progressive-otp").waitFor();
    await login.getByTestId("progressive-otp").fill(otp);
    const callback = login.waitForResponse(response => new URL(response.url()).pathname === "/api/auth/callback/customer-phone" && response.request().method() === "POST");
    await login.getByTestId("progressive-verify").click();
    assert.ok((await callback).ok());
    await login.waitForURL(url => url.origin === originA && url.pathname === "/fa/hotel-reservations/start", { timeout: 30_000 });
    const resumedUrl = new URL(login.url());
    assert.equal(resumedUrl.searchParams.get("property"), reservationProperty.slug);
    assert.deepEqual(Object.fromEntries(resumedUrl.searchParams), { property: reservationProperty.slug, ...resumeDates, adults: "2", guests: "2", children: "0" });
    await login.locator('input[type="date"]').nth(0).waitFor({ state: "visible" });
    assert.equal(await login.locator('input[type="date"]').nth(0).inputValue(), resumeDates.checkIn);
    assert.equal(await login.locator('input[type="date"]').nth(1).inputValue(), resumeDates.checkOut);
    await login.getByRole("heading", { name: "رزروهای هتل" }).waitFor({ state: "visible" });
    assert.deepEqual(reservationCommands, [], "login return requires a fresh quote/hold/reserve action and makes no reservation command automatically");
    const sessionResponse = await login.goto(`${originA}/api/auth/session`);
    assert.equal(sessionResponse?.status(), 200);
    const session = await sessionResponse!.json() as { user?: { id?: string; organizationId?: string; role?: string } };
    assert.equal(session.user?.organizationId, organizationA.id);
    assert.equal(session.user?.role, "CUSTOMER");
    const userId = session.user?.id;
    assert.ok(userId);
    ownedUserIds.push(userId);
    assert.equal(await database.customerClubMembership.count({ where: { organizationId: organizationA.id, customerId: userId } }), 0, "customer access does not require club membership");
    await login.goto(`${originA}/en/hotel-reservations/guest`, { waitUntil: "domcontentloaded" });
    const dashboard = login.locator("[data-hotel-guest-dashboard]");
    await dashboard.waitFor({ state: "visible" });
    await login.getByRole("heading", { name: "Your stay" }).waitFor();
    await login.getByText("No requests are linked to this account yet.").waitFor();
    await login.getByText("Dashboard acceptance hotel").first().waitFor();
    assert.equal(await login.locator("details").count(), 0, "dashboard access does not depend on guest claim being enabled");
    assert.equal(await login.locator("[data-testid='customer-hotel-stay-current']").count(), 0);
    assert.equal(await login.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), true, "mobile dashboard has no horizontal overflow");

    const dashboardJson = await login.evaluate(async () => { const response = await fetch("/api/hotel/v1/customer/dashboard", { cache: "no-store" }); return { status: response.status, cache: response.headers.get("cache-control"), body: await response.json() }; });
    assert.equal(dashboardJson.status, 200);
    assert.match(dashboardJson.cache ?? "", /private.*no-store|no-store.*private/);
    assert.deepEqual(dashboardJson.body.stays, [], "no history customer starts with an empty state");
    assert.deepEqual(
      dashboardJson.body.requestProperties.map((item: { slug: string }) => item.slug).sort(),
      [property.slug, reservationProperty.slug].sort(),
      "request-only and reservation properties both remain available to the customer dashboard",
    );

    // Tenant-bound customer context is not transferable by changing the host.
    const sessionCookies = await context.cookies(originA);
    const cookie = sessionCookies.map(value => `${value.name}=${value.value}`).join("; ");
    const mismatch = await request("/api/hotel/v1/customer/dashboard", tenantHostB, { headers: { cookie } });
    assert.ok([401, 403, 404].includes(mismatch.status), `cross-tenant session must be denied, received ${mismatch.status}`);

    // A real REQUEST_ONLY request is created through the existing property workflow and then cancelled from the dashboard.
    const requestPage = await context.newPage();
    await requestPage.setViewportSize({ width: 1280, height: 900 });
    await requestPage.goto(`${originA}/en/hotel/${organizationA.id}/${propertyId}?checkIn=${shiftDate(today, 10)}&checkOut=${shiftDate(today, 12)}&adults=1`, { waitUntil: "domcontentloaded", timeout: 120_000 });
    const portal = requestPage.getByRole("region", { name: "Stay coordination requests" });
    await portal.waitFor({ state: "visible", timeout: 60_000 });
    await portal.getByLabel("Room type").selectOption(room.id);
    await portal.getByLabel("Rate plan").selectOption(ratePlan.id);
    await portal.getByRole("button", { name: "Get estimate" }).click();
    await portal.getByText("Display estimate:").waitFor({ timeout: 30_000 });
    await portal.getByLabel("Guest name").fill("Dashboard acceptance guest");
    await portal.getByLabel("Message for reception (optional)").fill("Synthetic REQUEST_ONLY dashboard acceptance.");
    await portal.getByRole("button", { name: "Send coordination request" }).click();
    await portal.getByText("Dashboard acceptance guest", { exact: false }).waitFor({ timeout: 30_000 });
    const storedRequest = await database.hotelStayRequest.findFirstOrThrow({ where: { organizationId: organizationA.id, propertyId, userId }, orderBy: { createdAt: "desc" } });
    assert.equal(storedRequest.status, "NEW");
    assert.equal((storedRequest.snapshot as { actorUserId?: string }).actorUserId, userId);
    await login.reload({ waitUntil: "domcontentloaded" });
    const requestCard = login.locator("[data-testid='customer-hotel-request']").filter({ hasText: "Dashboard acceptance hotel" });
    await requestCard.waitFor({ state: "visible" });
    await requestCard.getByRole("button", { name: "Cancel request" }).click();
    await login.getByText("Are you sure you want to cancel this request?").waitFor();
    await login.getByRole("button", { name: "Yes, cancel" }).click();
    await login.getByText("Request cancelled.", { exact: true }).waitFor({ timeout: 30_000 });
    assert.equal((await database.hotelStayRequest.findUniqueOrThrow({ where: { id: storedRequest.id } })).status, "CANCELLED");

    // Only persisted reception lifecycle events determine stay group membership.
    const existing = await database.hotelStayRequest.count({ where: { organizationId: organizationA.id, propertyId, userId } });
    assert.equal(existing, 1);
    const createStay = async (label: string, status: string, start: number, end: number, event: "checkin" | "checkout" | "cancel" | null = null) => {
      const reservation = await database.hotelReservation.create({ data: {
        organizationId: organizationA!.id, propertyId, roomTypeId: room.id, ratePlanId: ratePlan.id, reference: `${prefix}-${label}-${randomUUID().slice(0, 8)}`,
        status, checkIn: new Date(`${shiftDate(today, start)}T00:00:00.000Z`), checkOut: new Date(`${shiftDate(today, end)}T00:00:00.000Z`),
        adults: 1, totalAmount: BigInt(250000), cancellationPolicyKey: policy.key, cancellationPolicySnapshot: {}, idempotencyKey: randomUUID(),
        ...(event === "checkin" ? { checkedInAt: new Date() } : {}), ...(event === "checkout" ? { checkedOutAt: new Date() } : {}), ...(event === "cancel" ? { cancelledAt: new Date() } : {}),
      } });
      await database.hotelReservationOwnership.create({ data: { reservationId: reservation.id, organizationId: organizationA!.id, propertyId, userId: userId!, claimedAt: new Date() } });
      return reservation;
    };
    const pendingPayment = await createStay("pending-payment", "PENDING_PAYMENT", 2, 4);
    await createStay("upcoming", "CONFIRMED", 10, 12);
    await createStay("awaiting", "CONFIRMED", -2, -1);
    await createStay("current", "CHECKED_IN", -1, 2, "checkin");
    await createStay("completed", "CHECKED_OUT", -5, -3, "checkout");
    await createStay("cancelled", "CANCELLED", 5, 6, "cancel");
    await createStay("no-show", "NO_SHOW", -5, -3);
    await login.reload({ waitUntil: "domcontentloaded" });
    await login.locator("[data-testid='customer-hotel-stay-upcoming']").waitFor();
    await login.locator("[data-testid='customer-hotel-stay-awaiting_check_in']").waitFor();
    await login.locator("[data-testid='customer-hotel-stay-current']").waitFor();
    await login.locator("[data-testid='customer-hotel-stay-completed']").waitFor();
    await login.locator("[data-testid='customer-hotel-stay-cancelled']").waitFor();
    await login.locator("[data-testid='customer-hotel-stay-no_show']").waitFor();
    const pendingPaymentCard = login.locator("[data-testid='customer-hotel-pending-payment'] [data-testid='customer-hotel-stay-other']");
    await pendingPaymentCard.waitFor();
    await pendingPaymentCard.getByText("Payment pending", { exact: true }).waitFor();
    await pendingPaymentCard.locator("details > summary").click();
    await pendingPaymentCard.getByText(pendingPayment.reference, { exact: true }).waitFor();
    assert.equal(await login.locator("#previous").getByText(pendingPayment.reference, { exact: true }).count(), 0, "PENDING_PAYMENT is not presented as stay history");
    assert.equal(await pendingPaymentCard.getByRole("button", { name: /pay/i }).count(), 0, "the dashboard exposes no payment action");
    assert.equal(await login.getByText("This page does not process payment.", { exact: false }).count(), 1, "payment status is informational and does not imply online payment activation");
    assert.equal(await login.locator("[data-testid='customer-hotel-stay-current']").count(), 1, "scheduled dates do not create a current stay without CHECKED_IN");
    assert.equal(await login.locator("[data-testid='customer-hotel-stay-awaiting_check_in']").count(), 1);
    assert.equal(await login.locator("[data-testid='customer-hotel-stay-completed']").count(), 1, "only the actual CHECKED_OUT event is completed");
    assert.equal(await login.locator("[data-testid='customer-hotel-stay-no_show']").count(), 1, "NO_SHOW remains distinct from checked out");
    const updatedAtBeforeRefresh = await login.locator("time[data-testid='customer-hotel-dashboard-updated-at']").getAttribute("datetime");
    await database.hotelReservation.update({ where: { id: pendingPayment.id }, data: { status: "CONFIRMED", confirmedAt: new Date() } });
    const readsBeforeRefresh = dashboardGetCount;
    const commandsBeforeRefresh = reservationCommands.length;
    const refreshedDashboard = login.waitForResponse(response => response.request().method() === "GET" && new URL(response.url()).pathname === "/api/hotel/v1/customer/dashboard");
    await login.getByRole("button", { name: "Refresh status" }).click();
    const refreshedResponse = await refreshedDashboard;
    assert.equal(refreshedResponse.status(), 200);
    const refreshedData = await refreshedResponse.json() as { asOf: string; stays: Array<{ reference: string; status: string; phase: string }> };
    assert.equal(refreshedData.stays.find(item => item.reference === pendingPayment.reference)?.status, "CONFIRMED");
    assert.equal(refreshedData.stays.find(item => item.reference === pendingPayment.reference)?.phase, "UPCOMING", "the server classifies the confirmed stay using its property-local date");
    assert.equal(dashboardGetCount, readsBeforeRefresh + 1, "manual refresh performs exactly one dashboard GET");
    assert.equal(reservationCommands.length, commandsBeforeRefresh, "manual status refresh sends no reservation, hold, quote, or payment command");
    assert.equal(await login.locator("time[data-testid='customer-hotel-dashboard-updated-at']").getAttribute("datetime"), refreshedData.asOf, "displayed update time comes from the server response");
    assert.notEqual(refreshedData.asOf, updatedAtBeforeRefresh, "manual refresh updates the server timestamp");
    assert.equal(await login.locator("[data-testid='customer-hotel-pending-payment'] [data-testid='customer-hotel-stay-other']").count(), 0, "confirmed stay leaves the payment-pending group");
    const confirmedUpcoming = login.locator("#upcoming [data-testid='customer-hotel-stay-upcoming']").filter({ hasText: pendingPayment.reference });
    await confirmedUpcoming.locator("details > summary").click();
    await confirmedUpcoming.getByText(pendingPayment.reference, { exact: true }).waitFor();
    await confirmedUpcoming.getByText("Confirmed", { exact: true }).waitFor();
    await login.setViewportSize({ width: 1280, height: 900 });
    assert.ok(await login.locator("main[data-hotel-guest-dashboard]").isVisible(), "dashboard remains visible on desktop");
    assert.equal(await login.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), true, "desktop dashboard has no horizontal overflow");

    for (const [locale, title, direction, refreshLabel] of [["fa", "اقامت شما", "rtl", "به‌روزرسانی وضعیت"], ["en", "Your stay", "ltr", "Refresh status"], ["ar", "إقامتك", "rtl", "تحديث الحالة"]]) {
      await login.goto(`${originA}/${locale}/hotel-reservations/guest`, { waitUntil: "domcontentloaded" });
      await login.getByRole("heading", { name: title }).waitFor();
      assert.equal(await login.locator("[data-hotel-guest-dashboard]").getAttribute("dir"), direction);
      await login.getByRole("button", { name: refreshLabel }).waitFor();
    }
    const unavailablePage = await context.newPage();
    await unavailablePage.route("**/api/hotel/v1/customer/dashboard", route => route.fulfill({ status: 503, body: "" }));
    await unavailablePage.goto(`${originA}/en/hotel-reservations/guest`, { waitUntil: "domcontentloaded" });
    await unavailablePage.getByText("Stay information is currently unavailable.").waitFor();
    await unavailablePage.getByRole("button", { name: "Try again" }).waitFor();
    await unavailablePage.unroute("**/api/hotel/v1/customer/dashboard");
    await unavailablePage.route("**/api/hotel/v1/customer/dashboard", route => route.abort());
    await unavailablePage.reload({ waitUntil: "domcontentloaded" });
    await unavailablePage.getByText("We could not load your information.").waitFor();
    await unavailablePage.close();
    await login.evaluate(() => localStorage.setItem("shadcn-rtl-theme", "dark"));
    await login.reload({ waitUntil: "domcontentloaded" });
    await login.waitForFunction(() => document.documentElement.classList.contains("dark"), { timeout: 10_000 });
    assert.ok(await login.locator("main[data-hotel-guest-dashboard]").isVisible(), "dashboard remains visible in dark mode");
    await login.evaluate(() => localStorage.setItem("shadcn-rtl-theme", "light"));
    await login.reload({ waitUntil: "domcontentloaded" });
    await login.waitForFunction(() => document.documentElement.classList.contains("light"), { timeout: 10_000 });
    assert.ok(await login.locator("main[data-hotel-guest-dashboard]").isVisible(), "dashboard remains visible in light mode");
  } finally {
    await context?.close().catch(() => undefined);
    await browser?.close().catch(() => undefined);
    if (server && server.exitCode === null) { server.kill(); await new Promise<void>(resolve => server!.once("exit", () => resolve())); }
    if (ownedOrgIds.length) {
      await database.hotelReservationOwnership.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await database.hotelStayRequest.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await database.hotelReservation.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await database.hotelInventory.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await database.hotelRatePlan.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await database.hotelCancellationPolicy.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await database.hotelRoomType.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await database.hotelProperty.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await database.customerClubMembership.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await database.customerAccessLink.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await database.organizationCapability.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await database.organizationDomain.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
      await database.organization.deleteMany({ where: { id: { in: ownedOrgIds } } });
    }
    const identifiedUsers = syntheticPhone ? await database.customerPhoneIdentity.findMany({ where: { phone: syntheticPhone }, select: { userId: true } }) : [];
    const userIds = [...new Set([...ownedUserIds, ...identifiedUsers.map(row => row.userId)])];
    if (userIds.length) {
      await database.customerPhoneIdentity.deleteMany({ where: { userId: { in: userIds } } });
      await database.user.deleteMany({ where: { id: { in: userIds } } });
    }
    if (ownedPhoneQuotaKeys.size) await database.customerPhoneAuthQuota.deleteMany({ where: { key: { in: [...ownedPhoneQuotaKeys] } } });
    assert.equal(await database.organization.count({ where: { id: { in: ownedOrgIds } } }), 0, "only the test-owned tenant rows are cleaned up");
    await database.$disconnect();
  }
});
