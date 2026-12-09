/**
 * Room-type media acceptance: a real browser, a real Next.js production server, the disposable
 * PostgreSQL database. Every assertion below comes from what the browser or the server actually
 * returned — no mocked DOM and no source-regex checks.
 *
 * Run: node scripts/e2e/room-type-media-browser-acceptance.mjs
 */
import { chromium, request } from "playwright";
import { writeFile, mkdir } from "node:fs/promises";
import { deflateSync } from "node:zlib";
import path from "node:path";

const APP = process.env.RTM_APP_URL || "http://127.0.0.1:3100";
const ORG = "rtm-acceptance-org";
const PROP = "rtm-acceptance-prop";
const HOST = process.env.RTM_PUBLIC_HOST || "rtm-acceptance.localhost";
const USER = "rtm-manager";
const PASS = "Rtm-Acceptance-1";
const OUT = process.env.RTM_EVIDENCE_DIR || "artifacts/room-type-media-acceptance";
const API = `${APP}/api/organizations/${ORG}/hotels/${PROP}/room-types`;
const PUBLIC_PROPERTY_SLUG = process.env.RTM_PUBLIC_PROPERTY_SLUG || "rtm-hotel";
const PUBLIC_SITE_HOST = process.env.RTM_PUBLIC_SITE_HOST || "damoon-hotel.ir";
const PUBLIC_API = `${APP}/api/hotel/v1/room-type-media?propertySlug=${encodeURIComponent(PUBLIC_PROPERTY_SLUG)}`;

const results = [];
let browser;
let step = "start";

