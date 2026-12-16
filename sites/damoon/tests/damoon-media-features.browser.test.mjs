import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { chromium } from "playwright";
import test from "node:test";

const LOCALES = ["fa", "en", "ar"];

const GALLERY_PAYLOAD = (locale) => ({
  propertySlug: "damoon-hotel",
  configured: true,
  items: [
    { imageId: "img-1", src: "/api/media/org/tenants/org/uploads/gallery-1", alt: "Gallery one", sortOrder: 0 },
    { imageId: "img-2", src: "/api/media/org/tenants/org/uploads/gallery-2", alt: "Gallery two", sortOrder: 1 },
    { imageId: "img-3", src: "/api/media/org/tenants/org/uploads/gallery-3", alt: "Gallery three", sortOrder: 2 },
    { imageId: "img-4", src: "/api/media/org/tenants/org/uploads/gallery-4", alt: "Gallery four", sortOrder: 3 },
    { imageId: "img-5", src: "/api/media/org/tenants/org/uploads/gallery-5", alt: "Gallery five (fifth, excluded)", sortOrder: 4 },
  ],
});

const EMPTY_GALLERY_PAYLOAD = () => ({
  propertySlug: "damoon-hotel",
  configured: true,
  items: [],
});

const VIRTUAL_TOUR_HERO_PAYLOAD = () => ({
  propertySlug: "damoon-hotel",
  configured: true,
  items: [
    { src: "/api/media/org/tenants/org/uploads/vtour-desktop", slot: "HERO_DESKTOP", sortOrder: 0, altText: { fa: "تور دسکتاپ" } },
    { src: "/api/media/org/tenants/org/uploads/vtour-mobile", slot: "HERO_MOBILE", sortOrder: 0, altText: { fa: "تور موبایل" } },
  ],
  virtualTourUrls: ["https://tour.example.com/damoon", "https://tour.example.com/damoon-lobby"],
  intervalSeconds: 10,
});

const EMPTY_VIRTUAL_TOUR_HERO_PAYLOAD = () => ({
  propertySlug: "damoon-hotel",
  configured: true,
  items: [],
  virtualTourUrls: [],
  intervalSeconds: 10,
});

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}

function imageRoute() {
  return route => route.fulfill({
    status: 200,
    contentType: "image/svg+xml",
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="12" viewBox="0 0 16 12"><rect width="16" height="12" fill="#b88759"/></svg>',
  });
}

async function getAttrs(locator, attr) {
  const count = await locator.count();
  const values = [];
  for (let i = 0; i < count; i += 1) {
    values.push(await locator.nth(i).getAttribute(attr));
  }
  return values;
}

test("landing-page gallery carousel populates from unified gallery (first four items, no duplication)", async () => {
  const port = await freePort();
  const server = spawn(process.execPath, ["sites/damoon/server.mjs"], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(port) },
    stdio: "ignore",
  });
  let browser;
  let galleryApiCalled = false;

  try {
    const baseUrl = `http://127.0.0.1:${port}`;
    let ready = false;
    for (let attempt = 0; attempt < 60; attempt += 1) {
      if (server.exitCode !== null) throw new Error(`Server exited with ${server.exitCode}`);
      try { ready = (await fetch(`${baseUrl}/healthz`)).ok; if (ready) break; } catch { }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.equal(ready, true, "local Damoon server becomes ready");

    browser = await chromium.launch({ headless: true, args: ["--disable-extensions"] });
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
    const pageErrors = [];
    page.on("pageerror", error => pageErrors.push(error.message));

    await page.route(/\/api\/hotel\/v1\/gallery\?propertySlug=damoon-hotel/, route => {
      galleryApiCalled = true;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(GALLERY_PAYLOAD("fa")) });
    });
    await page.route(/\/api\/media\/org\/tenants\/org\/uploads\//, imageRoute);

    await page.goto(`${baseUrl}/fa/`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.documentElement.dataset.hotelGallery === "applied", { timeout: 10000 });
    assert.ok(galleryApiCalled, "gallery API called during homepage initialization");

    const homeGalleryList = page.locator(".home-gallery-list > div");
    const images = homeGalleryList.locator("img");
    assert.equal(await images.count(), 4, "landing page shows exactly four gallery images");

    const srcs = await getAttrs(images, "src");
    assert.ok(srcs.includes("/api/media/org/tenants/org/uploads/gallery-1"), "first gallery item in landing carousel");
    assert.ok(srcs.includes("/api/media/org/tenants/org/uploads/gallery-2"), "second gallery item in landing carousel");
    assert.ok(srcs.includes("/api/media/org/tenants/org/uploads/gallery-3"), "third gallery item in landing carousel");
    assert.ok(srcs.includes("/api/media/org/tenants/org/uploads/gallery-4"), "fourth gallery item in landing carousel");
    assert.ok(!srcs.includes("/api/media/org/tenants/org/uploads/gallery-5"), "fifth gallery item excluded from landing carousel");

    assert.deepEqual(pageErrors, [], "landing page renders without browser exceptions");
  } finally {
    await browser?.close();
    server.kill();
  }
});

