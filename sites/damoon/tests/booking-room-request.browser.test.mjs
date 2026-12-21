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
const room = (id, name, count, adults, beds) => ({
  roomType: { id, slug: id, name, beds, capacity: { maxAdults: adults, maxChildren: 0, maxOccupancy: adults } },
  ratePlan: { id: "rate-" + id, code: "flex", name: "Flexible", currency: "IRR" },
  availableRoomCount: count, isAvailable: true, nights: ["2030-05-10"],
  totalRate: "200", averageNightlyRate: "200",
});
const rooms = [
  room("double", "Double", 2, 2, [{ kind: "double", count: 1 }]),
  room("single", "Single", 1, 1, [{ kind: "single", count: 1 }]),
];

test("homepage and reservation entry use compact rows and allocate two doubles for four adults", { timeout: 90000 }, async () => {
  const port = await freePort(), base = "http://127.0.0.1:" + port;
  const server = spawn(process.execPath, [join(root, "server.mjs")], {
    cwd: root, env: { ...process.env, PORT: String(port) }, windowsHide: true, stdio: "ignore",
  });
  let browser;
  try {
    for (let i = 0; i < 50; i++) {
      if (server.exitCode !== null) throw Error("Damoon server exited");
      try { if ((await fetch(base + "/healthz")).ok) break; } catch {}
      if (i === 49) throw Error("Damoon server did not start");
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    const chrome = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
    browser = await chromium.launch({ headless: true, ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
    for (const locale of ["en", "fa", "ar"]) for (const path of ["/" + locale, "/" + locale + "/hotel-reservations/start"]) {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      const searches = [], quotes = [], writes = [];
      const lookups = [];
      await page.route("**/api/hotel/v1/requests/status", async route => {
        const body = route.request().postDataJSON(); lookups.push(body);
        if (body.trackingCode === "111111") return route.fulfill({ status: 404, json: { error: "Not found" } });
        if (body.trackingCode === "222222") return route.fulfill({ status: 429, json: { error: "Rate limited" } });
        if (body.trackingCode === "333333") return route.fulfill({ status: 503, json: { error: "Unavailable" } });
        return route.fulfill({ json: { status: body.trackingCode === "444444" ? "CONFIRMED" : "RECEIVED" } });
      });
      let failQuote = locale === "fa";
      await page.route("**/api/hotel/v1/properties/damoon-hotel/room-types?*", route => route.fulfill({
        json: { source: "PUBLISHED", locale, property: { slug: "damoon-hotel" }, roomCategories: [
          { slug: "double", name: "Double", maxAdults: 2, maxOccupancy: 2 },
        ], amenities: [] },
      }));
      await page.route("**/api/hotel/v1/availability/search", async route => {
        searches.push(route.request().postDataJSON());
        await route.fulfill({ json: { options: rooms, multiRoomRequestsEnabled: true } });
      });
      await page.route("**/api/hotel/v1/requests/multi", async route => {
        const body = route.request().postDataJSON();
        if (body.action === "quote") {
          quotes.push(body.data);
          if (failQuote) { failQuote = false; return route.fulfill({ status: 422, json: { error: "Stay outside property limits" } }); }
          await route.fulfill({ json: { token: "fixture", totals: body.data.units.map(() => "200"), currency: "IRR", policies: [] } });
        } else {
          writes.push(body.action);
          await route.fulfill({ json: { reference: "fixture-reference", trackingToken: "fixture-token", trackingCode: "012345", status: "RECEIVED" } });
        }
      });
      await page.route("**/api/hotel/v1/room-type-media?*", route => route.fulfill({ json: { roomGalleries: [] } }));
      await page.goto(base + path + "?checkIn=2030-05-10&checkOut=2030-05-11&adults=4&children=0");
      await page.locator(".booking-form button[type=submit]").click();
      const rows = page.locator("[data-room-row]");
      await rows.first().waitFor();
      assert.equal(await page.locator(".booking-form").count(), 1);
      assert.equal(await rows.count(), 2);
      assert.equal(await page.locator(".booking-room-list img,.booking-room-list [data-room-quantity],.booking-room-list [data-room-details]").count(), 0);
      assert.equal(await rows.first().locator("svg[aria-hidden=true]").count(), 3);
      assert.equal(searches[0].occupancy.adults, 1, "discovery must allow a type that cannot fit all four");
      await rows.first().click();
      const media = page.locator("dialog[open]:has([data-dialog-quantity])");
      assert.deepEqual(await media.locator("[data-dialog-quantity] option").allTextContents(), ["1", "2"]);
      await media.locator("[data-dialog-quantity]").selectOption("2");
      await media.locator("[data-room-select]").click();
      const planner = page.locator("dialog[open]:has([data-review-request])");
      await planner.waitFor();
      assert.deepEqual(await planner.locator("[data-unit-adults]").evaluateAll(inputs => inputs.map(i => Number(i.value))), [2, 2]);
      await planner.locator("[data-review-request]").click();
      if (locale === "fa") {
        await planner.getByText("تاریخ ورود یا مدت اقامت خارج از محدوده مجاز است. تاریخ‌ها را دوباره انتخاب کنید.").waitFor();
        await planner.locator("[data-review-request]").click();
      }
      await page.locator("dialog[open] [data-multi-request]").waitFor();
      assert.deepEqual(quotes[0].units.map(u => [u.roomTypeId, u.adults, u.childAges]), [["double", 2, []], ["double", 2, []]]);
      assert.deepEqual(writes, [], "review must not submit or hold inventory");
      const form = page.locator("[data-multi-request]");
      await form.locator("[name=name]").fill("Test Guest");
      await form.locator("[name=phone]").fill("09120000000");
      for (const guest of await form.locator("[data-guest]").all()) await guest.fill("Test Guest");
      await form.locator("[name=policy]").check();
      await form.locator("button[type=submit]").click();
      await page.locator("[data-receipt-code]").waitFor();
      assert.equal(await page.locator("[data-receipt-code]").innerText(), "012345");
      assert.equal(await page.getByText("fixture-reference").count(), 0);
      assert.equal(await page.getByText("fixture-token").count(), 0);
      assert.deepEqual(writes, ["submit"]);
      await page.locator("[data-track-receipt]").click();
      const track = page.locator("[data-track-request]");
      assert.equal(await track.locator("input").count(), 1);
      const code = track.locator("[data-track-code]");
      assert.equal(await code.inputValue(), "012345");
      await code.fill("۰١2۳٤5");
      assert.equal(await code.inputValue(), "012345");
      await track.locator("button[type=submit]").click();
      const result = track.locator("[data-track-result]");
      await result.getByText(locale === "fa" ? "دریافت‌شده" : locale === "ar" ? "تم الاستلام" : "Received", { exact: true }).waitFor();
      assert.deepEqual(lookups.at(-1), { property: "damoon-hotel", trackingCode: "012345" });
      const beforeLookup = lookups.length;
      await code.fill("12x");
      await track.locator("button[type=submit]").click();
      assert.equal(lookups.length, beforeLookup);
      const expected = {
        en: ["Enter the six-digit tracking code.", "No request was found for this code.", "Tracking is temporarily unavailable. Try again later.", "Tracking is temporarily unavailable. Try again later.", "Confirmed"],
        fa: ["کد پیگیری شش‌رقمی را وارد کنید.", "درخواستی با این کد پیدا نشد.", "پیگیری موقتاً در دسترس نیست. کمی بعد تلاش کنید.", "پیگیری موقتاً در دسترس نیست. کمی بعد تلاش کنید.", "تأییدشده"],
        ar: ["أدخل رمز المتابعة المكون من ستة أرقام.", "لم يتم العثور على طلب بهذا الرمز.", "المتابعة غير متاحة مؤقتاً. حاول لاحقاً.", "المتابعة غير متاحة مؤقتاً. حاول لاحقاً.", "مؤكد"]
      }[locale];
      await result.getByText(expected[0], { exact: true }).waitFor();
      for (const [index, value] of ["111111", "222222", "333333", "444444"].entries()) {
        await code.fill(value);
        await track.locator("button[type=submit]").click();
        await result.getByText(expected[index + 1], { exact: true }).waitFor();
      }
      if (path === "/" + locale) {
        await page.goto(base + path + "?checkIn=2030-05-10&checkOut=2030-05-11&adults=1&children=0");
        await page.locator(".booking-form button[type=submit]").click();
        await page.locator("[data-room-row]").first().click();
        const single = page.locator("dialog[open]:has([data-dialog-quantity])");
        assert.deepEqual(await single.locator("[data-dialog-quantity] option").allTextContents(), ["1"]);
        await single.locator("[data-room-select]").click();
        await page.locator("dialog[open] [data-review-request]").click();
        await page.locator("dialog[open] [data-multi-request]").waitFor();
        assert.equal(quotes.at(-1).units.length, 1);
        assert.equal(quotes.at(-1).units[0].adults, 1);
        const before = searches.length;
        await page.goto(base + path + "?checkIn=2000-01-01&checkOut=2000-01-02&adults=1&children=0");
        await page.getByRole("button", { name: locale === "fa" ? "بررسی موجودی" : locale === "ar" ? "تحقق من التوفر" : "Check availability", exact: true }).waitFor();
        assert.match(await page.locator(".booking-message").innerText(), locale === "fa" ? /تاریخ ورود نمی‌تواند در گذشته باشد/ : locale === "ar" ? /تاريخ/ : /arrival|past/i);
        await page.locator(".booking-form button[type=submit]").click();
        assert.equal(searches.length, before, "stale dates must not reach availability");

      }
      await page.close();
    }
    await browser.close(); browser = null;
  } finally { await browser?.close(); server.kill(); }
});

test("activated home keeps availability search through delayed metadata and retry", { timeout: 60000 }, async () => {
  const port = await freePort(), base = "http://127.0.0.1:" + port;
  const server = spawn(process.execPath, [join(root, "server.mjs")], {
    cwd: root, env: { ...process.env, PORT: String(port) }, windowsHide: true, stdio: "ignore",
  });
  let browser;
  try {
    for (let i = 0; i < 50; i++) {
      if (server.exitCode !== null) throw Error("Damoon server exited");
      try { if ((await fetch(base + "/healthz")).ok) break; } catch {}
      if (i === 49) throw Error("Damoon server did not start");
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    const chrome = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
    browser = await chromium.launch({ headless: true, ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
    for (const path of ["/fa", "/"]) {
      const page = await browser.newPage();
      const searches = [], writes = [];
      let releaseCatalog;
      const catalogGate = new Promise(resolve => { releaseCatalog = resolve; });
      await page.route("**/api/hotel/v1/**", async route => {
        const request = route.request(), pathname = new URL(request.url()).pathname;
        if (pathname.endsWith("/room-types")) {
          await catalogGate;
          return route.fulfill({ status: 503, json: {} });
        }
        if (pathname.endsWith("/availability/search")) {
          searches.push(request.postDataJSON());
          return route.fulfill(searches.length === 1 ? { status: 503, json: {} }
            : { json: { options: rooms, multiRoomRequestsEnabled: searches.length > 2 } });
        }
        if (request.method() !== "GET") writes.push(pathname);
        return route.abort();
      });
      await page.goto(base + path + "?checkIn=2030-05-10&checkOut=2030-05-11&adults=1&children=0", { waitUntil: "domcontentloaded" });
      const cta = page.getByRole("button", { name: "بررسی موجودی", exact: true });
      // The root locale defaults to Persian in the public site.
      await cta.waitFor();
      assert.equal(await cta.isEnabled(), true);
      assert.equal(await page.getByText("ادامه برای ثبت درخواست هماهنگی", { exact: true }).count(), 0);
      await page.locator("[data-adult-count]").selectOption("2");
      await page.locator("[data-adult-count]").selectOption("1");
      await page.waitForTimeout(3300);
      assert.equal(await cta.isEnabled(), true);
      releaseCatalog();
      await cta.click();
      await page.getByText("بررسی موجودی موقتاً در دسترس نیست. دوباره تلاش کنید.", { exact: true }).waitFor();
      assert.equal(await cta.isEnabled(), true);
      assert.equal(await page.locator("[data-coordination-name]").count(), 0);
      await cta.click();
      await page.getByText("بررسی موجودی موقتاً در دسترس نیست. دوباره تلاش کنید.", { exact: true }).waitFor();
      assert.equal(await cta.isEnabled(), true);
      assert.equal(await page.locator("[data-coordination-name]").count(), 0);
      await cta.click();
      await page.locator("[data-room-row]").first().waitFor();
      assert.equal(searches.length, 3);
      assert.equal(searches[2].occupancy.adults, 1);
      assert.equal(searches[2].checkIn, "2030-05-10");
      assert.deepEqual(writes, [], "search must not submit or hold inventory");
      await page.close();
    }
    const closed = await browser.newPage();
    await closed.route("**/booking-activation.js", async route => {
      const response = await route.fetch();
      const original = await response.text();
      const body = original.replace("enabled: true,", "enabled: false,");
      assert.notEqual(body, original);
      await route.fulfill({ response, body });
    });
    await closed.goto(base + "/fa", { waitUntil: "domcontentloaded" });
    await closed.getByText("رزرو آنلاین موقتاً در دسترس نیست.", { exact: true }).waitFor();
    assert.equal(await closed.locator(".booking-form").count(), 0);
    assert.equal(await closed.getByText("ادامه برای ثبت درخواست هماهنگی", { exact: true }).count(), 0);
    await closed.close();
  } finally { await browser?.close(); server.kill(); }
});
