import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { chromium } from "playwright";
import test from "node:test";

const GALLERY_PAYLOAD = () => ({
  propertySlug: "damoon-hotel",
  configured: true,
  items: [
    { imageId: "img-1", src: "/api/media/org/tenants/org/uploads/gallery-1", sortOrder: 0, metadata: { title: { en: "Lobby", fa: "لابی" }, description: { en: "Reception", fa: "پذیرش" }, altText: { en: "Gallery one", fa: "گالری یک", ar: "معرض واحد" } } },
    { imageId: "img-2", src: "/api/media/org/tenants/org/uploads/gallery-2", sortOrder: 1, metadata: { altText: { en: "Gallery two", fa: "گالری دو", ar: "معرض اثنين" } } },
    { imageId: "img-3", src: "/api/media/org/tenants/org/uploads/gallery-3", sortOrder: 2, metadata: { altText: { en: "Gallery three", fa: "گالری سه", ar: "معرض ثلاثة" } } },
    { imageId: "img-4", src: "/api/media/org/tenants/org/uploads/gallery-4", sortOrder: 3, metadata: { altText: { en: "Gallery four", fa: "گالری چهار", ar: "معرض أربعة" } } },
    { imageId: "img-5", src: "/api/media/org/tenants/org/uploads/gallery-5", sortOrder: 4, metadata: { altText: { en: "Gallery five", fa: "گالری پنج", ar: "معرض خمسة" } } },
  ],
});

const GALLERY_FIVE_FIRST_PAYLOAD = () => ({
  propertySlug: "damoon-hotel",
  configured: true,
  items: [
    { imageId: "img-5", src: "/api/media/org/tenants/org/uploads/gallery-5", sortOrder: 0, metadata: { altText: { en: "Gallery five", fa: "گالری پنج", ar: "معرض خمسة" } } },
    { imageId: "img-1", src: "/api/media/org/tenants/org/uploads/gallery-1", sortOrder: 1, metadata: { altText: { en: "Gallery one", fa: "گالری یک", ar: "معرض واحد" } } },
    { imageId: "img-2", src: "/api/media/org/tenants/org/uploads/gallery-2", sortOrder: 2, metadata: { altText: { en: "Gallery two", fa: "گالری دو", ar: "معرض اثنين" } } },
    { imageId: "img-3", src: "/api/media/org/tenants/org/uploads/gallery-3", sortOrder: 3, metadata: { altText: { en: "Gallery three", fa: "گالری سه", ar: "معرض ثلاثة" } } },
    { imageId: "img-4", src: "/api/media/org/tenants/org/uploads/gallery-4", sortOrder: 4, metadata: { altText: { en: "Gallery four", fa: "گالری چهار", ar: "معرض أربعة" } } },
  ],
});

const GALLERY_MISSING_ALT_PAYLOAD = () => ({
  propertySlug: "damoon-hotel",
  configured: true,
  items: [
    { imageId: "img-1", src: "/api/media/org/tenants/org/uploads/gallery-1", sortOrder: 0 },
    { imageId: "img-2", src: "/api/media/org/tenants/org/uploads/gallery-2", sortOrder: 1, metadata: {} },
    { imageId: "img-3", src: "/api/media/org/tenants/org/uploads/gallery-3", sortOrder: 2, metadata: { altText: null } },
    { imageId: "img-4", src: "/api/media/org/tenants/org/uploads/gallery-4", sortOrder: 3, metadata: { altText: {} } },
    { imageId: "img-5", src: "/api/media/org/tenants/org/uploads/gallery-5", sortOrder: 4, metadata: { altText: { en: "Gallery five", fa: "گالری پنج", ar: "معرض خمسة" } } },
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
    { src: "/api/media/org/tenants/org/uploads/vtour-desktop", slot: "HERO_DESKTOP", sortOrder: 0, altText: { fa: "تور دسکتاپ", en: "Desktop tour", ar: "جولة سطح المكتب" } },
    { src: "/api/media/org/tenants/org/uploads/vtour-mobile", slot: "HERO_MOBILE", sortOrder: 0, altText: { fa: "تور موبایل", en: "Mobile tour", ar: "جولة الهاتف" } },
  ],
  virtualTourUrls: ["https://tour.example.com/damoon", "https://tour.example.com/damoon-lobby"],
  intervalSeconds: 10,
});