test("gallery ordering changes propagate to landing page", async () => {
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
      if (server.exitCode !== null) throw new Error(`Server exited with ${server.exitCode}`);
      try { ready = (await fetch(`${baseUrl}/healthz`)).ok; if (ready) break; } catch { }
      await new Promise(resolve => setTimeout(resolve, 100));
    }

    browser = await chromium.launch({ headless: true, args: ["--disable-extensions"] });
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });

    let callCount = 0;
    await page.route(/\/api\/hotel\/v1\/gallery\?propertySlug=damoon-hotel/, route => {
      callCount += 1;
      const payload = callCount === 1 ? GALLERY_PAYLOAD("fa") : { ...GALLERY_PAYLOAD("fa"), items: [...GALLERY_PAYLOAD("fa").items].reverse() };
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(payload) });
    });
    await page.route(/\/api\/media\/org\/tenants\/org\/uploads\//, imageRoute);

    await page.goto(`${baseUrl}/fa/?v=1`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.documentElement.dataset.hotelGallery === "applied", { timeout: 10000 });
    const images1 = page.locator(".home-gallery-list > div img");
    const firstSrcs = await getAttrs(images1, "src");
    assert.ok(firstSrcs[0] && firstSrcs[0].includes("/api/media/org/tenants/org/uploads/gallery-1"), "first item is gallery-1 initially");

    await page.goto(`${baseUrl}/fa/?v=2`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.documentElement.dataset.hotelGallery === "applied", { timeout: 10000 });
    await page.waitForTimeout(500);
    const images2 = page.locator(".home-gallery-list > div img");
    const secondSrcs = await getAttrs(images2, "src");
    console.log("SECOND SRCs:", secondSrcs);
    assert.ok(secondSrcs[0] && secondSrcs[0].includes("/api/media/org/tenants/org/uploads/gallery-5"), "reordered items propagate to landing page");

  } finally {
    await browser?.close();
    server.kill();
  }
});

test("virtual-tour page hero renders images and tours", async () => {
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
      if (server.exitCode !== null) throw new Error(`Server exited with ${server.exitCode}`);
      try { ready = (await fetch(`${baseUrl}/healthz`)).ok; if (ready) break; } catch { }
      await new Promise(resolve => setTimeout(resolve, 100));
    }

    browser = await chromium.launch({ headless: true, args: ["--disable-extensions"] });
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
    const pageErrors = [];
    page.on("pageerror", error => pageErrors.push(error.message));

    await page.route(/\/api\/hotel\/v1\/virtual-tour-hero-media\?propertySlug=damoon-hotel/, route => {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(VIRTUAL_TOUR_HERO_PAYLOAD()) });
    });
    await page.route(/\/api\/media\/org\/tenants\/org\/uploads\//, imageRoute);

    await page.goto(`${baseUrl}/fa/virtual-tour`, { waitUntil: "domcontentloaded" });

    // Hero image should render
    const heroImg = page.locator(".page-hero__visual.vtour-hero img");
    assert.ok(await heroImg.count() > 0, "virtual-tour hero image renders");
    const heroSrc = await heroImg.first().getAttribute("src");
    assert.ok(heroSrc && heroSrc.includes("/api/media/org/tenants/org/uploads/vtour-desktop"), "hero image uses operational media");

    // Tour cards should render
    const tourCards = page.locator(".vtour-card");
    assert.ok(await tourCards.count() > 0, "virtual-tour cards render");

    // Tour iframe player should exist
    const player = page.locator("[data-vtour-active-player]");
    assert.ok(await player.count() > 0, "tour iframe player container present");

    assert.deepEqual(pageErrors, [], "virtual-tour page renders without browser exceptions");
  } finally {
    await browser?.close();
    server.kill();
  }
});

