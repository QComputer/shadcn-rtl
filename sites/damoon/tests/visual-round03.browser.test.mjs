import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import test from "node:test";

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}

const locales = ["fa", "ar", "en"];
const appearances = [["A", "light"], ["A", "dark"], ["D", "light"], ["D", "dark"]];
const widths = [360, 390, 430, 768, 1024, 1440, 1920];
const overlap = (left, right) => left && right && left.left < right.right - 0.5 && left.right > right.left + 0.5 && left.top < right.bottom - 0.5 && left.bottom > right.top + 0.5;

test("Damoon Round03 homepage geometry stays readable and in flow across all brands, modes and locales", async () => {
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
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.equal(ready, true, "local Damoon server becomes ready");
    browser = await chromium.launch({ headless: true, args: ["--disable-extensions"] });
    const page = await browser.newPage({ viewport: { width: 390, height: 900 }, deviceScaleFactor: 1 });
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    const screenshotDir = process.env.DAMOON_ROUND03_SCREENSHOT_DIR || join(process.cwd(), ".codex", "worktrees", "damoon-a-d-visual", "screenshots", "round03");
    if (process.env.DAMOON_ROUND03_CAPTURE === "1") await mkdir(screenshotDir, { recursive: true });

    for (const locale of locales) {
      const href = locale === "fa" ? `${baseUrl}/` : `${baseUrl}/${locale}/`;
      const response = await page.goto(href, { waitUntil: "domcontentloaded" });
      assert.equal(response?.status(), 200, `${locale} homepage loads`);
      await page.locator(".page-hero--home").waitFor({ state: "visible" });
      await page.locator("[data-booking-slot] .booking-strip").waitFor({ state: "visible" });
      await page.evaluate(() => document.fonts.ready);

      for (const [brand, mode] of appearances) {
        if (await page.locator("html").getAttribute("data-brand") !== brand) await page.locator(`[data-brand-choice="${brand}"]`).click();
        if (await page.locator("html").getAttribute("data-mode") !== mode) await page.locator("[data-theme-toggle]").click();
        await page.waitForFunction(({ brand: expectedBrand, mode: expectedMode }) => document.documentElement.dataset.brand === expectedBrand && document.documentElement.dataset.mode === expectedMode, { brand, mode });
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

        for (const width of widths) {
          await page.setViewportSize({ width, height: 900 });
          const geometry = await page.evaluate(() => {
            const rect = (selector) => {
              const element = document.querySelector(selector);
              if (!element) return null;
              const { left, top, right, bottom, width, height } = element.getBoundingClientRect();
              return { left, top, right, bottom, width, height };
            };
            const box = (element) => {
              if (!element) return null;
              const { left, top, right, bottom, width, height } = element.getBoundingClientRect();
              return { left, top, right, bottom, width, height };
            };
            const hero = rect(".page-hero--home");
            const copyElement = document.querySelector(".page-hero--home .page-hero__copy");
            const copy = box(copyElement);
            const eyebrow = document.querySelector(".page-hero--home .eyebrow")?.textContent.trim() || "";
            const homeLead = document.querySelector(".page-hero--home .page-hero__lead");
            const homeSubtitle = document.querySelector(".page-hero--home .home-subtitle");
            const captionElement = document.querySelector(".page-hero--home .page-hero__visual figcaption");
            const caption = box(captionElement);
            const booking = rect("[data-booking-slot]");
            const intro = rect(".home-intro");
            const introCopyElement = document.querySelector(".home-intro__copy");
            const introCopy = box(introCopyElement);
            const aboutNodes = [...document.querySelectorAll(".home-intro__copy h2,.home-intro__copy>p:not(.eyebrow),.home-intro__copy .text-link")].map(box);
            const cta = document.querySelector(".page-hero__actions .button");
            const arrow = box(cta?.querySelector(".page-hero__arrow"));
            const textRects = [];
            if (cta) {
              const range = document.createRange();
              for (const node of cta.childNodes) if (node.nodeType === Node.TEXT_NODE && node.textContent.trim()) { range.selectNodeContents(node); textRects.push(...[...range.getClientRects()].map((item) => ({ left: item.left, top: item.top, right: item.right, bottom: item.bottom }))); }
            }
            const disclosureNodes = [...document.querySelectorAll(".home-source-room__concept")];
            return {
              viewportWidth: innerWidth,
              documentWidth: document.documentElement.scrollWidth,
              direction: document.documentElement.dir,
              hero, copy, eyebrow, hasHomeLead: Boolean(homeLead), hasHomeSubtitle: Boolean(homeSubtitle), caption, booking, intro, introCopy, aboutNodes,
              copyOverflow: copyElement ? { x: copyElement.scrollWidth - copyElement.clientWidth, y: copyElement.scrollHeight - copyElement.clientHeight } : null,
              introCopyDisplay: introCopyElement ? getComputedStyle(introCopyElement).display : null,
              introCopyPosition: introCopyElement ? getComputedStyle(introCopyElement).position : null,
              captionDisplay: captionElement ? getComputedStyle(captionElement).display : null,
              captionText: captionElement?.textContent.trim(),
              captionOverlapsCopy: Boolean(caption && copy && caption.left < copy.right - 1 && caption.right > copy.left + 1 && caption.top < copy.bottom - 1 && caption.bottom > copy.top + 1),
              introCopyOverflow: introCopyElement ? { x: introCopyElement.scrollWidth - introCopyElement.clientWidth, y: introCopyElement.scrollHeight - introCopyElement.clientHeight } : null,
              arrow, arrowTextOverlap: textRects.some((text) => arrow && text.left < arrow.right - 1 && text.right > arrow.left + 1 && text.top < arrow.bottom - 1 && text.bottom > arrow.top + 1),
              arrowContent: cta ? getComputedStyle(cta.querySelector(".page-hero__arrow"), "::before").content : null,
              conceptCount: disclosureNodes.length,
              conceptsVisible: disclosureNodes.every((node) => { const style = getComputedStyle(node); const r = node.getBoundingClientRect(); return style.display !== "none" && style.visibility !== "hidden" && r.width > 0 && r.height > 0; }),
            };
          });

          assert.ok(geometry.documentWidth <= width, `${locale}/${brand}/${mode} has no horizontal overflow at ${width}px (${geometry.documentWidth}px)`);
          assert.ok(geometry.hero && geometry.booking && geometry.intro, `${locale}/${brand}/${mode} renders homepage sections at ${width}px`);
          assert.equal(geometry.hasHomeLead, false, `${locale}/${brand}/${mode} keeps the detailed lead out of the hero at ${width}px`);
          assert.equal(geometry.hasHomeSubtitle, false, `${locale}/${brand}/${mode} keeps the hero minimal at ${width}px`);
          assert.equal(/(?:31|۳۱)\s*(?:units?|واحد)/iu.test(geometry.eyebrow), false, `${locale}/${brand}/${mode} keeps unit-count copy out of the hero at ${width}px`);
          if (locale === "fa") assert.match(geometry.eyebrow, /آرام\s+در/u, `${brand}/${mode} preserves spacing between Persian hero words at ${width}px`);
          assert.ok(geometry.hero.bottom <= geometry.booking.top + 1, `${locale}/${brand}/${mode} hero and reservation bar do not overlap at ${width}px`);
          assert.ok(geometry.booking.bottom <= geometry.intro.top + 1, `${locale}/${brand}/${mode} reservation bar and About section do not overlap at ${width}px`);
          assert.ok(geometry.copy.left >= geometry.hero.left - 1 && geometry.copy.right <= geometry.hero.right + 1 && geometry.copy.top >= geometry.hero.top - 1 && geometry.copy.bottom <= geometry.hero.bottom + 1, `${locale}/${brand}/${mode} hero copy stays inside hero at ${width}px`);
          assert.equal(geometry.copyOverflow.x > 1 || geometry.copyOverflow.y > 1, false, `${locale}/${brand}/${mode} hero copy is not clipped at ${width}px`);
          assert.equal(geometry.captionDisplay, "block", `${locale}/${brand}/${mode} conceptual disclosure is visible at ${width}px`);
          assert.ok(geometry.captionText.length > 10 && geometry.caption.left >= geometry.hero.left && geometry.caption.right <= geometry.hero.right && geometry.caption.top >= geometry.hero.top && geometry.caption.bottom <= geometry.hero.bottom, `${locale}/${brand}/${mode} disclosure fits within hero at ${width}px`);
          assert.equal(geometry.captionOverlapsCopy, false, `${locale}/${brand}/${mode} disclosure remains clear of hero text at ${width}px`);
          assert.notEqual(geometry.introCopyDisplay, "none", `${locale}/${brand}/${mode} About copy stays visible at ${width}px`);
          assert.ok(["static", "relative"].includes(geometry.introCopyPosition), `${locale}/${brand}/${mode} About copy follows document flow at ${width}px`);
          assert.ok(geometry.aboutNodes.length >= 3 && geometry.aboutNodes.every((node) => node && node.height > 0 && node.top >= geometry.introCopy.top - 1 && node.bottom <= geometry.introCopy.bottom + 1), `${locale}/${brand}/${mode} About heading, copy and links remain visible at ${width}px`);
          assert.equal(geometry.introCopyOverflow.x > 1 || geometry.introCopyOverflow.y > 1, false, `${locale}/${brand}/${mode} About content is not clipped at ${width}px`);
          assert.equal(geometry.arrowTextOverlap, false, `${locale}/${brand}/${mode} CTA label and arrow do not collide at ${width}px`);
          assert.equal(geometry.arrowContent, geometry.direction === "rtl" ? '"←"' : '"→"', `${locale}/${brand}/${mode} CTA arrow follows text direction at ${width}px`);
          assert.equal(geometry.conceptCount, 8, `${locale}/${brand}/${mode} retains all eight room-image disclosures at ${width}px`);
          assert.equal(geometry.conceptsVisible, true, `${locale}/${brand}/${mode} conceptual disclosures remain visible at ${width}px`);

          if (width === 390) {
            const showPhotos = page.locator("[data-home-show-photos]");
            if (brand === "A" && mode === "light") {
              const lobbySlot = await page.locator(".home-lobby").evaluate((element) => {
                const rect = element.getBoundingClientRect();
                return { x: rect.x + scrollX, y: rect.y + scrollY, width: rect.width };
              });
              await page.locator(".home-lobby").evaluate((element) => element.scrollIntoView({ block: "center" }));
              await page.locator(".home-lobby-tour iframe").waitFor({ state: "attached" });
              assert.match(await page.locator(".home-lobby-tour iframe").getAttribute("src"), /\/t\/lobby$/);
              const mobileTour = await page.locator(".home-lobby-tour").evaluate((element) => {
                const rect = element.getBoundingClientRect();
                return { x: rect.x + scrollX, y: rect.y + scrollY, width: rect.width };
              });
              const mobileRooms = await page.locator(".home-room-list").evaluate((element) => {
                const rect = element.getBoundingClientRect();
                return { y: rect.y + scrollY };
              });
              assert.ok(Math.abs(mobileTour.x - lobbySlot.x) <= 1 && Math.abs(mobileTour.width - lobbySlot.width) <= 1, `mobile live lobby tour uses the former lobby image width (${JSON.stringify({ lobbySlot, mobileTour })})`);
              assert.ok(mobileRooms && mobileTour.y < mobileRooms.y, "mobile live lobby tour stays above accommodation cards");
            }
            if (await showPhotos.count()) await showPhotos.click();
            {
              const controlState = await page.locator("[data-home-next]").evaluate((button) => {
                const rect = button.getBoundingClientRect();
                const style = getComputedStyle(button);
                return { rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }, display: style.display, visibility: style.visibility, opacity: style.opacity, lobbyHidden: button.closest(".home-lobby")?.hidden, lobbyDisplay: getComputedStyle(button.closest(".home-lobby")).display, brand: document.documentElement.dataset.brand, mode: document.documentElement.dataset.mode };
              });
              assert.ok(controlState.rect.width > 0 && controlState.rect.height > 0 && controlState.display !== "none" && controlState.visibility !== "hidden", `mobile lobby carousel control is visible ${locale}/${brand}/${mode}: ${JSON.stringify(controlState)}`);
              const lobbyImage = page.locator("[data-home-slide]");
              const firstSlide = await lobbyImage.getAttribute("src");
              await page.locator("[data-home-next]").click();
              assert.notEqual(await lobbyImage.getAttribute("src"), firstSlide, `${locale}/${brand}/${mode} mobile next control receives a real tap`);
              await page.locator("[data-home-prev]").click();
              assert.equal(await lobbyImage.getAttribute("src"), firstSlide, `${locale}/${brand}/${mode} mobile previous control receives a real tap`);
              await page.locator("[data-home-dot='1']").click();
              assert.notEqual(await lobbyImage.getAttribute("src"), firstSlide, `${locale}/${brand}/${mode} mobile carousel dot receives a real tap`);
              await page.locator("[data-home-dot='0']").click();
            }
          }

          if (process.env.DAMOON_ROUND03_CAPTURE === "1" && [390, 1440].includes(width)) {
            const stem = `${brand}-${mode}-${locale}-${width}`;
            await page.screenshot({ path: join(screenshotDir, `home-${stem}.png`), fullPage: true, animations: "disabled" });
            await page.locator(".page-hero--home").screenshot({ path: join(screenshotDir, `hero-${stem}.png`), animations: "disabled" });
            await page.locator("[data-booking-slot]").screenshot({ path: join(screenshotDir, `reservation-${stem}.png`), animations: "disabled" });
            await page.locator(".home-intro").screenshot({ path: join(screenshotDir, `about-carousel-${stem}.png`), animations: "disabled" });
          }
        }

        if (locale === "fa" && brand === "A" && mode === "light") {
          const href = `${baseUrl}/`;
          await page.goto(href, { waitUntil: "domcontentloaded" });
          await page.setViewportSize({ width: 1440, height: 900 });
          await page.locator(".page-hero--home").waitFor({ state: "visible" });
          const lobbySlot = await page.locator(".home-lobby").evaluate((element) => {
            const rect = element.getBoundingClientRect();
            return { x: rect.x + scrollX, y: rect.y + scrollY, width: rect.width };
          });
          await page.locator(".home-lobby").evaluate((element) => element.scrollIntoView({ block: "center" }));
          await page.locator(".home-lobby-tour iframe").waitFor({ state: "attached" });
          const desktopTour = await page.locator(".home-lobby-tour").evaluate((element) => {
            const rect = element.getBoundingClientRect();
            return { x: rect.x + scrollX, y: rect.y + scrollY, width: rect.width };
          });
          assert.ok(Math.abs(desktopTour.x - lobbySlot.x) <= 1 && Math.abs(desktopTour.y - lobbySlot.y) <= 1 && Math.abs(desktopTour.width - lobbySlot.width) <= 1, `desktop live lobby tour occupies the former lobby image grid cell (${JSON.stringify({ lobbySlot, desktopTour })})`);
        }
      }
    }
    assert.deepEqual(pageErrors, [], "homepage renders without browser exceptions");
  } finally {
    await browser?.close();
    server.kill();
  }
});