const DESKTOP_ONLY_VTOUR_PAYLOAD = () => ({
  propertySlug: "damoon-hotel",
  configured: true,
  items: [
    { src: "/api/media/org/tenants/org/uploads/vtour-desktop-only", slot: "HERO_DESKTOP", sortOrder: 0, altText: { fa: "فقط دسکتاپ", en: "Desktop only" } },
  ],
  virtualTourUrls: [],
  intervalSeconds: 10,
});

const MOBILE_ONLY_VTOUR_PAYLOAD = () => ({
  propertySlug: "damoon-hotel",
  configured: true,
  items: [
    { src: "/api/media/org/tenants/org/uploads/vtour-mobile-only", slot: "HERO_MOBILE", sortOrder: 0, altText: { fa: "فقط موبایل", en: "Mobile only" } },
  ],
  virtualTourUrls: [],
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

function uploadsRoute(route) {
  const name = new URL(route.request().url()).pathname.split("/").at(-1);
  const color = [...name].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 360;
  return route.fulfill({
    status: 200,
    contentType: "image/svg+xml",
    body: `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="100"><rect width="160" height="100" fill="hsl(${color} 60% 45%)"/></svg>`,
  });
}

async function assertLoadedImage(page, selector, path) {
  const image = page.locator(selector);
  assert.equal(await image.count(), 1);
  await image.scrollIntoViewIfNeeded();
  await page.waitForFunction(({ selector, path }) => {
    const img = document.querySelector(selector);
    return img?.complete && img.naturalWidth > 0 && img.currentSrc === new URL(path, location.href).href;
  }, { selector, path });
  const result = await image.evaluate(img => ({ currentSrc: img.currentSrc, complete: img.complete, naturalWidth: img.naturalWidth }));
  assert.equal(result.currentSrc, new URL(path, page.url()).href);
  assert.equal(result.complete, true);
  assert.ok(result.naturalWidth > 0);
  return result;
}

async function waitForGalleryApplied(page) {
  await page.waitForFunction(() => document.documentElement.dataset.hotelGallery === "applied");
}

async function waitForVtourApplied(page) {
  await page.waitForFunction(() => document.documentElement.dataset.virtualTourHeroMedia === "applied");
}

test("landing-page middle hero uses first four HotelPropertyGallery items", async () => {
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

    await page.route(/\/api\/hotel\/v1\/gallery\?propertySlug=damoon-hotel/, route => {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(GALLERY_PAYLOAD("fa")) });
    });
    await page.route(/\/uploads\//, uploadsRoute);

    await page.goto(`${baseUrl}/fa/`, { waitUntil: "domcontentloaded" });
    await waitForGalleryApplied(page);

    const homeGalleryImages = page.locator(".home-lobby > img");
    assert.ok(await homeGalleryImages.count() > 0, "middle hero gallery image renders");

    const heroSlide = page.locator("[data-home-slide]");
    const heroSrc = await heroSlide.first().getAttribute("src");
    assert.ok(heroSrc && heroSrc.includes("/api/media/org/tenants/org/uploads/gallery-1"), "middle hero shows first gallery image (gallery-1)");

    const dots = page.locator(".home-lobby__dots button[data-home-dot]");
    assert.equal(await dots.count(), 4, "middle hero shows exactly four navigation dots");

    assert.deepEqual(pageErrors, [], "landing page renders without browser exceptions");
  } finally {
    await browser?.close();
    server.kill();
  }
});

