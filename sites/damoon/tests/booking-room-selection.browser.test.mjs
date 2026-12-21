import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { chromium } from "playwright";

const root = new URL("../", import.meta.url);
const makeRoom = (id, name, beds, capacity, count, rate) => ({
  roomType: { id, slug: id, name, beds, capacity, sizeSqm: 24, amenities: [{ key: "wifi" }] },
  ratePlan: { id: "rate-" + id, code: "flex", name: "Flexible", currency: "TOMAN" },
  nights: ["2030-05-10", "2030-05-11"], totalRate: rate, averageNightlyRate: String(BigInt(rate) / 2n),
  availableRoomCount: count, isAvailable: true,
});
const rooms = [
  makeRoom("standard", "Standard", [{ kind: "queen", count: 1 }], { maxAdults: 2, maxChildren: 1, maxOccupancy: 3 }, 3, "200"),
  makeRoom("single", "Single", [{ kind: "single", count: 1 }], { maxAdults: 1, maxChildren: 0, maxOccupancy: 1 }, 2, "120"),
];

test("room cards, gallery and planning work across locales and themes", async () => {
  const searches = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const send = (type, body) => { res.writeHead(200, { "content-type": type }); res.end(body); };
    if (url.pathname === "/api/hotel/v1/availability/search") {
      let body = ""; for await (const chunk of req) body += chunk;
      searches.push(JSON.parse(body));
      return send("application/json", JSON.stringify({ options: [...rooms, { ...rooms[0], totalRate: "300" }, { ...rooms[1], roomType: { ...rooms[1].roomType, id: "sold" }, isAvailable: false }] }));
    }
    if (url.pathname === "/api/hotel/v1/room-type-media") return send("application/json", JSON.stringify({ roomGalleries: rooms.map(r => ({
      roomTypeSlug: r.roomType.slug, items: [{ src: "/api/media/org/uploads/one" }, { src: "/api/media/org/uploads/two" }],
      virtualTourUrl: "https://andarama.bazarbaaz.ir/t/vip-01",
    })) }));
    if (url.pathname.startsWith("/api/media/")) return send("image/svg+xml", '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="60"><rect width="100" height="60" fill="green"/></svg>');
    // Simulate an approved activation only in this isolated test server.
    if (url.pathname === "/booking-activation.js") return send("text/javascript", 'export const isDamoonPublicBookingActivated = () => true; export const isDamoonDemoBookingActivated = () => false; export const isDamoonPublicMultiRoomRequestActivated = () => false; export const isDamoonPublishedMultiRoomCatalog = () => false; export const getDamoonDemoBookingCopy = () => ({});');
    if (/^\/[a-z][a-z0-9-]*\.(js|css)$/.test(url.pathname)) {
      try { return send(url.pathname.endsWith(".css") ? "text/css" : "text/javascript", await readFile(new URL(url.pathname.slice(1), root))); }
      catch { res.writeHead(404); return res.end(); }
    }
    const locale = url.searchParams.get("locale") || "en";
    return send("text/html", `<!doctype html><html lang="${locale}" dir="${locale === "en" ? "ltr" : "rtl"}" data-brand="${url.searchParams.get("brand")}" data-mode="${url.searchParams.get("mode")}" data-theme="${url.searchParams.get("mode")}"><head><link rel="stylesheet" href="/theme-tokens.css"><link rel="stylesheet" href="/booking.css"></head><body><main id="booking"></main><script type="module">import {mountBooking} from "/booking.js"; mountBooking(document.querySelector("main"), {locale: "${locale}", coordinationOnly: false});</script></body></html>`);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.route("https://andarama.bazarbaaz.ir/**", route => route.fulfill({ contentType: "text/html", body: "<p>Test tour</p>" }));
    const base = `http://127.0.0.1:${server.address().port}/`;
    for (const locale of ["en", "fa", "ar"]) for (const brand of ["A", "D"]) for (const mode of ["light", "dark"]) {
      await page.goto(base + `?locale=${locale}&brand=${brand}&mode=${mode}&checkIn=2030-05-10&checkOut=2030-05-12&adults=3&children=0`);
      await page.locator(".booking-form button[type=submit]").click();
      await page.locator(".booking-option").first().waitFor();
      assert.equal(await page.locator(".booking-option").count(), 2);
      await page.locator("[data-room-photo]").first().waitFor();
      await page.waitForFunction(() => [...document.querySelectorAll("[data-room-photo]")].every(i => i.complete && i.naturalWidth > 0));
      await page.locator("[data-room-details]").first().click();
      const dialog = page.locator("dialog.booking-room-dialog[open]");
      await dialog.locator("[data-next]").click();
      await dialog.locator("[data-media-room]").selectOption("1");
      await dialog.locator("[data-room-close]").click();
      assert.equal(await page.locator("dialog.booking-room-dialog[open]").count(), 0);
    }
    await page.goto(base + "?locale=en&brand=A&mode=light&checkIn=2030-05-10&checkOut=2030-05-12&adults=3&children=0");
    await page.locator(".booking-form button[type=submit]").click();
    await page.locator("[data-plan-rooms]").click();
    const planner = page.locator("dialog.booking-room-dialog[open]");
    await planner.locator("[data-quantity='0']").selectOption("1");
    await planner.locator("[data-quantity='1']").selectOption("1");
    await planner.locator("[data-unit-adults='0']").fill("2");
    await planner.locator("[data-unit-adults='0']").blur();
    assert.match(await planner.locator("section").innerText(), /Estimated total/);
    await planner.locator("[data-planner-media='0']").click();
    const media = page.locator("dialog[open]:has([data-room-media])");
    await media.getByRole("button", { name: "Virtual tour" }).click();
    assert.equal(await media.locator("iframe").count(), 1);
    await media.locator("[data-room-close]").click();
    assert.equal(await planner.locator("[data-quantity='0']").inputValue(), "1");
    await planner.locator("[data-room-close]").click();
    await page.locator("[data-select-option]").first().click();
    await page.locator("[data-selected-option-heading]").waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(base + "?locale=fa&brand=D&mode=dark&checkIn=2030-05-10&checkOut=2030-05-12&adults=2&children=0");
    await page.locator(".booking-form button[type=submit]").click();
    await page.locator("[data-room-details]").first().click();
    const mobileDialog = page.locator("dialog[open]:has([data-room-media])");
    assert.ok((await mobileDialog.boundingBox()).width <= 390);
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("dialog[open]").count(), 0);
    assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute("data-room-details")), true);
    assert.ok(searches.length >= 13);
    assert.ok(searches.some(q => q.occupancy.adults === 1));
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});


