import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { createServer as createHttpServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import test from "node:test";
import { chromium } from "playwright";

const siteRoot = resolve("sites/damoon");
const publicRoot = resolve("public/damoon-front");
const node24 = "C:/Users/disso/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node.exe";
const chromePath = process.env.DAMOON_CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const palette = {
  A: { light: "#F5EBDD", dark: "#29231F" },
  D: { light: "#FCFAF6", dark: "#1B1A18" },
};

async function freePort() {
  const server = createServer();
  await new Promise((resolveListen, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolveListen));
  const { port } = server.address();
  await new Promise((resolveClose, reject) => server.close(error => error ? reject(error) : resolveClose()));
  return port;
}

async function waitReady(url, child) {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (child.exitCode !== null) throw new Error(`Damoon server exited early (${child.exitCode}).`);
    try { if ((await fetch(url)).ok) return; } catch { /* Wait for the listener to bind. */ }
    await new Promise(resolveWait => setTimeout(resolveWait, 100));
  }
  throw new Error("Damoon server did not become ready.");
}

async function startSharedPublicServer() {
  const mime = { ".css": "text/css; charset=utf-8", ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".webmanifest": "application/manifest+json; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml", ".ttf": "font/ttf", ".woff2": "font/woff2", ".webp": "image/webp" };
  const server = createHttpServer(async (request, response) => {
    if (request.method !== "GET" && request.method !== "HEAD") { response.writeHead(405); response.end(); return; }
    const pathname = new URL(request.url, "http://localhost").pathname;
    let file;
    if (pathname === "/damoon-front" || pathname === "/damoon-front/") file = resolve(publicRoot, "index.html");
    else if (pathname.startsWith("/damoon-front/")) {
      file = resolve(publicRoot, `.${pathname.slice("/damoon-front".length)}`);
      if (!file.startsWith(publicRoot + sep)) { response.writeHead(404); response.end(); return; }
    } else if (!extname(pathname)) file = resolve(publicRoot, "index.html");
    else { response.writeHead(404); response.end(); return; }
    try {
      const body = await readFile(file);
      response.writeHead(200, { "content-type": mime[extname(file).toLowerCase()] || "application/octet-stream", "cache-control": "no-store", "x-content-type-options": "nosniff" });
      response.end(request.method === "HEAD" ? undefined : body);
    } catch { response.writeHead(404); response.end(); }
  });
  await new Promise((resolveListen, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolveListen));
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((resolveClose, reject) => server.close(error => error ? reject(error) : resolveClose())) };
}