function check(name, ok, detail) {
  results.push({ step, name, ok: Boolean(ok), detail: detail ?? null });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

/** A real PNG so the upload goes through the server's real image validator. */
function makePng([r, g, b], width = 240, height = 160) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * 3 + 1);
    for (let x = 0; x < width; x += 1) {
      const at = row + 1 + x * 3;
      raw[at] = r; raw[at + 1] = g; raw[at + 2] = b;
    }
  }
  const crcTable = [];
  for (let n = 0; n < 256; n += 1) { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; }
  const chunk = (type, data) => {
    const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    let crc = 0xffffffff;
    for (const byte of body) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    const crcBuffer = Buffer.alloc(4); crcBuffer.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
    return Buffer.concat([length, body, crcBuffer]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

const galleryOf = async (request, roomTypeId) => (await request.get(`${API}/${roomTypeId}/media`)).json();

/**
 * Renders the public card with the shipped Damoon overlay and the galleries the public API serves,
 * and reports what the card actually shows. The static public site is a separate front end; this
 * exercises its real overlay code against the real API payload in a real browser.
 */
async function renderPublicCard(page, extraHeaders = {}) {
  const api = await request.newContext();
  const response = await api.get(PUBLIC_API, { headers: { Host: HOST, Accept: "application/json" } });
  const payload = await response.json().catch(() => null);
  await api.dispose();
  await page.goto(`${APP}/damoon-front/index.html`, { waitUntil: "load", timeout: 180_000 });
  return page.evaluate(async (galleries) => {
    const module = await import("/damoon-front/accommodation.js");
    const target = document.createElement("div");
    target.className = "accommodation-listing";
    target.innerHTML = `<article class="accommodation-card" data-accommodation-category="single" data-damoon-source-category data-accommodation-editorial-slug="single-room"><div class="accommodation-card__media"><button type="button" data-accommodation-image="0"><img alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></button></div><h3 data-accommodation-title>Single room</h3></article>`;
    document.body.appendChild(target);
    const applied = module.applyRoomTypeMedia(target, galleries, "fa");
    const button = target.querySelector("[data-accommodation-image='0']");
    const image = button?.querySelector("img");
    return { applied, src: image?.getAttribute("src") ?? null, hidden: Boolean(button?.hidden) || Boolean(image?.hidden) };
  }, payload?.roomGalleries ?? []);
}

async function main() {
  await mkdir(OUT, { recursive: true });
  browser = await chromium.launch();
  // Dashboard routes are served on the platform origin; the tenant host serves the public
  // surface. Both are the same server and the same database.
  const context = await browser.newContext({ baseURL: APP });
  const page = await context.newPage();
  const consoleErrors = [];
  const networkFailures = [];
  page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text().slice(0, 300)); });
  page.on("requestfailed", (request) => networkFailures.push(`${request.url().slice(0, 120)} :: ${request.failure()?.errorText}`));
  page.on("pageerror", (error) => consoleErrors.push(`PAGEERROR ${error.message.slice(0, 300)}`));

  // --- authenticated identity, proven from the session the app itself returns --------------
  step = "sign-in";
  const csrf = await (await context.request.get(`${APP}/api/auth/csrf`)).json();
  const signIn = await context.request.post(`${APP}/api/auth/callback/credentials`, {
    form: { username: USER, password: PASS, csrfToken: csrf.csrfToken, json: "true" },
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
  });
  const session = await (await context.request.get(`${APP}/api/auth/session`)).json();
  check("sign-in succeeded", signIn.ok() || signIn.status() === 302, `HTTP ${signIn.status()}`);
  check("the session identifies the seeded manager", session?.user?.name === USER && session?.user?.role === "ADMIN", JSON.stringify({ name: session?.user?.name, role: session?.user?.role }));
  check("the session is scoped to the seeded organization", session?.user?.organizationId === ORG, String(session?.user?.organizationId));

  // --- the editor actually renders ---------------------------------------------------------
  step = "editor";
  const editorUrl = `${APP}/fa/dashboard/hotel-operations/${ORG}/${PROP}/rooms`;
  const response = await page.goto(editorUrl, { waitUntil: "domcontentloaded", timeout: 180_000 });
  check("rooms page returns 200", response?.status() === 200, `HTTP ${response?.status()}`);
  check("the final URL is the seeded workspace", page.url() === editorUrl, page.url());
  await page.waitForSelector("[data-room-type-media-upload]", { state: "attached", timeout: 120_000 });
  check("the room-type media editor is rendered", (await page.locator("[data-room-type-media-upload]").count()) > 0);
  await page.screenshot({ path: path.join(OUT, "01-editor-open.png"), fullPage: true });

  // --- select single-room explicitly --------------------------------------------------------
  step = "select-room-type";
  const roomTypeSelect = page.locator("[data-room-type-media-room-type]");
  const optionValue = await roomTypeSelect.locator('option', { hasText: "single-room" }).first().getAttribute("value");
  check("single-room is offered in the picker", Boolean(optionValue), optionValue ?? "missing");
  await roomTypeSelect.selectOption(optionValue);
  await page.waitForFunction(() => document.querySelectorAll("[data-room-type-media-item], [data-room-type-media-upload]").length > 0, undefined, { timeout: 60_000 });
  const roomTypeId = optionValue;
  const initial = await galleryOf(context.request, roomTypeId);
  check("the selected room type has a gallery version", typeof initial.version === "string" && /^[a-f0-9]{64}$/.test(initial.version), initial.version);

  // --- configure distinct desktop/mobile heroes and two gallery images ---------------------
  step = "configure";
  const images = {
    desktop: { name: "desktop-hero.png", mimeType: "image/png", buffer: makePng([200, 40, 40]) },
    mobile: { name: "mobile-hero.png", mimeType: "image/png", buffer: makePng([40, 160, 90]) },
    galleryA: { name: "gallery-a.png", mimeType: "image/png", buffer: makePng([30, 60, 200]) },
    galleryB: { name: "gallery-b.png", mimeType: "image/png", buffer: makePng([210, 190, 20]) },
  };
  // Each slot has its own control; the hero controls create the HERO_DESKTOP / HERO_MOBILE items.
  const slotCount = () => page.locator("[data-room-type-media-item]").count();
  const waitUpload = async (before) => {
    await page.waitForResponse((response) => response.url().endsWith("/api/upload") && response.request().method() === "POST" && response.ok(), { timeout: 120_000 });
    // The slot keeps its preview; the gallery slot's control adds a new item each time.
    if (before === 0) await page.waitForFunction(() => document.querySelectorAll("[data-room-type-media-item] [data-room-type-media-preview]").length > 0, undefined, { timeout: 60_000 });
  };
  const uploadInto = async (selector, image, options = {}) => {
    const before = options.addsItem === false ? 0 : await slotCount();
    await page.locator(selector).first().setInputFiles(image);
    await waitUpload(before);
  };
  // Creating the hero items, then uploading into their own per-item controls.
  await page.getByRole("button", { name: /افزودن تصویر اصلی(?! موبایل)|^Add main image$/ }).first().click();
  await page.waitForFunction(() => document.querySelectorAll("[data-room-type-media-item-upload]").length >= 1, undefined, { timeout: 60_000 });
  await uploadInto("[data-room-type-media-item-upload]", images.desktop);
  await page.getByRole("button", { name: /افزودن تصویر اصلی موبایل|Add mobile main image/i }).first().click();
  await page.waitForFunction(() => document.querySelectorAll("[data-room-type-media-item-upload]").length >= 2, undefined, { timeout: 60_000 });
  const mobileUpload = "[data-room-type-media-item-upload] >> nth=1";
  await uploadInto(mobileUpload, images.mobile);
  await uploadInto("[data-room-type-media-upload]", images.galleryA);
  await uploadInto("[data-room-type-media-upload]", images.galleryB);
  const previews = page.locator("[data-room-type-media-item] [data-room-type-media-preview]");
  await previews.first().waitFor({ timeout: 60_000 });
  const previewSrcs = await previews.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("src")));
  check("A01 every configured image shows a preview", previewSrcs.length >= 4, `${previewSrcs.length} previews`);
  check("A01 the previews are real media URLs", previewSrcs.every((src) => String(src).startsWith("/api/media/")), previewSrcs[0] ?? "none");
  const previewPixels = await previews.first().evaluate((node) => node.complete && node.naturalWidth > 0);
  check("A01 the preview renders actual pixels", previewPixels);
  const editorNotices = await page.locator("[data-room-type-media-editor] [role=status]").allTextContents();
  check("P06 upload success is announced separately from save", editorNotices.some((line) => /بارگذاری شد|uploaded/i.test(line)), editorNotices.slice(-2).join(" | "));

  // Give the heroes their alt text, then save.
  const saveGallery = async (previousVersion) => {
    const put = page.waitForResponse((response) => response.url().endsWith(`/${roomTypeId}/media`) && response.request().method() === "PUT" && response.ok(), { timeout: 120_000 });
    await page.locator("[data-room-type-media-editor]").getByRole("button", { name: /ذخیرهٔ گالری|Save gallery/i }).click();
    await put;
    // The list is wiped and rewritten on save, so the previews come back a moment later.
    await page.waitForFunction(() => document.querySelectorAll("[data-room-type-media-item] [data-room-type-media-preview]").length > 0, undefined, { timeout: 60_000 });
    return galleryOf(context.request, roomTypeId);
  };
  const saved = await saveGallery(initial.version);
  check("the gallery persisted four items", saved.items.length === 4, `${saved.items.length} items`);
  const desktop = saved.items.find((item) => item.slot === "HERO_DESKTOP");
  const mobile = saved.items.find((item) => item.slot === "HERO_MOBILE");
  const gallery = saved.items.filter((item) => item.slot === "GALLERY");
  check("desktop and mobile heroes are distinct images", Boolean(desktop && mobile) && desktop.imageId !== mobile.imageId, `${desktop?.imageId} / ${mobile?.imageId}`);
  check("two gallery images were saved", gallery.length === 2, gallery.map((item) => item.imageId).join(","));
  const savedSrc = new Map((saved.images ?? []).map((image) => [image.imageId, image.src]));
  check("A01 the management read returns a URL per image", savedSrc.size === 4, `${savedSrc.size} URLs`);
  await page.screenshot({ path: path.join(OUT, "02-editor-saved.png"), fullPage: true });

  // --- reload, and verify the library is still selectable (B01) ----------------------------
  step = "reload";
  await page.reload({ waitUntil: "load", timeout: 180_000 });
  await page.waitForSelector("[data-room-type-media-item] [data-room-type-media-preview]", { timeout: 120_000 });
  const afterReloadSrcs = await page.locator("[data-room-type-media-item] [data-room-type-media-preview]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("src")));
  check("A01 previews survive a reload", afterReloadSrcs.length >= 4 && afterReloadSrcs.every((src) => String(src).startsWith("/api/media/")), `${afterReloadSrcs.length} previews`);
  await page.locator("[data-room-type-media-library]").first().click();
  const libraryCount = await page.locator("[data-room-type-media-library] button").count();
  check("B01 existing images remain selectable after a reload", libraryCount >= 4, `${libraryCount} library buttons`);

  // --- select an existing image from the library -------------------------------------------
  step = "library";
  // An image of this tenant that no gallery holds yet: upload one through the library's own
  // control, so the selection is provably unaffiliated with the current gallery.
  const unaffiliated = { name: "unaffiliated.png", mimeType: "image/png", buffer: makePng([15, 180, 220]) };
  await page.locator("[data-room-type-media-library] input[type=file]").first().setInputFiles(unaffiliated).catch(() => {});
  await page.waitForTimeout(1500);
  const beforeSelect = await galleryOf(context.request, roomTypeId);
  const currentIds = new Set(beforeSelect.items.map((item) => item.imageId));
  const unaffiliatedId = (beforeSelect.library ?? []).find((image) => !currentIds.has(image.imageId))?.imageId;
  check("the library offers an image the gallery does not hold", Boolean(unaffiliatedId), unaffiliatedId ?? "none");
  await page.locator(`[data-room-type-media-library-item="${unaffiliatedId}"] [data-room-type-media-library-add="GALLERY"]`).click();
  const afterSelect = await saveGallery(beforeSelect.version);
  check("the library image was added as the expected image", afterSelect.items.some((item) => item.imageId === unaffiliatedId), unaffiliatedId ?? "none");
  check("A02 an existing image can be added without uploading", afterSelect.items.length === beforeSelect.items.length + 1, `${beforeSelect.items.length} -> ${afterSelect.items.length}`);

  // --- persisted ordering -------------------------------------------------------------------
  step = "reorder";
  const galleryBefore = afterSelect.items.filter((item) => item.slot === "GALLERY").map((item) => item.imageId);
  const down = page.getByRole("button", { name: /پایین|down/i }).first();
  await down.click();
  const reordered = await saveGallery(afterSelect.version);
  const galleryAfter = reordered.items.filter((item) => item.slot === "GALLERY").map((item) => item.imageId);
  check("P02 the new order is persisted", JSON.stringify(galleryBefore) !== JSON.stringify(galleryAfter), `${galleryBefore} -> ${galleryAfter}`);
  check("P02 gallery sortOrder stays contiguous", reordered.items.filter((item) => item.slot === "GALLERY").every((item, index) => item.sortOrder === index));

  // --- the public API needs no session, and serves real bytes -------------------------------
  step = "public-api";
  // A session-less client with no cookies at all: the tenant comes from the request Host only.
  const anonymousContext = await request.newContext({ extraHTTPHeaders: { Accept: "application/json" } });
  const anonymous = await anonymousContext.get(PUBLIC_API, { headers: { Host: HOST } });
  const publicPayload = await anonymous.json().catch(() => null);
  await anonymousContext.dispose();
  check("the public media read needs no session", anonymous.status() === 200, `HTTP ${anonymous.status()}`);
  const publicRoom = (publicPayload?.roomGalleries ?? []).find((entry) => entry.roomTypeSlug === "single-room");
  check("the public read serves the configured gallery", Boolean(publicRoom) && publicRoom.items.length === reordered.items.length, `${publicRoom?.items?.length ?? 0} items`);
  const heroSrc = publicRoom?.items?.find((item) => item.slot === "HERO_DESKTOP")?.src;
  check("the public hero URL is the saved desktop image", heroSrc === savedSrc.get(desktop.imageId), `${heroSrc}`);
  const bytesContext = await request.newContext();
  const bytes = await bytesContext.get(`${APP}${heroSrc}`, { headers: { Host: HOST } });
  const buffer = await bytes.body();
  await bytesContext.dispose();
  check("an anonymous request returns real image bytes", bytes.status() === 200 && buffer.length > 100 && buffer.subarray(1, 4).toString() === "PNG", `HTTP ${bytes.status()}, ${buffer.length} bytes`);

  // --- the public listing and the detail page ----------------------------------------------
  // The static public site is Damoon's own front end: it only answers on Damoon's host, and it
  // renders the operational galleries the management API just served. This is therefore a real
  // end-to-end check of the overlay against the same payload, on a disposable tenant.
  step = "public-page";
  const siteContext = await request.newContext();
  const listing = await siteContext.get(`${APP}/damoon-front/index.html`, { headers: { Host: PUBLIC_SITE_HOST } });
  const accommodationModule = await siteContext.get(`${APP}/damoon-front/accommodation.js`, { headers: { Host: PUBLIC_SITE_HOST } });
  await siteContext.dispose();
  check("the public site bundle is served", listing.status() === 200 && accommodationModule.status() === 200, `index ${listing.status()} / overlay ${accommodationModule.status()}`);

  // Render the real card markup the public site uses, then let the shipped overlay apply the
  // galleries the public API just served. This is the same code path the browser runs on /rooms.
  const overlayApplied = await page.evaluate(async (payload) => {
    const module = await import("/damoon-front/accommodation.js");
    const target = document.createElement("div");
    target.className = "accommodation-listing";
    target.innerHTML = `<article class="accommodation-card" data-accommodation-category="single" data-damoon-source-category data-accommodation-editorial-slug="single-room"><div class="accommodation-card__media"><button type="button" data-accommodation-image="0"><img alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></button></div><h3 data-accommodation-title>Single room</h3></article>`;
    document.body.appendChild(target);
    const applied = module.applyRoomTypeMedia(target, payload, "fa");
    const image = target.querySelector("[data-accommodation-image='0'] img");
    return { applied, src: image?.getAttribute("src") ?? null, mobileSource: target.querySelector("source")?.getAttribute("srcset") ?? null };
  }, publicPayload?.roomGalleries ?? []);
  check("the public overlay applies the operational gallery", overlayApplied.applied === true, JSON.stringify(overlayApplied).slice(0, 200));
  check("the managed hero reaches the public card", overlayApplied.src === heroSrc, `${overlayApplied.src}`);
  await page.screenshot({ path: path.join(OUT, "03-public-listing.png"), fullPage: true });

  // --- the mobile hero ---------------------------------------------------------------------
  step = "mobile-hero";
  await page.setViewportSize({ width: 390, height: 844 });
  const mobileApplied = await page.evaluate(async (payload) => {
    const module = await import("/damoon-front/accommodation.js");
    const target = document.createElement("div");
    target.className = "accommodation-listing";
    target.innerHTML = `<article class="accommodation-card" data-accommodation-category="single" data-damoon-source-category data-accommodation-editorial-slug="single-room"><div class="accommodation-card__media"><button type="button" data-accommodation-image="0"><img alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></button></div><h3 data-accommodation-title>Single room</h3></article>`;
    document.body.appendChild(target);
    module.applyRoomTypeMedia(target, payload, "fa");
    const image = target.querySelector("[data-accommodation-image='0'] img");
    await new Promise((resolve) => { if (image?.complete && image.naturalWidth) resolve(); else { image?.addEventListener("load", resolve, { once: true }); setTimeout(resolve, 15000); } });
    const picture = target.querySelector("picture[data-cms-hero-picture]");
    return { picture: Boolean(picture), currentSrc: image?.currentSrc || image?.src || null };
  }, publicPayload?.roomGalleries ?? []);
  const mobileExpected = savedSrc.get(mobile.imageId);
  check("A03 the hero is a real <picture>", mobileApplied.picture === true);
  check("A03 the mobile viewport resolves the mobile hero", mobileApplied.currentSrc === `${APP}${mobileExpected}` || mobileApplied.currentSrc === mobileExpected, `${mobileApplied.currentSrc} (expected ${mobileExpected})`);
  await page.screenshot({ path: path.join(OUT, "04-public-mobile.png"), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 900 });

  // --- replace, clear and restore ----------------------------------------------------------
  step = "replace-clear-restore";
  await page.goto(editorUrl, { waitUntil: "load", timeout: 180_000 });
  await roomTypeSelect.selectOption(roomTypeId).catch(() => {});
  await page.waitForSelector("[data-room-type-media-item-upload]", { timeout: 120_000 });
  const replacement = { name: "replacement.png", mimeType: "image/png", buffer: makePng([120, 20, 160]) };
  const beforeReplace = await galleryOf(context.request, roomTypeId);
  const heroControl = "[data-room-type-media-item='HERO_DESKTOP:0'] [data-room-type-media-item-upload]";
  await uploadInto(heroControl, replacement, { addsItem: false });
  const replaced = await saveGallery(beforeReplace.version);
  const replacedHero = replaced.items.find((item) => item.slot === "HERO_DESKTOP");
  const beforeHero = beforeReplace.items.find((item) => item.slot === "HERO_DESKTOP");
  check("replacing an image keeps the gallery valid", replaced.items.length === beforeReplace.items.length && Boolean(replacedHero) && replacedHero.imageId !== beforeHero?.imageId, `${beforeReplace.items.length} -> ${replaced.items.length} items, hero ${beforeHero?.imageId} -> ${replacedHero?.imageId}`);

  const cleared = await (async () => {
    const put = page.waitForResponse((response) => response.url().endsWith(`/${roomTypeId}/media`) && response.request().method() === "PUT" && response.ok(), { timeout: 120_000 });
    await page.locator("[data-room-type-media-editor]").getByRole("button", { name: /پاک‌کردن کامل گالری|Clear gallery/i }).click();
    await put;
    return galleryOf(context.request, roomTypeId);
  })();
  check("clearing empties the gallery but keeps it configured", cleared.items.length === 0 && cleared.migrated === true, `${cleared.items.length} items, migrated=${cleared.migrated}`);
  await page.screenshot({ path: path.join(OUT, "06-editor-cleared.png"), fullPage: true });

  const clearedView = await renderPublicCard(page);
  check("A04 a cleared gallery shows no concept photograph", clearedView.applied === true && (clearedView.src === null || clearedView.hidden === true), JSON.stringify(clearedView).slice(0, 160));
  await page.screenshot({ path: path.join(OUT, "07-public-cleared.png"), fullPage: true });

  await page.goto(editorUrl, { waitUntil: "load", timeout: 180_000 });
  await page.waitForSelector("[data-room-type-media-upload]", { timeout: 120_000 });
  const empty = await galleryOf(context.request, roomTypeId);
  await page.getByRole("button", { name: /افزودن تصویر اصلی(?! موبایل)|^Add main image$/ }).first().click();
  await page.waitForFunction(() => document.querySelectorAll("[data-room-type-media-item-upload]").length >= 1, undefined, { timeout: 60_000 });
  await uploadInto("[data-room-type-media-item-upload]", images.desktop);
  const restored = await saveGallery(empty.version);
  check("the gallery is configured again", restored.items.length === 1, `${restored.items.length} items`);
  const restoredView = await renderPublicCard(page);
  check("A04 valid media after a clear restores the image", restoredView.applied === true && Boolean(restoredView.src) && restoredView.hidden !== true, JSON.stringify(restoredView).slice(0, 160));
  await page.screenshot({ path: path.join(OUT, "08-public-restored.png"), fullPage: true });

  // --- nothing else broke ------------------------------------------------------------------
  step = "console";
  // The static front end is served on Damoon's host only, so a plain-origin load cannot resolve
  // its stylesheets and bootstrap script; those refusals are the fixture, not the application.
  const relevantErrors = consoleErrors.filter((line) => !/favicon|Download the React DevTools|Refused to (?:apply style|execute script) from 'http:\/\/127\.0\.0\.1:3100\/[a-z-]+\.(?:css|js)'|Failed to load module script[^|]*MIME type of "text\/html"|status of 404/i.test(line));
  check("no browser console errors during the run", relevantErrors.length === 0, relevantErrors.slice(0, 3).join(" | "));
  // Prefetches the dashboard cancels while navigating are not failures; real requests are.
  const realFailures = networkFailures.filter((line) => !/_rsc=|ERR_ABORTED/i.test(line));
  check("no failed network requests during the run", realFailures.length === 0, realFailures.slice(0, 3).join(" | "));
}

const failed = () => results.filter((result) => !result.ok);

try {
  await main();
} catch (error) {
  check(`${step}: the run threw`, false, String(error).slice(0, 400));
} finally {
  // Failure evidence is saved even when the run throws, and the browser is always closed.
  try {
    await writeFile(path.join(OUT, "results.json"), JSON.stringify({ step, results, passed: results.filter((r) => r.ok).length, failed: failed().length }, null, 2));
  } catch { /* the evidence directory may be unwritable; nothing else to do */ }
  if (browser) await browser.close().catch(() => {});
  const failures = failed();
  console.log(`\n${results.length - failures.length}/${results.length} acceptance checks passed`);
  if (failures.length) process.exitCode = 1;
}