test("home anchor and field edits survive a delayed published catalog", async () => {
  const searches = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const send = (type, body) => { res.writeHead(200, { "content-type": type }); res.end(body); };
    if (url.pathname === "/api/hotel/v1/availability/search") {
      let body = ""; for await (const chunk of req) body += chunk;
      searches.push(JSON.parse(body));
      return send("application/json", JSON.stringify({ options: rooms, multiRoomRequestsEnabled: true }));
    }
    if (/^\/[a-z][a-z0-9-]*\.(js|css)$/.test(url.pathname)) {
      try { return send(url.pathname.endsWith(".css") ? "text/css" : "text/javascript", await readFile(new URL(url.pathname.slice(1), root))); }
      catch { res.writeHead(404); return res.end(); }
    }
    return send("text/html", '<!doctype html><html lang="en" dir="ltr"><body><a href="#booking-title">Plan your stay</a><main><div id="slot"></div></main><script type="module">import {mountBooking} from "/booking.js"; mountBooking(document.querySelector("#slot"), { locale: "en", coordinationOnly: false, requestOnly: true, homeEntry: true });</script></body></html>');
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    await page.route("**/api/hotel/v1/properties/damoon-hotel/room-types?locale=en", async route => {
      await gate;
      await route.fulfill({ json: { source: "PUBLISHED", locale: "en", property: { slug: "damoon-hotel" }, roomCategories: [{ slug: "standard", name: "Standard", maxAdults: 2, maxOccupancy: 3 }], amenities: [] } });
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/?checkIn=2030-05-10&checkOut=2030-05-12&adults=4&guests=4&children=0`, { waitUntil: "domcontentloaded" });
    const form = page.locator(".booking-form");
    await form.waitFor();
    assert.equal(await form.count(), 1);
    assert.equal(await form.locator("button[type=submit]").isDisabled(), false);
    await form.getByRole("button", { name: "Check availability" }).waitFor();
    await page.getByRole("link", { name: "Plan your stay" }).click();
    await form.locator("[data-adult-count]").selectOption("3");
    release();
    await form.getByRole("button", { name: "Check availability" }).waitFor();
    assert.equal(await form.locator("[data-adult-count]").inputValue(), "3");
    await form.getByRole("button", { name: "Check availability" }).click();
    await page.locator("[data-room-row]").first().waitFor();
    assert.equal(searches.length, 1);
    assert.equal(searches[0].occupancy.adults, 1);
    await page.unroute("**/api/hotel/v1/properties/damoon-hotel/room-types?locale=en");
    await page.route("**/api/hotel/v1/properties/damoon-hotel/room-types?locale=en", route => route.fulfill({ status: 503, body: "" }));
    await page.goto(`http://127.0.0.1:${server.address().port}/?checkIn=2030-05-10&checkOut=2030-05-12&adults=4&guests=4&children=0`);
    const search = page.getByRole("button", { name: "Check availability" });
    await search.waitFor();
    assert.equal(await search.isEnabled(), true);
    assert.equal(await page.getByRole("button", { name: "Continue to coordination request" }).count(), 0);
    assert.equal(await page.locator(".booking-form").count(), 1);

  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});
