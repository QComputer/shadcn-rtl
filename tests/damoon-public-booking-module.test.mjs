import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { once } from "node:events";
import { extname, resolve, sep } from "node:path";
import test from "node:test";
import { chromium } from "playwright";
import { mountBooking } from "../public/damoon-front/booking.js";
import { getDamoonDemoBookingCopy, DAMOON_PUBLIC_BOOKING_ACTIVATION, isDamoonPublicMultiRoomRequestActivated } from "../public/damoon-front/booking-activation.js";
import {
  buildReservationEntryUrl,
  buildGuestRequestPayload,
  createIdempotencyKey,
  recommendationForOption,
  requestAttemptFingerprint,
} from "../public/damoon-front/booking-flow.js";

test("public multi-room activation remains separate from the standard booking fixture", () => {
  assert.equal(isDamoonPublicMultiRoomRequestActivated(), true);
  assert.equal(isDamoonPublicMultiRoomRequestActivated({ ...DAMOON_PUBLIC_BOOKING_ACTIVATION, mode: "STANDARD_BOOKING" }), false);
});
test("shared Damoon browser module graph loads its guest-request entry points", () => {
  assert.equal(typeof mountBooking, "function");
  assert.equal(typeof buildReservationEntryUrl, "function");
  assert.equal(typeof buildGuestRequestPayload, "function");
  assert.equal(typeof recommendationForOption, "function");
  assert.equal(typeof requestAttemptFingerprint, "function");
});

test("shared recommendation metadata is advisory, localized and matched to a returned room type", () => {
  const recommendation = recommendationForOption(
    [{ roomTypeId: "published-double", rank: 1, reasonCodes: ["ONLY_AVAILABLE_OPTION"] }],
    { roomType: { id: "published-double", slug: "double" } },
  );
  assert.equal(recommendation.rank, 1);
  assert.equal(recommendation.reason.fa, "تنها گزینهٔ موجود");
  assert.equal(recommendation.reason.en, "Only available option");
  assert.equal(recommendation.reason.ar, "الخيار المتاح الوحيد");
  assert.equal(recommendationForOption(
    [{ roomTypeId: "unpublished-room", rank: 1, reasonCodes: ["ONLY_AVAILABLE_OPTION"] }],
    { roomType: { id: "published-double", slug: "double" } },
  ), null);
});

test("shared guest request payload carries the selected stay without hold or payment claims", () => {
  const stay = {
    property: "damoon-hotel",
    range: { checkIn: "2026-11-20", checkOut: "2026-11-22" },
    adults: 2,
    children: 1,
    childAges: [8],
    option: {
      roomType: { slug: "suite-3-bed" },
      ratePlan: { code: "flexible" },
      totalRate: "5000000",
    },
    contact: { fullName: "Guest Example", phone: "+989123456789", email: "guest@example.test" },
    guestNames: ["Guest Example", "Adult Companion", "Child Example"],
    specialRequests: "  Late arrival  ",
  };

  assert.deepEqual(buildGuestRequestPayload(stay), {
    property: "damoon-hotel",
    roomType: "suite-3-bed",
    ratePlan: "flexible",
    checkIn: "2026-11-20",
    checkOut: "2026-11-22",
    occupancy: { adults: 2, children: 1, childAges: [8] },
    contact: stay.contact,
    guestNames: stay.guestNames,
    specialRequests: "Late arrival",
  });
  assert.equal("acceptedTotalRate" in buildGuestRequestPayload(stay), false);
  assert.equal("payment" in buildGuestRequestPayload(stay), false);
  assert.match(requestAttemptFingerprint(stay), /Late arrival/);
  assert.match(createIdempotencyKey(), /^damoon-[a-f0-9]{64}$/);
});

