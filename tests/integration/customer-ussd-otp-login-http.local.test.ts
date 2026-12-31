import assert from "node:assert/strict";
import http from "node:http";
import { chromium } from "playwright";
import { randomInt, randomUUID } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { after, before, describe, it } from "node:test";
import { PrismaClient, type Organization } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { CustomerPhoneAuthService } from "../../lib/customer-auth/core.server";
import { customerAuthDigest } from "../../lib/customer-auth/crypto";

// Local HTTP acceptance only. Never loads dotenv/config or uses provider transport.
// Regression: the USSD OTP page (phoneless `{ otp, organization }` credentials)
// must sign in through next-auth `authorize` while progressive enrollment is enabled.
const dbUrl = new URL(process.env.DATABASE_URL ?? "https://missing.invalid");
assert.ok(["postgres:", "postgresql:"].includes(dbUrl.protocol));
assert.equal(dbUrl.hostname, "127.0.0.1");
assert.equal(dbUrl.port, "55439");
assert.equal(dbUrl.pathname, "/retail_hero_test");
assert.equal(decodeURIComponent(dbUrl.username), "hero_test");
assert.equal(decodeURIComponent(dbUrl.password), "local_admin_fixture_only");
assert.equal(dbUrl.search, "");
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: dbUrl.toString(), max: 6 }), log: [] });
const port = "3032";
const baseHost = "127.0.0.1";
const tenantHost = "phone-auth.localhost";
const baseUrl = `http://${baseHost}:${port}`;
const tenantUrl = `http://${tenantHost}:${port}`;

const prefix = `ussd-otp-http-${randomUUID()}`;
const secret = `fixture-http-${randomUUID()}-${randomUUID()}`;
const ownedOrgIds: string[] = [];
const ownedPhones = new Set<string>();
const ownedQuotaKeys = new Set<string>();
const ownedUserIds = new Set<string>();
let organization: Organization;
let server: ChildProcess | undefined;
let serverOutput = "";
let serverStartupOutput = "";

function isolatedServerEnv() {
  const allowedSystem = ["PATH", "PATHEXT", "SystemRoot", "SYSTEMROOT", "windir", "ComSpec", "TEMP", "TMP", "USERPROFILE", "APPDATA", "LOCALAPPDATA"];
  const env = Object.fromEntries(allowedSystem.flatMap((key) => process.env[key] === undefined ? [] : [[key, process.env[key]]])) as NodeJS.ProcessEnv;
  Object.assign(env, {
    DATABASE_URL: dbUrl.toString(), DIRECT_URL: dbUrl.toString(),
    LOCAL_PRISMA_EXPECTED_PORT: "55439", RETAIL_HERO_EXPECTED_DATABASE: "retail_hero_test", DATABASE_RUNTIME_ADAPTER: "postgresql",
    NODE_ENV: "development", PORT: port, NEXT_TELEMETRY_DISABLED: "1", NEXTAUTH_URL: baseUrl, NEXTAUTH_URL_INTERNAL: baseUrl,
    NEXTAUTH_SECRET: secret, AUTH_TRUST_HOST: "true", NEXT_PUBLIC_APP_URL: baseUrl, NEXT_PUBLIC_DEPLOYED_APP_URL: baseUrl,
    BAZAR_BAZ_PLATFORM_HOSTS: "localhost,127.0.0.1", CUSTOMER_PHONE_AUTH_ENABLED: "1", CUSTOMER_PROGRESSIVE_ENROLLMENT_ENABLED: "1", RETAIL_GUEST_CHECKOUT_ENABLED: "0",
    SMS_PROVIDER: "DRY_RUN", SMS_DRY_RUN: "true", SMS_REAL_SEND_ENABLED: "false", SMS_GUEST_REAL_SEND_ENABLED: "false",
    EMAIL_PROVIDER: "DRY_RUN", EMAIL_REAL_SEND_ENABLED: "false", CUSTOM_DOMAIN_PROVIDER_ENABLED: "false",
    CUSTOM_DOMAIN_REAL_MUTATION_ENABLED: "false", VERCEL_DOMAIN_AUTOMATION_DRY_RUN: "true", RUNFLARE_DOMAIN_AUTOMATION_DRY_RUN: "true",
    WEB_PUSH_ENABLED: "false", WEB_PUSH_REAL_SEND_ENABLED: "false", BLOB_READ_WRITE_TOKEN: "", VERCEL_API_TOKEN: "",
    VERCEL_ACCESS_TOKEN: "", STRIPE_SECRET_KEY: "", STRIPE_WEBHOOK_SECRET: "",
    NODE_OPTIONS: `--require=${`${process.cwd()}/scripts/dev/isolated-next-env.cjs`.replaceAll("\\", "/")}`,
  });
  return env;
}

