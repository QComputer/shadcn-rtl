import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import test from "node:test";
import { chromium } from "playwright";

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

function normalizeDigits(value) {
  return value.replace(/[۰-۹٠-٩]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩".indexOf(digit) % 10)).replace(/\D/g, "");
}

test("room cards offer accessible request-only coordination and preserve stay details in fa/en/ar", { timeout: 60000 }, async () => {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ["sites/damoon/server.mjs"], {
    cwd: process.cwd(), env: { ...process.env, PORT: String(port) }, windowsHide: true, stdio: "ignore",
  });
  let browser;
  const apiRequests = [];
  let cmsFailureResponse = null;
  try {
    let ready = false;
    for (let attempt = 0; attempt < 60; attempt += 1) {
      if (server.exitCode !== null) throw new Error(`Damoon server exited with ${server.exitCode}`);
      try { ready = (await fetch(`${base}/healthz`)).ok; if (ready) break; } catch { /* Wait for startup. */ }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.equal(ready, true, "standalone Damoon server becomes ready");
    browser = await chromium.launch({ headless: true, args: ["--disable-extensions"] });
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await context.route(url => url.pathname.startsWith("/api/hotel/"), async (route) => {
      apiRequests.push(`${route.request().method()} ${route.request().url()}`);
      const url = new URL(route.request().url());
      if (["/api/hotel/v1/website/properties/damoon-hotel", "/api/hotel/v1/website/properties/damoon"].includes(url.pathname)) {
        if (cmsFailureResponse) return route.fulfill(cmsFailureResponse);
        const locale = url.searchParams.get("locale");
        const slugs = ["single", "double", "twin", "triple_suite", "quad_suite", "quint_suite", "royal", "vip"];
        const categories = slugs.map((slug, index) => ({
          slug, kind: index < 3 ? "ROOM" : "SUITE", order: index, count: [3, 9, 8, 6, 2, 1, 1, 1][index], visible: true,
          title: `Published ${slug} ${locale}`, description: `Published description ${locale}`,
        }));
        const propertySlug = url.pathname.endsWith("/damoon-hotel") ? "damoon-hotel" : "damoon";
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ mode: "PUBLISHED", locale, propertySlug, content: { accommodationCatalog: { totalRooms: 20, totalSuites: 11, categories } } }) });
      }
      return route.abort();
    });
    const page = await context.newPage();
    const query = new URLSearchParams({ checkIn: "2027-05-10", checkOut: "2027-05-13", adults: "2", guests: "2", children: "1", childAges: "7" });

    const categories = ["single", "double", "twin", "triple_suite", "quad_suite", "quint_suite", "royal", "vip"];
    const counts = [3, 9, 8, 6, 2, 1, 1, 1];
    const detailRoutes = ["single", "double", "twin", "suite-3-person", "suite-4-person", "suite-5-person", "royal-apartment", "vip-suite"];
    for (const locale of ["fa", "en", "ar"]) {
      await page.goto(`${base}/${locale}/rooms?${query}`, { waitUntil: "domcontentloaded" });
      const cards = page.locator(".accommodation-card");
      assert.equal(await cards.count(), 8, `${locale} shows all eight source-backed categories`);
      await page.waitForFunction(() => document.querySelector('[data-accommodation-category="single"] [data-accommodation-title]')?.textContent?.startsWith("Published single"), null);
      for (let index = 0; index < categories.length; index += 1) {
        const category = categories[index];
        const card = page.locator(`.accommodation-card[data-accommodation-category="${category}"]`);
        const cta = card.locator(`.accommodation-card__coordinate[href*="room=${category}"]`);
        assert.equal(await cta.count(), 1, `${locale} renders a coordination link for ${category}`);
        assert.ok(await cta.getAttribute("aria-label"), `${locale} ${category} link has an accessible name`);
        assert.ok((await cta.boundingBox())?.height >= 44, `${locale} ${category} link meets the 44px touch target`);
        assert.ok(normalizeDigits(await card.locator(".accommodation-card__count").innerText()).includes(String(counts[index])), `${locale} displays the exact source count for ${category}`);
        assert.equal(await card.locator("[data-accommodation-title]").innerText(), `Published ${category} ${locale}`, `${locale} projects approved editorial title for ${category}`);
        assert.equal(await card.getAttribute("data-damoon-source-category"), "", `${locale} source category is protected from stale CMS overrides`);
        const requestUrl = new URL(await cta.getAttribute("href"), base);
        assert.equal(requestUrl.pathname, `/${locale}/contact`, `${locale} link stays in locale`);
        assert.equal(requestUrl.searchParams.get("room"), category, `${locale} selection is retained`);
        for (const [key, value] of Object.entries({ checkIn: "2027-05-10", checkOut: "2027-05-13", adults: "2", guests: "2", children: "1", childAges: "7" })) {
          assert.equal(requestUrl.searchParams.get(key), value, `${locale} ${category} retains ${key}`);
        }
        assert.match(await card.locator(".accommodation-card__actions p").innerText(), /request|رزرو|طلب|تأیید|تأكيد/iu, `${locale} discloses request-only status`);
      }
      const languageLinks = page.locator(".language-switcher__options a");
      assert.equal(await languageLinks.count(), 3, `${locale} offers FA, EN and AR navigation`);
      const englishHref = new URL(await languageLinks.filter({ hasText: "English" }).getAttribute("href"), base);
      assert.equal(englishHref.searchParams.get("checkIn"), "2027-05-10", `${locale} language switch preserves stay context`);
      await page.goto(`${base}/${locale}/rooms/suite-3-person?${query}`, { waitUntil: "domcontentloaded" });
      await page.locator('.accommodation-detail[data-damoon-source-category]').waitFor({ state: "visible" });
      await page.waitForFunction(() => document.querySelector(".accommodation-detail [data-accommodation-title]")?.textContent === "Published triple_suite " + document.documentElement.lang, null);
      const detailTitle = await page.locator("[data-accommodation-title]").innerText();
      assert.equal(detailTitle, `Published triple_suite ${locale}`, `${locale} applies published editorial content to the verified category`);
      assert.ok(normalizeDigits(await page.locator("[data-accommodation-count]").innerText()).includes("6"), `${locale} detail preserves the source count`);
      await page.goto(`${base}/${locale}/rooms?${query}`, { waitUntil: "domcontentloaded" });
      const tariffs = page.locator("[data-damoon-printed-tariffs]");
      await tariffs.waitFor({ state: "visible" });
      assert.equal(await tariffs.getAttribute("lang"), locale, `${locale} tariff section is correctly localized`);
      for (const amount of ["26950000", "39785746", "56056000", "68878810", "80286206", "232732500", "138120000", "11351340"]) {
        assert.ok(normalizeDigits(await tariffs.innerText()).includes(amount), `${locale} prints exact source IRR amount ${amount}`);
      }
      assert.match(await tariffs.innerText(), /transaction eligibility|transaction|معامله|تداول|أهلية/iu, `${locale} says tariffs do not establish transaction eligibility`);
      assert.match(await tariffs.innerText(), /online|آنلاین|الإنترنت/iu, `${locale} keeps the tariff list informational`);
      for (let index = 0; index < detailRoutes.length; index += 1) {
        const route = detailRoutes[index];
        await page.goto(`${base}/${locale}/rooms/${route}?${query}`, { waitUntil: "domcontentloaded" });
        const detail = page.locator(".accommodation-detail[data-damoon-source-category]");
        await detail.waitFor({ state: "visible" });
        assert.equal(await detail.getAttribute("lang"), locale, `${locale} ${route} page language is correct`);
        assert.equal(await detail.getAttribute("dir"), locale === "en" ? "ltr" : "rtl", `${locale} ${route} page direction is correct`);
        assert.ok(normalizeDigits(await detail.locator("[data-accommodation-count]").innerText()).includes(String(counts[index])), `${locale} ${route} preserves its exact source category count`);
        const contactHref = new URL(await detail.locator('.accommodation-coordination__actions a[href*="/contact"]').getAttribute("href"), base);
        assert.equal(contactHref.searchParams.get("room"), categories[index], `${locale} ${route} keeps its source category identity for reception`);
        assert.match(await detail.locator(".accommodation-coordination__note").innerText(), /request|رزرو|طلب|تأیید|تأكيد/iu, `${locale} ${route} stays request-only`);
        assert.equal(await page.locator(".accommodation-related > div a").count(), 7, `${locale} ${route} links to the other seven distinct source categories`);
      }
      await page.goto(`${base}/${locale}/rooms/vip-suite`, { waitUntil: "domcontentloaded" });
      assert.equal(await page.locator(".accommodation-detail").getAttribute("data-accommodation-category"), "vip", `${locale} keeps the established VIP detail URL mapped to the VIP source category`);
      await page.goto(`${base}/${locale}/rooms/double`, { waitUntil: "domcontentloaded" });
      assert.equal(await page.locator(".accommodation-detail").getAttribute("data-accommodation-category"), "double", `${locale} keeps the established double detail URL mapped to double`);
      await page.goto(`${base}/${locale}/?${query}`, { waitUntil: "domcontentloaded" });
      const homeCategories = page.locator(".home-source-room");
      assert.equal(await homeCategories.count(), 8, `${locale} homepage links to each verified source category`);
      for (let index = 0; index < categories.length; index += 1) {
        const card = homeCategories.nth(index);
        assert.equal(await card.getAttribute("data-home-category"), categories[index], `${locale} homepage category identity is source-backed`);
        assert.equal(new URL(await card.getAttribute("href"), base).pathname, `/${locale}/rooms/${detailRoutes[index]}`, `${locale} homepage card opens its own detail page`);
        assert.ok(normalizeDigits(await card.innerText()).includes(String(counts[index])), `${locale} homepage card shows the correct non-availability count`);
        assert.match(await card.locator(".home-source-room__concept").innerText(), /concept|مفهوم|تصوري/iu, `${locale} homepage discloses conceptual artwork`);
      }
      for (const width of [360, 390, 768, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${locale} homepage has no horizontal overflow at ${width}px`);
        const firstHomeCategory = await homeCategories.first().boundingBox();
        assert.ok(firstHomeCategory && firstHomeCategory.width >= 44 && firstHomeCategory.height >= 44, `${locale} category card remains a usable link at ${width}px`);
      }
      await page.setViewportSize({ width: 390, height: 844 });
      const cardSurface = await homeCategories.first().evaluate((element) => getComputedStyle(element).backgroundColor);
      await page.locator("[data-theme-toggle]").click();
      assert.notEqual(await homeCategories.first().evaluate((element) => getComputedStyle(element).backgroundColor), cardSurface, `${locale} category cards adapt to dark theme`);
      await page.locator("[data-theme-toggle]").click();
      if (locale === "fa") {
        await page.goto(`${base}/fa/rooms/royal-apartment?${query}`, { waitUntil: "domcontentloaded" });
        const roomsNavigation = new URL(await page.locator('.site-nav a[href*="/rooms"]').getAttribute("href"), base);
        assert.equal(roomsNavigation.searchParams.get("checkIn"), "2027-05-10", "desktop navigation keeps the selected stay dates");
        assert.equal(roomsNavigation.searchParams.get("children"), "1", "desktop navigation keeps the selected party");
        const roomsBreadcrumb = new URL(await page.locator('.accommodation-crumbs a[href*="/rooms"]').getAttribute("href"), base);
        assert.equal(roomsBreadcrumb.searchParams.get("checkIn"), "2027-05-10", "room breadcrumbs keep the selected stay dates");
        const brandHome = new URL(await page.locator(".site-header .brand").getAttribute("href"), base);
        assert.equal(brandHome.searchParams.get("adults"), "2", "the brand home link keeps the selected party");
        await page.locator("[data-menu-toggle]").click();
        const mobileRoomsNavigation = new URL(await page.locator('.mobile-menu a[href*="/rooms"]').getAttribute("href"), base);
        assert.equal(mobileRoomsNavigation.searchParams.get("checkIn"), "2027-05-10", "mobile navigation keeps the selected stay dates");
        await page.locator('.mobile-menu a[href*="/rooms"]').click();
        await page.waitForURL(url => url.pathname === "/fa/rooms" && url.searchParams.get("checkIn") === "2027-05-10");
        await page.goto(`${base}/fa/rooms/royal-apartment?${query}`, { waitUntil: "domcontentloaded" });
        const sourceTourHref = await page.locator('.accommodation-gallery a[href*="/virtual-tour"]').getAttribute("href");
        const tourUrl = new URL(sourceTourHref, base);
        assert.equal(tourUrl.searchParams.get("room"), "royal-apartment", "the general tour link keeps the selected source category");
        for (const [key, value] of Object.entries({ checkIn: "2027-05-10", checkOut: "2027-05-13", adults: "2", guests: "2", children: "1", childAges: "7" })) {
          assert.equal(tourUrl.searchParams.get(key), value, `room-to-tour navigation keeps ${key}`);
        }
        await page.goto(tourUrl.href, { waitUntil: "domcontentloaded" });
        const contactTourLink = new URL(await page.locator('.page-hero__actions a[href*="/contact"]').getAttribute("href"), base);
        assert.equal(contactTourLink.searchParams.get("room"), "royal-apartment", "the tour reception action keeps the category code");
        assert.equal(contactTourLink.searchParams.get("checkIn"), "2027-05-10", "the tour reception action keeps the selected dates");
        const returnTourLink = new URL(await page.locator('.page-hero__actions a[href*="/rooms/royal-apartment"]').getAttribute("href"), base);
        assert.equal(returnTourLink.pathname, "/fa/rooms/royal-apartment", "the tour return action preserves the category context in its path");
        assert.equal(returnTourLink.searchParams.get("checkIn"), "2027-05-10", "the tour return action keeps the selected dates");
        assert.equal(returnTourLink.searchParams.get("children"), "1", "the tour return action keeps the guest count");
      }
    }
    for (const failure of [
      { status: 503, contentType: "application/json", body: JSON.stringify({ error: "WEBSITE_DISABLED", message: "Not published" }) },
      { status: 503, contentType: "text/html; charset=utf-8", body: "<!doctype html><title>503 Service Unavailable</title><h1>Service Unavailable</h1>" },
    ]) {
      cmsFailureResponse = failure;
      await page.goto(`${base}/fa/rooms?${query}`, { waitUntil: "domcontentloaded" });
      const fallbackCards = page.locator(".accommodation-card");
      assert.equal(await fallbackCards.count(), 8, `CMS ${failure.contentType} failure retains all eight bundled source categories`);
      for (const count of counts) assert.ok((await fallbackCards.allInnerTexts()).some((text) => normalizeDigits(text).includes(String(count))), `fallback retains reviewed source count ${count}`);
      assert.match(await fallbackCards.first().locator(".accommodation-card__actions p").innerText(), /request|رزرو|طلب|تأیید|تأكيد/iu, "fallback remains request-only");
    }
    cmsFailureResponse = null;
    assert.ok(apiRequests.length > 0, "room discovery reads the published public website content endpoint");
    assert.ok(apiRequests.every((request) => /^GET http:\/\/127\.0\.0\.1:\d+\/api\/hotel\/v1\/website\/properties\/(?:damoon-hotel|damoon)\?locale=(fa|en|ar)$/.test(request)), "room discovery reads only the canonical or legacy published public website endpoint");
    assert.ok(apiRequests.some((request) => request.includes("/properties/damoon-hotel?")), "the current public projection uses the canonical Production property slug");
    assert.equal(apiRequests.some((request) => /availability|quote|hold|reservation|payment|requests/i.test(request)), false, "room discovery never calls booking, availability, or payment operations");
    await context.close();
  } finally {
    await browser?.close();
    server.kill();
  }
});
