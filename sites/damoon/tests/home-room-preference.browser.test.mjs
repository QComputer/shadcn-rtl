import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { chromium } from "playwright";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

test("homepage sends one preferred type or no preference for management review", { timeout: 90000 }, async () => {
  const port = await freePort(), base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [join(root, "server.mjs")], {
    cwd: root, env: { ...process.env, PORT: String(port) }, windowsHide: true, stdio: "ignore",
  });
  let browser;
  try {
    for (let i = 0; i < 50; i++) {
      if (child.exitCode !== null) throw Error("Damoon server exited");
      try { if ((await fetch(base + "/healthz")).ok) break; } catch {}
      if (i === 49) throw Error("Damoon server did not start");
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    const chrome = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
    browser = await chromium.launch({ headless: true, ...(existsSync(chrome) ? { executablePath: chrome } : {}), args: ["--disable-features=HttpsFirstBalancedModeAutoEnable,HttpsUpgrades"] });
    const catalog = { source: "PUBLISHED", property: { slug: "damoon-hotel" }, roomCategories: [
      { slug: "double-room", name: "Double room", maxAdults: 2, maxOccupancy: 2 },
      { slug: "single-room", name: "Single room", maxAdults: 1, maxOccupancy: 1 },
    ], amenities: [] };
    const checkIn = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
    const checkOut = new Date(Date.now() + 12 * 86400000).toISOString().slice(0, 10);
    for (const [locale, choice] of [["en", "double-room"], ["fa", ""], ["ar", "single-room"]]) {
      const page = await browser.newPage();
      const payloads = [], forbidden = [];
      let releaseCatalog;
      const catalogGate = new Promise(resolve => { releaseCatalog = resolve; });
      if (locale !== "en") releaseCatalog();
      await page.route("**/api/hotel/v1/properties/damoon-hotel/room-types?*", async route => {
        await catalogGate;
        await route.fulfill({ json: { ...catalog, locale } });
      });
      await page.route("**/api/hotel/v1/requests", async route => {
        payloads.push(route.request().postDataJSON());
        await route.fulfill({ status: 201, json: { reference: "G".repeat(43), trackingCode: "ABC123", status: "RECEIVED", inventoryReserved: false, bookingConfirmed: false } });
      });
      page.on("request", req => {
        if (req.method() === "POST" && /\/(?:availability\/search|requests\/multi|holds|reservations|payments)(?:\?|$)/.test(req.url())) forbidden.push(req.url());
      });
      await page.goto(`${base}/${locale}?checkIn=${checkIn}&checkOut=${checkOut}&adults=1&children=0`);
      if (locale === "en") {
        await page.locator("[data-date-field=checkIn]").click();
        releaseCatalog();
        await page.locator("[data-open-preferences]").waitFor();
        assert.equal(await page.locator(".booking-calendar[open]").count(), 1, "late catalog preserves the open calendar");
        await page.keyboard.press("Escape");
      }
      await page.locator(".home-top [data-open-preferences]").waitFor();
      await page.locator("[data-open-preferences]").click();
      const planner = page.locator(".booking-room-dialog[open]");
      await planner.locator("[data-preferred-none]").waitFor();
      if (choice) await planner.locator(`[data-preferred-type][value="${choice}"]`).check();
      else {
        await planner.locator('[data-preferred-type][value="double-room"]').check();
        await planner.locator("[data-preferred-none]").check();
      }
      await planner.locator("[data-preferred-confirm]").click();
      await page.locator(".booking-form .booking-submit[type=submit]").click();
      await page.locator("[data-coordination-name]").fill("Test Guest");
      await page.locator("[data-coordination-phone]").fill("+989120000000");
      await page.locator("[data-create-coordination-request]").click();
      await page.locator(".booking-step--confirmed").waitFor();
      assert.equal(payloads.length, 1);
      assert.equal(payloads[0].kind, "coordination");
      assert.equal(payloads[0].preferredCategory, choice || undefined);
      assert.deepEqual(forbidden, []);
      assert.match(await page.locator(".booking-step--confirmed").innerText(), /ABC123/);
      await page.close();
    }
  } finally { await browser?.close(); child.kill(); }
});