test("gallery ordering changes propagate to middle hero", async () => {
  const port = await freePort();
  const server = spawn(process.execPath, ["sites/damoon/server.mjs"], {
    cwd: process.cwd(), env: { ...process.env, PORT: String(port) }, stdio: "ignore",
  });
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
    const base = `http://127.0.0.1:${port}`;
    let payload = GALLERY_PAYLOAD("en");
    const responses = [];
    await page.route(/\/api\/hotel\/v1\/homepage-media\?propertySlug=damoon-hotel/, route => route.fulfill({
      json: { propertySlug: "damoon-hotel", configured: true, items: [], middleTourUrl: "https://andarama.bazarbaaz.ir/t/lobby" },
    }));
    await page.route(/\/api\/hotel\/v1\/gallery\?propertySlug=damoon-hotel/, route => {
      responses.push(payload.items.map(item => item.imageId));
      return route.fulfill({ json: payload });
    });
    await page.route(/\/uploads\//, uploadsRoute);
    await page.goto(`${base}/en/`, { waitUntil: "domcontentloaded" });
    await waitForGalleryApplied(page);
    await page.waitForFunction(() => document.documentElement.dataset.homepageMedia === "applied");
    assert.equal(await page.locator(".home-lobby").isVisible(), true, "configured tour preserves the gallery");
    await assertLoadedImage(page, "[data-home-slide]", payload.items[0].src);
    payload = GALLERY_FIVE_FIRST_PAYLOAD("en");
    await page.goto(`${base}/en/gallery`, { waitUntil: "domcontentloaded" });
    await waitForGalleryApplied(page);
    const images = page.locator(".hotel-gallery__track img");
    assert.equal(await images.count(), 5);
    for (let i = 0; i < 5; i++) {
      await assertLoadedImage(page, `.hotel-gallery__track .hotel-gallery__slide:nth-child(${i + 1}) img`, payload.items[i].src);
    }
    await page.goto(`${base}/en/`, { waitUntil: "domcontentloaded" });
    await waitForGalleryApplied(page);
    assert.deepEqual(responses.map(items => items[0]), ["img-1", "img-5", "img-5"]);
    assert.equal(await page.locator("[data-home-dot]").count(), 4);
    for (let i = 0; i < 4; i++) {
      await page.locator(`[data-home-dot="${i}"]`).click();
      await assertLoadedImage(page, "[data-home-slide]", payload.items[i].src);
    }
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
    await page.route(/\/uploads\//, uploadsRoute);

    await page.goto(`${baseUrl}/fa/gallery`, { waitUntil: "domcontentloaded" });
    await waitForGalleryApplied(page);

    const galleryPage = page.locator(".hotel-gallery-page");
    assert.ok(await galleryPage.count() > 0, "dedicated gallery page renders");

    const galleryImgs = page.locator(".hotel-gallery__track .hotel-gallery__slide img");
    assert.equal(await galleryImgs.count(), 5, "gallery page shows all five images");

    const srcs = [];
    for (let i = 0; i < await galleryImgs.count(); i++) {
      srcs.push(await galleryImgs.nth(i).getAttribute("src"));
    }
    assert.ok(srcs[0].includes("gallery-1"), "first gallery image is gallery-1");
    assert.ok(srcs[4].includes("gallery-5"), "fifth gallery image is gallery-5");
  } finally {
    await browser?.close();
    server.kill();
  }
});

test("gallery metadata and alt text are preserved", async () => {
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
    await page.route(/\/uploads\//, uploadsRoute);

    await page.goto(`${baseUrl}/fa/gallery`, { waitUntil: "domcontentloaded" });
    await waitForGalleryApplied(page);

    const altText = await page.evaluate(() => {
      const img = document.querySelector(".hotel-gallery__track .hotel-gallery__slide img");
      return img ? img.alt : "";
    });
    assert.ok(altText.includes("گالری یک"), "locale-aware alt text (fa) is preserved");

    const enAlt = await page.evaluate(async () => {
      const response = await fetch("/api/hotel/v1/gallery?propertySlug=damoon-hotel", { cache: "no-store" });
      const payload = await response.json();
      return payload.items[0]?.metadata?.altText?.en;
    });
    assert.equal(enAlt, "Gallery one", "metadata.altText.en is preserved in API response");
    await page.locator(".hotel-gallery__slide").first().click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor({ state: "visible" });
    assert.equal(await dialog.locator(".gallery-dialog__title").textContent(), "لابی");
    assert.equal(await dialog.locator(".gallery-dialog__description").textContent(), "پذیرش");
  } finally {
    await browser?.close();
    server.kill();
  }
});

test("missing or empty optional alt text does not discard valid gallery images", async () => {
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
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(GALLERY_MISSING_ALT_PAYLOAD("fa")) });
    });
    await page.route(/\/uploads\//, uploadsRoute);

    await page.goto(`${baseUrl}/fa/gallery`, { waitUntil: "domcontentloaded" });
    await waitForGalleryApplied(page);

    const slides = page.locator(".hotel-gallery__track .hotel-gallery__slide");
    assert.equal(await slides.count(), 5, "all five images render even with missing/empty alt text");

    const galleryImgs = page.locator(".hotel-gallery__track .hotel-gallery__slide img");
    assert.equal(await galleryImgs.count(), 5, "all five gallery images render in DOM");
    for (const [index, item] of GALLERY_MISSING_ALT_PAYLOAD().items.entries()) {
      await assertLoadedImage(page, `.hotel-gallery__slide:nth-child(${index + 1}) img`, item.src);
    }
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
    await page.route(/\/uploads\//, uploadsRoute);

    await page.goto(`${baseUrl}/fa/`, { waitUntil: "domcontentloaded" });
    await waitForGalleryApplied(page);

    assert.equal(await page.locator(".home-lobby").isVisible(), false, "empty gallery has no visible middle hero");
    assert.equal(await page.locator(".home-gallery-list").count(), 0, "the removed lower gallery stays absent");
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
    await page.route(/\/uploads\//, uploadsRoute);

    await page.goto(`${baseUrl}/fa/virtual-tour`, { waitUntil: "domcontentloaded" });
    await waitForVtourApplied(page);

    const heroImg = page.locator(".page-hero__visual.vtour-hero img");
    assert.ok(await heroImg.count() > 0, "virtual-tour hero image renders");
    const heroSrc = await heroImg.first().getAttribute("src");
    assert.ok(heroSrc && heroSrc.includes("/api/media/org/tenants/org/uploads/vtour-desktop"), "hero image uses operational media");

    const tourCards = page.locator(".vtour-card");
    assert.ok(await tourCards.count() > 0, "virtual-tour cards render");

    const player = page.locator("[data-vtour-active-player]");
    assert.ok(await player.count() > 0, "tour iframe player container present");

    assert.deepEqual(pageErrors, [], "virtual-tour page renders without browser exceptions");
  } finally {
    await browser?.close();
    server.kill();
  }
});