async function waitForServer() {
  const deadline = Date.now() + 120_000;
  let lastProbe = "not attempted";
  while (Date.now() < deadline) {
    if (server?.exitCode !== null && server?.exitCode !== undefined || server?.signalCode) break;
    try {
      const response = await fetch(`${baseUrl}/api/auth/csrf`, { signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())) });
      if (response.ok) return;
      lastProbe = `HTTP ${response.status}`;
    } catch (error) { lastProbe = error instanceof Error ? error.name : "network failure"; }
    await delay(500);
  }
  const diagnostic = (serverStartupOutput + "\n--- recent server output ---\n" + serverOutput.split(/\r?\n/).slice(-35).join("\n")).replaceAll(secret, "[fixture-secret]").replaceAll(dbUrl.toString(), "[fixture-db]").replaceAll(decodeURIComponent(dbUrl.password), "[fixture-password]");
  throw new Error(`isolated Next server readiness failed: ${lastProbe}; exit=${server?.exitCode ?? "none"}; signal=${server?.signalCode ?? "none"}\n${diagnostic || "No startup output captured"}`);
}

function appendOutput(chunk: Buffer) {
  const text = chunk.toString("utf8");
  serverStartupOutput = (serverStartupOutput + text).slice(0, 12_000);
  serverOutput = (serverOutput + text).slice(-12_000);
}

type HttpResult = {
  status: number;
  headers: { get(name: string): string | null; getSetCookie(): string[] };
  json<T = unknown>(): Promise<T>;
  text(): Promise<string>;
};

function request(path: string, init: RequestInit = {}, host = tenantHost): Promise<HttpResult> {
  // Node's fetch cannot resolve *.localhost on every platform and forbids the
  // Host override; use node:http to dial loopback with the tenant Host header.
  return new Promise((resolve, reject) => {
    const outgoing = http.request({
      hostname: baseHost, port: Number(port), path, method: init.method ?? "GET",
      headers: { ...(init.headers as Record<string, string> | undefined), host: `${host}:${port}` },
    }, (incoming) => {
      const chunks: Buffer[] = [];
      incoming.on("data", chunk => chunks.push(chunk));
      incoming.on("end", () => {
        const body = Buffer.concat(chunks).toString("utf8");
        const headers = new Map<string, string>();
        for (const [key, value] of Object.entries(incoming.headers)) {
          if (value !== undefined) headers.set(key.toLowerCase(), Array.isArray(value) ? value.join(", ") : value);
        }
        const setCookies = incoming.headers["set-cookie"] ?? [];
        resolve({
          status: incoming.statusCode ?? 0,
          headers: { get: name => headers.get(name.toLowerCase()) ?? null, getSetCookie: () => setCookies },
          json: async <T>() => JSON.parse(body) as T,
          text: async () => body,
        });
      });
    });
    outgoing.on("error", reject);
    if (init.body) outgoing.write(init.body instanceof URLSearchParams ? init.body.toString() : init.body as string);
    outgoing.end();
  });
}

function cookiesFrom(response: { headers: { getSetCookie?(): string[]; get(name: string): string | null } }) {
  return (response.headers.getSetCookie?.() ?? [response.headers.get("set-cookie") ?? ""]).flatMap((value) => value.split(/,(?=[^;]+=[^;]+)/)).map((value) => value.split(";", 1)[0]).filter(Boolean);
}
function cookieHeader(cookies: string[]) { return cookies.join("; "); }

before(async () => {
  const identity = await db.$queryRaw<Array<{ database: string; role: string }>>`SELECT current_database()::text AS database, current_user::text AS role`;
  assert.deepEqual(identity, [{ database: "retail_hero_test", role: "hero_test" }]);
  organization = await db.organization.create({ data: { name: `${prefix}-tenant`, slug: prefix, type: "SHOP", locale: "fa" } });
  ownedOrgIds.push(organization.id);
  await db.organizationDomain.create({ data: { organizationId: organization.id, domain: tenantHost, normalizedDomain: tenantHost, status: "ACTIVE", providerVerified: true, dnsConfigured: true, sslReady: true, verifiedAt: new Date() } });
  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "--webpack", "--hostname", baseHost, "--port", port], { cwd: process.cwd(), env: isolatedServerEnv(), stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  server.stdout?.on("data", appendOutput); server.stderr?.on("data", appendOutput);
  server.on("error", error => appendOutput(Buffer.from(`Next spawn error: ${error.message}`)));
  await waitForServer();
});

