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

test("Damoon A/D identities use distinct responsive page composition", { timeout: 60000 }, async t => {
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
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(`${base}/fa`, { waitUntil: "domcontentloaded" });
      await page.locator("#theme-controls").waitFor({ state: "visible" });
      await page.locator(`button[data-brand-choice="${brand}"]`).click();
      const hero = await page.evaluate(() => {
        const section = document.querySelector(".home-top .page-hero--home");
        const copy = section.querySelector(".page-hero__copy").getBoundingClientRect();
        const visual = section.querySelector(".page-hero__visual").getBoundingClientRect();
        const tracks = getComputedStyle(section).gridTemplateColumns;
        return { columns: tracks.match(/minmax\([^)]*\)|\S+/g).length, tracks, brand: document.documentElement.dataset.brand, copy, visual, copyBackground: getComputedStyle(section.querySelector(".page-hero__copy")).backgroundColor };
      });
      if (brand === "A") {
        assert.equal(hero.columns, 2, "Heritage keeps an editorial split hero");
        assert.ok(hero.copy.right <= hero.visual.left + 1 || hero.visual.right <= hero.copy.left + 1, "Heritage copy and image occupy separate columns");
      } else {
        assert.equal(hero.columns, 1, `Premium Minimal uses a full-bleed image plane (${JSON.stringify({tracks:hero.tracks,brand:hero.brand})})`);
        assert.ok(hero.copy.left < hero.visual.right && hero.copy.right > hero.visual.left, "Premium Minimal copy overlays the hero plane");
      }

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