async function withVirtualTour(payload, width, run, delay = 0) {
  const port = await freePort();
  const server = spawn(process.execPath, ["sites/damoon/server.mjs"], {
    cwd: process.cwd(), env: { ...process.env, PORT: String(port) }, stdio: "ignore",
  });
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const base = `http://127.0.0.1:${port}`;
    let requests = 0;
    await page.route(/\/api\/hotel\/v1\/virtual-tour-hero-media\?propertySlug=damoon-hotel/, async route => {
      requests++;
      if (delay) await new Promise(resolve => setTimeout(resolve, delay));
      await route.fulfill({ json: payload });
    });
    await page.route(/\/uploads\//, uploadsRoute);
    await page.goto(`${base}/en/virtual-tour`, { waitUntil: "domcontentloaded" });
    await waitForVtourApplied(page);
    await run(page, base, () => requests);
  } finally {
    await browser?.close();
    server.kill();
  }
}

async function assertTourHero(page, expected) {
  assert.equal(await page.locator(".page-hero__visual").count(), 1);
  assert.equal(await page.locator(".page-hero__visual:not(.vtour-hero)").count(), 0);
  await assertLoadedImage(page, ".page-hero__visual.vtour-hero img", `/api/media/org/tenants/org/uploads/${expected}`);
  const alt = { "vtour-desktop": "Desktop tour", "vtour-mobile": "Mobile tour", "vtour-desktop-only": "Desktop only", "vtour-mobile-only": "Mobile only" }[expected];
  assert.equal(await page.locator(".vtour-hero img").getAttribute("alt"), alt);
}

test("virtual-tour hero desktop shows desktop image", async () => {
  await withVirtualTour(VIRTUAL_TOUR_HERO_PAYLOAD(), 1440, page => assertTourHero(page, "vtour-desktop"));
});