after(async () => {
  try {
    if (server && server.exitCode === null) { server.kill(); await Promise.race([new Promise<void>(resolve => server?.once("exit", () => resolve())), delay(10_000)]); }
    const userIds = new Set<string>(ownedUserIds);
    for (const identity of await db.customerPhoneIdentity.findMany({ where: { phone: { in: [...ownedPhones] } }, select: { userId: true } })) userIds.add(identity.userId);
    await db.customerPhoneSession.deleteMany({ where: { userId: { in: [...userIds] } } });
    await db.customerClubMembership.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
    await db.customerPhoneIdentity.deleteMany({ where: { phone: { in: [...ownedPhones] } } });
    await db.customerAccessLink.deleteMany({ where: { phone: { in: [...ownedPhones] } } });
    await db.customerPhoneAuthQuota.deleteMany({ where: { key: { in: [...ownedQuotaKeys] } } });
    await db.organizationDomain.deleteMany({ where: { organizationId: { in: ownedOrgIds } } });
    await db.organization.deleteMany({ where: { id: { in: ownedOrgIds } } });
    await db.user.deleteMany({ where: { id: { in: [...userIds] } } });
    assert.equal(await db.organization.count({ where: { id: { in: ownedOrgIds } } }), 0);
  } finally { await db.$disconnect(); }
});

async function freshPhone() {
  for (let attempt = 0; attempt < 20; attempt++) {
    const phone = `09${randomInt(100_000_000, 1_000_000_000)}`;
    if (!ownedPhones.has(phone) && !await db.user.findFirst({ where: { OR: [{ name: phone }, { phone }] }, select: { id: true } }) && !await db.customerPhoneIdentity.findUnique({ where: { phone } })) { ownedPhones.add(phone); return phone; }
  }
  throw new Error("Could not allocate synthetic phone");
}

/** Mirrors the USSD dial workflow: platform-level OTP, no SMS outbox. */
async function issueUssdOtp(phone: string) {
  const issuer = new CustomerPhoneAuthService(db, { enabled: true, secret, senderAvailable: () => true });
  const ip = "2001:db8::32";
  for (const key of [`phone:${customerAuthDigest(phone, secret)}`, `ip:${customerAuthDigest(ip, secret)}`, `org:${organization.id}`]) ownedQuotaKeys.add(key);
  const result = await issuer.requestUssdOtp({ phone, organizationId: organization.id, origin: tenantUrl, ip, source: "USSD" });
  assert.match(result.otp, /^\d{4}$/);
  const link = await db.customerAccessLink.findFirstOrThrow({ where: { phone }, orderBy: { createdAt: "desc" } });
  assert.equal(link.organizationId, null, "USSD link is platform-level");
  assert.equal(link.origin, tenantUrl);
  return { phone, otp: result.otp, linkId: link.id };
}

