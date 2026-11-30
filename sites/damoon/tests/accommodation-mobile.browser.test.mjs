import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { chromium } from "playwright";
import test from "node:test";
import { galleryForLocale } from "../content.js";

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}

test("Damoon room gallery remains readable and usable across locales, themes, and viewports", async () => {
  const port = await freePort();
  const server = spawn(process.execPath, ["sites/damoon/server.mjs"], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(port) },
    stdio: "ignore",
  });
  let browser;

  try {
    const baseUrl = `http://127.0.0.1:${port}`;
    let ready = false;
    for (let attempt = 0; attempt < 60; attempt += 1) {
      if (server.exitCode !== null) throw new Error(`Damoon test server exited with ${server.exitCode}`);
      try {
        ready = (await fetch(`${baseUrl}/healthz`)).ok;
        if (ready) break;
      } catch { /* Wait for the local server to bind. */ }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.equal(ready, true, "local Damoon server becomes ready");

    browser = await chromium.launch({ headless: true, args: ["--disable-extensions"] });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    for (const locale of ["fa", "en", "ar"]) {
      const response = await page.goto(`${baseUrl}/${locale}/rooms/vip-suite`, { waitUntil: "domcontentloaded" });
      assert.equal(response?.status(), 200, `${locale} room page loads`);
      await page.locator(".accommodation-gallery__main").waitFor({ state: "visible" });
      assert.equal(await page.locator(".accommodation-page").getAttribute("dir"), locale === "en" ? "ltr" : "rtl");

      const gallery = page.locator(".accommodation-gallery__main");
      assert.ok((await gallery.getAttribute("aria-label"))?.length, `${locale} gallery opener has an accessible name`);
      assert.match(await gallery.locator("span").innerText(), /تصویر مفهومی|concept|تصميم/iu);

      for (const width of [360, 390, 640, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 844 });
        const bounds = await gallery.boundingBox();
        assert.ok(bounds && bounds.width >= 44 && bounds.height >= 44, `${locale} gallery control remains a usable target at ${width}px`);
        if (width <= 640) {
          assert.ok(Math.abs(bounds.width / bounds.height - 4 / 3) < 0.03, `${locale} mobile gallery uses its compact 4:3 frame at ${width}px`);
        }
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${locale} has no horizontal overflow at ${width}px`);
      }

      await page.setViewportSize({ width: 390, height: 844 });
      const themeToggle = page.locator("[data-theme-toggle]");
      const lightSurface = await page.locator("body").evaluate((element) => getComputedStyle(element).backgroundColor);
      await themeToggle.click();
      const darkSurface = await page.locator("body").evaluate((element) => getComputedStyle(element).backgroundColor);
      assert.notEqual(darkSurface, lightSurface, `${locale} dark mode changes the page surface`);
      assert.equal(await themeToggle.getAttribute("aria-pressed"), "true", `${locale} theme state is announced accessibly`);
      await themeToggle.click();
      assert.equal(await themeToggle.getAttribute("aria-pressed"), "false", `${locale} light mode is restored`);
    }

    await page.goto(`${baseUrl}/en/`, { waitUntil: "domcontentloaded" });
    const fallbackLobbyImage = page.locator("[data-home-slide]");
    await page.waitForFunction(() => document.querySelector("[data-home-slide]")?.src.includes("lobby"));
    assert.ok((await fallbackLobbyImage.getAttribute("src"))?.endsWith(galleryForLocale("en")[1].src), "fallback carousel initializes on its first conceptual slide");
    await page.locator("[data-home-next]").evaluate((button) => button.click());
    assert.ok((await fallbackLobbyImage.getAttribute("src"))?.endsWith(galleryForLocale("en")[2].src), "fallback next control advances one slide");
    await page.locator("[data-home-dot='0']").evaluate((button) => button.click());
    assert.ok((await fallbackLobbyImage.getAttribute("src"))?.endsWith(galleryForLocale("en")[1].src), "fallback dot selection returns to the first slide");

    await page.route("**/api/hotel/v1/website/properties/damoon-hotel?locale=en", (route) => route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        mode: "PUBLISHED", locale: "en", propertySlug: "damoon-hotel",
        content: { accommodationCatalog: { categories: [{ slug: "vip", visible: true, order: 0, title: "VIP suite" }] } },
        propertyGallery: [
          { src: "/api/hotel/v1/website/media/hotel-desktop-approved", altText: "Approved Damoon hotel image", sortOrder: 0, slot: "HERO_DESKTOP" },
          { src: "/api/hotel/v1/website/media/hotel-mobile-approved", altText: "Approved mobile Damoon image", sortOrder: 1, slot: "HERO_MOBILE" },
          { src: "/api/hotel/v1/website/media/gallery-approved", altText: "Approved hotel gallery image", sortOrder: 2, slot: "GALLERY" },
          { src: "/api/hotel/v1/website/media/gallery-second-approved", altText: "Approved second gallery image", sortOrder: 3, slot: "GALLERY" },
        ],
        roomGalleries: [{ categorySlug: "vip", items: [
          { src: "/api/hotel/v1/website/media/desktop-approved", altText: "Approved desktop category photo", sortOrder: 0, slot: "HERO_DESKTOP" },
          { src: "/api/hotel/v1/website/media/mobile-approved", altText: "Approved mobile category photo", sortOrder: 1, slot: "HERO_MOBILE" },
        ] }],
      }),
    }));
    await page.route("**/api/hotel/v1/website/media/**", (route) => route.fulfill({
      status: 200,
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="12" viewBox="0 0 16 12"><rect width="16" height="12" fill="#b88759"/></svg>',
    }));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${baseUrl}/en/rooms/vip-suite`, { waitUntil: "domcontentloaded" });
    const mobileSource = page.locator('source[data-cms-mobile-hero="true"]');
    await mobileSource.waitFor({ state: "attached" });
    assert.equal(await mobileSource.getAttribute("media"), "(max-width: 640px)");
    assert.equal(await mobileSource.getAttribute("srcset"), "/api/hotel/v1/website/media/mobile-approved");
    const approvedHero = page.locator(".accommodation-gallery__main img");
    await page.waitForFunction(() => document.querySelector(".accommodation-gallery__main img")?.currentSrc.endsWith("/mobile-approved"));
    assert.equal(await approvedHero.getAttribute("alt"), "Approved mobile category photo");
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.waitForFunction(() => document.querySelector(".accommodation-gallery__main img")?.currentSrc.endsWith("/desktop-approved"));
    assert.equal(await approvedHero.getAttribute("alt"), "Approved desktop category photo");

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${baseUrl}/en/`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.querySelector(".page-hero--home source[data-cms-mobile-hero='true']"));
    await page.waitForFunction(() => document.querySelector(".page-hero--home img")?.currentSrc.endsWith("/hotel-mobile-approved"));
    assert.equal(await page.locator(".page-hero--home img").getAttribute("alt"), "Approved mobile Damoon image");
    assert.equal(await page.locator(".page-hero__visual figcaption").isHidden(), true, "approved property media removes the conceptual-photo label");
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.waitForFunction(() => document.querySelector(".page-hero--home img")?.currentSrc.endsWith("/hotel-desktop-approved"));
    assert.equal(await page.locator(".page-hero--home img").getAttribute("alt"), "Approved Damoon hotel image");
    const homepageLobbyImage = page.locator("[data-home-slide]");
    await page.waitForFunction(() => document.querySelector("[data-home-slide]")?.src.endsWith("/gallery-approved"));
    assert.equal(await homepageLobbyImage.getAttribute("alt"), "Approved hotel gallery image");
    assert.equal(await page.locator(".home-gallery-list [data-published-gallery-item]").count(), 2, "homepage teaser uses the published property gallery");
    assert.ok((await page.locator(".home-gallery-list [data-published-gallery-item] img").first().getAttribute("src"))?.endsWith("/gallery-approved"), "homepage teaser displays the first approved image");
    const showPhotos = page.locator("[data-home-show-photos]");
    if (await showPhotos.count()) await showPhotos.click();
    await page.locator("[data-home-next]").evaluate((button) => button.click());
    assert.ok((await homepageLobbyImage.getAttribute("src"))?.endsWith("/gallery-second-approved"), "lobby carousel advances through approved gallery media");
    assert.equal(await homepageLobbyImage.getAttribute("alt"), "Approved second gallery image");

    await page.goto(`${baseUrl}/en/gallery`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.querySelectorAll(".gallery-grid .gallery-tile").length === 2 && document.querySelector(".gallery-grid img")?.src.endsWith("/gallery-approved"));
    const approvedGalleryTile = page.locator(".gallery-grid .gallery-tile").first();
    assert.equal(await approvedGalleryTile.getAttribute("aria-label"), "Approved hotel gallery image");
    await approvedGalleryTile.click();
    assert.equal(await page.locator(".gallery-dialog img").getAttribute("alt"), "Approved hotel gallery image");
    assert.equal(await page.locator(".gallery-dialog figcaption").count(), 0, "the CMS alt text is not invented into a caption");

    await page.goto(`${baseUrl}/fa/gallery`, { waitUntil: "domcontentloaded" });
    const galleryTiles = page.locator(".gallery-tile");
    await galleryTiles.first().waitFor({ state: "visible" });
    assert.ok(await galleryTiles.count() > 0, "public gallery contains its approved conceptual set");
    for (const width of [360, 390, 640, 768, 1024]) {
      await page.setViewportSize({ width, height: 844 });
      const firstTile = await galleryTiles.first().boundingBox();
      assert.ok(firstTile && firstTile.width >= 44 && firstTile.height >= 44, `gallery tile is a usable target at ${width}px`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `gallery has no horizontal overflow at ${width}px`);
    }
    assert.ok((await galleryTiles.first().getAttribute("aria-label"))?.length, "gallery tiles have accessible names");

    assert.deepEqual(pageErrors, [], "room pages render without browser exceptions");
  } finally {
    await browser?.close();
    server.kill();
  }
});