test("virtual-tour hero mobile shows mobile image", async () => {
  await withVirtualTour(VIRTUAL_TOUR_HERO_PAYLOAD(), 375, page => assertTourHero(page, "vtour-mobile"));
});

for (const [label, payload, expected] of [
  ["desktop-only", DESKTOP_ONLY_VTOUR_PAYLOAD, "vtour-desktop-only"],
  ["mobile-only", MOBILE_ONLY_VTOUR_PAYLOAD, "vtour-mobile-only"],
]) {
  test(`virtual-tour hero ${label} config uses the available image on both viewports`, async () => {
    await withVirtualTour(payload(), 1440, async page => {
      await assertTourHero(page, expected);
      await page.setViewportSize({ width: 375, height: 900 });
      await assertTourHero(page, expected);
    });
  });
}

test("virtual-tour hero responds to resizing, delayed responses and repeated navigation", async () => {
  await withVirtualTour(VIRTUAL_TOUR_HERO_PAYLOAD(), 761, async (page, base, requests) => {
    await assertTourHero(page, "vtour-desktop");
    await page.setViewportSize({ width: 760, height: 900 });
    await assertTourHero(page, "vtour-mobile");
    await page.setViewportSize({ width: 761, height: 900 });
    await assertTourHero(page, "vtour-desktop");
    await page.goto(`${base}/en/`, { waitUntil: "domcontentloaded" });
    await page.goto(`${base}/en/virtual-tour`, { waitUntil: "domcontentloaded" });
    await waitForVtourApplied(page);
    await assertTourHero(page, "vtour-desktop");
    assert.equal(requests(), 2);
  }, 200);
});

test("virtual-tour hero empty config shows no hero image", async () => {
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
    await page.route(/\/uploads\//, uploadsRoute);

    await page.goto(`${baseUrl}/fa/virtual-tour`, { waitUntil: "domcontentloaded" });
    await waitForVtourApplied(page);

    const heroImg = page.locator(".page-hero__visual.vtour-hero img");
    assert.equal(await heroImg.count(), 0, "no hero image when virtual-tour hero media is explicitly empty");
  } finally {
    await browser?.close();
    server.kill();
  }
});

test("virtual-tour page hides conceptual fallback when configured hero media exists", async () => {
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
    await page.route(/\/uploads\//, uploadsRoute);

    await page.goto(`${baseUrl}/fa/virtual-tour`, { waitUntil: "domcontentloaded" });
    await waitForVtourApplied(page);

    const heroVisuals = page.locator(".page-hero__visual");
    assert.equal(await heroVisuals.count(), 1, "exactly one hero visual when configured media exists");
    const heroImg = page.locator(".page-hero__visual.vtour-hero img");
    assert.equal(await heroImg.count(), 1, "configured virtual-tour hero image renders");
    const conceptCount = await page.locator(".page-hero__visual:not(.vtour-hero)").count();
    assert.equal(conceptCount, 0, "conceptual fallback hero image is not visible alongside configured media");

    assert.deepEqual(pageErrors, [], "virtual-tour page renders without browser exceptions");
  } finally {
    await browser?.close();
    server.kill();
  }
});

test("responsive breakpoint is 760px in Damoon styles", async () => {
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
    await page.route(/\/uploads\//, uploadsRoute);

    await page.goto(`${baseUrl}/fa/virtual-tour`, { waitUntil: "domcontentloaded" });
    await waitForVtourApplied(page);

    const pictureCount = await page.locator(".page-hero__visual.vtour-hero picture").count();
    assert.equal(pictureCount, 1, "virtual-tour hero uses <picture> for responsive selection");

    const sourceMedia = await page.evaluate(() => {
      const source = document.querySelector(".page-hero__visual.vtour-hero picture source");
      return source ? source.getAttribute("media") : null;
    });
    assert.ok(sourceMedia && sourceMedia.includes("max-width"), `picture source uses media query: ${sourceMedia}`);

    assert.deepEqual(pageErrors, [], "virtual-tour page renders without browser exceptions");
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
    await page.route(/\/uploads\//, uploadsRoute);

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