async function callback(fields: Record<string, string>) {
  const csrf = await request("/api/auth/csrf");
  assert.equal(csrf.status, 200);
  const cookies = cookiesFrom(csrf);
  const csrfToken = (await csrf.json() as { csrfToken: string }).csrfToken;
  const response = await request("/api/auth/callback/customer-phone", {
    method: "POST", redirect: "manual",
    headers: { origin: tenantUrl, cookie: cookieHeader(cookies), "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ csrfToken, callbackUrl: tenantUrl, organization: prefix, ...fields }),
  });
  const session = await request("/api/auth/session", { headers: { cookie: cookieHeader([...cookies, ...cookiesFrom(response)]) } });
  assert.equal(session.status, 200);
  return { response, session: await session.json() as { user?: { id?: string; role?: string; organizationId?: string } } | null };
}

describe("USSD OTP customer login isolated HTTP and browser", { concurrency: false }, () => {
  it("signs in through the NextAuth callback with phoneless USSD credentials while progressive enrollment is enabled", async () => {
    const config = await request("/api/auth/customer/config");
    const data = await config.json() as { progressiveEnrollment?: boolean };
    assert.equal(data.progressiveEnrollment, true, "progressive gate is enabled for this regression fixture");

    const { phone, otp, linkId } = await issueUssdOtp(await freshPhone());
    const { response, session } = await callback({ otp });
    assert.ok([200, 302].includes(response.status), `callback should complete; status=${response.status}`);
    assert.equal(session?.user?.role, "CUSTOMER");
    assert.equal(session?.user?.organizationId, organization.id, "session is bound to the target org resolved from the domain");
    assert.ok(session?.user?.id);
    ownedUserIds.add(session!.user!.id!);

    const link = await db.customerAccessLink.findUniqueOrThrow({ where: { id: linkId } });
    assert.ok(link.consumedAt, "OTP was consumed");
    const identity = await db.customerPhoneIdentity.findUniqueOrThrow({ where: { phone } });
    assert.equal(identity.userId, session!.user!.id);
    const membership = await db.customerClubMembership.findUniqueOrThrow({ where: { organizationId_customerId: { organizationId: organization.id, customerId: identity.userId } } });
    assert.equal(membership.status, "ACTIVE", "auto-follow membership is created for the target org");
    const persisted = await db.customerPhoneSession.findFirstOrThrow({ where: { userId: identity.userId, organizationId: organization.id, revokedAt: null } });
    assert.ok(persisted.expiresAt > new Date());
  });

  it("keeps legacy phone-bearing marketing/OTP credentials blocked while progressive enrollment is enabled", async () => {
    const issued = await issueUssdOtp(await freshPhone());
    const { session } = await callback({ otp: issued.otp, phone: issued.phone });
    assert.equal(session?.user, undefined, "phone-bearing legacy credentials must not bypass progressive enrollment");
    const link = await db.customerAccessLink.findUniqueOrThrow({ where: { id: issued.linkId } });
    assert.equal(link.consumedAt, null, "rejected request does not consume the OTP");
  });

  it("logs in from the /login/phone USSD page (host-resolved org, no query) and lands on the localized home", async () => {
    const browser = await chromium.launch({ headless: true, args: ["--host-resolver-rules=MAP phone-auth.localhost 127.0.0.1", "--no-proxy-server"] });
    try {
      const context = await browser.newContext({ serviceWorkers: "block" });
      await context.route("**/*", route => [tenantUrl, baseUrl].includes(new URL(route.request().url()).origin) ? route.continue() : route.abort());
      const page = await context.newPage();
      const issued = await issueUssdOtp(await freshPhone());
      const pageResponse = await page.goto(`${tenantUrl}/fa/login/phone`, { waitUntil: "networkidle", timeout: 120_000 });
      assert.equal(pageResponse?.status(), 200);
      const dial = page.locator('a[href^="tel:"]');
      await dial.waitFor({ timeout: 120_000 });
      assert.equal(await dial.getAttribute("href"), "tel:*6655*87788778*3#");
      const inputs = page.locator('input[type="text"]');
      assert.equal(await inputs.count(), 4);
      await page.waitForFunction(() => {
        const button = [...globalThis.document.querySelectorAll("button")].find(node => node.textContent?.includes("تأیید"));
        return Boolean(button && (button as HTMLButtonElement).disabled);
      }, { timeout: 15_000 });
      const response = page.waitForResponse(r => new URL(r.url()).origin === tenantUrl && new URL(r.url()).pathname === "/api/auth/callback/customer-phone" && r.request().method() === "POST", { timeout: 30_000 });
      for (const [index, digit] of [...issued.otp].entries()) await inputs.nth(index).fill(digit);
      const callbackResponse = await response;
      assert.ok([200, 302].includes(callbackResponse.status()), `page callback expected success; status=${callbackResponse.status()}`);
      await page.waitForURL(url => url.origin === tenantUrl && url.pathname === "/fa", { timeout: 30_000 });
      const probe = await context.newPage();
      let session: { user?: { id?: string; role?: string; organizationId?: string } } | null = null;
      try {
        const deadline = Date.now() + 30_000;
        while (Date.now() < deadline) {
          const r = await probe.goto(`${tenantUrl}/api/auth/session`, { waitUntil: "domcontentloaded", timeout: Math.max(1, deadline - Date.now()) });
          assert.equal(r?.status(), 200);
          session = await r!.json() as { user?: { id?: string; role?: string; organizationId?: string } } | null;
          if (session?.user?.id) break;
          await delay(500);
        }
      } finally { await probe.close(); }
      assert.equal(session?.user?.role, "CUSTOMER");
      assert.equal(session?.user?.organizationId, organization.id);
      assert.ok(session?.user?.id);
      ownedUserIds.add(session!.user!.id!);
    } finally { await browser.close(); }
  });
});
