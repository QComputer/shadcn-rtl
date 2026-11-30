import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import test from "node:test";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const locales = ["fa", "en", "ar"];
const appearances = [["A", "light"], ["A", "dark"], ["D", "light"], ["D", "dark"]];
const labels = { fa: "لطفاً منتظر بمانید", en: "Please wait", ar: "يرجى الانتظار" };
const backgrounds = { "A-light": "rgb(245, 235, 221)", "A-dark": "rgb(41, 35, 31)", "D-light": "rgb(252, 250, 246)", "D-dark": "rgb(27, 26, 24)" };

async function freePort() {
  const server = createServer();
  await new Promise((resolveListen, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolveListen));
  const { port } = server.address();
  await new Promise((resolveClose, reject) => server.close((error) => error ? reject(error) : resolveClose()));
  return port;
}

test("the real Damoon initial shell uses one themed local H03 asset and exits on completion or failure", async () => {
  const port = await freePort();
  const server = spawn(process.execPath, ["sites/damoon/server.mjs"], {
    cwd: process.cwd(), env: { ...process.env, PORT: String(port) }, stdio: "ignore",
  });
  let browser;
  try {
    const baseUrl = `http://127.0.0.1:${port}`;
    let ready = false;
    for (let attempt = 0; attempt < 60; attempt += 1) {
      if (server.exitCode !== null) throw new Error(`Damoon test server exited with ${server.exitCode}`);
      try { ready = (await fetch(`${baseUrl}/healthz`)).ok; if (ready) break; } catch { /* wait for bind */ }
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 100));
    }
    assert.equal(ready, true, "local Damoon test server is ready");
    browser = await chromium.launch({ headless: true, args: ["--disable-extensions"] });
    const screenshotDir = process.env.DAMOON_LOADING_SCREENSHOT_DIR;
    if (screenshotDir) await mkdir(screenshotDir, { recursive: true });

    for (const locale of locales) {
      for (const [brand, mode] of appearances) {
        const theme = `${brand}-${mode}`;
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "no-preference" });
        await context.addInitScript(({ selectedBrand, selectedMode }) => {
          localStorage.setItem("bazarbaaz:hotel:damoon:brand", selectedBrand);
          localStorage.setItem("bazarbaaz:hotel:damoon:mode", selectedMode);
        }, { selectedBrand: brand, selectedMode: mode });
        const page = await context.newPage();
        const requestedLibraryAssets = [];
        const libraryContentTypes = [];
        page.on("request", (request) => {
          const path = new URL(request.url()).pathname;
          if (path.includes("/loading-experience/assets/")) requestedLibraryAssets.push(path);
        });
        page.on("response", (response) => {
          if (new URL(response.url()).pathname.includes("/loading-experience/assets/")) {
            libraryContentTypes.push(response.headers()["content-type"]);
          }
        });
        let releaseApp;
        let appRequestStarted;
        const appStarted = new Promise((resolveStarted) => { appRequestStarted = resolveStarted; });
        const appGate = new Promise((resolveGate) => { releaseApp = resolveGate; });
        await page.route("**/app.js", async (route) => { appRequestStarted(); await appGate; await route.continue(); });
        const pathname = locale === "fa" ? "/" : `/${locale}`;
        const navigation = page.goto(`${baseUrl}${pathname}`, { waitUntil: "commit" });
        await appStarted;
        await page.waitForFunction(() => {
          const image = document.querySelector("[data-damoon-loading-image]");
          return image?.currentSrc && image.complete && image.naturalWidth > 0;
        });
        const initial = await page.evaluate(() => {
          const loader = document.querySelector("[data-damoon-loading]");
          const image = loader.querySelector("[data-damoon-loading-image]");
          return {
            theme: loader.dataset.theme,
            model: loader.dataset.model,
            locale: loader.lang,
            direction: loader.dir,
            text: loader.querySelector("[data-damoon-loading-label]").textContent,
            currentSrc: new URL(image.currentSrc).pathname,
            busy: loader.getAttribute("aria-busy"),
            role: loader.getAttribute("role"),
            background: getComputedStyle(loader).backgroundColor,
            box: image.getBoundingClientRect().toJSON(),
            documentWidth: document.documentElement.scrollWidth,
            viewportWidth: innerWidth,
          };
        });
        assert.deepEqual(initial, {
          ...initial,
          theme,
          model: "H03",
          locale,
          direction: locale === "en" ? "ltr" : "rtl",
          text: labels[locale],
          currentSrc: `/loading-experience/assets/${theme}/H03/loader.svg`,
          busy: "true",
          role: "status",
          background: backgrounds[theme],
        });
        assert.ok(initial.box.width > 250 && initial.box.width <= 320, "art fits mobile while keeping its intrinsic bounds");
        assert.ok(Math.abs(initial.box.height - initial.box.width * 148 / 320) < 1, "reserved art dimensions preserve the supplied aspect ratio");
        assert.equal(initial.documentWidth, initial.viewportWidth, "mobile shell has no horizontal overflow");
        assert.deepEqual(requestedLibraryAssets, [`/loading-experience/assets/${theme}/H03/loader.svg`], "only the currently selected animation is requested");
        assert.deepEqual(libraryContentTypes, ["image/svg+xml"], "the selected artwork is served with the SVG image content type");

        if (screenshotDir && locale === "fa") await page.screenshot({ path: join(screenshotDir, `${theme}.png`), fullPage: true });
        releaseApp();
        await navigation;
        await page.waitForSelector("#main", { timeout: 5000 });
        assert.equal(await page.locator("[data-damoon-loading]").count(), 0, "initial loader is removed when usable page content is ready");
        await context.close();
      }
    }

    for (const [brand, mode] of appearances) {
      const theme = `${brand}-${mode}`;
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
      await context.addInitScript(({ selectedBrand, selectedMode }) => {
        localStorage.setItem("bazarbaaz:hotel:damoon:brand", selectedBrand);
        localStorage.setItem("bazarbaaz:hotel:damoon:mode", selectedMode);
      }, { selectedBrand: brand, selectedMode: mode });
      const page = await context.newPage();
      const requested = [];
      page.on("request", (request) => { const path = new URL(request.url()).pathname; if (path.includes("/loading-experience/assets/")) requested.push(path); });
      let releaseApp;
      let appRequestStarted;
      const appStarted = new Promise((resolveStarted) => { appRequestStarted = resolveStarted; });
      const appGate = new Promise((resolveGate) => { releaseApp = resolveGate; });
      await page.route("**/app.js", async (route) => { appRequestStarted(); await appGate; await route.continue(); });
      const navigation = page.goto(`${baseUrl}/`, { waitUntil: "commit" });
      await appStarted;
      await page.waitForFunction(() => {
        const image = document.querySelector("[data-damoon-loading-image]");
        return image?.currentSrc?.endsWith("/still.svg") && image.complete && image.naturalWidth > 0;
      });
      assert.deepEqual(requested, [`/loading-experience/assets/${theme}/H03/still.svg`], "reduced motion requests only the selected static counterpart");
      releaseApp();
      await navigation;
      await page.waitForSelector("#main", { timeout: 5000 });
      await context.close();
    }

    const failedContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const failedPage = await failedContext.newPage();
    await failedPage.route("**/app.js", (route) => route.abort());
    await failedPage.goto(`${baseUrl}/en`, { waitUntil: "load" });
    await failedPage.waitForFunction(() => document.querySelector("[data-damoon-loading]")?.getAttribute("aria-busy") === "false");
    assert.equal(await failedPage.locator("[data-damoon-loading]").getAttribute("role"), "alert");
    assert.equal(await failedPage.locator("[data-damoon-loading-label]").textContent(), "The page could not load. Please reload it.");
    assert.match(await failedPage.locator("[data-damoon-loading-image]").evaluate((image) => image.currentSrc), /\/H03\/still\.svg$/u, "failure stops animation and leaves a static brand fallback");
    await failedContext.close();

    const fallbackContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const fallbackPage = await fallbackContext.newPage();
    let releaseFallbackApp;
    let fallbackAppStarted;
    const fallbackStarted = new Promise((resolveStarted) => { fallbackAppStarted = resolveStarted; });
    const fallbackGate = new Promise((resolveGate) => { releaseFallbackApp = resolveGate; });
    const fallbackRequests = [];
    fallbackPage.on("request", (request) => { const path = new URL(request.url()).pathname; if (path.includes("/loading-experience/assets/")) fallbackRequests.push(path); });
    await fallbackPage.route("**/H03/loader.svg", (route) => route.abort());
    await fallbackPage.route("**/app.js", async (route) => { fallbackAppStarted(); await fallbackGate; await route.continue(); });
    const fallbackNavigation = fallbackPage.goto(`${baseUrl}/`, { waitUntil: "commit" });
    await fallbackStarted;
    await fallbackPage.waitForFunction(() => document.querySelector("[data-damoon-loading-image]")?.currentSrc.endsWith("/H03/still.svg"));
    assert.ok(fallbackRequests.some((path) => path.endsWith("/H03/loader.svg")));
    assert.ok(fallbackRequests.some((path) => path.endsWith("/H03/still.svg")), "failed animation falls back to the same approved static asset");
    releaseFallbackApp();
    await fallbackNavigation;
    await fallbackPage.waitForSelector("#main", { timeout: 5000 });
    await fallbackContext.close();
  } finally {
    await browser?.close();
    server.kill();
  }
});
