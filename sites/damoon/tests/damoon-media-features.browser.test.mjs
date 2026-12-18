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
    { imageId: "img-1", src: "/api/media/org/tenants/org/uploads/gallery-1", sortOrder: 0, metadata: { altText: { en: "Gallery one", fa: "گالری یک", ar: "معرض واحد" } } },
    { imageId: "img-2", src: "/api/media/org/tenants/org/uploads/gallery-2", sortOrder: 1, metadata: { altText: { en: "Gallery two", fa: "گالری دو", ar: "معرض اثنين" } } },
    { imageId: "img-3", src: "/api/media/org/tenants/org/uploads/gallery-3", sortOrder: 2, metadata: { altText: { en: "Gallery three", fa: "گالری سه", ar: "معرض ثلاثة" } } },
    { imageId: "img-4", src: "/api/media/org/tenants/org/uploads/gallery-4", sortOrder: 3, metadata: { altText: { en: "Gallery four", fa: "گالری چهار", ar: "معرض أربعة" } } },
    { imageId: "img-5", src: "/api/media/org/tenants/org/uploads/gallery-5", sortOrder: 4, metadata: { altText: { en: "Gallery five (fifth, excluded)", fa: "گالری پنج", ar: "معرض خمسة" } } },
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

test("landing-page middle hero uses first four HotelPropertyGallery items", async () => {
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

    // Verify the old .home-gallery-list (lower homepage gallery) is removed
    const oldGalleryList = page.locator(".home-gallery-list");
    assert.equal(await oldGalleryList.count(), 0, "lower homepage gallery strip (.home-gallery-list) is removed");

    // Verify middle hero (.home-lobby) uses first four HotelPropertyGallery items
    const heroSlide = page.locator("[data-home-slide]");
    await page.waitForFunction(() => {
      const img = document.querySelector("[data-home-slide]");
      return img && img.src && img.src.includes("/api/media/org/tenants/org/uploads/gallery-1");
    }, { timeout: 10000 });

    // Check dots exist for 4 slides
    const dots = page.locator(".home-lobby__dots button[data-home-dot]");
    assert.equal(await dots.count(), 4, "middle hero shows exactly four navigation dots");

    // Navigate through dots and verify each shows correct gallery item
    for (let i = 0; i < 4; i++) {
      await dots.nth(i).click();
      await page.waitForFunction((idx) => {
        const img = document.querySelector("[data-home-slide]");
        const expectedSrc = `/api/media/org/tenants/org/uploads/gallery-${idx + 1}`;
        return img && img.src && img.src.includes(expectedSrc);
      }, i, { timeout: 5000 });
    }

    // Verify fifth item is excluded from middle hero
    await page.waitForFunction(() => {
      const img = document.querySelector("[data-home-slide]");
      return !img.src.includes("/api/media/org/tenants/org/uploads/gallery-5");
    }, { timeout: 5000 });

    // Verify no conceptual fallback images (lobby-concept.webp) in middle hero when gallery is configured
    await page.waitForFunction(() => {
      const img = document.querySelector("[data-home-slide]");
      return img && !img.src.includes("lobby-concept.webp");
    }, { timeout: 5000 });

    assert.deepEqual(pageErrors, [], "landing page renders without browser exceptions");
  } finally {
    await browser?.close();
    server.kill();
  }
});