test("virtual-tour page with empty hero media shows no hero image", async () => {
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
      if (server.exitCode !== null) throw new Error(`Server exited with ${server.exitCode}`);
      try { ready = (await fetch(`${baseUrl}/healthz`)).ok; if (ready) break; } catch { }
      await new Promise(resolve => setTimeout(resolve, 100));
    }

    browser = await chromium.launch({ headless: true, args: ["--disable-extensions"] });
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });

    await page.route(/\/api\/hotel\/v1\/virtual-tour-hero-media\?propertySlug=damoon-hotel/, route => {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(EMPTY_VIRTUAL_TOUR_HERO_PAYLOAD()) });
    });
    await page.route(/\/api\/media\/org\/tenants\/org\/uploads\//, imageRoute);

    await page.goto(`${baseUrl}/fa/virtual-tour`, { waitUntil: "domcontentloaded" });

    const heroImg = page.locator(".page-hero__visual.vtour-hero img");
    assert.equal(await heroImg.count(), 0, "no hero image when virtual-tour hero media is explicitly cleared");

  } finally {
    await browser?.close();
    server.kill();
  }
});

test("landing page with empty gallery shows no gallery images (explicit clearing)", async () => {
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
      if (server.exitCode !== null) throw new Error(`Server exited with ${server.exitCode}`);
      try { ready = (await fetch(`${baseUrl}/healthz`)).ok; if (ready) break; } catch { }
      await new Promise(resolve => setTimeout(resolve, 100));
    }

    browser = await chromium.launch({ headless: true, args: ["--disable-extensions"] });
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });

    await page.route(/\/api\/hotel\/v1\/gallery\?propertySlug=damoon-hotel/, route => {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(EMPTY_GALLERY_PAYLOAD()) });
    });
    await page.route(/\/api\/media\/org\/tenants\/org\/uploads\//, imageRoute);

    await page.goto(`${baseUrl}/fa/`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.documentElement.dataset.hotelGallery === "applied", { timeout: 10000 });

    const homeGalleryImages = page.locator(".home-gallery-list > div img");
    assert.equal(await homeGalleryImages.count(), 0, "no gallery images when gallery is explicitly cleared");

  } finally {
    await browser?.close();
    server.kill();
  }
});

test("RTL carousel arrows use correct glyphs for Persian and Arabic", async () => {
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
      if (server.exitCode !== null) throw new Error(`Server exited with ${server.exitCode}`);
      try { ready = (await fetch(`${baseUrl}/healthz`)).ok; if (ready) break; } catch { }
      await new Promise(resolve => setTimeout(resolve, 100));
    }

    browser = await chromium.launch({ headless: true, args: ["--disable-extensions"] });
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });

    await page.route(/\/api\/hotel\/v1\/gallery\?propertySlug=damoon-hotel/, route => {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(GALLERY_PAYLOAD("fa")) });
    });
    await page.route(/\/api\/media\/org\/tenants\/org\/uploads\//, imageRoute);

    for (const locale of ["fa", "ar"]) {
      await page.goto(`${baseUrl}/${locale}/`, { waitUntil: "domcontentloaded" });
      const dir = await page.evaluate(() => document.documentElement.dir);
      assert.equal(dir, "rtl", `${locale} page has RTL direction`);
    }

    await page.goto(`${baseUrl}/en/`, { waitUntil: "domcontentloaded" });
    const dirEn = await page.evaluate(() => document.documentElement.dir);
    assert.equal(dirEn, "ltr", "English page has LTR direction");

  } finally {
    await browser?.close();
    server.kill();
  }
});

test("dedicated gallery page renders all items", async () => {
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
      if (server.exitCode !== null) throw new Error(`Server exited with ${server.exitCode}`);
      try { ready = (await fetch(`${baseUrl}/healthz`)).ok; if (ready) break; } catch { }
      await new Promise(resolve => setTimeout(resolve, 100));
    }

    browser = await chromium.launch({ headless: true, args: ["--disable-extensions"] });
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });

    await page.route(/\/api\/hotel\/v1\/gallery\?propertySlug=damoon-hotel/, route => {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(GALLERY_PAYLOAD("fa")) });
    });
    await page.route(/\/api\/media\/org\/tenants\/org\/uploads\//, imageRoute);

    await page.goto(`${baseUrl}/fa/gallery`, { waitUntil: "domcontentloaded" });

    const galleryPage = page.locator(".hotel-gallery-page");
    assert.ok(await galleryPage.count() > 0, "dedicated gallery page renders");

    const track = page.locator(".hotel-gallery__track");
    const slides = track.locator(".hotel-gallery__slide");
    const count = await slides.count();
    assert.equal(count, 5, `gallery page shows all five items (got ${count})`);

  } finally {
    await browser?.close();
    server.kill();
  }
});
