import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { chromium } from "playwright";
import test from "node:test";
import { resolve } from "node:path";

const chromePath = process.env.DAMOON_CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const node24 = "C:/Users/disso/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node.exe";

async function freePort() {
  const server = createServer();
  await new Promise((resolveListen, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolveListen));
  const { port } = server.address();
  await new Promise((resolveClose, reject) => server.close(error => error ? reject(error) : resolveClose()));
  return port;
}

test("Damoon A/D identities keep distinct hero treatment and a compact request-only guest journey", { timeout: 60000 }, async t => {
  if (!await import("node:fs").then(({ existsSync }) => existsSync(chromePath))) {
    t.skip("Installed Chrome is unavailable; this acceptance requires the existing browser runtime.");
    return;
  }
  const port = await freePort();
  const child = spawn(await import("node:fs").then(({ existsSync }) => existsSync(node24)) ? node24 : process.execPath,
    [resolve("sites/damoon/server.mjs")], { env: { ...process.env, PORT: String(port) }, windowsHide: true, stdio: "ignore" });
  let browser;
  try {
    const base = `http://127.0.0.1:${port}`;
    for (let attempt = 0; attempt < 60; attempt++) {
      if (child.exitCode !== null) throw new Error(`Damoon server exited early (${child.exitCode}).`);
      try { if ((await fetch(`${base}/healthz`)).ok) break; } catch { /* wait for listener */ }
      await new Promise(resolveWait => setTimeout(resolveWait, 100));
    }
    browser = await chromium.launch({ headless: true, executablePath: chromePath, args: ["--disable-features=HttpsFirstBalancedModeAutoEnable,HttpsUpgrades"] });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    for (const [brand, expectedColumns] of [["A", 3], ["D", 4]]) {
      for (const mode of ["light", "dark"]) {
        await page.setViewportSize({ width: 1440, height: 1000 });
        await page.goto(`${base}/fa`, { waitUntil: "domcontentloaded" });
        await page.locator("#theme-controls").waitFor({ state: "visible" });
        await page.locator(".home-top .page-hero--home").waitFor({ state: "visible" });
        await page.locator(".booking-strip").waitFor({ state: "visible" });
        await page.locator(`button[data-brand-choice="${brand}"]`).click();
      await page.locator(".home-top .page-hero--home").waitFor({ state: "visible" });
        const currentMode = await page.evaluate(() => document.documentElement.dataset.mode);
        if (currentMode !== mode) await page.locator("[data-theme-toggle]").click();
        await page.locator(".home-top .page-hero--home").waitFor({ state: "visible" });
      const hero = await page.evaluate(() => {
        const section = document.querySelector(".home-top .page-hero--home");
        const copy = section.querySelector(".page-hero__copy").getBoundingClientRect();
        const visual = section.querySelector(".page-hero__visual").getBoundingClientRect();
        const tracks = getComputedStyle(section).gridTemplateColumns;
        const reservation = document.querySelector(".booking-strip").getBoundingClientRect();
        const action = document.querySelector(".booking-form .booking-submit").getBoundingClientRect();
        const roomGrid = document.querySelector(".home-room-list__grid");
        return { columns: tracks.match(/minmax\([^)]*\)|\S+/g).length, tracks, brand: document.documentElement.dataset.brand, mode: document.documentElement.dataset.mode, copy, visual, copyBackground: getComputedStyle(section.querySelector(".page-hero__copy")).backgroundColor, reservation, action, roomColumns: getComputedStyle(roomGrid).gridTemplateColumns.split(/\s+/).length, roomCards: roomGrid.querySelectorAll("a").length, radius: getComputedStyle(document.querySelector(".booking-strip")).borderRadius, direction: getComputedStyle(section).direction };
      });
        assert.equal(hero.columns, 1, `${brand} ${mode} uses an image-led hero (${JSON.stringify(hero)})`);
        assert.ok(hero.copy.left < hero.visual.right && hero.copy.right > hero.visual.left && hero.copy.top < hero.visual.bottom && hero.copy.bottom > hero.visual.top, `${brand} ${mode} hero copy overlays the image`);
        assert.equal(hero.roomCards, 8, "all eight verified source categories remain on the homepage");
        assert.equal(hero.roomColumns, 4, "homepage room cards use the shared balanced four-column layout");
        assert.ok(hero.reservation.height < 150, `reservation bar remains compact on desktop (${hero.reservation.height}px)`);
        assert.ok(hero.action.width < hero.reservation.width * 0.32, "desktop reservation action stays visually balanced rather than full width");
        assert.notEqual(hero.radius, brand === "A" ? "3px" : "14px", "the reservation treatment remains distinct by brand");
        assert.notEqual(hero.copyBackground, "rgba(0, 0, 0, 0)", "translucent hero panel keeps an explicit contrast surface");

        await page.locator(".booking-tracking").evaluate(node => { if (node.open) node.open = false; });
        await page.locator(".booking-tracking > summary").waitFor({ state: "visible" });
        assert.equal(await page.locator("[data-track-request]").isVisible(), false, "tracking fields start collapsed");
        await page.locator(".booking-tracking > summary").click();
        assert.equal(await page.locator("[data-track-request]").isVisible(), true, "tracking opens on explicit request");

        for (const width of [360, 390, 768]) {
          await page.setViewportSize({ width, height: width < 500 ? 844 : 1024 });
          await page.goto(`${base}/fa`, { waitUntil: "domcontentloaded" });
          await page.locator("#theme-controls").waitFor({ state: "visible" });
          await page.locator(".home-top .page-hero--home").waitFor({ state: "visible" });
          await page.locator(".booking-strip").waitFor({ state: "visible" });
          await page.locator(`button[data-brand-choice="${brand}"]`).click();
      await page.locator(".home-top .page-hero--home").waitFor({ state: "visible" });
          const mobile = await page.evaluate(() => ({
            width: document.documentElement.clientWidth,
            scroll: document.documentElement.scrollWidth,
            fieldHeights: [...document.querySelectorAll(".booking-form__fields .booking-field")].map(node => node.getBoundingClientRect().height),
            actionHeight: document.querySelector(".booking-form__fields .booking-submit").getBoundingClientRect().height,
            trackingCollapsed: !document.querySelector(".booking-tracking").open,
            copyVisible: getComputedStyle(document.querySelector(".home-intro__copy")).display !== "none",
          }));
          assert.ok(mobile.scroll <= mobile.width + 1, `${brand} ${mode} at ${width}px has no horizontal overflow`);
          assert.ok(mobile.fieldHeights.every(height => height >= 48), `${brand} mobile reservation fields have usable touch height (${mobile.fieldHeights})`);
          assert.ok(mobile.actionHeight >= 48, "mobile primary action has a comfortable touch target");
          assert.ok(mobile.trackingCollapsed, "tracking remains secondary on mobile");
          assert.ok(mobile.copyVisible, "homepage introduction remains visible on mobile");
        }
        for (const [locale, direction] of [["en", "ltr"], ["ar", "rtl"]]) {
          await page.setViewportSize({ width: 390, height: 844 });
          await page.goto(`${base}/${locale}/rooms`, { waitUntil: "domcontentloaded" });
          const localeState = await page.evaluate(() => ({ direction: getComputedStyle(document.documentElement).direction, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, cards: document.querySelectorAll(".accommodation-card[data-damoon-source-category]").length }));
          assert.equal(localeState.direction, direction, `${locale} preserves its ${direction.toUpperCase()} direction in ${brand} ${mode}`);
          assert.ok(localeState.overflow <= 1, `${locale} catalog has no mobile horizontal overflow`);
          assert.equal(localeState.cards, 8, `${locale} catalog retains all verified categories`);
        }
      }

      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(`${base}/fa/rooms`, { waitUntil: "domcontentloaded" });
      const listing = await page.evaluate(() => ({
        columns: getComputedStyle(document.querySelector(".accommodation-grid")).gridTemplateColumns.split(/\s+/).length,
        tracks: getComputedStyle(document.querySelector(".accommodation-grid")).gridTemplateColumns,
        viewport: innerWidth,
        cards: document.querySelectorAll(".accommodation-card[data-damoon-source-category]").length,
      }));
      assert.equal(listing.columns, expectedColumns, `${brand} room listing uses its own editorial grid (${JSON.stringify(listing)})`);
      assert.equal(listing.cards, 8, "all eight verified source categories remain present");

      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`${base}/fa/rooms/single`, { waitUntil: "domcontentloaded" });
      const mobile = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        width: document.documentElement.clientWidth,
        direction: getComputedStyle(document.querySelector(".accommodation-detail__layout")).direction,
      }));
      assert.ok(mobile.scroll <= mobile.width + 1, `${brand} detail page fits mobile without horizontal overflow`);
      assert.equal(mobile.direction, "rtl", "Persian detail content remains RTL");
      await page.locator(".site-header .menu-toggle").click();
      assert.ok(await page.locator(".site-header .mobile-menu:not([hidden])").isVisible(), `${brand} mobile navigation opens`);
    }
  } finally {
    if (browser) await browser.close();
    child.kill();
    await new Promise(resolveExit => child.once("exit", resolveExit));
  }
});