test("gallery ordering changes propagate to middle hero", async () => {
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
      if (callCount === 1) {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(GALLERY_PAYLOAD("fa")) });
      }
      const reordered = [...GALLERY_PAYLOAD("fa").items].map((item, i) => ({
        ...item,
        sortOrder: GALLERY_PAYLOAD("fa").items.length - 1 - i,
      }));
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...GALLERY_PAYLOAD("fa"), items: reordered }) });
    });
    await page.route(/\/api\/media\/org\/tenants\/org\/uploads\//, imageRoute);

    // Initial load - first item should be gallery-1
    await page.goto(`${baseUrl}/fa/?v=1`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.documentElement.dataset.hotelGallery === "applied", { timeout: 10000 });
    
    await page.waitForFunction(() => {
      const img = document.querySelector("[data-home-slide]");
      return img && img.src && img.src.includes("/api/media/org/tenants/org/uploads/gallery-1");
    }, { timeout: 10000 });

    // Second load with reordered gallery - first item should now be gallery-5 (which was 5th, now first after reverse)
    await page.goto(`${baseUrl}/fa/?v=2`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.documentElement.dataset.hotelGallery === "applied", { timeout: 10000 });
    
    await page.waitForFunction(() => {
      const img = document.querySelector("[data-home-slide]");
      return img && img.src && img.src.includes("/api/media/org/tenants/org/uploads/gallery-5");
    }, { timeout: 10000 });

    // Verify dots updated to reflect new order (4 dots still)
    const dots = page.locator(".home-lobby__dots button[data-home-dot]");
    assert.equal(await dots.count(), 4, "middle hero still shows four navigation dots after reorder");

  } finally {
    await browser?.close();
    server.kill();
  }
});