test("shared-runtime home page opens the authenticated preview and preserves request tracking", async () => {
  const root = new URL("../public/damoon-front/", import.meta.url);
  const [home, app, booking, styles] = await Promise.all([
    readFile(new URL("index.html", root), "utf8"),
    readFile(new URL("app.js", root), "utf8"),
    readFile(new URL("booking.js", root), "utf8"),
    readFile(new URL("booking.css", root), "utf8"),
  ]);

  assert.match(home, /src="\/damoon-front\/app\.js"/);
  assert.match(app, /endsWith\("\/hotel-reservations\/start"\)/);
  assert.match(app, /mountBooking\(bookingSlot, \{ routeHref, locale, coordinationOnly: false, requestOnly: !reservationEntry, reservationEntry, homeEntry: true, demoMode: new URLSearchParams\(window\.location\.search\)\.get\("mode"\) === "DEMO_BOOKING" \}\)/);
  assert.match(booking, /\/api\/hotel\/v1\/requests/);
  assert.match(booking, /enableReservationFlow/);
  assert.match(booking, /data-room-row/);
  assert.match(booking, /postJson\("\/api\/hotel\/v1\/availability\/search"/);
  assert.match(booking, /recommendations: Array\.isArray\(data\?\.recommendations\)/);
  assert.match(booking, /booking-option__recommendation/);
  assert.match(booking, /aria-label=/);
  assert.match(booking, /mountRoomSelectionTools/);
  assert.match(booking, /data-create-\$\{requestOnly \? "request" : "hold"\}/);
  assert.match(booking, /data-track-request/);
  assert.match(booking, /isDamoonDemoBookingActivated\(window\.location\.hostname\)/);
  assert.match(booking, /api\/hotel\/v1\/demo-payments/);
  assert.match(booking, /getDamoonDemoBookingCopy/);
  assert.match(getDamoonDemoBookingCopy("en").planning, /No real payment is collected/);
  assert.match(getDamoonDemoBookingCopy("fa").planning, /هیچ مبلغ واقعی دریافت نمی‌شود/);
  assert.match(getDamoonDemoBookingCopy("ar").planning, /لا يتم تحصيل أي مبلغ حقيقي/);
  assert.match(styles, /booking-step--confirmed/);
  assert.match(styles, /booking-field--text textarea/);
});

test("shared-runtime browser tracks requests and keeps booking-start request-only", { timeout: 30000 }, async () => {
  const bundleRoot = resolve("public/damoon-front");
  const requests = [];
  const reservationOperations = [];
  const mime = { ".css": "text/css", ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".ttf": "font/ttf", ".webp": "image/webp" };
  const server = createServer(async (request, response) => {
    if (request.url === "/api/hotel/v1/requests" && request.method === "POST") {
      let body = "";
      for await (const chunk of request) body += chunk;
      requests.push(JSON.parse(body));
      response.writeHead(201, { "content-type": "application/json" });
      response.end(JSON.stringify({ reference: "synthetic-reference-123456789012345678901234567890123456", status: "RECEIVED" }));
      return;
    }
    if (/^\/api\/hotel\/v1\/(availability|holds|reservations|payments)(\/|$)/.test(request.url || "")) {
      reservationOperations.push(`${request.method} ${request.url}`);
      response.writeHead(503, { "content-type": "application/json" }).end(JSON.stringify({ error: "TEST_BLOCKED" }));
      return;
    }
    if (request.url === "/api/hotel/v1/requests/status" && request.method === "POST") {
      let body = "";
      for await (const chunk of request) body += chunk;
      const statusRequest = JSON.parse(body);
      requests.push(statusRequest);
      if (statusRequest.reference !== "r".repeat(48) || statusRequest.trackingCode !== "012345") {
        response.writeHead(404, { "content-type": "application/json" }).end(JSON.stringify({ error: "REQUEST_NOT_FOUND" }));
        return;
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ status: "RECEIVED", trackingCode: statusRequest.trackingCode }));
      return;
    }
    if (request.method !== "GET") { response.writeHead(405).end(); return; }
    const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    const relative = pathname === "/" ? "index.html" : pathname.startsWith("/damoon-front/") ? pathname.slice("/damoon-front/".length) : "";
    const file = resolve(bundleRoot, relative || "index.html");
    if (!file.startsWith(bundleRoot + sep)) { response.writeHead(404).end(); return; }
    try {
      const content = await readFile(file);
      response.writeHead(200, { "content-type": mime[extname(file)] || "application/octet-stream" });
      response.end(content);
    } catch { response.writeHead(404).end(); }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: "domcontentloaded" });
    await page.locator("[data-track-request]").waitFor({ state: "attached" });
    assert.equal(await page.locator("[data-track-request]").isVisible(), false, "tracking starts collapsed");
    await page.locator(".booking-tracking > summary").click();
    await page.locator("[data-track-reference]").fill("r".repeat(48));
    await page.locator("[data-track-code]").fill("012345");
    await Promise.all([
      page.waitForResponse(response => response.url().endsWith("/api/hotel/v1/requests/status") && response.status() === 200),
      page.locator("[data-track-request] button[type=submit]").click(),
    ]);
    await page.locator("[data-track-result]").getByText("دریافت‌شده").waitFor();
    assert.deepEqual(requests, [{ reference: "r".repeat(48), trackingCode: "012345" }]);

    // Exercise the coordination fallback with public activation explicitly closed.
    await page.route("**/damoon-front/booking-activation.js", async route => {
      const response = await route.fetch();
      const source = await response.text();
      const closed = source.replace("enabled: true,", "enabled: false,");
      assert.notEqual(closed, source, "fallback fixture closes the public activation gate");
      await route.fulfill({ response, body: closed });
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/fa/hotel-reservations/start?property=damoon-hotel&checkIn=2027-01-10&checkOut=2027-01-11&adults=2&children=1&childAges=7`, { waitUntil: "domcontentloaded" });
    assert.equal(await page.locator("[data-search-preferences]").count(), 0, "request-only journey does not expose availability filters");
    assert.equal(await page.locator("[data-compare-option]").count(), 0, "request-only coordination does not show inventory comparison controls");
    await page.locator(".booking-form .booking-submit[type=submit]").click();
    await page.locator("[data-coordination-name]").waitFor();
    assert.match(await page.locator("[data-booking-flow]").innerText(), /فقط درخواست هماهنگی/);
    await page.locator("[data-coordination-name]").fill("Synthetic Guest");
    await page.locator("[data-request-adult-name='0']").fill("Synthetic Adult Companion");
    await page.locator("[data-request-child-name='0']").fill("Synthetic Child");
    await page.locator("[data-coordination-phone]").fill("+989123456789");
    await page.locator("[data-coordination-email]").fill("synthetic@example.test");
    await Promise.all([
      page.waitForResponse(response => response.url().endsWith("/api/hotel/v1/requests") && response.status() === 201),
      page.locator("[data-create-coordination-request]").click(),
    ]);
    assert.match(await page.locator("[data-booking-flow] .booking-step--confirmed").innerText(), /درخواست هماهنگی برای پذیرش ارسال شد/);
    assert.equal(requests.length, 2);
    assert.deepEqual(requests[1], {
      kind: "coordination",
      property: "damoon-hotel",
      checkIn: "2027-01-10",
      checkOut: "2027-01-11",
      occupancy: { adults: 2, children: 1, childAges: [7] },
      contact: { fullName: "Synthetic Guest", phone: "+989123456789", email: "synthetic@example.test" },
      guestNames: ["Synthetic Guest", "Synthetic Adult Companion", "Synthetic Child"],
    });
    assert.deepEqual(reservationOperations, [], "request-only route must not call availability, hold, reservation, or payment endpoints");
  } finally {
    await browser?.close();
    await new Promise(resolveClose => server.close(resolveClose));
  }
});

test("availability comparison cards and shortlist localize approved facts across FA/EN/AR", { timeout: 120000 }, async () => {
  const bundleRoot = resolve("public/damoon-front");
  const searches = [];
  const guestRefreshSearches = [];
  const guestHoldRequests = [];
  const guestHoldIdempotencyKeys = [];
  const guestReservationRequests = [];
  let guestRefreshMode = "unchanged";
  let guestTermsUpdated = false;
  let guestRefreshEnabled = false;
  let guestRefreshDelayMs = 0;
  let loseNextGuestHoldResponse = false;
  let lostHoldResponseAt = 0;
  let guestHoldAcceptance = false;
  const accountCalls = [];
  let accountAccessStatus = 401;
  const option = {
    roomType: {
      id: "published-room",
      slug: "suite-3-person",
      name: "Published room",
      capacity: { maxAdults: 2, maxChildren: 1, maxOccupancy: 3 },
      beds: [{ kind: "queen", count: 1 }],
      amenities: [{ key: "wifi", label: "Wifi" }, { key: "private_bathroom", label: "Private bathroom" }, { key: "parking", label: "Parking" }, { key: "tv", label: "TV" }, { key: "kettle", label: "Kettle" }],
    },
    ratePlan: {
      id: "published-rate",
      code: "published-flex",
      name: "Flexible rate",
      currency: "TOMAN",
      mealPlan: "breakfast_included",
      cancellationPolicy: { key: "FLEX", name: "Flexible", freeCancellationCutoffHours: 24, fullCancellationRetention: 0.1 },
    },
    nights: ["2027-01-10", "2027-01-11"],
    totalRate: "2400000",
    averageNightlyRate: "1200000",
    availableRoomCount: 3,
    isAvailable: true,
  };
  const options = [option, {
    ...option,
    roomType: { ...option.roomType, id: "unmapped-room", slug: "not-on-this-site", name: "Unmapped room" },
  }, {
    ...option,
    roomType: { ...option.roomType, id: "family-room", slug: "family-room", name: "Family room", capacity: { maxAdults: 3, maxChildren: 2, maxOccupancy: 5 } },
    ratePlan: { ...option.ratePlan, id: "family-rate", code: "family-flex", name: "Family flexible rate" },
    totalRate: "3600000",
    averageNightlyRate: "1800000",
  }, {
    ...option,
    roomType: { ...option.roomType, id: "garden-room", slug: "garden-room", name: "Garden room" },
    ratePlan: { ...option.ratePlan, id: "garden-rate", code: "garden-flex", name: "Garden flexible rate" },
    totalRate: "2800000",
    averageNightlyRate: "1400000",
  }, {
    ...option,
    ratePlan: { ...option.ratePlan, id: "published-room-nonrefundable", code: "published-fixed", name: "Fixed rate" },
    totalRate: "2200000",
    averageNightlyRate: "1100000",
  }];
  const mime = { ".css": "text/css", ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".ttf": "font/ttf", ".webp": "image/webp" };
  const server = createServer(async (request, response) => {
    if (request.url?.startsWith("/api/hotel/v1/guest-reservations?property=") && request.method === "GET") {
      accountCalls.push({ method: request.method, url: request.url });
      response.writeHead(accountAccessStatus, { "content-type": "application/json", "cache-control": "private, no-store" });
      response.end(JSON.stringify(accountAccessStatus === 200 ? { mode: "RESERVATION", view: "guest", reservations: [] } : { error: "Unavailable" }));
      return;
    }
    if (request.url === "/api/hotel/v1/guest-reservations" && request.method === "POST") {
      let body = "";
      for await (const chunk of request) body += chunk;
      const command = JSON.parse(body);
      accountCalls.push({ method: request.method, ...command, idempotencyKey: request.headers["idempotency-key"] });
      response.writeHead(200, { "content-type": "application/json", "cache-control": "private, no-store" });
      if (command.command.action === "quote") response.end(JSON.stringify({ quote: { id: "fixture-account-quote", roomTypeId: "published-room", ratePlanId: "published-rate", checkIn: "2027-01-10", checkOut: "2027-01-12", adults: 2, childAges: [7], nightlyRates: [1200000, 1200000], totalAmount: "2400000", currency: "TOMAN", expiresAt: "2027-01-10T00:00:00.000Z", policy: option.ratePlan.cancellationPolicy } }));
      else if (command.command.action === "hold") response.end(JSON.stringify({ hold: { id: "fixture-account-hold" } }));
      else if (command.command.action === "reserve") response.end(JSON.stringify({ reservation: { id: "fixture-account-reservation", reference: "HT-ACCOUNT-TEST", status: "PENDING_PAYMENT", totalAmount: "2400000", currency: "TOMAN" } }));
      else response.writeHead(400).end();
      return;
    }
    if (guestHoldAcceptance && request.url === "/api/hotel/v1/holds" && request.method === "POST") {
      let body = "";
      for await (const chunk of request) body += chunk;
      guestHoldRequests.push(JSON.parse(body));
      guestHoldIdempotencyKeys.push(request.headers["idempotency-key"]);
      const rapidAmbiguousReplay = lostHoldResponseAt > 0 && Date.now() - lostHoldResponseAt < 10000;
      if (loseNextGuestHoldResponse || rapidAmbiguousReplay) {
        if (loseNextGuestHoldResponse) {
          loseNextGuestHoldResponse = false;
          lostHoldResponseAt = Date.now();
        }
        const partialResponse = JSON.stringify({ holdId: "fixture-public-hold", reference: "H-PUBLIC-TEST", status: "ACTIVE" });
        response.writeHead(201, { "content-type": "application/json", "content-length": String(partialResponse.length + 128) });
        response.write(partialResponse);
        response.destroy();
        return;
      }
      response.writeHead(201, { "content-type": "application/json" });
      response.end(JSON.stringify({ holdId: "fixture-public-hold", reference: "H-PUBLIC-TEST", status: "ACTIVE", expiresAt: "2027-01-10T00:10:00.000Z", totalRate: guestHoldRequests.at(-1).acceptedTotalRate, currency: guestHoldRequests.at(-1).acceptedCurrency }));
      return;
    }
    if (guestHoldAcceptance && request.url === "/api/hotel/v1/reservations" && request.method === "POST") {
      let body = "";
      for await (const chunk of request) body += chunk;
      guestReservationRequests.push(JSON.parse(body));
      response.writeHead(201, { "content-type": "application/json" });
      response.end(JSON.stringify({ reference: "H-PUBLIC-TEST", status: "PENDING_PAYMENT", totalAmount: guestReservationRequests.at(-1).acceptedTotalRate, currency: guestReservationRequests.at(-1).acceptedCurrency, paymentStatus: "UNPAID" }));
      return;
    }
    if (request.url === "/api/hotel/v1/availability/search" && request.method === "POST") {
      let body = "";
      for await (const chunk of request) body += chunk;
      const search = JSON.parse(body);
      searches.push(search);
      if (guestRefreshEnabled) {
        guestRefreshSearches.push(search);
        if (guestRefreshDelayMs > 0) await new Promise(resolveDelay => setTimeout(resolveDelay, guestRefreshDelayMs));
        if (guestRefreshMode === "unavailable") {
          response.writeHead(200, { "content-type": "application/json" });
          response.end(JSON.stringify({ options: [], recommendations: [] }));
          return;
        }
        const selected = options.find(item => item.roomType.id === "published-room" && item.ratePlan.id === "published-rate");
        if (guestRefreshMode === "price-change-once") guestTermsUpdated = true;
        const current = guestRefreshMode === "price-change-twice" && guestRefreshSearches.length >= 2
          ? { ...selected, totalRate: "2600000", averageNightlyRate: "1300000", ratePlan: { ...selected.ratePlan, cancellationPolicy: { ...selected.ratePlan.cancellationPolicy, version: 3, name: "Final updated flexible terms" } } }
          : guestRefreshMode === "price-change-twice" || guestRefreshMode === "price-change-once" && guestTermsUpdated
          ? { ...selected, totalRate: "2500000", averageNightlyRate: "1250000", ratePlan: { ...selected.ratePlan, cancellationPolicy: { ...selected.ratePlan.cancellationPolicy, version: 2, name: "Updated flexible terms" } } }
          : selected;
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ options: current ? [current] : [], recommendations: [{ roomTypeId: selected?.roomType.id, rank: 1, reasonCodes: ["ONLY_AVAILABLE_OPTION"] }] }));
        return;
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(search.maxNightlyRate === 1000000 ? { options: [], recommendations: [] } : { options, recommendations: [{ roomTypeId: "published-room", rank: 1, reasonCodes: ["WITHIN_BUDGET", "MATCHES_REQUESTED_AMENITIES", "SMALLEST_SUFFICIENT_CAPACITY", "UNRECOGNIZED_REASON"] }] }));
      return;
    }
    if (request.method !== "GET") { response.writeHead(405).end(); return; }
    const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    const relative = pathname === "/" ? "index.html" : pathname.startsWith("/damoon-front/") ? pathname.slice("/damoon-front/".length) : "";
    const file = resolve(bundleRoot, relative || "index.html");
    if (!file.startsWith(bundleRoot + sep)) { response.writeHead(404).end(); return; }
    try {
      let content = await readFile(file);
      if (pathname === "/damoon-front/booking-activation.js") {
        const source = content.toString("utf8");
        const demoPatched = source.replace('hosts: ["damoon-hotel.ir", "www.damoon-hotel.ir"]', 'hosts: ["127.0.0.1"]');
        const publicPatched = demoPatched.replace('mode: "MULTI_ROOM_REQUEST_ONLY",', 'mode: "STANDARD_BOOKING",').replace(/ownerApproval: \{ approvedBy: "property_owner", reference: "[A-Z0-9-]+", approvedAt: "[^"]+" \}/, 'ownerApproval: { approvedBy: "property_owner", reference: "DAMOON-BOOKING-TEST123", approvedAt: "2026-01-01T00:00:00.000Z" }');
        assert.notEqual(demoPatched, source, "test-only demo host override is applied to this local server response");
        assert.notEqual(publicPatched, demoPatched, "test-only public booking activation is applied only to the local acceptance server");
        content = Buffer.from(publicPatched);
      }
      response.writeHead(200, { "content-type": mime[extname(file)] || "application/octet-stream" });
      response.end(content);
    } catch { response.writeHead(404).end(); }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.setDefaultTimeout(5000);
    const reservationCommands = [];
    page.on("request", request => {
      const path = new URL(request.url()).pathname;
      if (request.method() === "POST" && /^\/api\/hotel\/v1\/(?:guest-reservations|quotes|holds|reservations)$/.test(path)) reservationCommands.push(path);
    });
    await page.addInitScript(() => {
      const nativeDateNow = Date.now.bind(Date);
      Date.now = () => Number(sessionStorage.getItem("__testAvailabilityReturnNow")) || nativeDateNow();
      const replaceState = history.replaceState.bind(history);
      history.replaceState = (state, ...args) => {
        if (state?.damoonAvailabilityReturnV1) sessionStorage.setItem("__testAvailabilityReturnState", JSON.stringify(state.damoonAvailabilityReturnV1));
        return replaceState(state, ...args);
      };
    });
    const base = `http://127.0.0.1:${server.address().port}`;
    await page.goto(`${base}/ar/rooms/suite-3-person`, { waitUntil: "domcontentloaded" });
    await page.locator(".accommodation-detail").waitFor({ state: "visible" });
    assert.equal(await page.locator("[data-return-availability]").isHidden(), true, "direct accommodation visits do not show a stale return action");
    const newTab = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await newTab.goto(`${base}/ar/rooms/suite-3-person`, { referer: `${base}/ar/hotel-reservations/start` });
    await newTab.locator(".accommodation-detail").waitFor({ state: "visible" });
    assert.equal(await newTab.locator("[data-return-availability]").isHidden(), true, "a new-tab accommodation visit does not expose a history return action");
    await newTab.close();
    for (const [locale, labels] of Object.entries({
      fa: ["ظرفیت", "صبحانه شامل است", "وای‌فای", "میانگین هر شب", "در محدودهٔ بودجهٔ شما", "ویژگی‌های درخواستی شما را دارد", "ظرفیت متناسب با تعداد مهمانان", "گروه اقامتی پیشنهادی", "مقایسه"],
      en: ["Capacity", "Breakfast included", "Wi-Fi", "Average per night", "Within your budget", "Matches your requested features", "Capacity fits your guest count", "Recommended room category", "Compare"],
      ar: ["السعة", "الإفطار مشمول", "واي فاي", "المتوسط لكل ليلة", "ضمن ميزانيتكم", "يطابق الميزات المطلوبة", "سعة تناسب عدد الضيوف", "فئة الإقامة المقترحة", "مقارنة"],
    })) {
      await page.goto(`${base}/${locale}/hotel-reservations/start?mode=DEMO_BOOKING&checkIn=2027-01-10&checkOut=2027-01-12&adults=2&children=0`, { waitUntil: "domcontentloaded" });
      const preferences = page.locator("[data-search-preferences]");
      assert.equal(await preferences.count(), 1, `${locale} availability search has optional preferences`);
      await preferences.locator("summary").click();
      assert.equal(await preferences.evaluate(node => node.open), true, `${locale} preference disclosure opens from its summary`);
      if (locale === "fa") {
        await preferences.locator("[data-max-nightly-rate]").fill("1,000,000");
        await page.locator(".booking-form .booking-submit[type=submit]").click();
        assert.match(await page.locator(".booking-message").innerText(), /عدد صحیح و معتبر/);
        assert.equal(searches.length, 0, "invalid budget is rejected before the availability API call");
      }
      await preferences.locator("[data-max-nightly-rate]").fill(locale === "fa" ? "۱۰۰۰۰۰۰" : locale === "ar" ? "١٠٠٠٠٠٠" : "1000000");
      await preferences.locator('[data-required-amenity][value="wifi"]').check();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${locale} mobile preference controls avoid horizontal overflow`);
      await Promise.all([
        page.waitForResponse(response => response.url().endsWith("/api/hotel/v1/availability/search") && response.status() === 200),
        page.locator(".booking-form .booking-submit[type=submit]").click(),
      ]);
      await page.waitForFunction(lang => {
        const message = document.querySelector(".booking-message")?.innerText || "";
        return lang === "fa" ? message.includes("گزینه‌ای با این ترجیحات") : lang === "ar" ? message.includes("لم يتم العثور على خيارات") : message.includes("No options matched");
      }, locale);
      assert.match(await page.locator(".booking-message").innerText(), locale === "fa" ? /گزینه‌ای با این ترجیحات/ : locale === "ar" ? /لم يتم العثور على خيارات/ : /No options matched/);
      const clearButton = page.locator("[data-clear-search-preferences]");
      assert.equal(await clearButton.count(), 1, `${locale} no-match state offers a clear-and-retry action`);
      await Promise.all([
        page.waitForResponse(response => response.url().endsWith("/api/hotel/v1/availability/search") && response.status() === 200),
        clearButton.click(),
      ]);
      assert.equal(await preferences.locator("[data-max-nightly-rate]").inputValue(), "", "retry clears the budget");
      assert.equal(await preferences.locator('[data-required-amenity][value="wifi"]').isChecked(), false, "retry clears required amenities");
      const card = page.locator(".booking-option").first();
      assert.equal(await page.locator(".booking-option").count(), 4, "one card per room type");
      await card.waitFor({ state: "visible" });
      const cardText = await card.innerText();
      for (const label of labels) assert.ok(cardText.includes(label), `${locale} comparison contains ${label}`);
      assert.match(cardText, /Published room/);
      assert.match(cardText, /2,400,000|۲٬۴۰۰٬۰۰۰|٢٬٤٠٠٬٠٠٠/);
      assert.match(cardText, /1,200,000|۱٬۲۰۰٬۰۰۰|١٬٢٠٠٬٠٠٠/);
      assert.ok(await card.locator(".booking-option__amenity-more").count(), "long amenity lists are bounded with a remainder count");
      assert.equal(await card.evaluate(node => node.classList.contains("booking-option--recommended")), true, "recommendation remains a card-level advisory class");
      assert.match(await card.locator(".booking-option__advisory").innerText(), locale === "fa" ? /تأیید موجودی یا رزرو نیست/ : locale === "ar" ? /لا يؤكد التوفر أو الحجز/ : /does not confirm availability or a reservation/);
      const rateControl = card.locator("[data-room-rate]");
      await rateControl.selectOption("1");
      assert.match(await card.innerText(), /Fixed rate/, "alternate rate remains selectable within the room card");
      assert.equal(await card.evaluate(node => node.classList.contains("booking-option--recommended")), true, "rank remains scoped to the room category");
      await rateControl.selectOption("0");
      const compareInputs = page.locator("[data-compare-option]");
      assert.equal(await compareInputs.count(), 4, `${locale} exposes comparison controls for room types`);
      await compareInputs.nth(0).focus();
      await page.keyboard.press("Space");
      assert.equal(await compareInputs.nth(0).isChecked(), true, `${locale} comparison checkbox works from the keyboard`);
      assert.equal(await page.locator(".booking-comparison__card").count(), 0, "one option never implies a comparison");
      assert.match(await page.locator(".booking-comparison__status").innerText(), locale === "fa" ? /یک گزینهٔ دیگر/ : locale === "ar" ? /خياراً آخر/ : /Choose one more/);
      await compareInputs.nth(1).check();
      assert.equal(await page.locator(".booking-comparison__card").count(), 2, "two chosen results appear side by side for comparison");
      const comparisonText = await page.locator(".booking-comparison").innerText();
      for (const comparisonLabel of locale === "fa" ? ["مبلغ کل", "شرایط لغو", "پیشنهاد برای گروه اقامتی", "ویژگی‌های درخواستی شما را دارد"] : locale === "ar" ? ["السعر الإجمالي", "شروط الإلغاء", "اقتراح فئة الإقامة", "يطابق الميزات المطلوبة"] : ["Total price", "Cancellation terms", "Room category suggestion", "Matches your requested features"]) {
        assert.ok(comparisonText.includes(comparisonLabel), `${locale} comparison includes ${comparisonLabel}`);
      }
      assert.match(comparisonText, /Within your budget|در محدودهٔ بودجهٔ شما|ضمن ميزانيتكم/, "comparison explains one of the returned reasons");
      assert.match(comparisonText, /does not confirm availability|تأیید موجودی یا رزرو نیست|لا يؤكد التوفر أو الحجز/, "comparison keeps the category rank advisory");
      assert.equal(comparisonText.includes("UNRECOGNIZED_REASON"), false, "unknown reason codes are never exposed to guests");
      await compareInputs.nth(2).check();
      assert.equal(await page.locator(".booking-comparison__card").count(), 3, "comparison supports at most three options");
      assert.equal(await compareInputs.nth(3).isDisabled(), true, "the comparison limit prevents selecting a fourth option");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, `${locale} mobile comparison avoids horizontal overflow`);
      await page.locator("[data-clear-comparison]").click();
      assert.equal(await page.locator(".booking-comparison").count(), 0, "clearing comparison preserves the availability options");
      assert.equal(await page.evaluate(() => document.activeElement?.matches("[data-compare-option='0']")), true, "keyboard focus returns to the first comparison control after clearing");
      await compareInputs.nth(0).check();
      await compareInputs.nth(1).check();
      const searchesBeforeCompareRefresh = searches.length;
      await Promise.all([
        page.waitForResponse(response => response.url().endsWith("/api/hotel/v1/availability/search") && response.status() === 200),
        page.locator(".booking-form .booking-submit[type=submit]").click(),
      ]);
      assert.equal(searches.length, searchesBeforeCompareRefresh + 1);
      assert.equal(await page.locator(".booking-comparison").count(), 0, "fresh availability results clear the old comparison shortlist");
      assert.equal(await page.locator("[data-compare-option]:checked").count(), 0, "fresh result cards start with no carried selections");
      assert.deepEqual(reservationCommands, [], "comparison controls do not quote, hold, or reserve");
      const detailsLink = card.locator(".booking-option__details");
      assert.equal(await detailsLink.count(), 1, `${locale} known option links to its existing room details`);
      assert.equal(await detailsLink.innerText(), locale === "fa" ? "جزئیات این گروه اقامتی" : locale === "ar" ? "تفاصيل هذه الفئة" : "Room details");
      const detailsUrl = new URL(await detailsLink.getAttribute("href"), base);
      assert.equal(detailsUrl.pathname, `/${locale}/rooms/suite-3-person`);
      assert.equal(detailsUrl.search, "", "room detail links carry no guest or stay data in the URL");
      assert.equal(await page.locator(".booking-option").nth(1).locator(".booking-option__details").count(), 0, `${locale} unknown room slug stays unlinked`);

      await preferences.locator("[data-max-nightly-rate]").fill("2000000");
      await preferences.locator('[data-required-amenity][value="wifi"]').check();
      await Promise.all([
        page.waitForResponse(response => response.url().endsWith("/api/hotel/v1/availability/search") && response.status() === 200),
        page.locator(".booking-form .booking-submit[type=submit]").click(),
      ]);
      await page.locator("[data-select-option='0']").click();
      assert.equal(await preferences.locator("[data-max-nightly-rate]").inputValue(), "2000000", "budget remains selected through room details");
      assert.equal(await preferences.locator('[data-required-amenity][value="wifi"]').isChecked(), true, "amenities remain selected through room details");
      await page.locator("[data-flow-back]").click();
      assert.equal(await preferences.locator("[data-max-nightly-rate]").inputValue(), "2000000", "budget remains selected when returning to the options");
      await page.locator("[data-compare-option='0']").check();
      await page.locator("[data-compare-option='1']").check();
      const chooseComparedOption = page.locator(".booking-comparison__card").first().locator("[data-select-option]");
      assert.equal(await chooseComparedOption.innerText(), locale === "fa" ? "انتخاب این گزینه" : locale === "ar" ? "اختيار هذا الخيار" : "Choose this option", `${locale} comparison offers a localized direct selection action`);
      await chooseComparedOption.click();
      const selectedHeading = page.locator("[data-selected-option-heading]");
      await selectedHeading.waitFor({ state: "visible" });
      assert.match(await selectedHeading.innerText(), /Published room · Flexible rate/, `${locale} selection enters the existing option details flow`);
      assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute("data-selected-option-heading")), true, "selection moves keyboard focus to the selected option details");
      assert.deepEqual(reservationCommands, [], "comparison selection does not quote, hold, or reserve");
      assert.equal(accountCalls.filter(call => call.method === "POST").length, 0, "comparison selection does not call account reservation commands");
      await page.locator("[data-flow-back]").click();
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    const desktopCard = page.locator(".booking-option").first();
    await desktopCard.waitFor({ state: "visible" });
    const desktopLayout = await page.evaluate(() => ({ viewport: window.innerWidth, document: document.documentElement.scrollWidth }));
    assert.ok(desktopLayout.document <= desktopLayout.viewport, "desktop comparison cards do not create horizontal overflow");
    assert.ok((await desktopCard.boundingBox())?.width > 0, "desktop comparison card stays visible");
    await page.locator("[data-compare-option='0']").check();
    await page.locator("[data-compare-option='1']").check();
    await page.locator("[data-compare-option='2']").check();
    assert.equal(await page.locator(".booking-comparison__card").count(), 3, "desktop comparison shows three selected options");
    const comparisonColumns = await page.locator(".booking-comparison__cards").evaluate(node => getComputedStyle(node).gridTemplateColumns.split(" ").length);
    assert.ok(comparisonColumns >= 2, "desktop comparison lays out options side by side");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, "desktop comparison remains within the viewport");
    const comparisonSurface = await page.locator(".booking-comparison__card").first().evaluate(node => getComputedStyle(node).backgroundColor);
    await page.locator("[data-theme-toggle]").click();
    assert.notEqual(await page.locator(".booking-comparison__card").first().evaluate(node => getComputedStyle(node).backgroundColor), comparisonSurface, "comparison cards adapt to the dark theme");
    await page.locator("[data-theme-toggle]").click();
    await page.locator("[data-clear-comparison]").click();
    const detailSurface = await page.locator(".booking-option__details").first().evaluate(node => getComputedStyle(node).backgroundColor);
    await page.locator("[data-theme-toggle]").click();
    assert.notEqual(await page.locator(".booking-option__details").first().evaluate(node => getComputedStyle(node).backgroundColor), detailSurface, "detail link adapts to dark theme");
    await page.locator("[data-theme-toggle]").click();
    await page.locator(".booking-option__details").first().click();
    await page.locator(".accommodation-detail").waitFor({ state: "visible" });
    assert.equal(await page.locator(".accommodation-detail").getAttribute("lang"), "ar", "details link opens the existing Arabic room detail page");
    assert.deepEqual(new URL(page.url()).search, "", "room detail navigation keeps stay selection out of the URL");
    const sameSessionSelection = JSON.parse(await page.evaluate(() => sessionStorage.getItem("damoon-stay-selection-v2")));
    assert.equal(sameSessionSelection.checkIn, "2027-01-10", "existing same-session selection retains check-in");
    assert.equal(sameSessionSelection.adults, 2, "existing same-session selection retains adult count");
    assert.equal(sameSessionSelection.fullName, undefined, "stay navigation stores no guest name");
    assert.equal(sameSessionSelection.phone, undefined, "stay navigation stores no phone number");
    const returnMarker = JSON.parse(await page.evaluate(() => sessionStorage.getItem("__testAvailabilityReturnState")));
    assert.deepEqual(Object.keys(returnMarker).sort(), ["createdAt", "detailPath", "preferences", "property", "returnPath"], "return state contains only scoped navigation metadata and search preferences");
    assert.deepEqual(returnMarker.preferences, { maxNightlyRate: 2000000, amenities: ["wifi"] });
    assert.equal(returnMarker.returnPath, "/ar/hotel-reservations/start");
    assert.equal(returnMarker.detailPath, "/ar/rooms/suite-3-person");
    const returnButton = page.locator("[data-return-availability]");
    assert.equal(await returnButton.isVisible(), true, "same-origin availability referrer exposes the return action");
    assert.equal(await returnButton.innerText(), "العودة إلى خيارات الإقامة");
    const searchesBeforeReturn = searches.length;
    await page.evaluate(marker => sessionStorage.setItem("__testAvailabilityReturnNow", String(marker.createdAt + 5 * 60 * 1000 + 1)), returnMarker);
    const refreshedAvailability = page.waitForResponse(response => response.url().endsWith("/api/hotel/v1/availability/search") && response.status() === 200);
    await returnButton.click();
    await page.waitForURL(url => url.pathname.endsWith("/ar/hotel-reservations/start"));
    await refreshedAvailability;
    await page.locator(".booking-option").first().waitFor({ state: "visible", timeout: 1000 });
    await page.evaluate(() => sessionStorage.removeItem("__testAvailabilityReturnNow"));
    assert.equal(await page.locator("[data-max-nightly-rate]").inputValue(), "2000000", "back navigation restores the selected budget");
    assert.equal(await page.locator('[data-required-amenity][value="wifi"]').isChecked(), true, "back navigation restores the selected amenity");
    assert.equal(searches.length, searchesBeforeReturn + 1, "return performs one fresh availability search");
    assert.deepEqual(searches.at(-1), { property: "damoon-demo", checkIn: "2027-01-10", checkOut: "2027-01-12", occupancy: { adults: 2, children: 0, childAges: [] }, maxNightlyRate: 2000000, amenities: ["wifi"] }, "return reuses the saved preferences with current same-session stay selection");
    assert.equal(await page.evaluate(() => history.state?.damoonAvailabilityReturnV1), undefined, "return marker is consumed before searching again");
    assert.ok(searches.every(search => search.property === "damoon-demo"));
    const observedBudgetSearches = searches.filter(search => search.maxNightlyRate).map(search => search.maxNightlyRate);
    const expectedBudgetSearches = [1000000, 2000000, 1000000, 2000000, 1000000, 2000000, 2000000];
    let expectedBudgetIndex = 0;
    for (const budget of observedBudgetSearches) if (budget === expectedBudgetSearches[expectedBudgetIndex]) expectedBudgetIndex++;
    assert.equal(expectedBudgetIndex, expectedBudgetSearches.length, "all original budget searches remain ordered even with the added selected-option freshness reads");
    assert.ok(searches.filter(search => search.maxNightlyRate).every(search => search.amenities.length === 1 && search.amenities[0] === "wifi"));
    assert.ok(searches.filter(search => !search.maxNightlyRate).every(search => !search.amenities));

    accountCalls.length = 0;
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${base}/en/hotel-reservations/start?checkIn=2027-01-10&checkOut=2027-01-12&adults=2&children=1&childAges=7`, { waitUntil: "domcontentloaded" });
    assert.equal(accountCalls.length, 0, "private account access is not probed on page load");
    await Promise.all([
      page.waitForResponse(response => response.url().endsWith("/api/hotel/v1/availability/search") && response.status() === 200),
      page.locator(".booking-form .booking-submit[type=submit]").click(),
    ]);
    await Promise.all([
      page.waitForResponse(response => response.url().endsWith("/api/hotel/v1/availability/search") && response.request().method() === "POST" && response.status() === 200),
      page.locator("[data-select-option='0']").click(),
    ]);
    await page.locator("[data-account-start]").waitFor({ state: "visible" });
    assert.equal(await page.locator("[data-account-start]").count(), 1, "eligible public reservation entry offers an explicit account choice");
    assert.equal(accountCalls.length, 0, "selecting a room does not probe private account access");
    await Promise.all([
      page.waitForResponse(response => response.url().includes("/api/hotel/v1/guest-reservations?property=") && response.status() === 401),
      page.locator("[data-account-start]").click(),
    ]);
    await page.locator("[data-account-signin]").waitFor({ state: "visible" });
    assert.equal(accountCalls.filter(call => call.method === "GET").length, 1, "private access is checked only after explicit account selection");
    assert.equal(accountCalls.filter(call => call.method === "POST").length, 0, "unauthorized access does not submit a reservation command");
    const accountSignIn = page.locator("[data-account-signin]");
    assert.equal(await accountSignIn.count(), 1, "401 offers a direct customer sign-in handoff");
    const accountSignInUrl = new URL(await accountSignIn.getAttribute("href"), base);
    assert.equal(accountSignInUrl.pathname, "/en/login");
    const accountResumeUrl = new URL(accountSignInUrl.searchParams.get("callbackUrl"), base);
    assert.equal(accountResumeUrl.pathname, "/en/hotel-reservations/start", "sign-in callback returns to the current tenant's public booking entry");
    assert.deepEqual(Object.fromEntries(accountResumeUrl.searchParams), {
      property: "damoon-hotel", checkIn: "2027-01-10", checkOut: "2027-01-12", adults: "2", guests: "2", children: "1", childAges: "7",
    }, "callback carries only the current property and non-identity stay inputs");
    assert.deepEqual([...accountSignInUrl.searchParams.keys()], ["callbackUrl"], "callback contains no guest identity, quote, hold, reservation or payment fields");
    assert.equal(await page.locator("[data-create-hold]").innerText(), "Continue as a guest", "the guest path stays explicitly separate after account access fails");
    accountAccessStatus = 200;
    await page.locator("[data-account-start]").click();
    await page.locator("[data-account-quote]").waitFor({ state: "visible" });
    await page.locator("[data-guest-name]").fill("Primary Guest");
    await page.locator("[data-account-adult-name='0']").fill("Adult Guest");
    await page.locator("[data-account-child-name='0']").fill("Child Guest");
    assert.equal(await page.locator(".booking-step [data-child-age]").inputValue(), "7", "account quote uses the selected child age");
    await page.locator("[data-account-quote]").click();
    await page.locator("[data-account-reserve]").waitFor({ state: "visible" });
    const quoteCall = accountCalls.find(call => call.method === "POST" && call.command.action === "quote");
    assert.ok(quoteCall, "account flow obtains a fresh server quote");
    assert.equal(quoteCall.property, "damoon-hotel", "account commands use the selected tenant property slug");
    assert.deepEqual(quoteCall.command, { action: "quote", roomTypeId: "published-room", ratePlanId: "published-rate", checkIn: "2027-01-10", checkOut: "2027-01-12", adults: 2, childAges: [7] });
    await page.setViewportSize({ width: 1280, height: 900 });
    const englishReview = page.locator(".booking-step--account-review");
    const englishReviewText = await englishReview.innerText();
    for (const label of ["Stay dates", "2 nights", "2 adults", "1 child", "Children's ages", "7", "Room category", "Published room", "Rate plan", "Flexible rate", "Total", "2,400,000 Toman", "Average per night based on final quote", "1,200,000 Toman", "Cancellation terms", "Flexible"]) {
      assert.ok(englishReviewText.includes(label), `English quote review includes ${label}`);
    }
    assert.equal(await page.locator("[data-account-reserve]").isDisabled(), true, "account reservation remains disabled until explicit policy consent");
    assert.deepEqual(accountCalls.filter(call => call.method === "POST").map(call => call.command.action), ["quote"], "quote review does not create a hold or reservation before consent");
    assert.doesNotMatch(englishReviewText, /payment pending|pending payment/i, "a quote is not described as an already-created pending reservation");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, "desktop quote review fits its viewport");
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, "mobile quote review avoids horizontal overflow");
    await page.locator("[data-account-policy-accept]").check();
    await page.locator("[data-account-reserve]").click();
    await page.locator(".booking-step--confirmed").waitFor({ state: "visible" });
    const accountPosts = accountCalls.filter(call => call.method === "POST");
    assert.deepEqual(accountPosts.map(call => call.command.action), ["quote", "hold", "reserve"], "account reservation uses the existing quote, hold, reserve sequence");
    assert.deepEqual(accountPosts[2].command.guests, [
      { fullName: "Primary Guest", isPrimary: true, isChild: false },
      { fullName: "Adult Guest", isPrimary: false, isChild: false },
      { fullName: "Child Guest", isPrimary: false, isChild: true, age: 7 },
    ], "reserve command includes explicit names, one primary, and quoted child age");
    assert.equal(new Set(accountPosts.map(call => call.idempotencyKey)).size, 3, "quote, hold and reserve each use a distinct idempotency key");
    assert.ok(accountPosts.every(call => typeof call.idempotencyKey === "string" && call.idempotencyKey.length >= 8), "each command has a valid idempotency key");
    assert.match(await page.locator(".booking-step--confirmed").innerText(), /PENDING_PAYMENT|payment pending/);
    assert.match(await page.locator(".booking-step--confirmed").innerText(), /not been recorded/);
    assert.equal(await page.locator('[data-demo-payment], [data-payment-method], [data-confirm-reservation]').count(), 0, "account pending payment state exposes no payment or confirmation action");

    for (const localized of [
      { locale: "fa", labels: ["بازبینی قیمت نهایی", "تاریخ اقامت", "ترکیب مهمانان", "بزرگسال", "کودک", "سن کودکان", "گروه اقامتی", "طرح قیمت", "میانگین هر شب بر پایهٔ قیمت نهایی", "شرایط لغو"], viewport: { width: 390, height: 844 } },
      { locale: "ar", labels: ["مراجعة السعر النهائي", "تواريخ الإقامة", "النزلاء", "بالغان", "طفل", "أعمار الأطفال", "فئة الإقامة", "خطة السعر", "متوسط الليلة استناداً إلى السعر النهائي", "شروط الإلغاء"], viewport: { width: 1280, height: 900 } },
    ]) {
      accountCalls.length = 0;
      await page.setViewportSize(localized.viewport);
      await page.goto(`${base}/${localized.locale}/hotel-reservations/start?checkIn=2027-01-10&checkOut=2027-01-12&adults=2&children=1&childAges=7`, { waitUntil: "domcontentloaded" });
      await Promise.all([
        page.waitForResponse(response => response.url().endsWith("/api/hotel/v1/availability/search") && response.status() === 200),
        page.locator(".booking-form .booking-submit[type=submit]").click(),
      ]);
      await page.locator("[data-select-option='0']").click();
      await page.locator("[data-account-start]").click();
      await page.locator("[data-account-quote]").waitFor({ state: "visible" });
      await page.locator("[data-guest-name]").fill("Primary Guest");
      await page.locator("[data-account-adult-name='0']").fill("Adult Guest");
      await page.locator("[data-account-child-name='0']").fill("Child Guest");
      await page.locator("[data-account-quote]").click();
      const localizedReview = page.locator(".booking-step--account-review");
      const localizedText = await localizedReview.innerText();
      for (const label of localized.labels) assert.ok(localizedText.includes(label), `${localized.locale} quote review includes ${label}; review=${localizedText}`);
      assert.ok(localizedText.includes("Published room") && localizedText.includes("Flexible rate"), `${localized.locale} review identifies the quote-matched room category and rate plan`);
      assert.equal(await page.locator("[data-account-reserve]").isDisabled(), true, `${localized.locale} reserve stays disabled before policy consent`);
      assert.deepEqual(accountCalls.filter(call => call.method === "POST").map(call => call.command.action), ["quote"], `${localized.locale} quote review performs no hold or reserve`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, `${localized.locale} quote review fits its viewport`);
      assert.equal(await page.locator("html").getAttribute("dir"), localized.locale === "fa" || localized.locale === "ar" ? "rtl" : "ltr");
    }

    guestHoldAcceptance = true;
    guestRefreshMode = "price-change-twice";
    guestTermsUpdated = false;
    guestRefreshEnabled = false;
    guestRefreshSearches.length = 0;
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${base}/en/hotel-reservations/start?checkIn=2027-01-10&checkOut=2027-01-12&adults=2&children=0`, { waitUntil: "domcontentloaded" });
    await Promise.all([
      page.waitForResponse(response => response.url().endsWith("/api/hotel/v1/availability/search") && response.status() === 200),
      page.locator(".booking-form .booking-submit[type=submit]").click(),
    ]);
    const guestOriginalAvailabilityQuery = searches.at(-1);
    guestRefreshEnabled = true;
    const changedQuoteResponse = page.waitForResponse(response => response.url().endsWith("/api/hotel/v1/availability/search") && response.request().postDataJSON()?.property === "damoon-hotel");
    await page.locator("[data-select-option='0']").click();
    await changedQuoteResponse;
    await page.locator("[data-guest-name]").waitFor({ state: "visible" });
    assert.deepEqual(guestRefreshSearches[0], guestOriginalAvailabilityQuery, "guest details are shown only after refreshing the exact original availability query");
    assert.equal(JSON.stringify(guestRefreshSearches[0]).includes("Synthetic Guest"), false, "availability refresh contains no guest identity or contact data");
    assert.match(await page.locator(".booking-step__price").innerText(), /2,500,000 Toman/);
    assert.match(await page.locator(".booking-policy__text").innerText(), /Updated flexible terms/);
    assert.match(await page.locator(".booking-message").innerText(), /Current price and cancellation terms are refreshed/);
    assert.equal(await page.locator("[data-policy-accept]").isChecked(), false, "updated terms require explicit consent after the fresh availability check");
    assert.equal(await page.locator("html").getAttribute("data-mode"), "light", "fresh terms start in the tenant's light appearance");
    const lightTermsSurface = await page.locator(".booking-step").evaluate(node => getComputedStyle(node).backgroundColor);
    await page.locator("[data-theme-toggle]").click();
    assert.equal(await page.locator("html").getAttribute("data-mode"), "dark");
    assert.notEqual(await page.locator(".booking-step").evaluate(node => getComputedStyle(node).backgroundColor), lightTermsSurface, "refreshed terms adapt to the dark theme");
    await page.setViewportSize({ width: 1280, height: 900 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, "refreshed desktop terms avoid horizontal overflow");
    await page.locator("[data-theme-toggle]").click();
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, "updated terms fit the mobile view");
    await page.locator("[data-guest-name]").fill("Synthetic Guest");
    await page.locator("[data-guest-phone]").fill("09120000000");
    const holdCountBeforeRefresh = guestHoldRequests.length;
    await page.locator("[data-create-hold]").click();
    assert.equal(guestHoldRequests.length, holdCountBeforeRefresh, "no hold can be created before explicit policy consent");
    await page.locator("[data-policy-accept]").check();
    const changedAfterConsentResponse = page.waitForResponse(response => response.url().endsWith("/api/hotel/v1/availability/search") && response.request().postDataJSON()?.property === "damoon-hotel");
    await page.locator("[data-create-hold]").click();
    await changedAfterConsentResponse;
    assert.equal(guestHoldRequests.length, holdCountBeforeRefresh, "a post-consent terms change still prevents hold creation");
    assert.equal(guestReservationRequests.length, 0, "a post-consent terms change submits no reservation");
    assert.equal(await page.locator("[data-policy-accept]").isChecked(), false, "post-consent terms changes clear the earlier acceptance");
    assert.match(await page.locator(".booking-step__price").innerText(), /2,600,000 Toman/);
    assert.match(await page.locator(".booking-policy__text").innerText(), /Final updated flexible terms/);
    assert.match(await page.locator(".booking-message").innerText(), /Availability, price or terms changed/);
    await page.locator("[data-policy-accept]").check();
    const unchangedQuoteResponse = page.waitForResponse(response => response.url().endsWith("/api/hotel/v1/availability/search") && response.request().postDataJSON()?.property === "damoon-hotel");
    const reservationResponse = page.waitForResponse(response => response.url().endsWith("/api/hotel/v1/reservations") && response.status() === 201);
    await page.locator("[data-create-hold]").click();
    await Promise.all([unchangedQuoteResponse, reservationResponse]);
    assert.equal(guestRefreshSearches.length, 3, "fresh terms are checked before details, before the original consented hold and again after reconsent");
    assert.equal(guestHoldRequests.length, holdCountBeforeRefresh + 1, "the hold starts only after the guest accepts the refreshed terms");
    assert.equal(guestHoldRequests.at(-1).acceptedTotalRate, "2600000");
    assert.equal(guestHoldRequests.at(-1).acceptedCancellationPolicyVersion, 3);
    assert.equal(guestReservationRequests.length, 1);
    assert.equal(guestReservationRequests[0].acceptedTotalRate, "2600000");
    assert.equal(guestReservationRequests[0].acceptedCancellationPolicyVersion, 3);
    assert.match(await page.locator(".booking-step--confirmed").innerText(), /H-PUBLIC-TEST/);

    guestRefreshMode = "unavailable";
    guestRefreshSearches.length = 0;
    guestRefreshEnabled = false;
    const holdsBeforeUnavailable = guestHoldRequests.length;
    await page.goto(`${base}/en/hotel-reservations/start?checkIn=2027-01-10&checkOut=2027-01-12&adults=2&children=0`, { waitUntil: "domcontentloaded" });
    await Promise.all([
      page.waitForResponse(response => response.url().endsWith("/api/hotel/v1/availability/search") && response.status() === 200),
      page.locator(".booking-form .booking-submit[type=submit]").click(),
    ]);
    guestRefreshEnabled = true;
    const unavailableResponse = page.waitForResponse(response => response.url().endsWith("/api/hotel/v1/availability/search") && response.request().postDataJSON()?.property === "damoon-hotel");
    await page.locator("[data-select-option='0']").click();
    await unavailableResponse;
    await page.locator(".booking-message").getByText(/no longer available/).waitFor();
    assert.equal(guestHoldRequests.length, holdsBeforeUnavailable, "a missing fresh option never creates a hold");
    assert.match(await page.locator(".booking-message").innerText(), /no longer available/);

    guestRefreshMode = "unchanged";
    guestRefreshEnabled = false;
    guestRefreshSearches.length = 0;
    const holdsBeforeChangedAge = guestHoldRequests.length;
    await page.goto(`${base}/en/hotel-reservations/start?checkIn=2027-01-10&checkOut=2027-01-12&adults=2&children=1&childAges=7`, { waitUntil: "domcontentloaded" });
    await Promise.all([
      page.waitForResponse(response => response.url().endsWith("/api/hotel/v1/availability/search") && response.status() === 200),
      page.locator(".booking-form .booking-submit[type=submit]").click(),
    ]);
    guestRefreshEnabled = true;
    await page.locator("[data-select-option='0']").click();
    await page.locator("[data-guest-name]").waitFor({ state: "visible" });
    await page.locator("[data-guest-name]").fill("Synthetic Guest");
    await page.locator("[data-guest-phone]").fill("09120000000");
    await page.locator("[data-policy-accept]").check();
    guestRefreshEnabled = true;
    guestRefreshDelayMs = 120;
    const changedStayRefresh = page.waitForRequest(request => request.url().endsWith("/api/hotel/v1/availability/search"));
    await page.locator("[data-create-hold]").click();
    await changedStayRefresh;
    await page.locator(".booking-step [data-child-age]").fill("10");
    guestRefreshDelayMs = 0;
    await page.locator(".booking-message").getByText(/guest ages changed after search/).waitFor();
    assert.equal(guestRefreshSearches.length, 2, "selection and hold each refresh once; the delayed hold refresh is discarded after the age changes");
    assert.equal(guestHoldRequests.length, holdsBeforeChangedAge, "changed child age cannot create a hold from stale search results");

    guestRefreshMode = "unchanged";
    guestRefreshEnabled = false;
    guestRefreshSearches.length = 0;
    await page.goto(`${base}/en/hotel-reservations/start?checkIn=2027-01-10&checkOut=2027-01-12&adults=2&children=0`, { waitUntil: "domcontentloaded" });
    await Promise.all([
      page.waitForResponse(response => response.url().endsWith("/api/hotel/v1/availability/search") && response.status() === 200),
      page.locator(".booking-form .booking-submit[type=submit]").click(),
    ]);
    guestRefreshEnabled = true;
    await page.locator("[data-select-option='0']").click();
    await page.locator("[data-guest-name]").waitFor({ state: "visible" });
    await page.locator("[data-guest-name]").fill("Synthetic Guest");
    await page.locator("[data-guest-phone]").fill("09120000000");
    await page.locator("[data-policy-accept]").check();
    loseNextGuestHoldResponse = true;
    const holdsBeforeAmbiguous = guestHoldRequests.length;
    const ambiguousQuoteResponse = page.waitForResponse(response => response.url().endsWith("/api/hotel/v1/availability/search") && response.request().postDataJSON()?.property === "damoon-hotel");
    const lostHoldRequest = page.waitForRequest(request => request.url().endsWith("/api/hotel/v1/holds"));
    await page.locator("[data-create-hold]").click();
    await ambiguousQuoteResponse;
    await lostHoldRequest;
    await page.waitForFunction(() => document.querySelector(".booking-message")?.innerText.includes("Outcome is ambiguous"), null, { timeout: 5000 });
    assert.ok(guestHoldRequests.length >= holdsBeforeAmbiguous + 1, `the ambiguous request reached the fixture before returning an uncertain outcome; before=${holdsBeforeAmbiguous}, after=${guestHoldRequests.length}`);
    const ambiguousAttemptKeys = guestHoldIdempotencyKeys.slice(holdsBeforeAmbiguous);
    const ambiguousAttemptPayloads = guestHoldRequests.slice(holdsBeforeAmbiguous);
    assert.ok(ambiguousAttemptKeys.every(key => key === ambiguousAttemptKeys[0]), "transport-level replay preserves the same idempotency key");
    assert.ok(ambiguousAttemptPayloads.every(payload => JSON.stringify(payload) === JSON.stringify(ambiguousAttemptPayloads[0])), "transport-level replay preserves the exact request body");
    assert.equal(guestReservationRequests.length, 1, "lost hold response has not yet submitted a reservation");
    const refreshCountBeforeRetry = guestRefreshSearches.length;
    const firstHoldKey = ambiguousAttemptKeys[0];
    const firstHoldPayload = ambiguousAttemptPayloads[0];
    lostHoldResponseAt = 0;
    const retryHoldResponse = page.waitForResponse(response => response.url().endsWith("/api/hotel/v1/holds") && response.status() === 201);
    const retryReservationResponse = page.waitForResponse(response => response.url().endsWith("/api/hotel/v1/reservations") && response.status() === 201);
    await page.locator("[data-create-hold]").click();
    await Promise.all([retryHoldResponse, retryReservationResponse]);
    assert.equal(guestRefreshSearches.length, refreshCountBeforeRetry, "an ambiguous hold retry skips freshness search so the original idempotency replay can complete");
    assert.equal(guestHoldIdempotencyKeys.at(-1), firstHoldKey, "same-fingerprint retry reuses the original hold idempotency key");
    assert.deepEqual(guestHoldRequests.at(-1), firstHoldPayload, "same-fingerprint retry resubmits the exact original hold payload");

    guestRefreshMode = "unchanged";
    guestRefreshEnabled = false;
    guestRefreshSearches.length = 0;
    await page.goto(`${base}/en/hotel-reservations/start?mode=DEMO_BOOKING&checkIn=2027-01-10&checkOut=2027-01-12&adults=2&children=0`, { waitUntil: "domcontentloaded" });
    await Promise.all([
      page.waitForResponse(response => response.url().endsWith("/api/hotel/v1/availability/search") && response.status() === 200),
      page.locator(".booking-form .booking-submit[type=submit]").click(),
    ]);
    guestRefreshEnabled = true;
    await page.locator("[data-select-option='0']").click();
    await page.locator("[data-policy-accept]").waitFor({ state: "visible" });
    await page.locator("[data-policy-accept]").check();
    const demoQuoteResponse = page.waitForResponse(response => response.url().endsWith("/api/hotel/v1/availability/search") && response.request().postDataJSON()?.property === "damoon-demo");
    const demoReservationResponse = page.waitForResponse(response => response.url().endsWith("/api/hotel/v1/reservations") && response.status() === 201);
    await page.locator("[data-create-hold]").click();
    await Promise.all([demoQuoteResponse, demoReservationResponse]);
    assert.equal(guestRefreshSearches.at(-1).property, "damoon-demo", "Demo recheck stays on the existing synthetic availability branch");
    assert.equal(guestHoldRequests.at(-1).property, "damoon-demo", "Demo hold remains scoped to its synthetic property");
    assert.ok(await page.locator('[data-demo-payment="SUCCESS"]').isVisible(), "Demo still presents its existing simulated-payment action");
  } finally {
    await browser?.close();
    await new Promise(resolveClose => server.close(resolveClose));
  }
});

test("approved public entry plans two rooms without dispatching a hold or reservation", { timeout: 30000 }, async () => {
  const root = resolve("public/damoon-front");
  const mime = { ".css": "text/css", ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".webp": "image/webp", ".ttf": "font/ttf" };
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, "http://localhost").pathname;
    const relative = path.startsWith("/damoon-front/") ? path.slice("/damoon-front/".length) : "index.html";
    const file = resolve(root, relative);
    if (!file.startsWith(root + sep)) { res.writeHead(404).end(); return; }
    try { const bytes = await readFile(file); res.writeHead(200, { "content-type": mime[extname(file)] || "application/octet-stream" }); res.end(bytes); }
    catch { res.writeHead(404).end(); }
  });
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    const posts = [];
    const option = { isAvailable: true, availableRoomCount: 3, roomType: { id: "room", slug: "suite-3-person", name: "Suite", capacity: { maxAdults: 2, maxChildren: 0, maxOccupancy: 2 }, beds: [{ kind: "queen", count: 1 }] }, ratePlan: { id: "rate", code: "flex", name: "Flexible", currency: "TOMAN" }, nights: ["2027-01-15", "2027-01-16"], totalRate: "200", averageNightlyRate: "100" };
    await page.route("**/api/hotel/v1/**", async route => {
      const req = route.request(), path = new URL(req.url()).pathname;
      if (req.method() === "POST") posts.push({ path, action: req.postDataJSON()?.action, amenities: req.postDataJSON()?.amenities });
      if (path.endsWith("/properties/damoon-hotel/room-types")) return route.fulfill({ json: { source: "PUBLISHED", locale: "en", property: { slug: "damoon-hotel" }, roomCategories: [{ slug: "suite-3-person", name: "Suite", maxAdults: 2, maxOccupancy: 2 }], amenities: [{ key: "western_toilet", label: "Western toilet" }, { key: "window", label: "Window" }] } });
      if (path.endsWith("/availability/search")) return route.fulfill({ json: { options: [option], multiRoomRequestsEnabled: true, inventoryReserved: false } });
      if (path.endsWith("/room-type-media")) return route.fulfill({ json: { roomGalleries: [] } });
      if (path.endsWith("/requests/multi") && req.postDataJSON()?.action === "quote") return route.fulfill({ json: { token: "synthetic", totals: ["200", "200"], currency: "TOMAN", policies: [] } });
      return route.fulfill({ status: 503, json: { error: "UNEXPECTED" } });
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/en/hotel-reservations/start?property=damoon-hotel&checkIn=2027-01-15&checkOut=2027-01-17&adults=2&children=0`);
    await page.locator("[data-search-preferences]").waitFor();
    assert.deepEqual(await page.locator("[data-required-amenity]").evaluateAll(items => items.map(item => item.value)), ["western_toilet", "window"], "only catalog amenities are offered");
    await page.locator("[data-search-preferences] summary").click();
    await page.locator('[data-required-amenity][value="western_toilet"]').check();
    await page.locator(".booking-form .booking-submit[type=submit]").click();
    await page.locator("[data-room-row]").first().click();
    const media = page.locator("dialog[open]:has([data-dialog-quantity])");
    await media.waitFor();
    assert.deepEqual(await media.locator("[data-dialog-quantity] option").allTextContents(), ["1", "2", "3"], "quantity is bounded by the available physical units");
    await media.locator("[data-dialog-quantity]").selectOption("2");
    await media.locator("[data-room-select]").click();
    await page.locator("[data-review-request]").waitFor();
    assert.equal(await page.locator("[data-review-request]").isEnabled(), true);
    await page.locator("[data-review-request]").click();
    await page.locator("[data-multi-request]").waitFor();
    assert.deepEqual(posts.map(p => p.path), ["/api/hotel/v1/availability/search", "/api/hotel/v1/requests/multi"]);
    assert.deepEqual(posts[0].amenities, ["western_toilet"], "only the selected published amenity is searched");
    assert.equal(posts.at(-1).action, "quote", "no hold, reservation, payment or submit is dispatched");
    const pendingPage = await browser.newPage();
    let releaseCatalog, catalogStarted, catalogRequests = 0;
    const release = new Promise(resolve => { releaseCatalog = resolve; });
    const started = new Promise(resolve => { catalogStarted = resolve; });
    await pendingPage.route("**/properties/damoon-hotel/room-types?*", async route => {
      catalogRequests++; catalogStarted(); await release;
      await route.fulfill({ json: { source: "PUBLISHED", locale: "en", property: { slug: "damoon-hotel" }, roomCategories: [{ slug: "suite-3-person", name: "Suite", maxAdults: 2, maxOccupancy: 2 }] } });
    });
    await pendingPage.goto(`http://127.0.0.1:${server.address().port}/en/hotel-reservations/start`, { waitUntil: "domcontentloaded" });
    await started;
    await pendingPage.locator("[data-adult-count]").selectOption("3");
    const received = pendingPage.waitForResponse(response => response.url().includes("/room-types?"));
    releaseCatalog(); await received;
    await pendingPage.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await pendingPage.locator("[data-adult-count]").inputValue(), "3", "a pending catalog must not replace an interacted form");
    assert.equal(await pendingPage.locator("[data-search-preferences]").count(), 0, "a late catalog preserves the existing form without duplicating controls");
    assert.equal(catalogRequests, 1, "one catalog probe per entry");
    await pendingPage.close();
  } finally { await browser?.close(); await new Promise(done => server.close(done)); }
});