test("Damoon A/D Hermes branding works across modes, locales, devices, and both public runtimes", { timeout: 180000 }, async t => {
  if (!existsSync(chromePath)) {
    t.skip("Installed Chrome is unavailable; this acceptance requires the existing browser runtime.");
    return;
  }
  const sourcePort = await freePort();
  const source = { base: `http://127.0.0.1:${sourcePort}`, prefix: "", name: "standalone" };
  const sourceChild = spawn(existsSync(node24) ? node24 : process.execPath, [resolve(siteRoot, "server.mjs")], {
    cwd: siteRoot, env: { ...process.env, PORT: String(sourcePort) }, windowsHide: true, stdio: "ignore",
  });
  const sharedServer = await startSharedPublicServer();
  const runtimes = [source, { base: sharedServer.base, prefix: "/damoon-front", name: "shared public bundle" }];
  let browser;
  try {
    await waitReady(`${source.base}/healthz`, sourceChild);
    browser = await chromium.launch({ headless: true, executablePath: chromePath, args: ["--disable-features=HttpsFirstBalancedModeAutoEnable,HttpsUpgrades"] });
    for (const runtime of runtimes) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
      const page = await context.newPage();
      const localePath = locale => locale === "fa" ? "/rooms" : `/${locale}/rooms`;
      await page.goto(`${runtime.base}${localePath("fa")}`, { waitUntil: "domcontentloaded" });
      await page.locator("#theme-controls").waitFor({ state: "visible" });
      assert.equal(await page.locator('meta[name="robots"]').getAttribute("content"), "noindex, nofollow");

      for (const brand of ["A", "D"]) for (const mode of ["light", "dark"]) {
        if (await page.locator("html").getAttribute("data-brand") !== brand) await page.locator(`button[data-brand-choice="${brand}"]`).click();
        if (await page.locator("html").getAttribute("data-mode") !== mode) await page.locator("[data-theme-toggle]").click();
        assert.equal(await page.locator("html").getAttribute("data-brand"), brand, `${runtime.name}: brand ${brand}`);
        assert.equal(await page.locator("html").getAttribute("data-mode"), mode, `${runtime.name}: ${mode} mode`);
        assert.equal(await page.locator("html").getAttribute("data-palette"), "hermes", "the palette stays fixed to Hermes");
        assert.equal(await page.locator(`button[data-brand-choice="${brand}"]`).getAttribute("aria-pressed"), "true");
        const identity = await page.evaluate(() => ({
          background: getComputedStyle(document.documentElement).getPropertyValue("--damoon-background").trim(),
          font: getComputedStyle(document.body).fontFamily,
          logo: document.querySelector("[data-damoon-logo]").getAttribute("src"),
          favicon: document.querySelector("link[data-damoon-favicon]").getAttribute("href"),
        }));
        assert.equal(identity.background, palette[brand][mode]);
        assert.match(identity.font, brand === "A" ? /Lora/ : /Inter/);
        assert.equal(identity.logo, `${runtime.prefix}/brand/damoon/${brand}/hermes/${mode}/logo.svg`);
        assert.equal(identity.favicon, `${runtime.prefix}/brand/damoon/${brand}/hermes/${mode}/favicon.svg`);
        assert.equal(await page.locator("[data-damoon-logo]").count(), 2, "header and footer use the official brand asset");
      }

      for (const locale of ["en", "ar"]) {
        await page.goto(`${runtime.base}${localePath(locale)}`, { waitUntil: "domcontentloaded" });
        await page.locator("#theme-controls").waitFor({ state: "visible" });
        assert.equal(await page.locator("html").getAttribute("lang"), locale);
        assert.equal(await page.locator("html").getAttribute("dir"), locale === "en" ? "ltr" : "rtl");
        assert.equal(await page.locator("html").getAttribute("data-brand"), "D");
        assert.equal(await page.locator("html").getAttribute("data-mode"), "dark");
        assert.match(await page.locator("body").evaluate(element => getComputedStyle(element).fontFamily), locale === "en" ? /Inter/ : /Estedad/);
      }

      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`${runtime.base}/fa/rooms`, { waitUntil: "domcontentloaded" });
      await page.locator("#theme-controls").waitFor({ state: "visible" });
      for (const brand of ["A", "D"]) for (const mode of ["light", "dark"]) {
        if (await page.locator("html").getAttribute("data-brand") !== brand) await page.locator(`button[data-brand-choice="${brand}"]`).click();
        if (await page.locator("html").getAttribute("data-mode") !== mode) await page.locator("[data-theme-toggle]").click();
        assert.equal(await page.locator("html").getAttribute("data-brand"), brand);
        assert.equal(await page.locator("html").getAttribute("data-mode"), mode);
        const layout = await page.evaluate(() => {
          const brand = document.querySelector(".site-header .brand").getBoundingClientRect();
          const controls = document.querySelector("#theme-controls").getBoundingClientRect();
          return { scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth, brandRight: brand.right, controlsLeft: controls.left, brandLeft: brand.left, controlsRight: controls.right };
        });
        assert.ok(layout.scrollWidth <= layout.clientWidth + 1, `${runtime.name}: no mobile overflow (${JSON.stringify(layout)})`);
        assert.ok(layout.brandRight <= layout.controlsLeft + 1 || layout.controlsRight <= layout.brandLeft + 1, `${runtime.name}: logo and controls do not overlap (${JSON.stringify(layout)})`);
      }
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.locator("#theme-controls").waitFor({ state: "visible" });
      assert.equal(await page.locator("html").getAttribute("data-brand"), "D");
      assert.equal(await page.locator("html").getAttribute("data-mode"), "dark");
      assert.equal(await page.evaluate(() => localStorage.getItem("other-tenant:brand")), null, "Damoon writes no unscoped preference key");

      const manifest = await page.request.get(new URL(`${runtime.prefix}/manifest.webmanifest`, runtime.base).href).then(response => response.json());
      assert.equal(manifest.id, "/");
      assert.equal(manifest.scope, "/");
      assert.equal(manifest.start_url, "/");
      assert.deepEqual(manifest.icons.map(icon => icon.purpose), ["any", "any", "maskable", "maskable"]);
      await context.close();

      const migrated = await browser.newPage({ viewport: { width: 390, height: 844 } });
      await migrated.addInitScript(() => {
        localStorage.setItem("damoon-palette", "forest");
        localStorage.setItem("damoon-theme", "dark");
        localStorage.setItem("other-tenant:brand", "preserve");
      });
      await migrated.goto(`${runtime.base}/fa/rooms`, { waitUntil: "domcontentloaded" });
      await migrated.locator("#theme-controls").waitFor({ state: "visible" });
      assert.equal(await migrated.locator("html").getAttribute("data-brand"), "A");
      assert.equal(await migrated.locator("html").getAttribute("data-mode"), "dark");
      assert.equal(await migrated.evaluate(() => localStorage.getItem("damoon-palette")), null);
      assert.equal(await migrated.evaluate(() => localStorage.getItem("damoon-theme")), null);
      assert.equal(await migrated.evaluate(() => localStorage.getItem("other-tenant:brand")), "preserve");
      assert.equal(await migrated.locator("button[data-palette]").count(), 0);
      await migrated.close();
    }
  } finally {
    if (browser) await browser.close();
    sourceChild.kill();
    await new Promise(resolveExit => sourceChild.once("exit", resolveExit));
    await sharedServer.close();
  }
});