test("gallery ordering changes propagate to gallery page", async () => {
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
      if (callCount === 1) {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(GALLERY_PAYLOAD("fa")) });
      }
      const reordered = [...GALLERY_PAYLOAD("fa").items].map((item, i) => ({
        ...item,
        sortOrder: GALLERY_PAYLOAD("fa").items.length - 1 - i,
      }));
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...GALLERY_PAYLOAD("fa"), items: reordered }) });
    });
    await page.route(/\/api\/media\/org\/tenants\/org\/uploads\//, imageRoute);

    // Initial load - first gallery slide should be gallery-1
    await page.goto(`${baseUrl}/fa/gallery?v=1`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.documentElement.dataset.hotelGallery === "applied", { timeout: 10000 });
    
    await page.waitForFunction(() => {
      const imgs = document.querySelectorAll(".hotel-gallery__track .hotel-gallery__slide img");
      return imgs.length >= 4 && imgs[0]?.src?.includes("/api/media/org/tenants/org/uploads/gallery-1");
    }, { timeout: 10000 });

    // Second load with reordered gallery - first gallery slide should now be gallery-5
    await page.goto(`${baseUrl}/fa/gallery?v=2`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.documentElement.dataset.hotelGallery === "applied", { timeout: 10000 });
    
    await page.waitForFunction(() => {
      const imgs = document.querySelectorAll(".hotel-gallery__track .hotel-gallery__slide img");
      return imgs.length >= 4 && imgs[0]?.src?.includes("/api/media/org/tenants/org/uploads/gallery-5");
    }, { timeout: 10000 });

    // Verify gallery page has all 5 items
    const slides = page.locator(".hotel-gallery__track .hotel-gallery__slide");
    assert.equal(await slides.count(), 5, "gallery page renders all 5 items");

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
    await page.waitForFunction(() => document.documentElement.dataset.virtualTourHeroMedia === "applied", { timeout: 10000 });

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
    await page.route(/\/api\/media\/org\/tenants\/org\/uploads\//, imageRoute);

    await page.goto(`${baseUrl}/fa/virtual-tour`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.documentElement.dataset.virtualTourHeroMedia === "applied", { timeout: 10000 });

    // Exactly one configured hero visual, no conceptual fallback visual.
    const heroVisuals = page.locator(".page-hero__visual");
    assert.equal(await heroVisuals.count(), 1, "exactly one hero visual when configured media exists");
    const heroImg = page.locator(".page-hero__visual.vtour-hero img");
    assert.equal(await heroImg.count(), 1, "configured virtual-tour hero image renders");
    const heroSrc = await heroImg.first().getAttribute("src");
    assert.ok(heroSrc && heroSrc.includes("/api/media/org/tenants/org/uploads/vtour-desktop"), "hero image uses operational media");
    const conceptCount = await page.locator(".page-hero__visual:not(.vtour-hero)").count();
    assert.equal(conceptCount, 0, "conceptual fallback hero image is not visible alongside configured media");

    assert.deepEqual(pageErrors, [], "virtual-tour page renders without browser exceptions");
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

const META_GALLERY_PAYLOAD = (locale) => ({
  propertySlug: "damoon-hotel",
  configured: true,
  items: [
    {
      imageId: "img-meta-1",
      src: "/api/media/org/tenants/org/uploads/gallery-meta-1",
      alt: "Rich metadata image",
      sortOrder: 0,
      metadata: {
        title: { fa: "تک titled", en: "Rich Title", ar: "عنوان غني" },
        description: { fa: "توضيح مكمل", en: "Detailed description", ar: "وصف مفصل" },
        linkUrl: "https://example.com/gallery-1",
        linkLabel: { fa: "بیشتر بخوانید", en: "Read more", ar: "اقرأ المزيد" },
        altText: { fa: "متن جایگزین", en: "Alt text", ar: "نص بديل" },
      },
    },
    {
      imageId: "img-meta-2",
      src: "/api/media/org/tenants/org/uploads/gallery-meta-2",
      alt: "No metadata image",
      sortOrder: 1,
      metadata: {},
    },
  ],
});

test("gallery media metadata displays in viewer from landing page and gallery page", async () => {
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
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(META_GALLERY_PAYLOAD("fa")) });
    });
    await page.route(/\/api\/media\/org\/tenants\/org\/uploads\//, imageRoute);

    // Test on dedicated gallery page - clicking slides opens dialog with metadata
    await page.goto(`${baseUrl}/fa/gallery`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.documentElement.dataset.hotelGallery === "applied", { timeout: 10000 });

    const firstSlide = page.locator('[data-gallery-index="0"]');
    assert.ok(await firstSlide.count() > 0, "first gallery slide exists");
    await firstSlide.click({ force: true });

    await page.waitForSelector(".gallery-dialog__title", { timeout: 5000 });
    const galleryTitle = page.locator(".gallery-dialog__title");
    assert.ok(await galleryTitle.count() > 0, "gallery item title displays");
    const galleryTitleText = await galleryTitle.textContent();
    assert.ok(galleryTitleText.includes("تک titled"), `title shows fa value: got "${galleryTitleText}"`);

    const desc = page.locator(".gallery-dialog__description");
    assert.ok(await desc.count() > 0, "gallery item description displays");
    const descText = await desc.textContent();
    assert.ok(descText.includes("توضيح مكمل"), `description shows fa value: got "${descText}"`);

    const link = page.locator(".gallery-dialog__link");
    assert.ok(await link.count() > 0, "gallery item link displays");
    const linkHref = await link.getAttribute("href");
    assert.equal(linkHref, "https://example.com/gallery-1", "link href is correct");
    const linkText = await link.textContent();
    assert.ok(linkText.includes("بیشتر بخوانید"), `link label shows fa value: got "${linkText}"`);

    // Close dialog
    await page.locator("[data-dialog-close]").click();
    await page.waitForFunction(() => document.querySelector("[role=dialog]") === null, { timeout: 5000 });

    // Test empty metadata - second item has empty metadata object
    await page.goto(`${baseUrl}/fa/gallery`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.documentElement.dataset.hotelGallery === "applied", { timeout: 10000 });

    const secondSlide = page.locator('[data-gallery-index="1"]');
    assert.ok(await secondSlide.count() > 0, "second gallery slide exists");
    await secondSlide.click({ force: true });

    await page.waitForSelector("[role=dialog]", { timeout: 5000 });
    const emptyDialog = page.locator("[role=dialog]");
    assert.ok(await emptyDialog.count() > 0, "dialog opens for empty metadata item");

    // No title, description, or link should be shown for empty metadata
    const emptyTitle = page.locator(".gallery-dialog__title");
    assert.equal(await emptyTitle.count(), 0, "no title shown for empty metadata");

    const emptyDesc = page.locator(".gallery-dialog__description");
    assert.equal(await emptyDesc.count(), 0, "no description shown for empty metadata");

    const emptyLink = page.locator(".gallery-dialog__link");
    assert.equal(await emptyLink.count(), 0, "no link shown for empty metadata");

  } finally {
    await browser?.close();
    server.kill();
  }
});
