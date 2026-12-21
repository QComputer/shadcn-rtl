import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";

/** Real local Next APIs, PostgreSQL and management UI. The public catalog and
 * activation gate use the synthetic property. No external providers run. */
export async function runMultiRoomBrowser(f: {
  host: string; organizationId: string; propertyId: string; username: string; password: string; checkIn: string; checkOut: string;
}) {
  const listener = createServer();
  listener.listen(0, "127.0.0.1"); await once(listener, "listening");
  const address = listener.address(); assert.ok(address && typeof address !== "string");
  const port = address.port; await new Promise<void>(done => listener.close(() => done()));
  const base = `http://127.0.0.1:${port}`, publicBase = `http://${f.host}:${port}`;
  const dist = ".next-damoon-e2e-" + randomBytes(8).toString("hex");
  const distPath = resolve(dist);
  assert.equal(dirname(distPath), resolve(".")); assert.ok(!existsSync(distPath));
  const allowed = ["PATH", "PATHEXT", "SystemRoot", "SYSTEMROOT", "windir", "ComSpec", "TEMP", "TMP", "USERPROFILE", "APPDATA", "LOCALAPPDATA"];
  const env = { ...Object.fromEntries(allowed.flatMap(key => process.env[key] === undefined ? [] : [[key, process.env[key]]])), NODE_ENV: "development" } as NodeJS.ProcessEnv;
  Object.assign(env, {
    DATABASE_URL: process.env.DATABASE_URL, DIRECT_URL: process.env.DIRECT_URL, DATABASE_RUNTIME_ADAPTER: "postgresql",
    HOTEL_BROWSER_CI_FIXTURE: process.env.CI === "true" ? "1" : "0",
    NODE_ENV: "development", NEXT_TELEMETRY_DISABLED: "1", DAMOON_NEXT_DIST_DIR: dist,
    NEXTAUTH_URL: base, NEXTAUTH_URL_INTERNAL: base, AUTH_SECRET: process.env.AUTH_SECRET, NEXTAUTH_SECRET: process.env.AUTH_SECRET, AUTH_TRUST_HOST: "true",
    NEXT_PUBLIC_APP_URL: base, NEXT_PUBLIC_DEPLOYED_APP_URL: base, BAZAR_BAZ_PLATFORM_HOSTS: "localhost,127.0.0.1",
    HOTEL_PUBLICATION_OPERATIONAL_ENABLED: "1", HOTEL_GUEST_BOOKING_REQUEST_ENABLED: "1", HOTEL_MULTI_ROOM_REQUEST_ENABLED: "1",
    HOTEL_MANUAL_ROOM_MANAGEMENT_ENABLED: "1", SMS_PROVIDER: "DRY_RUN", SMS_DRY_RUN: "true", SMS_REAL_SEND_ENABLED: "false",
    EMAIL_PROVIDER: "DRY_RUN", EMAIL_REAL_SEND_ENABLED: "false", WEB_PUSH_ENABLED: "false", WEB_PUSH_REAL_SEND_ENABLED: "false",
    NODE_OPTIONS: `--require="${resolve("scripts/e2e/hotel-multi-room-isolated-env.cjs").replaceAll("\\", "/")}"`,
  });
  const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "--hostname", "127.0.0.1", "--port", String(port)], {
    env, stdio: "ignore", windowsHide: true,
  });
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    let ready = false;
    for (let i = 0; i < 180 && server.exitCode === null; i++) {
      try { const r = await fetch(base + "/api/auth/csrf"); if (r.ok) { ready = true; break; } } catch {}
      await delay(1000);
    }
    assert.ok(ready, "isolated Next server started");
    browser = await chromium.launch({ channel: process.env.CI === "true" ? "chromium" : "chrome", headless: true, args: ["--no-sandbox", "--no-proxy-server", `--host-resolver-rules=MAP ${f.host} 127.0.0.1`] });
    const publicContext = await browser.newContext();
    // Headless Chromium cannot show the OS print dialog.
    await publicContext.addInitScript(() => {
      const open = window.open.bind(window);
      window.open = (...args) => {
        const popup = open(...args);
        if (!popup) return null;
        return new Proxy(popup, {
          set(target, key, value) { return Reflect.set(target, key, value, target); },
          get(target, key) {
            if (key === "print") return () => { target.document.documentElement.dataset.printRequested = "true"; };
            const value = Reflect.get(target, key);
            return typeof value === "function" ? value.bind(target) : value;
          },
        });
      };
    });
    const publicPage = await publicContext.newPage();
    await publicPage.route("**/multi-room-smoke?**", route => route.fulfill({ contentType: "text/html", body:
      '<!doctype html><html><body><main></main><script type="module">import {mountBooking} from "/damoon-front/booking.js";mountBooking(document.querySelector("main"),{locale:new URLSearchParams(location.search).get("locale")||"en",coordinationOnly:false,reservationEntry:true});</script></body></html>' }));
    // Synthetic media and a stub tour prevent external requests during acceptance.
    await publicPage.route("**/api/hotel/v1/room-type-media?**", route => route.fulfill({ json: {
      roomGalleries: [{ roomTypeSlug: "standard", virtualTourUrl: "https://andarama.bazarbaaz.ir/t/vip-01",
        items: [{ src: "/uploads/synthetic-room.png", slot: "GALLERY", altText: { en: "Synthetic room" } }] }],
    } }));
    await publicPage.route("**/uploads/synthetic-room.png", route => route.fulfill({ contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="60"><rect width="100" height="60" fill="gray"/></svg>' }));
    await publicContext.route("https://andarama.bazarbaaz.ir/**", route => route.fulfill({ contentType: "text/html", body: "<p>Synthetic tour</p>" }));
    const catalogResponse = publicPage.waitForResponse(r => r.url().includes("/properties/damoon-hotel/room-types?"));
    await publicPage.goto(publicBase + `/multi-room-smoke?checkIn=${f.checkIn}&checkOut=${f.checkOut}&adults=2&children=0`);
    const catalog = await catalogResponse;
    assert.equal(catalog.status(), 200, "synthetic approved catalog is reachable");
    const catalogBody = await catalog.json();
    assert.equal(catalogBody.source, "PUBLISHED");
    assert.equal(catalogBody.property?.slug, "damoon-hotel");
    assert.ok(catalogBody.roomCategories?.length >= 2, "two approved synthetic categories");
    await publicPage.locator("[data-search-preferences]").waitFor();
    const submit = async (name: string) => {
      await publicPage.locator(".booking-form button[type=submit]").click();
      const rows = publicPage.locator(".booking-room-list [data-room-row]");
      await rows.first().waitFor();
      assert.equal(await rows.count() >= 2, true);
      assert.equal(await publicPage.locator(".booking-room-list img").count(), 0);
      assert.equal(await rows.first().getAttribute("aria-haspopup"), "dialog");
      await rows.first().click();
      const media = publicPage.locator("dialog[open]").filter({ has: publicPage.locator("[data-room-media]") });
      await media.locator("img").waitFor();
      await media.getByRole("button", { name: "Virtual tour" }).click();
      await media.locator("iframe").waitFor();
      await media.locator("[data-dialog-quantity]").selectOption("1");
      await media.locator("[data-room-select]").click();
      const dialog = publicPage.locator("dialog.booking-room-dialog[open]");
      await dialog.locator("[data-quantity]").first().waitFor();
      assert.equal(await dialog.locator("[data-quantity]").count(), 1);
      await dialog.locator("[data-add-room]").click();
      await dialog.locator("[data-add-type]").first().click();
      await dialog.locator("[data-quantity]").nth(1).waitFor();
      assert.equal(await dialog.locator("[data-quantity]").count(), 2);
      await dialog.locator("[data-review-request]").click();
      await dialog.locator("[name=name]").fill(name);
      await dialog.locator("[name=phone]").fill("+989123456789");
      await dialog.locator('[data-guest="1:0"]').fill("Second Guest");
      await dialog.locator("[name=policy]").check();
      const submitted = publicPage.waitForResponse(r => r.url().includes("/api/hotel/v1/requests/multi") && r.request().method() === "POST" && r.request().postDataJSON()?.action === "submit");
      await dialog.locator("button[type=submit]").click();
      const response = await submitted;
      assert.equal(response.status(), 200, "real request submitted");
      const receipt = await response.json();
      await publicPage.locator("[data-receipt-code]").waitFor({ timeout: 60000 });
      const code = await publicPage.locator("[data-receipt-code]").innerText();
      assert.match(code, /^[0-9]{6}$/);
      assert.equal(code, receipt.trackingCode);
      assert.ok(receipt.reference && receipt.trackingToken, "private document capability returned");
      assert.equal(await dialog.locator("[data-receipt-token], [data-receipt-reference]").count(), 0);
      return { code, reference: receipt.reference, token: receipt.trackingToken };
    };
    const first = await submit("Browser Guest One");
    const documentCheck = async (item: typeof first, kind: string) => {
      const result = await publicPage.evaluate(async ({ reference, token }) => {
        const pdf = await fetch("/api/hotel/v1/documents", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ kind: "request", reference, trackingToken: token, locale: "en", format: "pdf" }),
        });
        const html = await fetch("/api/hotel/v1/documents", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ kind: "request", reference, trackingToken: token, locale: "en", format: "html" }),
        });
        return { pdfStatus: pdf.status, pdfPrefix: new TextDecoder().decode((await pdf.arrayBuffer()).slice(0, 5)), htmlStatus: html.status, html: await html.text() };
      }, item);
      assert.equal(result.pdfStatus, 200);
      assert.equal(result.pdfPrefix, "%PDF-");
      assert.equal(result.htmlStatus, 200);
      assert.ok(result.html.includes("size:A4"));
      assert.ok(result.html.includes(kind), "document has expected outcome");
    };
    await documentCheck(first, "Booking request receipt");
    await publicPage.locator("dialog[open] [data-room-close]").click();
    await publicPage.reload();
    await publicPage.locator("[data-search-preferences]").waitFor();
    const second = await submit("Browser Guest Two");
    await publicPage.locator("dialog[open] [data-room-close]").click();
    const manager = await browser.newContext();
    const page = await manager.newPage();
    const requestStatuses: number[] = [];
    page.on("response", response => { if (response.url().includes("/booking-requests")) requestStatuses.push(response.status()); });
    const { csrfToken } = await (await manager.request.get(base + "/api/auth/csrf")).json();
    const login = await manager.request.post(base + "/api/auth/callback/credentials?json=true", {
      form: { csrfToken, username: f.username, password: f.password, callbackUrl: base }, maxRedirects: 0,
    });
    const session = await (await manager.request.get(base + "/api/auth/session")).json();
    assert.ok([200, 302].includes(login.status())); assert.ok(session?.user?.id, "authenticated local manager session");
    await page.goto(base + `/en/dashboard/hotel-operations/${f.organizationId}/${f.propertyId}/guest-requests`, { waitUntil: "domcontentloaded", timeout: 90000 });
    const approve = page.locator("article").filter({ hasText: "Browser Guest One" });
    try { await approve.waitFor({ timeout: 30000 }); } catch {
      throw new Error(`Local dashboard did not render request cards. Path: ${new URL(page.url()).pathname}; request statuses: ${requestStatuses.join(",")}; page: ${(await page.locator("body").innerText()).slice(0, 900)}`);
    }
    await approve.getByRole("button", { name: "View eligible rooms" }).click();
    const selects = approve.locator("section").filter({ has: page.getByRole("heading", { name: "Allocate all rooms" }) }).locator("select");
    await selects.nth(1).waitFor({ timeout: 60000 });
    assert.equal(await selects.count(), 2);
    for (let i = 0; i < 2; i++) {
      const value = await selects.nth(i).locator("option").nth(1).getAttribute("value"); assert.ok(value);
      await selects.nth(i).selectOption(value);
    }
    const confirmation = page.waitForResponse(r => r.url().includes("/allocation") && r.request().method() === "POST");
    await approve.getByRole("button", { name: "Confirm all rooms" }).click();
    assert.equal((await confirmation).status(), 200);
    await page.reload({ waitUntil: "domcontentloaded", timeout: 90000 });
    const reject = page.locator("article").filter({ hasText: "Browser Guest Two" });
    await reject.getByLabel("Reception message to guest").fill("Please contact reception");
    await reject.locator("select").last().selectOption("DECLINED");
    await reject.getByText("Declined", { exact: true }).waitFor({ timeout: 60000 });
    await publicPage.locator(".booking-tracking summary").click();
    const track = async (item: typeof first) => {
      await publicPage.locator("[data-track-code]").fill(item.code);
      const lookup = publicPage.waitForResponse(r => r.url().includes("/api/hotel/v1/requests/status") && r.request().method() === "POST");
      await publicPage.locator("[data-track-request] button[type=submit]").click();
      const response = await lookup;
      assert.equal(response.status(), 200);
      const body = await response.json();
      assert.deepEqual(Object.keys(body), ["status"], "public tracking reveals only status");
    };
    await track(first);
    await publicPage.locator("[data-track-result]").getByText("Confirmed", { exact: true }).waitFor({ timeout: 60000 });
    await documentCheck(first, "Hotel booking voucher");
    await track(second);
    await publicPage.locator("[data-track-result]").getByText(/Declined/).first().waitFor({ timeout: 60000 });
    await documentCheck(second, "Booking outcome");
    for (const [locale, label] of [["fa", "پذیرفته نشد"], ["ar", "مرفوض"]]) {
      await publicPage.goto(publicBase + `/multi-room-smoke?locale=${locale}`);
      await publicPage.locator(".booking-tracking summary").click();
      await track(second);
      await publicPage.locator("[data-track-result]").getByText(label).first().waitFor({ timeout: 60000 });
    }
  } finally {
    await browser?.close();
    server.kill();
    if (server.exitCode === null && server.signalCode === null) await Promise.race([once(server, "exit"), delay(10000)]);
    if ((server.exitCode !== null || server.signalCode !== null) && dirname(distPath) === resolve(".") && /^\.next-damoon-e2e-[a-f0-9]{16}$/.test(dist)) {
      await rm(distPath, { recursive: true, force: true, maxRetries: 3, retryDelay: 500 });
    }
  }
}
