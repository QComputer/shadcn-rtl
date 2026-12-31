import { createHash, randomUUID } from "node:crypto";
import { test, expect } from "playwright/test";

const failClosed = () => {
  const env = process.env;
  if (env.NODE_ENV !== "test") throw new Error("NODE_ENV must be 'test'");
  if (env.DAMOON_E2E_ENABLED !== "1") throw new Error("DAMOON_E2E_ENABLED must be '1'");
  const dbUrl = new URL(env.DATABASE_URL || "");
  const localOptIn = env.DAMOON_LOCAL_E2E === "1";
  const expectedPort = localOptIn ? env.LOCAL_PRISMA_EXPECTED_PORT : "5432";
  const databaseName = decodeURIComponent(dbUrl.pathname.slice(1));
  if (env.DATABASE_URL !== env.DIRECT_URL) {
    throw new Error("DATABASE_URL must equal DIRECT_URL");
  }
  if (dbUrl.protocol !== "postgresql:" || !/^damoon_[a-f0-9]{16}$/i.test(databaseName) || !["127.0.0.1", "::1", "localhost"].includes(dbUrl.hostname) || !/^\d{2,5}$/.test(expectedPort || "") || dbUrl.port !== expectedPort || dbUrl.searchParams.size !== 1 || dbUrl.searchParams.get("schema") !== "public" || (localOptIn && (dbUrl.hostname !== "127.0.0.1" || dbUrl.username !== `damoon_test_${databaseName.slice(7)}` || dbUrl.password === "postgres" || env.DAMOON_CI_DATABASE_NAME !== databaseName))) {
    throw new Error("Test DB must have damoon_ prefix and loopback host");
  }
  const required = [
    "DAMOON_APP_URL",
    "DAMOON_STANDALONE_URL",
    "DAMOON_PUBLIC_HOST",
    "DAMOON_ORGANIZATION_ID",
    "DAMOON_PROPERTY_ID",
    "DAMOON_PROPERTY_SLUG",
    "DAMOON_MANAGER_USERNAME",
    "DAMOON_MANAGER_PASSWORD",
    "DAMOON_ROOM_TYPE_SLUG",
    "DAMOON_RATE_PLAN_CODE",
    "DAMOON_FOREIGN_ORGANIZATION_ID",
    "DAMOON_FOREIGN_PROPERTY_ID",
    "DAMOON_FOREIGN_HOST",
  ];
  for (const name of required) {
    if (!env[name]?.trim()) throw new Error(`${name} is required`);
  }
};

const env = process.env;
const appUrl = new URL(env.DAMOON_APP_URL);
const appOrigin = appUrl.origin;
const standaloneUrl = new URL(env.DAMOON_STANDALONE_URL);
const standaloneIpUrl = new URL(`http://127.0.0.1:${standaloneUrl.port}`);
const publicHost = env.DAMOON_PUBLIC_HOST;
const organizationId = env.DAMOON_ORGANIZATION_ID;
const propertyId = env.DAMOON_PROPERTY_ID;
const propertySlug = env.DAMOON_PROPERTY_SLUG;
const foreignOrganizationId = env.DAMOON_FOREIGN_ORGANIZATION_ID;
const foreignPropertyId = env.DAMOON_FOREIGN_PROPERTY_ID;
const foreignHost = env.DAMOON_FOREIGN_HOST;
const managerUsername = env.DAMOON_MANAGER_USERNAME;
const managerPassword = env.DAMOON_MANAGER_PASSWORD;
const roomTypeSlug = env.DAMOON_ROOM_TYPE_SLUG;
const ratePlanCode = env.DAMOON_RATE_PLAN_CODE;

const requestsApi = `/api/organizations/${encodeURIComponent(organizationId)}/hotels/${encodeURIComponent(propertyId)}/booking-requests`;

function newContext(browser) {
  return browser.newContext({
    extraHTTPHeaders: { "x-vercel-protection-bypass": env.VERCEL_PROTECTION_BYPASS || "" },
  });
}

// Legacy coordination remains available on the explicit entry when public booking is closed.
async function openLegacyCoordination(page, locale) {
  await page.route("**/booking-activation.js", async route => {
    const fetchUrl = route.request().url().replace("damoon-hotel.localhost", "127.0.0.1");
    const response = await page.request.fetch(fetchUrl);
    const source = await response.text();
    const closed = source.replace("enabled: true,", "enabled: false,");
    expect(closed).not.toBe(source);
    await route.fulfill({ body: closed, contentType: response.headers()["content-type"] || "application/javascript", status: response.status() });
  });
  await page.goto(`${standaloneUrl.origin}/${locale}/hotel-reservations/start`, { waitUntil: "domcontentloaded" });
}

async function loginManager(browser) {
  const context = await newContext(browser);
  const page = await context.newPage();
  const callbackPath = `/fa/dashboard/hotel-operations/${organizationId}/${propertyId}/guest-requests`;
  const callbackUrl = `${appOrigin}${callbackPath}`;
  await page.goto(`${appOrigin}/fa/login?callbackUrl=${encodeURIComponent(callbackUrl)}`);
  await page.locator("#username").fill(managerUsername);
  await page.locator("#password").fill(managerPassword);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL((url) => url.pathname.includes(callbackPath), { timeout: 30_000 });
  return { context, page };
}

async function postRequest(page, payload, idempotencyKey) {
  return page.request.post(`${standaloneIpUrl.origin}/api/hotel/v1/requests`, {
    headers: {
      Origin: `http://${publicHost}`,
      Host: publicHost,
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    data: payload,
  });
}

async function createSyntheticRequest(page, locale) {
  const checkIn = tomorrowISO();
  const payload = faPayload(checkIn, dayAfterISO(checkIn));
  payload.contact.email = `${locale}-tracking-${randomUUID()}@example.test`;
  const response = await postRequest(page, payload, randomUUID());
  expect(response.status(), await response.text()).toBe(201);
  const body = await response.json();
  expect(body.reference).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(body.trackingCode).toMatch(/^\d{6}$/);
  return { reference: body.reference, trackingCode: body.trackingCode };
}

async function postStatus(page, reference, host = publicHost, trackingCode) {
  return page.request.post(`${standaloneIpUrl.origin}/api/hotel/v1/requests/status`, {
    headers: {
      Origin: `http://${host}`,
      Host: host,
      "Content-Type": "application/json",
    },
    data: trackingCode ? { reference, trackingCode } : { reference },
  });
}

async function postAvailability(page, payload, host = publicHost, origin = `http://${publicHost}`) {
  return page.request.post(`${standaloneIpUrl.origin}/api/hotel/v1/availability/search`, {
    headers: { Origin: origin, Host: host, "Content-Type": "application/json" },
    data: payload,
  });
}

async function getRequestsApi(page) {
  return page.request.get(`${appOrigin}${requestsApi}`, {
    headers: { Accept: "application/json", Origin: appOrigin },
  });
}

async function patchRequestStatus(page, requestId, status, expectedVersion, managerMessage = "") {
  return page.request.patch(`${appOrigin}${requestsApi}/${encodeURIComponent(requestId)}`, {
    headers: { "Content-Type": "application/json", Origin: appOrigin },
    data: { status, expectedVersion, managerMessage },
  });
}

async function waitForRequestInInbox(page, guestEmail, timeout = 30_000) {
  const deadline = Date.now() + timeout;
  let lastResponseStatus = 0;
  let lastApiError = "";
  while (Date.now() < deadline) {
    const response = await getRequestsApi(page);
    lastResponseStatus = response.status();
    if (response.ok()) {
      const data = await response.json();
      const found = data.requests?.find((r) => r.guestEmail === guestEmail);
      if (found) {
        const inbox = page.locator('section[aria-labelledby="hotel-stay-requests-title"]');
        await expect(inbox, `Reception inbox did not render at ${page.url()}`).toBeVisible({ timeout: 5_000 });
        const refresh = inbox.locator("header button").first();
        await expect(refresh, `Reception inbox did not become interactive: ${(await page.locator("body").innerText()).slice(0, 400)}`).toBeEnabled({ timeout: 5_000 });
        const browserGetPromise = page.waitForResponse((candidate) =>
          candidate.url() === `${appOrigin}${requestsApi}` && candidate.request().method() === "GET",
        );
        await refresh.click();
        const browserGet = await browserGetPromise;
        const browserHeaders = await browserGet.request().allHeaders();
        expect(browserHeaders.origin, "same-origin browser GET must not need an injected Origin").toBeFalsy();
        expect(browserGet.status(), "authenticated browser inbox GET without Origin").toBe(200);
        await page.locator(`#request-status-${found.id}`).waitFor({ state: "visible" });
        return found;
      }
      lastApiError = "No matching request in successful inbox response";
    } else {
      try {
        const data = await response.json();
        lastApiError = typeof data.error === "string" ? data.error.slice(0, 160) : "Inbox request failed";
      } catch { lastApiError = "Inbox request failed"; }
    }
    await page.waitForTimeout(1000);
  }
  throw new Error(`Guest request was not found in inbox within ${timeout}ms (last HTTP ${lastResponseStatus}: ${lastApiError})`);
}

const tomorrowISO = () => {
  const d = new Date();
  d.setDate(d.getDate() + 7);
  return d.toISOString().slice(0, 10);
};

const dayAfterISO = (base) => {
  const d = new Date(base);
  d.setDate(d.getDate() + 3);
  return d.toISOString().slice(0, 10);
};

async function chooseStayDates(page, checkIn, checkOut) {
  const arrival = page.locator('[data-date-field="checkIn"]');

  await arrival.click();
  let moves = 0;
  while (!(await page.locator(`[data-calendar-day="${checkIn}"]`).count()) && moves++ < 3) {
    await page.locator("[data-month-next]").click();
  }
  await page.locator(`[data-calendar-day="${checkIn}"]`).click();

  // Choosing arrival keeps the modal open and advances its active date to departure.
  moves = 0;
  while (!(await page.locator(`[data-calendar-day="${checkOut}"]`).count()) && moves++ < 3) {
    await page.locator("[data-month-next]").click();
  }
  await page.locator(`[data-calendar-day="${checkOut}"]`).click();
  await expect(page.locator("#booking-calendar")).not.toBeVisible();
}

async function fillCoordinationCompanions(page, guestNames) {
  const companions = guestNames.slice(1);
  const inputs = page.locator("[data-request-adult-name], [data-request-child-name]");
  expect(await inputs.count()).toBe(companions.length);
  for (const [index, name] of companions.entries()) await inputs.nth(index).fill(name);
}

const faPayload = (checkIn, checkOut) => ({
  property: propertySlug,
  roomType: roomTypeSlug,
  ratePlan: ratePlanCode,
  checkIn,
  checkOut,
  occupancy: { adults: 2, children: 1, childAges: [8] },
  guestNames: ["احمد رضایی", "مریم رضایی", "علی رضایی"],
  contact: { fullName: "احمد رضایی", phone: "+98 912 345 6789", email: "ahmad@example.com" },
  specialRequests: "اتاق با نما به پارک",
});

const statusLabels = {
  fa: { RECEIVED: "دریافت‌شده", IN_REVIEW: "در حال بررسی", OPTION_OFFERED: "پیشنهاد برای بررسی شما آماده است", UNAVAILABLE: "در این زمان در دسترس نیست", DECLINED: "پذیرفته نشد", CLOSED: "بسته‌شده" },
  en: { RECEIVED: "Received", IN_REVIEW: "Under review", OPTION_OFFERED: "An option is ready for your review", UNAVAILABLE: "Unavailable for these dates", DECLINED: "Declined", CLOSED: "Closed" },
  ar: { RECEIVED: "تم الاستلام", IN_REVIEW: "قيد المراجعة", OPTION_OFFERED: "الخيار جاهز لمراجعتك", UNAVAILABLE: "غير متاح في هذه التواريخ", DECLINED: "مرفوض", CLOSED: "مغلق" },
};

const copy = {
  fa: { submit: "ارسال درخواست هماهنگی اقامت", received: "درخواست هماهنگی برای پذیرش ارسال شد", reference: "کد پیگیری امن", keepReference: "این کد را برای پیگیری نزد خود نگه دارید", status: "وضعیت درخواست", check: "بررسی وضعیت", checking: "در حال بررسی وضعیت...", trackLabel: "پیگیری با کد امن", trackButton: "نمایش وضعیت", trackError: "درخواستی با این کد پیدا نشد یا کد معتبر نیست.", notBooking: "این فرم فقط درخواست هماهنگی برای پذیرش می‌فرستد؛ اتاق نگه‌داری یا رزرو نمی‌شود و پرداخت آنلاین ندارد." },
  en: { submit: "Send a stay coordination request", received: "Coordination request sent to reception", reference: "Secure tracking reference", keepReference: "Keep this reference to check your request later.", status: "Request status", check: "Check status", checking: "Checking status...", trackLabel: "Track with secure reference", trackButton: "Show status", trackError: "No request was found for this reference.", notBooking: "This form sends a coordination request to reception only. It does not select or hold a room, confirm a booking, or take payment." },
  ar: { submit: "إرسال طلب تنسيق الإقامة", received: "تم إرسال طلب التنسيق إلى الاستقبال", reference: "رمز متابعة آمن", keepReference: "احتفظ بهذا الرمز لمتابعة طلبك لاحقاً.", status: "حالة الطلب", check: "تحقق من الحالة", checking: "جارٍ التحقق من الحالة...", trackLabel: "المتابعة باستخدام الرمز الآمن", trackButton: "عرض الحالة", trackError: "لم يتم العثور على طلب بهذا الرمز.", notBooking: "يرسل هذا النموذج طلب تنسيق إلى الاستقبال فقط. لا يختار غرفة ولا يحجزها ولا يؤكد الحجز أو يستلم دفعة." },
};

test.describe("PR64 Damoon Booking Request Acceptance", () => {
  let browser;
  let managerContext;
  let managerPage;
  let guestContexts = [];

  test.beforeAll(async ({ browser: b }) => {
    failClosed();
    browser = b;
    const login = await loginManager(browser);
    managerContext = login.context;
    managerPage = login.page;
  });

  test.afterAll(async () => {
    await Promise.all(guestContexts.map((c) => c.close().catch(() => {})));
    await managerContext?.close().catch(() => {});
  });

  test("Mobile guest selects dates and guest counts without an availability lookup", async () => {
    const checkIn = tomorrowISO();
    const checkOut = dayAfterISO(checkIn);
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    guestContexts.push(context);
    const page = await context.newPage();
    await openLegacyCoordination(page, "fa");
    await expect(page.locator("[data-booking-slot]")).toBeVisible();
    await chooseStayDates(page, checkIn, checkOut);
    await page.locator("[data-adult-count]").selectOption("2");
    const availabilityRequests = [];
    page.on("request", request => { if (request.url().includes("/api/hotel/v1/availability/search")) availabilityRequests.push(request.url()); });
    await page.locator(".booking-form .booking-submit[type=submit]").click();
    await expect(page.locator("[data-coordination-name]")).toBeVisible();
    expect(availabilityRequests).toEqual([]);
  });

  test("FA: Guest submits stay request via Damoon standalone and tracks status", async () => {
    const checkIn = tomorrowISO();
    const checkOut = dayAfterISO(checkIn);
    const payload = faPayload(checkIn, checkOut);
    payload.contact.email = `fa-${randomUUID()}@example.test`;
    const c = await newContext(browser);
    guestContexts.push(c);
    const page = await c.newPage();

    await openLegacyCoordination(page, "fa");
    await page.locator("html").waitFor({ state: "visible" });
    await expect(page.locator("html")).toHaveAttribute("lang", "fa");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

    await chooseStayDates(page, checkIn, checkOut);

    await page.locator("[data-adult-count]").selectOption("2");
    await page.locator("[data-child-count]").selectOption("1");
    await page.locator('[data-child-age="0"]').fill("8");

    await page.locator(".booking-form .booking-submit[type=submit]").click();
    await expect(page.locator("[data-booking-flow] .booking-step--coordination")).toBeVisible();

    await expect(page.locator("[data-booking-flow] .booking-step")).toContainText(copy.fa.notBooking);

    await page.locator("[data-coordination-name]").fill(payload.contact.fullName);
    await fillCoordinationCompanions(page, payload.guestNames);
    await page.locator("[data-coordination-phone]").fill(payload.contact.phone);
    await page.locator("[data-coordination-email]").fill(payload.contact.email);
    await page.locator("[data-coordination-note]").fill(payload.specialRequests);

    const responsePromise = page.waitForResponse((r) => r.url().endsWith("/api/hotel/v1/requests") && r.request().method() === "POST", { timeout: 10_000 }).catch(() => null);
    await page.locator('[data-create-coordination-request]').click();
    const response = await responsePromise;
    expect(response, `Request was not sent; form message: ${await page.locator(".booking-message").textContent()}`).toBeTruthy();
    expect(response.status(), await response.text()).toBe(201);
    const body = await response.json();
    const replayPayload = response.request().postDataJSON();
    const idempotencyKey = response.request().headers()["idempotency-key"];
    const reference = body.reference;
    expect(typeof reference).toBe("string");
    expect(reference.length).toBeGreaterThanOrEqual(40);
    expect(replayPayload.kind).toBe("coordination");
    expect(replayPayload.occupancy).toEqual({ adults: 2, children: 1, childAges: [8] });
    expect(replayPayload.guestNames).toEqual(payload.guestNames);
    for (const unapprovedField of ["roomType", "ratePlan", "price", "totalRate", "payment"]) expect(unapprovedField in replayPayload).toBe(false);

    await expect(page.locator("[data-booking-flow] .booking-step--confirmed")).toBeVisible();
    await expect(page.locator("[data-booking-flow] .booking-step--confirmed")).toContainText(copy.fa.received);
    await expect(page.locator("[data-booking-flow] .booking-step--confirmed")).toContainText("کد پیگیری");
    await expect(page.locator("[data-booking-flow] .booking-step--confirmed")).toContainText("این کد را برای پیگیری نزد خود نگه دارید.");
    await expect(page.locator("[data-booking-flow] .booking-step--confirmed")).toContainText(statusLabels.fa.RECEIVED);

    await page.locator('.booking-tracking > summary').click();
    await page.locator('[data-track-request] [data-track-reference]').fill(reference);
    await page.locator('[data-track-request] [data-track-code]').fill(body.trackingCode);
    const trackResponsePromise = page.waitForResponse((r) => r.url().endsWith("/api/hotel/v1/requests/status") && r.request().method() === "POST");
    await page.locator('[data-track-request] button[type="submit"]').click();
    const trackResponse = await trackResponsePromise;
    expect(trackResponse.status()).toBe(200);
    const trackBody = await trackResponse.json();
    expect(trackBody.status).toBe("RECEIVED");
    await expect(page.locator("[data-track-result]")).toContainText(statusLabels.fa.RECEIVED);

    const replays = await Promise.all([
      postRequest(page, replayPayload, idempotencyKey),
      postRequest(page, replayPayload, idempotencyKey),
    ]);
    expect(replays.map((replay) => replay.status())).toEqual([200, 200]);
    const replayBodies = await Promise.all(replays.map((replay) => replay.json()));
    expect(replayBodies[0].reference).toBe(reference);
    expect(replayBodies[1].reference).toBe(reference);
    expect(replayBodies.every((item) => item.bookingConfirmed === false && item.inventoryReserved === false)).toBe(true);
    const prisma = (await import("@prisma/client")).PrismaClient;
    const client = new prisma();
    try {
      const idempotencyHash = createHash("sha256").update(`${organizationId}\0${idempotencyKey}`).digest("hex");
      expect(await client.hotelGuestBookingRequest.count({ where: { organizationId, idempotencyHash } })).toBe(1);
    } finally { await client.$disconnect(); }

    const foreignStatus = await postStatus(page, reference, `${foreignHost}:${standaloneUrl.port}`, body.trackingCode);
    expect(foreignStatus.status(), await foreignStatus.text()).toBe(404);
    const foreignSearch = await postAvailability(page, faPayload(checkIn, checkOut), `${foreignHost}:${standaloneUrl.port}`, `${standaloneUrl.protocol}//${foreignHost}:${standaloneUrl.port}`);
    expect(foreignSearch.status()).toBe(404);
  });

  test("EN: Guest submits stay request and tracks status", async () => {
    const c = await newContext(browser);
    guestContexts.push(c);
    const page = await c.newPage();
    await page.goto(`${standaloneUrl.origin}/en/`, { waitUntil: "domcontentloaded" });
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    const created = await createSyntheticRequest(page, "en");
    await page.locator('.booking-tracking > summary').click();
    await page.locator('[data-track-request] [data-track-reference]').fill(created.reference);
    await page.locator('[data-track-request] [data-track-code]').fill(created.trackingCode);
    const trackResponsePromise = page.waitForResponse((r) => r.url().endsWith("/api/hotel/v1/requests/status") && r.request().method() === "POST");
    await page.locator('[data-track-request] button[type="submit"]').click();
    const trackResponse = await trackResponsePromise;
    expect(trackResponse.status()).toBe(200);
    const trackBody = await trackResponse.json();
    expect(trackBody.status).toBe("RECEIVED");
    await expect(page.locator("[data-track-result]")).toContainText(statusLabels.en.RECEIVED);
  });

  test("AR: Guest submits stay request and tracks status", async () => {
    const c = await newContext(browser);
    guestContexts.push(c);
    const page = await c.newPage();
    await page.goto(`${standaloneUrl.origin}/ar/`, { waitUntil: "domcontentloaded" });
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    const created = await createSyntheticRequest(page, "ar");
    await page.locator('.booking-tracking > summary').click();
    await page.locator('[data-track-request] [data-track-reference]').fill(created.reference);
    await page.locator('[data-track-request] [data-track-code]').fill(created.trackingCode);
    const trackResponsePromise = page.waitForResponse((r) => r.url().endsWith("/api/hotel/v1/requests/status") && r.request().method() === "POST");
    await page.locator('[data-track-request] button[type="submit"]').click();
    const trackResponse = await trackResponsePromise;
    expect(trackResponse.status()).toBe(200);
    const trackBody = await trackResponse.json();
    expect(trackBody.status).toBe("RECEIVED");
    await expect(page.locator("[data-track-result]")).toContainText(statusLabels.ar.RECEIVED);
  });

  test("Manager reviews a coordination request and guest sees its updated status", async () => {
    const checkIn = tomorrowISO();
    const checkOut = dayAfterISO(checkIn);
    const payload = faPayload(checkIn, checkOut);
    payload.contact.email = `manager-${randomUUID()}@example.test`;

    const c = await newContext(browser);
    guestContexts.push(c);
    const guestPage = await c.newPage();

    await openLegacyCoordination(guestPage, "fa");
    await chooseStayDates(guestPage, checkIn, checkOut);

    await guestPage.locator("[data-adult-count]").selectOption("2");
    await guestPage.locator("[data-child-count]").selectOption("1");
    await guestPage.locator('[data-child-age="0"]').fill("8");
    await guestPage.locator(".booking-form .booking-submit[type=submit]").click();
    await expect(guestPage.locator("[data-booking-flow] .booking-step--coordination")).toBeVisible();
    await guestPage.locator("[data-coordination-name]").fill(payload.contact.fullName);
    await fillCoordinationCompanions(guestPage, payload.guestNames);
    await guestPage.locator("[data-coordination-phone]").fill(payload.contact.phone);
    await guestPage.locator("[data-coordination-email]").fill(payload.contact.email);

    const submitResponsePromise = guestPage.waitForResponse((r) => r.url().endsWith("/api/hotel/v1/requests") && r.request().method() === "POST", { timeout: 10_000 }).catch(() => null);
    await guestPage.locator('[data-create-coordination-request]').click();
    const submitResponse = await submitResponsePromise;
    expect(submitResponse, `Request was not sent; form message: ${await guestPage.locator(".booking-message").textContent()}`).toBeTruthy();
    expect(submitResponse.status(), await submitResponse.text()).toBe(201);
    const submitBody = await submitResponse.json();
    const reference = submitBody.reference;

    const inboxRequest = await waitForRequestInInbox(managerPage, payload.contact.email);
    const requestId = inboxRequest.id;
    expect(inboxRequest.status).toBe("RECEIVED");
    expect(inboxRequest.guestName).toBe(payload.contact.fullName);
    expect(inboxRequest.guestPhone).toBe(payload.contact.phone);
    expect(inboxRequest.roomTypeSlug).toBeNull();
    expect(inboxRequest.ratePlanCode).toBeNull();

    const crossOriginPatch = await managerPage.request.patch(`${appOrigin}${requestsApi}/${encodeURIComponent(requestId)}`, {
      headers: { Origin: "https://attacker.invalid", "Content-Type": "application/json" },
      data: { status: "IN_REVIEW", expectedVersion: inboxRequest.version },
    });
    expect(crossOriginPatch.status()).toBe(403);
    const crossOriginPost = await managerPage.request.post(`${appOrigin}${requestsApi}/${encodeURIComponent(requestId)}/availability`, {
      headers: { Origin: "https://attacker.invalid", "Content-Type": "application/json" },
    });
    expect(crossOriginPost.status()).toBe(403);

    const requestCard = managerPage.locator("article").filter({ has: managerPage.locator(`#request-status-${requestId}`) });
    await managerPage.setViewportSize({ width: 390, height: 844 });
    await requestCard.locator(`#request-status-${requestId}`).selectOption("IN_REVIEW");
    await expect(requestCard.locator(".rounded-full").first()).toContainText("در حال بررسی");
    await expect(requestCard.locator("[data-status-update-feedback]")).toHaveText("وضعیت درخواست به در حال بررسی تغییر کرد.");
    const statusControl = requestCard.locator(`#request-status-${requestId}`);
    const statusBounds = await statusControl.boundingBox();
    expect(statusBounds && statusBounds.height).toBeGreaterThanOrEqual(44);
    expect(statusBounds && statusBounds.x + statusBounds.width).toBeLessThanOrEqual(390);

    await expect(statusControl).toBeEnabled();

    await guestPage.locator('.booking-tracking > summary').click();
    await guestPage.locator('[data-track-request] [data-track-reference]').fill(reference);
    await guestPage.locator('[data-track-request] [data-track-code]').fill(submitBody.trackingCode);
    const trackResponsePromise = guestPage.waitForResponse((r) => r.url().endsWith("/api/hotel/v1/requests/status") && r.request().method() === "POST");
    await guestPage.locator('[data-track-request] button[type="submit"]').click();
    const trackResponse = await trackResponsePromise;
    expect(trackResponse.status()).toBe(200);
    const trackBody = await trackResponse.json();
    expect(trackBody.status).toBe("IN_REVIEW");
    await expect(guestPage.locator("[data-track-result]")).toContainText(statusLabels.fa.IN_REVIEW);
  });

  test("A status update finishing after a filter change refreshes the selected filter", async () => {
    const checkIn = tomorrowISO();
    const checkOut = dayAfterISO(checkIn);
    const payload = faPayload(checkIn, checkOut);
    payload.contact.email = `filter-race-${randomUUID()}@example.test`;
    const { PrismaClient } = await import("@prisma/client");
    const client = new PrismaClient();
    const [identity] = await client.$queryRaw`SELECT current_database() AS name`;
    expect(identity.name).toBe(new URL(env.DATABASE_URL).pathname.slice(1));
    const fixtureId = `filter-race-${randomUUID()}`;
    const fixtureHash = createHash("sha256").update(randomUUID()).digest("hex");
    await client.hotelGuestBookingRequest.create({ data: {
      id: fixtureId, organizationId, propertyId,
      trackingReferenceHash: fixtureHash, idempotencyHash: fixtureHash, requestFingerprint: fixtureHash,
      checkIn: new Date(`${checkIn}T00:00:00Z`), checkOut: new Date(`${checkOut}T00:00:00Z`),
      adults: 2, children: 1, childAges: [8], roomTypeSlug, ratePlanCode,
      guestName: payload.contact.fullName, guestPhone: payload.contact.phone, guestEmail: payload.contact.email,
    } });

    const inboxRequest = await waitForRequestInInbox(managerPage, payload.contact.email);
    const patchUrl = `${appOrigin}${requestsApi}/${encodeURIComponent(inboxRequest.id)}`;
    let releasePatch;
    let patchFetched;
    const patchFetchedPromise = new Promise((resolve) => { patchFetched = resolve; });
    const releasePatchPromise = new Promise((resolve) => { releasePatch = resolve; });
    const interceptPatch = (url) => url.href === patchUrl;
    await managerPage.route(interceptPatch, async (route) => {
      patchFetched();
      await releasePatchPromise;
      const response = await route.fetch();
      await route.fulfill({ response });
    });

    try {
      const patchResponsePromise = managerPage.waitForResponse((response) =>
        response.url() === patchUrl && response.request().method() === "PATCH",
      );
      await managerPage.locator(`#request-status-${inboxRequest.id}`).selectOption("IN_REVIEW");
      await patchFetchedPromise;

      const selectedFilterResponsePromise = managerPage.waitForResponse((response) => {
        const url = new URL(response.url());
        return url.pathname === requestsApi && url.searchParams.get("status") === "IN_REVIEW";
      });
      await managerPage.locator("#hotel-request-status-filter").selectOption("IN_REVIEW");
      await selectedFilterResponsePromise;

      const refreshAfterUpdatePromise = managerPage.waitForResponse((response) => {
        const url = new URL(response.url());
        return url.pathname === requestsApi && url.searchParams.get("status") === "IN_REVIEW";
      });
      releasePatch();
      const patchResponse = await patchResponsePromise;
      expect(patchResponse.status()).toBe(200);
      const refreshAfterUpdate = await refreshAfterUpdatePromise;
      expect(refreshAfterUpdate.status()).toBe(200);
      await expect(managerPage.locator("#hotel-request-status-filter")).toHaveValue("IN_REVIEW");
      await expect(managerPage.locator(`#request-status-${inboxRequest.id}`)).toHaveCount(1);
      const visibleStatuses = managerPage.locator("section[aria-labelledby='hotel-stay-requests-title'] article div.flex.flex-wrap.gap-2 > span.rounded-full:first-child");
      for (let index = 0; index < await visibleStatuses.count(); index += 1) {
        await expect(visibleStatuses.nth(index)).toHaveText("در حال بررسی");
      }
    } finally {
      releasePatch();
      await managerPage.unroute(interceptPatch);
      await client.hotelGuestBookingRequest.deleteMany({ where: { id: fixtureId, organizationId, propertyId } });
      await client.$disconnect();
      const filterControl = managerPage.locator("#hotel-request-status-filter");
      if (await filterControl.inputValue() !== "ALL") {
        const allRequests = managerPage.waitForResponse((response) =>
          response.url() === `${appOrigin}${requestsApi}` && response.request().method() === "GET",
        );
        await filterControl.selectOption("ALL");
        await allRequests;
      }
    }
  });

  test("lost response after persistence retries the same request without storing guest data", async () => {
    const checkIn = tomorrowISO();
    const checkOut = dayAfterISO(checkIn);
    const contact = { fullName: "Synthetic Retry Guest", phone: "+989121112233", email: `lost-response-${randomUUID()}@example.test` };
    const payload = {
      kind: "coordination",
      property: propertySlug,
      checkIn,
      checkOut,
      occupancy: { adults: 2, children: 1, childAges: [8] },
      guestNames: [contact.fullName, "Synthetic Adult Companion", "Synthetic Child Guest"],
      contact,
      specialRequests: "Synthetic retry acceptance",
    };
    const context = await newContext(browser);
    guestContexts.push(context);
    const page = await context.newPage();
    const forbiddenCalls = [];
    page.on("request", (request) => {
      if (/\/api\/hotel\/v1\/(availability|holds|reservations|sandbox-payments)(\/|$)/.test(new URL(request.url()).pathname)) forbiddenCalls.push(request.url());
    });
    await openLegacyCoordination(page, "fa");
    await chooseStayDates(page, checkIn, checkOut);
    await page.locator("[data-adult-count]").selectOption("2");
    await page.locator("[data-child-count]").selectOption("1");
    await page.locator('[data-child-age="0"]').fill("8");
    await page.locator(".booking-form .booking-submit[type=submit]").click();
    await page.locator("[data-coordination-name]").fill(contact.fullName);
    await fillCoordinationCompanions(page, payload.guestNames);
    await page.locator("[data-coordination-phone]").fill(contact.phone);
    await page.locator("[data-coordination-email]").fill(contact.email);
    await page.locator("[data-coordination-note]").fill(payload.specialRequests);

    let browserPostCount = 0;
    let submittedPayload;
    let idempotencyKey;
    let committedResponse;
    await page.route("**/api/hotel/v1/requests", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      browserPostCount++;
      if (browserPostCount !== 1) return route.continue();
      submittedPayload = route.request().postDataJSON();
      idempotencyKey = route.request().headers()["idempotency-key"];
      const committed = await page.request.post(`${standaloneIpUrl.origin}${new URL(route.request().url()).pathname}`, {
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
          Host: publicHost,
          Origin: `http://${publicHost}`,
        },
        data: route.request().postData(),
      });
      expect(committed.status()).toBe(201);
      committedResponse = await committed.json();
      await route.abort("failed");
    });

    const submitButton = page.locator("[data-create-coordination-request]");
    await submitButton.evaluate((button) => { button.click(); button.click(); });
    await expect(page.locator(".booking-message")).toHaveText("پاسخی دریافت نشد؛ همان فرم را دوباره ارسال کنید.");
    await expect(page.locator(".booking-message")).toHaveAttribute("role", "status");
    expect(browserPostCount).toBe(1, "rapid double-click must start one browser submission");
    expect(committedResponse.reference).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(committedResponse.bookingConfirmed).toBe(false);
    expect(committedResponse.inventoryReserved).toBe(false);
    expect(submittedPayload.guestNames).toEqual(payload.guestNames);

    const storageKey = "damoon-coordination-request-v1";
    const persistedAfterFailure = await page.evaluate((key) => JSON.parse(sessionStorage.getItem(key) || "null"), storageKey);
    expect(persistedAfterFailure).toEqual({ version: 2, step: "coordination-details", pendingAttempt: { key: idempotencyKey } });
    const serializedState = JSON.stringify(persistedAfterFailure);
    for (const sensitiveValue of [contact.fullName, contact.phone, contact.email, payload.specialRequests, committedResponse.reference, submittedPayload.contact.phone]) {
      expect(serializedState).not.toContain(sensitiveValue);
    }

    const [concurrentReplayA, concurrentReplayB] = await Promise.all([
      postRequest(page, submittedPayload, idempotencyKey),
      postRequest(page, submittedPayload, idempotencyKey),
    ]);
    expect([concurrentReplayA.status(), concurrentReplayB.status()]).toEqual([200, 200]);
    expect((await concurrentReplayA.json()).reference).toBe(committedResponse.reference);
    expect((await concurrentReplayB.json()).reference).toBe(committedResponse.reference);
    const conflictingReplay = await postRequest(page, { ...submittedPayload, specialRequests: "Changed synthetic note" }, idempotencyKey);
    expect(conflictingReplay.status()).toBe(409);
    expect(await conflictingReplay.text()).toMatch(/idempotency-key was used with a different request/i);
    expect((await postStatus(page, committedResponse.reference, `${foreignHost}:${standaloneUrl.port}`, committedResponse.trackingCode)).status()).toBe(404);

    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator("[data-coordination-name]")).toBeVisible();
    await expect(page.locator("[data-coordination-name]")).toHaveValue("");
    await expect(page.locator("[data-coordination-phone]")).toHaveValue("");
    await expect(page.locator("[data-coordination-email]")).toHaveValue("");
    await expect(page.locator("[data-adult-count]")).toHaveValue("2");
    await expect(page.locator("[data-child-count]")).toHaveValue("1");
    await expect(page.locator('[data-child-age="0"]')).toHaveValue("8");
    await expect(page.locator('[data-date-value="checkIn"]')).not.toContainText("انتخاب تاریخ");
    await page.locator("[data-coordination-name]").fill(contact.fullName);
    await fillCoordinationCompanions(page, payload.guestNames);
    await page.locator("[data-coordination-phone]").fill(contact.phone);
    await page.locator("[data-coordination-email]").fill(contact.email);
    await page.locator("[data-coordination-note]").fill(payload.specialRequests);

    const retryRequestPromise = page.waitForRequest((request) => request.url().endsWith("/api/hotel/v1/requests") && request.method() === "POST");
    const retryResponsePromise = page.waitForResponse((response) => response.url().endsWith("/api/hotel/v1/requests") && response.request().method() === "POST");
    await page.locator("[data-create-coordination-request]").click();
    const retryRequest = await retryRequestPromise;
    const retryResponse = await retryResponsePromise;
    expect(retryResponse.status()).toBe(200);
    const retryBody = await retryResponse.json();
    expect(retryRequest.headers()["idempotency-key"]).toBe(idempotencyKey);
    expect(retryRequest.postDataJSON()).toEqual(submittedPayload);
    expect(retryBody.reference).toBe(committedResponse.reference);
    expect(retryBody.bookingConfirmed).toBe(false);
    expect(retryBody.inventoryReserved).toBe(false);
    expect(forbiddenCalls).toEqual([]);
    const persistedAfterSuccess = await page.evaluate((key) => JSON.parse(sessionStorage.getItem(key) || "null"), storageKey);
    expect(persistedAfterSuccess).toEqual({ version: 2, step: "coordination-details", pendingAttempt: { key: idempotencyKey } });
    const finalStoredText = JSON.stringify(persistedAfterSuccess);
    for (const sensitiveValue of [contact.fullName, contact.phone, contact.email, payload.specialRequests, committedResponse.reference]) {
      expect(finalStoredText).not.toContain(sensitiveValue);
    }

    const { PrismaClient } = await import("@prisma/client");
    const client = new PrismaClient();
    try {
      const idempotencyHash = createHash("sha256").update(`${organizationId}\0${idempotencyKey}`).digest("hex");
      const matchingRows = await client.hotelGuestBookingRequest.findMany({ where: { organizationId, idempotencyHash } });
      expect(matchingRows).toHaveLength(1);
      expect(matchingRows[0].propertyId).toBe(propertyId);
      expect(matchingRows[0].checkIn.toISOString().slice(0, 10)).toBe(checkIn);
      expect(matchingRows[0].checkOut.toISOString().slice(0, 10)).toBe(checkOut);
      expect(matchingRows[0].childAges).toEqual([8]);
      expect(matchingRows[0].guestEmail).toBe(contact.email);
      expect(matchingRows[0].roomTypeSlug).toBeNull();
      expect(matchingRows[0].ratePlanCode).toBeNull();
      expect(matchingRows[0].availabilityHint).toBe("UNKNOWN");
    } finally { await client.$disconnect(); }

    const inboxRequest = await waitForRequestInInbox(managerPage, contact.email);
    const inboxData = await (await getRequestsApi(managerPage)).json();
    expect(inboxData.requests.filter((request) => request.guestEmail === contact.email)).toHaveLength(1);
    expect(inboxRequest.status).toBe("RECEIVED");
    await page.unroute("**/api/hotel/v1/requests");
  });

  test("network retry feedback is localized and announced accessibly in FA/EN/AR", async () => {
    const retryCopy = {
      fa: "پاسخی دریافت نشد؛ همان فرم را دوباره ارسال کنید.",
      en: "No response received. Retry the same form.",
      ar: "لم يصل رد؛ أعد إرسال النموذج نفسه.",
    };
    for (const locale of ["fa", "en", "ar"]) {
      const checkIn = tomorrowISO();
      const checkOut = dayAfterISO(checkIn);
      const context = await newContext(browser);
      guestContexts.push(context);
      const page = await context.newPage();
      await openLegacyCoordination(page, locale);
      await chooseStayDates(page, checkIn, checkOut);
      await page.locator("[data-adult-count]").selectOption("2");
      await page.locator(".booking-form .booking-submit[type=submit]").click();
      await page.locator("[data-coordination-name]").fill("Synthetic Retry Guest");
      await fillCoordinationCompanions(page, ["Synthetic Retry Guest", "Synthetic Retry Companion"]);
      await page.locator("[data-coordination-phone]").fill("+989121112233");
      await page.locator("[data-coordination-email]").fill(`retry-${locale}-${randomUUID()}@example.test`);
      await page.route("**/api/hotel/v1/requests", (route) => route.abort("failed"));
      await page.locator("[data-create-coordination-request]").click();
      const message = page.locator(".booking-message");
      await expect(message).toHaveText(retryCopy[locale]);
      await expect(message).toHaveAttribute("role", "status");
      await expect(message).toHaveAttribute("aria-live", "polite");
      await context.close();
    }
  });

  test("legacy coordination PII is scrubbed without enabling a duplicate resubmission", async () => {
    const checkIn = tomorrowISO();
    const checkOut = dayAfterISO(checkIn);
    const legacyContact = { fullName: "Legacy Synthetic Guest", phone: "+989121224455", email: "legacy-storage@example.test" };
    const legacyNote = "Legacy synthetic private note";
    const legacyReference = "R".repeat(43);
    const context = await newContext(browser);
    guestContexts.push(context);
    const page = await context.newPage();
    await openLegacyCoordination(page, "fa");
    await page.evaluate(({ checkIn, checkOut, legacyContact, legacyNote, legacyReference }) => {
      sessionStorage.setItem("damoon-stay-selection-v2", JSON.stringify({ checkIn, checkOut, adults: 2, children: 0, childAges: [] }));
      sessionStorage.setItem("damoon-coordination-request-v1", JSON.stringify({
        version: 1,
        step: "confirmed",
        draftContact: legacyContact,
        draftSpecialRequests: legacyNote,
        pendingAttempt: null,
        request: { reference: legacyReference, status: "RECEIVED" },
      }));
    }, { checkIn, checkOut, legacyContact, legacyNote, legacyReference });

    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator(".booking-step--confirmed")).toBeVisible();
    const migrated = await page.evaluate(() => JSON.parse(sessionStorage.getItem("damoon-coordination-request-v1") || "null"));
    expect(migrated).toEqual({ version: 2, step: "legacy-confirmed", pendingAttempt: null });
    const persisted = JSON.stringify(migrated);
    for (const sensitiveValue of [legacyContact.fullName, legacyContact.phone, legacyContact.email, legacyNote, legacyReference, '"body"']) {
      expect(persisted).not.toContain(sensitiveValue);
    }
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator(".booking-step--confirmed")).toContainText("برای جلوگیری از ثبت تکراری");
    await expect(page.locator("[data-coordination-name]")).toHaveCount(0);
    await context.close();
  });

  test("Negative: Bad reference returns 404 on status check", async () => {
    const c = await newContext(browser);
    guestContexts.push(c);
    const page = await c.newPage();
    await page.goto(`${standaloneUrl.origin}/fa/`, { waitUntil: "domcontentloaded" });

    await page.locator('.booking-tracking > summary').click();
    await page.locator('[data-track-request] [data-track-reference]').fill("0".repeat(43));
    await page.locator('[data-track-request] [data-track-code]').fill("000000");
    const trackResponsePromise = page.waitForResponse((r) => r.url().endsWith("/api/hotel/v1/requests/status") && r.request().method() === "POST");
    await page.locator('[data-track-request] button[type="submit"]').click();
    const trackResponse = await trackResponsePromise;
    expect(trackResponse.status()).toBe(404);
    const trackBody = await trackResponse.json();
    expect(trackBody.status).toBeUndefined();
  });

  test("Negative: Unauthorized reception API without session returns 401/403", async () => {
    const c = await newContext(browser);
    guestContexts.push(c);
    const page = await c.newPage();
    await page.goto(`${appOrigin}/fa/login`, { waitUntil: "domcontentloaded" });
    await page.context().clearCookies();

    const listResponse = await page.request.get(`${appOrigin}${requestsApi}`, { headers: { Origin: appOrigin } });
    expect([401, 403, 302].includes(listResponse.status())).toBe(true);

    const patchResponse = await page.request.patch(`${appOrigin}${requestsApi}/some-id`, {
      headers: { "Content-Type": "application/json", Origin: appOrigin },
      data: { status: "IN_REVIEW", expectedVersion: 0 },
    });
    expect([401, 403, 302].includes(patchResponse.status())).toBe(true);

    const availResponse = await page.request.post(`${appOrigin}${requestsApi}/some-id/availability`, { headers: { Origin: appOrigin } });
    expect([401, 403, 302].includes(availResponse.status())).toBe(true);
  });

  test("Negative: Cross-tenant access to reception API is denied", async () => {
    const foreignManagerContext = await browser.newContext({
      extraHTTPHeaders: { "x-vercel-protection-bypass": env.VERCEL_PROTECTION_BYPASS || "" },
    });
    guestContexts.push(foreignManagerContext);
    const foreignManagerPage = await foreignManagerContext.newPage();
    const callbackPath = `/fa/dashboard/hotel-website/${foreignOrganizationId}/${foreignPropertyId}/requests`;
    const callbackUrl = `${appOrigin}${callbackPath}`;
    await foreignManagerPage.goto(`${appOrigin}/fa/login?callbackUrl=${encodeURIComponent(callbackUrl)}`);
    await foreignManagerPage.locator("#username").fill(env.DAMOON_FOREIGN_MANAGER_USERNAME || managerUsername);
    await foreignManagerPage.locator("#password").fill(env.DAMOON_FOREIGN_MANAGER_PASSWORD || managerPassword);
    await foreignManagerPage.locator('form button[type="submit"]').click();
    await foreignManagerPage.waitForURL((url) => url.pathname.includes(callbackPath), { timeout: 30_000 });

    const listResponse = await foreignManagerPage.request.get(`${appOrigin}/api/organizations/${encodeURIComponent(organizationId)}/hotels/${encodeURIComponent(propertyId)}/booking-requests`, { headers: { Origin: appOrigin } });
    expect([403, 404].includes(listResponse.status())).toBe(true);
    if (listResponse.status() === 403) {
      const text = await listResponse.text();
      expect(text).not.toContain(organizationId);
    }
  });

  test("Negative: Public bridge rejects spoofed Host and cross-origin mutation", async () => {
    const c = await newContext(browser);
    guestContexts.push(c);
    const page = await c.newPage();
    const payload = faPayload(tomorrowISO(), dayAfterISO(tomorrowISO()));
    const key = `damoon-security-${randomUUID()}`;
    const wrongHost = await page.request.post(`${standaloneIpUrl.origin}/api/hotel/v1/requests`, {
      headers: { Origin: standaloneUrl.origin, Host: "attacker.example:8080", "Content-Type": "application/json", "Idempotency-Key": key }, data: payload,
    });
    expect(wrongHost.status()).toBe(400);
    const wrongOrigin = await page.request.post(`${standaloneIpUrl.origin}/api/hotel/v1/requests`, {
      headers: { Origin: "https://attacker.example", Host: publicHost, "Content-Type": "application/json", "Idempotency-Key": key }, data: payload,
    });
    expect(wrongOrigin.status()).toBe(403);
  });

  test("Negative: reception status update uses optimistic concurrency", async () => {
    const c = await newContext(browser);
    guestContexts.push(c);
    const page = await c.newPage();
    const checkIn = tomorrowISO();
    const checkOut = dayAfterISO(checkIn);
    const payload = faPayload(checkIn, checkOut);
    payload.contact.email = `race-${randomUUID()}@example.test`;
    const availabilityPayload = { ...payload };
    delete availabilityPayload.ratePlan;
    const availability = await postAvailability(page, availabilityPayload);
    expect(availability.status(), await availability.text()).toBe(200);
    const availabilityBody = await availability.json();
    expect(availabilityBody.options.some((option) => option.roomType.slug === roomTypeSlug && option.ratePlan.code === ratePlanCode && option.isAvailable), JSON.stringify(availabilityBody)).toBe(true);
    const create = await postRequest(page, payload, `damoon-race-${randomUUID()}`);
    expect(create.status(), await create.text()).toBe(201);
    const inboxRequest = await waitForRequestInInbox(managerPage, payload.contact.email);
    const results = await Promise.all([
      patchRequestStatus(managerPage, inboxRequest.id, "IN_REVIEW", inboxRequest.version),
      patchRequestStatus(managerPage, inboxRequest.id, "DECLINED", inboxRequest.version),
    ]);
    expect(results.map((response) => response.status()).sort()).toEqual([200, 409]);
  });

  test("Negative: search outside seeded inventory never offers an available room", async () => {
    const c = await newContext(browser);
    guestContexts.push(c);
    const page = await c.newPage();
    const checkIn = new Date();
    checkIn.setUTCDate(checkIn.getUTCDate() + 40);
    const checkOut = new Date(checkIn);
    checkOut.setUTCDate(checkOut.getUTCDate() + 2);
    const payload = faPayload(checkIn.toISOString().slice(0, 10), checkOut.toISOString().slice(0, 10));
    const response = await postAvailability(page, payload);
    expect(response.status()).toBe(200);
    const data = await response.json();
    expect(data.options.some((option) => option.isAvailable)).toBe(false);
  });

  test("Needs action search paginates across real database rows", async () => {
    const { PrismaClient } = await import("@prisma/client");
    const db = new PrismaClient();
    const name = `Pagination ${randomUUID()}`;
    const checkIn = tomorrowISO();
    const checkOut = dayAfterISO(checkIn);
    const rows = Array.from({ length: 51 }, (_, index) => {
      const hash = createHash("sha256").update(randomUUID()).digest("hex");
      return {
        organizationId, propertyId, trackingReferenceHash: hash, idempotencyHash: hash, requestFingerprint: hash,
        checkIn: new Date(`${checkIn}T00:00:00Z`), checkOut: new Date(`${checkOut}T00:00:00Z`),
        adults: 1, children: 0, childAges: [], guestName: name, guestPhone: "+989121234567",
        status: index % 2 ? "IN_REVIEW" : "RECEIVED",
      };
    });
    try {
      await db.hotelGuestBookingRequest.createMany({ data: rows });
      const query = new URLSearchParams({ status: "NEEDS_ACTION", search: name });
      const first = await managerPage.request.get(`${appOrigin}${requestsApi}?${query}`);
      expect(first.status()).toBe(200);
      const page1 = await first.json();
      expect(page1.requests).toHaveLength(50);
      expect(page1.nextCursor).toBeTruthy();
      query.set("cursor", page1.nextCursor);
      const second = await managerPage.request.get(`${appOrigin}${requestsApi}?${query}`);
      expect(second.status()).toBe(200);
      const page2 = await second.json();
      expect(page2.requests).toHaveLength(1);
      expect(page2.nextCursor).toBeNull();
      const combined = [...page1.requests, ...page2.requests];
      expect(new Set(combined.map(row => row.id)).size).toBe(51);
      expect(new Set(combined.map(row => row.status))).toEqual(new Set(["RECEIVED", "IN_REVIEW"]));
      expect(combined.every(row => row.guestName === name)).toBe(true);
      query.delete("cursor");
      query.set("sort", "oldest");
      const oldestPage = await (await managerPage.request.get(`${appOrigin}${requestsApi}?${query}`)).json();
      expect(oldestPage.requests).toHaveLength(50);
      query.set("cursor", oldestPage.nextCursor);
      const lastPage = await (await managerPage.request.get(`${appOrigin}${requestsApi}?${query}`)).json();
      const oldestRows = [...oldestPage.requests, ...lastPage.requests];
      expect(oldestRows).toHaveLength(51);
      expect(new Set(oldestRows.map(row => row.id)).size).toBe(51);
      expect(oldestRows.map(row => `${row.createdAt}:${row.id}`)).toEqual([...oldestRows.map(row => `${row.createdAt}:${row.id}`)].sort());
      await managerPage.goto(`${appOrigin}/en/dashboard/hotel-operations/${organizationId}/${propertyId}/guest-requests`);
      await managerPage.locator('#hotel-request-search').fill(name);
      await managerPage.getByRole('button', { name: 'Search', exact: true }).click();
      const inboxSection = managerPage.locator('section[aria-labelledby="hotel-stay-requests-title"]');
      const firstCard = inboxSection.locator('article').filter({ hasText: name }).first();
      await expect(firstCard).toBeVisible();
      await firstCard.locator('textarea').fill('pagination draft');
      await inboxSection.getByRole('button', { name: 'Load older requests' }).click();
      await expect(inboxSection.getByText('You have an unsaved note. Save it or restore its previous value before continuing.', { exact: true })).toBeVisible();
      await expect(firstCard.locator('textarea')).toHaveValue('pagination draft');
      await firstCard.locator('textarea').fill('');
      await inboxSection.getByRole('button', { name: 'Continue editing' }).click();
    } finally {
      await db.hotelGuestBookingRequest.deleteMany({ where: { organizationId, propertyId, guestName: name } });
      await db.$disconnect();
    }
  });
  test("No reservation or payment created for request-only flow", async () => {
    const listResponse = await getRequestsApi(managerPage);
    expect(listResponse.ok()).toBe(true);
    const listData = await listResponse.json();
    for (const req of listData.requests || []) {
      expect(req.availabilityHint).toBeDefined();
      expect(["AVAILABLE", "UNAVAILABLE", "UNKNOWN"]).toContain(req.availabilityHint);
    }

    const prisma = (await import("@prisma/client")).PrismaClient;
    const client = new prisma();
    try {
      const reservations = await client.hotelReservation.findMany({
        where: { organizationId, propertyId },
        select: { id: true, status: true, createdAt: true },
      });
      expect(reservations.length).toBe(0);

      const holds = await client.hotelBookingHold.findMany({
        where: { organizationId, propertyId },
        select: { id: true, status: true, createdAt: true },
      });
      expect(holds.length).toBe(0);

      const payments = await client.hotelPaymentAllocation.findMany({
        where: { organizationId },
        select: { id: true, kind: true, amountToman: true },
      });
      expect(payments.length).toBe(0);
      expect(await client.paymentRequest.count({ where: { organizationId } })).toBe(0);
    } finally {
      await client.$disconnect();
    }
  });
});

/**
 * FIXTURE ENV CONTRACT (exact required variables):
 * - NODE_ENV=test
 * - DAMOON_E2E_ENABLED=1
 * - DATABASE_URL=postgresql://neondb_owner:...@127.0.0.1/damoon_<unique>
 * - DIRECT_URL=same as DATABASE_URL
 * - DAMOON_APP_URL=http://127.0.0.1:3000 (or vercel preview)
 * - DAMOON_STANDALONE_URL=http://127.0.0.1:8080
 * - DAMOON_PUBLIC_HOST=damoon-hotel.ir (or preview host)
 * - DAMOON_ORGANIZATION_ID=<synthetic damoon org ID>
 * - DAMOON_PROPERTY_ID=<synthetic damoon property ID>
 * - DAMOON_PROPERTY_SLUG=damoon-hotel
 * - DAMOON_MANAGER_USERNAME=<manager user name>
 * - DAMOON_MANAGER_PASSWORD=<manager password>
 * - DAMOON_ROOM_TYPE_SLUG=double (or suite-3-bed, etc.)
 * - DAMOON_RATE_PLAN_CODE=standard-flex (or similar)
 * - DAMOON_FOREIGN_ORGANIZATION_ID=<foreign synthetic org ID>
 * - DAMOON_FOREIGN_PROPERTY_ID=<foreign synthetic property ID>
 * - DAMOON_FOREIGN_HOST=<foreign preview host>
 * - VERCEL_PROTECTION_BYPASS=<bypass token if needed>
 * - DAMOON_FOREIGN_MANAGER_USERNAME=<optional foreign manager>
 * - DAMOON_FOREIGN_MANAGER_PASSWORD=<optional foreign manager pwd>
 *
 * If full criteria cannot be safely implemented in this one file,
 * the strongest executable subset is included above with comments
 * listing the exact fixture env contract.
 */

// The request-only path does not depend on published rates or inventory.
test("manager overview presents scoped setup readiness separately from booking availability", async ({ browser }) => {
  test.setTimeout(60_000);
  failClosed();
  const { context, page } = await loginManager(browser);
  const readinessPath = `/api/organizations/${encodeURIComponent(organizationId)}/hotels/${encodeURIComponent(propertyId)}/readiness`;
  const readiness = {
    contractVersion: 1,
    scope: {
      organization: { id: organizationId, name: "Damoon Hotel", vertical: "HOTEL", effectiveRole: "MANAGER", activeCapabilities: ["HOTEL_BOOKING"] },
      property: { id: propertyId, name: "Damoon Operations", timezone: "Asia/Tehran", environment: "OPERATIONS", environmentSource: "ACTIVE_PROPERTY_DEFAULT" },
    },
    businessDate: "2026-12-01",
    generatedAt: "2026-12-01T10:00:00.000Z",
    sourceAccommodation: { importedRows: 31, matchedDrafts: 31, draftsWithoutSourceMatch: 9 },
    operationalSetup: {
      inventory: { activeRoomTypes: 2, activePhysicalRooms: 1, outOfServicePhysicalRooms: 0, roomTypesWithInventoryForBusinessDate: 1, state: "DAILY_INVENTORY_INCOMPLETE" },
      rates: { activeRatePlans: 0, sourceTariffs: 8, sourceTariffsWithoutConfirmedUnit: 8, transactionEligibleSourceTariffs: 0 },
      amenities: { activePropertyAmenities: 0 },
      website: { activePublishedPages: 0 },
    },
  };
  try {
    await page.route((url) => url.origin === appOrigin && url.pathname === readinessPath, async (route) => {
      expect(route.request().method()).toBe("GET");
      await route.fulfill({ status: 200, json: readiness, headers: { "Cache-Control": "private, no-store" } });
    });
    const responsePromise = page.waitForResponse((response) => new URL(response.url()).pathname === readinessPath);
    await page.goto(`${appOrigin}/fa/dashboard/hotel-operations/${organizationId}/${propertyId}`, { waitUntil: "domcontentloaded" });
    expect((await responsePromise).status()).toBe(200);
    await expect(page.getByRole("heading", { name: "آمادگی راه‌اندازی هتل", exact: true })).toBeVisible();
    const readinessPanel = page.getByRole("region", { name: "آمادگی راه‌اندازی هتل", exact: true });
    await expect(readinessPanel).toContainText("۳۱");
    await expect(readinessPanel).toContainText("۹");
    await expect(readinessPanel).toContainText("نیازمند تکمیل");
    await expect(readinessPanel).toContainText("این اطلاعات تکمیل تنظیمات را نشان می‌دهد و به‌تنهایی به معنی امکان رزرو، فروش یا پرداخت نیست.");
    await expect(readinessPanel).toContainText("۰");
    const draftsLink = readinessPanel.getByRole("link", { name: "بازبینی پیش‌نویس واحدها", exact: true });
    await expect(draftsLink).toHaveAttribute("href", new RegExp(`/hotel-operations/${organizationId}/${propertyId}/accommodations/units$`));
    await expect(readinessPanel.getByRole("link", { name: "مدیریت واحدهای اقامتی", exact: true })).toHaveAttribute("href", new RegExp(`/hotel-operations/${organizationId}/${propertyId}/accommodations/units$`));
    await expect(readinessPanel.getByRole("link", { name: "مدیریت نرخ‌ها و تعرفه‌ها", exact: true })).toHaveAttribute("href", new RegExp(`/hotel-operations/${organizationId}/${propertyId}/accommodations/rates$`));
    await expect(readinessPanel.getByRole("link", { name: "مدیریت انواع واحدهای اقامتی", exact: true })).toHaveAttribute("href", new RegExp(`/hotel-operations/${organizationId}/${propertyId}/accommodations/types$`));
    await draftsLink.click();
    await expect(page).toHaveURL(new RegExp(`/hotel-operations/${organizationId}/${propertyId}/accommodations/units$`));
  } finally {
    await context.close();
  }
});

test('inventory-free request reaches reception and tracks without creating a booking', async ({ browser }) => {
  test.setTimeout(120_000);
  failClosed();
  const { PrismaClient } = await import('@prisma/client');
  const db = new PrismaClient();
  const property = await db.hotelProperty.findUniqueOrThrow({ where: { id: propertyId }, select: { operationalMode: true } });
  const before = await Promise.all([db.hotelBookingHold.count({where:{organizationId,propertyId}}), db.hotelReservation.count({where:{organizationId,propertyId}})]);
  await db.hotelProperty.update({ where: { id: propertyId }, data: { operationalMode: 'REQUEST_ONLY' } });
  const context = await newContext(browser);
  const page = await context.newPage();
  const manager = await loginManager(browser);
  await manager.page.clock.install();
  await manager.page.reload({ waitUntil: "domcontentloaded" });
  const guestName = `CI coordination ${randomUUID()}`;
  try {
    const checkIn = tomorrowISO();
    const checkOut = dayAfterISO(checkIn);
    const query = new URLSearchParams({ room: 'studio-suite', checkIn, checkOut, adults: '2', guests: '2', children: '0' });
    for (const locale of ['fa','en','ar']) {
      for (const viewport of [{width:375,height:800},{width:1280,height:800}]) {
        await page.setViewportSize(viewport);
        await page.goto(`${standaloneUrl.origin}/${locale}/contact?${query}`, {waitUntil:'domcontentloaded'});
        await expect(page.locator('[data-coordination-request]')).toBeVisible();
      }
    }
    await page.goto(`${standaloneUrl.origin}/en/contact?${query}`, {waitUntil:'domcontentloaded'});
    await page.locator('[data-coordination-request] [name=fullName]').fill(guestName);
    await page.locator('[data-request-adult-name]').fill('CI coordination companion');
    await page.locator('[data-coordination-request] [name=phone]').fill('+989121234567');
    const requestPromise = page.waitForRequest(req => req.url().endsWith('/api/hotel/v1/requests') && req.method() === 'POST');
    const responsePromise = page.waitForResponse(res => res.url().endsWith('/api/hotel/v1/requests') && res.request().method() === 'POST');
    await page.locator('[data-coordination-request] button').click();
    const sent = await requestPromise;
    const response = await responsePromise;
    expect(response.status()).toBe(201);
    const received = await response.json();
    expect(received.reference).toBeTruthy();
    expect(sent.postDataJSON().preferredCategory).toBe('studio-suite');
    expect(sent.postDataJSON().guestNames).toEqual([guestName, 'CI coordination companion']);
    const replay = await postRequest(page, sent.postDataJSON(), sent.headers()['idempotency-key']);
    expect(replay.status()).toBe(200);
    expect((await replay.json()).reference).toBe(received.reference);
    const inbox = await getRequestsApi(manager.page);
    expect(inbox.status()).toBe(200);
    const entry = (await inbox.json()).requests.find(r => r.guestName === guestName);
    expect(entry?.preferredCategory).toBe('studio-suite');
    for (const [locale, category] of [['fa', 'سوئیت استودیو'], ['en', 'Studio Suite'], ['ar', 'جناح استوديو']]) {
      await manager.page.goto(`${appOrigin}/${locale}/dashboard/hotel-operations/${organizationId}/${propertyId}/guest-requests`);
      const card = manager.page.locator('section[aria-labelledby="hotel-stay-requests-title"] article').filter({ hasText: guestName });
      await expect(card).toBeVisible();
      await expect(card).toContainText(category);
      await expect(card).toContainText(({fa:'در انتظار پیگیری — زمان از دریافت',en:'Awaiting attention — time since received',ar:'بانتظار المتابعة — الوقت منذ الاستلام'})[locale]);
      await expect(card.locator('time')).toHaveAttribute('datetime', entry.createdAt);
      await expect(card).toContainText(({fa:'جدید و بررسی‌نشده',en:'New and unreviewed',ar:'جديد ولم يُراجع'})[locale]);
      await expect(card.getByRole('button', { name: 'بررسی دوباره موجودی' })).toHaveCount(0);
      await expect(card.locator(`select option[value="OPTION_OFFERED"]`)).toHaveCount(0);
      await expect(card.locator(`select option[value="UNAVAILABLE"]`)).toHaveCount(0);
      const labels = {
        fa: { save: 'ذخیره یادداشت', saving: 'در حال ذخیره…', saved: 'ذخیره شد', unsaved: 'تغییرات ذخیره‌نشده', error: 'ذخیره ناموفق بود؛ متن حفظ شد.', conflict: 'درخواست تغییر کرده است؛ پس از نگهداری متن، فهرست را تازه کنید.' },
        en: { save: 'Save note', saving: 'Saving…', saved: 'Saved', unsaved: 'Unsaved changes', error: 'Could not save; your text is preserved.', conflict: 'This request changed; keep your text and refresh the list.' },
        ar: { save: 'حفظ الملاحظة', saving: 'جارٍ الحفظ…', saved: 'تم الحفظ', unsaved: 'تغييرات غير محفوظة', error: 'تعذر الحفظ؛ تم الاحتفاظ بالنص.', conflict: 'تغير الطلب؛ احتفظ بالنص ثم حدّث القائمة.' },
      }[locale];
      const note = card.locator('textarea');
      const value = `local note ${locale}`;
      await note.fill(value);
      await expect(card.getByText(labels.unsaved, { exact: true })).toBeVisible();
      await manager.page.locator('section[aria-labelledby="hotel-stay-requests-title"] header button').click();
      const draftWarning = { fa: 'یادداشت ذخیره‌نشده دارید. برای ادامه، آن را ذخیره کنید یا به مقدار قبلی برگردانید.', en: 'You have an unsaved note. Save it or restore its previous value before continuing.', ar: 'لديك ملاحظة غير محفوظة. احفظها أو أعدها إلى قيمتها السابقة للمتابعة.' }[locale];
      await expect(manager.page.getByText(draftWarning, { exact: true })).toBeVisible();
      await manager.page.getByRole('button', { name: { fa: 'ادامه ویرایش', en: 'Continue editing', ar: 'متابعة التحرير' }[locale] }).click();
      await expect(note).toHaveValue(value);
      let releaseFailure;
      const failureGate = new Promise(resolve => { releaseFailure = resolve; });
      const patchPath = `**/booking-requests/${entry.id}`;
      const failSave = async route => { await failureGate; await route.fulfill({ status: 500, body: '{}' }); };
      await manager.page.route(patchPath, failSave);
      await card.getByRole('button', { name: labels.save }).click();
      await expect(card.getByRole('button', { name: labels.saving })).toBeDisabled();
      releaseFailure();
      await expect(card.getByText(labels.error, { exact: true })).toBeVisible();
      await expect(note).toHaveValue(value);
      await expect(note).toBeEditable();
      await manager.page.unroute(patchPath, failSave);
      const retry = manager.page.waitForResponse(res => new URL(res.url()).pathname.endsWith(`/${entry.id}`) && res.request().method() === 'PATCH');
      await card.getByRole('button', { name: labels.save }).click();
      expect((await retry).status()).toBe(200);
      await expect(card.getByText(labels.saved, { exact: true })).toBeVisible();
      await note.fill(`unsaved conflict ${locale}`);
      const latest = (await (await getRequestsApi(manager.page)).json()).requests.find(r => r.id === entry.id);
      const otherStaff = await manager.page.request.patch(`${appOrigin}${requestsApi}/${entry.id}`, { headers: { Origin: appOrigin }, data: { expectedVersion: latest.version, managerMessage: `other staff ${locale}` } });
      expect(otherStaff.status()).toBe(200);
      const conflict = manager.page.waitForResponse(res => new URL(res.url()).pathname.endsWith(`/${entry.id}`) && res.request().method() === 'PATCH');
      await card.getByRole('button', { name: labels.save }).click();
      expect((await conflict).status()).toBe(409);
      await expect(card.getByText(labels.conflict, { exact: true })).toBeVisible();
      await expect(note).toHaveValue(`unsaved conflict ${locale}`);
      const persistedConflict = await db.hotelGuestBookingRequest.findUniqueOrThrow({ where: { id: entry.id }, select: { managerMessage: true } });
      expect(persistedConflict.managerMessage).toBe(`other staff ${locale}`);
    }
    await manager.page.goto(`${appOrigin}/ar/dashboard/hotel-operations/${organizationId}/${propertyId}/guest-requests`);
    const card = manager.page.locator('section[aria-labelledby="hotel-stay-requests-title"] article').filter({ hasText: guestName });
    const search = manager.page.locator('#hotel-request-search');
    await search.fill(guestName);
    const nameSearch = manager.page.waitForResponse(res => new URL(res.url()).pathname === requestsApi && new URL(res.url()).searchParams.get('search') === guestName);
    await manager.page.getByRole('button', {name:'بحث', exact:true}).click();
    expect((await nameSearch).status()).toBe(200);
    await expect(card).toBeVisible();
    await search.fill('+989121234567');
    const phoneSearch = manager.page.waitForResponse(res => new URL(res.url()).pathname === requestsApi && new URL(res.url()).searchParams.get('search') === '+989121234567');
    await manager.page.getByRole('button', {name:'بحث', exact:true}).click();
    expect((await phoneSearch).status()).toBe(200);
    await expect(card).toBeVisible();
    await manager.page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (value) => { window.__damoonCopiedPhone = value; } } }); });
    await card.getByRole('button', {name:'نسخ الرقم'}).click();
    await expect(card.locator('span[role="status"]')).toContainText('تم نسخ الرقم');
    expect(await manager.page.evaluate(() => window.__damoonCopiedPhone)).toBe('+989121234567');
    await manager.page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('denied'); } } }); });
    await card.getByRole('button', {name:'نسخ الرقم'}).click();
    await expect(card.locator('span[role="status"]')).toContainText('تعذر النسخ');
    await manager.page.bringToFront();
    let autoRefreshCount = 0;
    manager.page.on('request', request => { if (new URL(request.url()).pathname === requestsApi && request.method() === 'GET') autoRefreshCount += 1; });
    let releaseList;
    let listStarted;
    const listGate = new Promise(resolve => { releaseList = resolve; });
    const listIntercepted = new Promise(resolve => { listStarted = resolve; });
    const holdList = async route => { if (route.request().method() === 'GET') { listStarted(); await listGate; } await route.continue(); };
    await manager.page.route(`**/booking-requests?**`, holdList);
    await manager.page.locator('section[aria-labelledby="hotel-stay-requests-title"] header button').click();
    await listIntercepted;
    await card.locator('textarea').fill('Internal test note');
    const delayedListResponse = manager.page.waitForResponse(res => new URL(res.url()).pathname === requestsApi && res.request().method() === 'GET');
    releaseList();
    await delayedListResponse;
    await manager.page.unroute(`**/booking-requests?**`, holdList);
    await expect(card.locator('textarea')).toHaveValue('Internal test note');
    await expect(manager.page.locator('section[aria-labelledby="hotel-stay-requests-title"] header button')).toBeEnabled();
    await card.locator('textarea').press('Tab');
    const warning = manager.page.getByText('لديك ملاحظة غير محفوظة. احفظها أو أعدها إلى قيمتها السابقة للمتابعة.', { exact: true });
    const dismissWarning = async () => { await expect(warning).toBeVisible(); await manager.page.getByRole('button', { name: 'متابعة التحرير' }).click(); await expect(card.locator('textarea')).toHaveValue('Internal test note'); };
    await manager.page.locator('section[aria-labelledby="hotel-stay-requests-title"] header button').click();
    await dismissWarning();
    await manager.page.getByRole('button', { name: 'بحث', exact: true }).click();
    await dismissWarning();
    await manager.page.getByRole('button', { name: 'مسح البحث' }).click();
    await dismissWarning();
    await manager.page.locator('#hotel-request-status-filter').selectOption('CLOSED');
    await dismissWarning();
    await expect(manager.page.locator('#hotel-request-status-filter')).toHaveValue('ALL');
    await manager.page.getByRole('button', { name: 'الطلبات الأقدم أولاً' }).click();
    await dismissWarning();
    autoRefreshCount = 0;
    await manager.page.clock.fastForward(60_001);
    expect(autoRefreshCount).toBe(0);
    await expect(card.locator('textarea')).toHaveValue('Internal test note');
    const noteSaved = manager.page.waitForResponse(res => new URL(res.url()).pathname.endsWith(`/${entry.id}`) && res.request().method() === 'PATCH');
    await card.getByRole('button', { name: 'حفظ الملاحظة' }).click();
    expect((await noteSaved).status()).toBe(200);
    await expect(card.getByText('تم الحفظ', { exact: true })).toBeVisible();
    const savedNote = await db.hotelGuestBookingRequest.findUniqueOrThrow({ where: { id: entry.id }, select: { managerMessage: true, status: true } });
    expect(savedNote).toEqual({ managerMessage: 'Internal test note', status: 'RECEIVED' });
    const trackingAfterNote = await postStatus(page, received.reference, publicHost, received.trackingCode);
    expect(await trackingAfterNote.json()).not.toHaveProperty('managerMessage');
    const updated = manager.page.waitForResponse(res => res.url().endsWith(`/booking-requests/${entry.id}`) && res.request().method() === 'PATCH');
    await card.locator('select').selectOption('IN_REVIEW');
    expect((await updated).status()).toBe(200);
    await expect(card.locator('select')).toBeEnabled();
    const persisted = await db.hotelGuestBookingRequest.findUniqueOrThrow({ where: { id: entry.id }, select: { managerMessage: true, status: true } });
    expect(persisted).toEqual({ managerMessage: 'Internal test note', status: 'IN_REVIEW' });
    const refresh = manager.page.waitForResponse(res => new URL(res.url()).pathname === requestsApi && new URL(res.url()).searchParams.get('search') === '+989121234567' && res.request().method() === 'GET');
    await manager.page.clock.fastForward(60_001);
    expect((await refresh).status()).toBe(200);
    const tracked = await postStatus(page, received.reference, publicHost, received.trackingCode);
    expect(tracked.status()).toBe(200);
    expect((await tracked.json()).status).toBe('IN_REVIEW');
    const foreign = await postStatus(page, received.reference, `${foreignHost}:${standaloneUrl.port}`, received.trackingCode);
    expect(foreign.status()).toBe(404);
    const foreignMutation = await manager.page.request.patch(`${appOrigin}/api/organizations/${foreignOrganizationId}/hotels/${foreignPropertyId}/booking-requests/${entry.id}`, { headers: { Origin: appOrigin }, data: { expectedVersion: 0, managerMessage: 'unauthorized' } });
    expect([401, 403, 404]).toContain(foreignMutation.status());
    const closeRequest = manager.page.waitForResponse(res => new URL(res.url()).pathname.endsWith(`/${entry.id}`) && res.request().method() === 'PATCH');
    await card.locator('select').selectOption('CLOSED');
    expect((await closeRequest).status()).toBe(200);
    await card.locator('textarea').fill('Closed request internal note');
    const closedSave = manager.page.waitForResponse(res => new URL(res.url()).pathname.endsWith(`/${entry.id}`) && res.request().method() === 'PATCH');
    await card.getByRole('button', { name: 'حفظ الملاحظة' }).click();
    expect((await closedSave).status()).toBe(200);
    await expect(card.getByText('تم الحفظ', { exact: true })).toBeVisible();
    const closedRecord = await db.hotelGuestBookingRequest.findUniqueOrThrow({ where: { id: entry.id }, select: { status: true, managerMessage: true } });
    expect(closedRecord).toEqual({ status: 'CLOSED', managerMessage: 'Closed request internal note' });
    expect(await (await postStatus(page, received.reference, publicHost, received.trackingCode)).json()).not.toHaveProperty('managerMessage');
    const activityResponse = manager.page.waitForResponse(res => new URL(res.url()).pathname.endsWith(`/${entry.id}/activity`));
    await card.getByText('سجل النشاط', { exact: true }).click();
    const activity = await activityResponse;
    expect(activity.status()).toBe(200);
    const history = await activity.json();
    expect(history.timezone).toBe('Asia/Tehran');
    expect(history.events.some(event => event.type === 'note')).toBe(true);
    expect(history.events.some(event => event.type === 'status' && event.to === 'CLOSED')).toBe(true);
    expect(history.events.map(event => event.createdAt)).toEqual([...history.events.map(event => event.createdAt)].sort());
    expect(JSON.stringify(history)).not.toContain('Closed request internal note');
    await expect(card.getByText('تم تعديل الملاحظة').first()).toBeVisible();
    const foreignHistory = await manager.page.request.get(`${appOrigin}/api/organizations/${foreignOrganizationId}/hotels/${foreignPropertyId}/booking-requests/${entry.id}/activity`);
    expect([401, 403, 404]).toContain(foreignHistory.status());
    const anonymousHistory = await page.request.get(`${appOrigin}${requestsApi}/${entry.id}/activity`);
    expect([401, 403]).toContain(anonymousHistory.status());
    expect(await Promise.all([db.hotelBookingHold.count({where:{organizationId,propertyId}}), db.hotelReservation.count({where:{organizationId,propertyId}})])).toEqual(before);
  } finally {
    await context.close();
    await manager.context.close();
    await db.hotelProperty.update({ where: { id: propertyId }, data: { operationalMode: property.operationalMode } });
    await db.$disconnect();
  }
});

test("Hotel workspace navigation stays property-scoped and the source review remains on demand", async ({ browser }) => {
  test.setTimeout(90_000);
  failClosed();
  const { context, page } = await loginManager(browser);
  const sourceReads = [];
  const sourceWrites = [];
  let draftVersion = 1;
  let draftAdults = null;
  let adultMappingState = "READY_TO_PREFILL";
  let conflictNextPrefill = true;
  const sourceReviewPath = `/api/organizations/${encodeURIComponent(organizationId)}/hotels/${encodeURIComponent(propertyId)}/draft-accommodations/source-review`;
  const sourceDraftPath = `/api/organizations/${encodeURIComponent(organizationId)}/hotels/${encodeURIComponent(propertyId)}/draft-accommodations/draft-1`;
  try {
    await page.route((url) => url.origin === appOrigin && url.pathname === sourceReviewPath, async (route) => {
      if (route.request().method() !== "GET") {
        await route.fulfill({ status: 405, json: { error: "Method not allowed" } });
        return;
      }
      sourceReads.push(route.request().url());
      await route.fulfill({ status: 200, json: { review: {
        contractVersion: 1,
        scope: { organizationId, propertyId },
        sourceFieldReviewStorage: "AVAILABLE",
        counts: { sourceUnitRecords: 1, matchedDrafts: 1, unmatchedDrafts: 1, sourceTariffs: 1 },
        exceptions: {
          categoryMappingConflicts: 0,
          floorMappingConflicts: 0,
          capacityByField: {
            maxAdults: { READY_TO_PREFILL: adultMappingState === "READY_TO_PREFILL" ? 1 : 0, SOURCE_CANDIDATE: adultMappingState === "SOURCE_CANDIDATE" ? 1 : 0, SOURCE_VALUE_UNAVAILABLE: 0, SOURCE_VALUE_REQUIRES_REVIEW: 0, EXISTING_VALUE_REQUIRES_REVIEW: 0, EXISTING_VALUE_PRESERVED: 0, MANAGER_CONFIRMED: adultMappingState === "MANAGER_CONFIRMED" ? 1 : 0, MANAGER_PROVIDED: 0 },
            maxChildren: { READY_TO_PREFILL: 0, SOURCE_CANDIDATE: 0, SOURCE_VALUE_UNAVAILABLE: 1, SOURCE_VALUE_REQUIRES_REVIEW: 0, EXISTING_VALUE_REQUIRES_REVIEW: 0, EXISTING_VALUE_PRESERVED: 0, MANAGER_CONFIRMED: 0, MANAGER_PROVIDED: 0 },
          },
          bedsManualReview: 1,
          maxOccupancyWithoutDeterministicSource: 1,
          tariffsWithUnconfirmedPricingUnit: 1,
          tariffsNotTransactionEligible: 1,
        },
        sourceUnits: [{
          sourceCode: "A-101", sourceCategoryKey: "double",
          sourceFacts: {
            categoryKey: "double", categoryLabelFa: "اتاق دوتخته", kindAsWritten: "room", floorAsWritten: 1,
            capacityAsWritten: { adults: 2, children: null, extraPersons: null, notePresent: true },
            bedConfigurationAsRead: { double_bed: 1 }, areaSquareMetersAsRead: null,
            windowOrNaturalLightAsWritten: true, westernToiletAsWritten: false, extraServiceAllowedAsPrinted: null,
            sourcePages: { physical: 3, technical: null }, privateNote: "DO_NOT_RENDER_SOURCE_NOTE",
          },
          provenance: { kind: "DAMOON_QUESTIONNAIRE_IMPORT", verificationState: "SOURCE_REVIEWED", operationallyVerified: false },
          activationState: { publicationState: "NOT_PUBLISHED", bookable: false },
          draft: {
            id: "draft-1", version: draftVersion, state: "ACTIVE_DRAFT", category: "double", floor: "1", categoryMapping: "MATCH", floorMapping: "MATCH",
            sourceFieldMappings: {
              maxAdults: { sourceValue: 2, draftValue: draftAdults, state: adultMappingState, canPrefill: adultMappingState === "READY_TO_PREFILL", canConfirm: adultMappingState === "SOURCE_CANDIDATE" },
              maxChildren: { sourceValue: null, draftValue: null, state: "SOURCE_VALUE_UNAVAILABLE", canPrefill: false, canConfirm: false },
              beds: "MANUAL_REVIEW_REQUIRED", maxOccupancy: "NO_DETERMINISTIC_SOURCE",
            },
          },
        }],
        unmatchedDrafts: [{ id: "legacy-1", temporaryCode: "LEGACY-4", category: "legacy", floor: null, version: 1, state: "ACTIVE", reconciliationState: "NO_SOURCE_IMPORT_MATCH" }],
        tariffs: [{ sourceCategory: "double", amountIrr: "12,500,000", currency: "IRR", verificationState: "SOURCE_REVIEWED", activationState: { publicationState: "NOT_PUBLISHED", pricingUnitState: "UNCONFIRMED", transactionEligible: false }, operationalUse: "INFORMATIONAL_SOURCE_ONLY" }],
        privateSourceNote: "DO_NOT_RENDER_PRIVATE_NOTE",
      } } });
    });

    for (const actionPath of ["source-prefill", "source-confirmation"]) {
      await page.route((url) => url.origin === appOrigin && url.pathname === `${sourceDraftPath}/${actionPath}`, async (route) => {
        const requestBody = route.request().postDataJSON();
        sourceWrites.push({ path: new URL(route.request().url()).pathname, body: requestBody });
        expect(requestBody.version).toBe(draftVersion);
        if (actionPath === "source-prefill") {
          expect(requestBody).toEqual({ version: draftVersion });
          if (conflictNextPrefill) {
            conflictNextPrefill = false;
            draftVersion += 1;
            await route.fulfill({ status: 409, json: { error: "Draft changed" } });
            return;
          }
          draftVersion += 1;
          draftAdults = 2;
          adultMappingState = "SOURCE_CANDIDATE";
        } else {
          expect(requestBody).toEqual({ version: draftVersion, fields: ["maxAdults"] });
          draftVersion += 1;
          adultMappingState = "MANAGER_CONFIRMED";
        }
        await route.fulfill({ status: 200, json: { draft: {
          id: "draft-1", version: draftVersion, temporaryCode: "A-101", category: "double", floor: "1",
          layout: null, description: null, estimatedMinGuests: null, estimatedMaxGuests: null,
          maxAdults: draftAdults, maxChildren: null, maxOccupancy: null, beds: null, promotedRoomId: null, promotedAt: null,
        } } });
      });
    }

    const selectorResponse = page.waitForResponse((response) => new URL(response.url()).pathname === `/api/organizations/${encodeURIComponent(organizationId)}/hotels/dashboard-properties`);
    await page.goto(`${appOrigin}/fa/dashboard/hotel-operations/${organizationId}/${propertyId}/accommodation-drafts`, { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(new RegExp(`/hotel-operations/${organizationId}/${propertyId}/accommodations/units$`));
    const selector = await (await selectorResponse).json();
    expect(selector.scope.organization.id).toBe(organizationId);
    expect(selector.scope.properties).toHaveLength(2);
    const operationsProperty = selector.scope.properties.find((item) => item.environment === "OPERATIONS");
    const selectedProperty = selector.scope.properties.find((item) => item.id === propertyId);
    const trainingProperty = selector.scope.properties.find((item) => item.slug === "damoon-demo");
    expect(operationsProperty).toBeTruthy();
    expect(selectedProperty).toBeTruthy();
    expect(trainingProperty).toBeTruthy();

    const sidebar = page.getByRole("navigation", { name: "ناوبری داشبورد", exact: true });
    const hotelHeading = sidebar.getByRole("heading", { name: "هتل", exact: true });
    await expect(hotelHeading).toBeVisible();
    const hotelGroup = hotelHeading.locator("xpath=..");
    const hotelItems = (await hotelGroup.getByRole("link").allTextContents()).map((label) => label.trim());
    expect(hotelItems).toEqual([
      "وضعیت امروز", "درخواست‌های مهمان",
      "تنظیم درخواست مهمان", "واحدهای اقامتی", "انواع واحدهای اقامتی", "مرکز رزروها",
      "مدیریت رسانه هتل",
    ]);
    await expect(hotelGroup.getByRole("link", { name: "عملیات هتل", exact: true })).toHaveCount(0);
    await expect(hotelGroup.getByRole("link", { name: "استودیو وب‌سایت هتل", exact: true })).toHaveCount(0);
    await expect(hotelGroup.getByRole("link", { name: "مدیریت رسانه هتل", exact: true })).toHaveAttribute("href", /\/hotel-operations\/[^/]+\/[^/]+\/media$/);
    for (const hidden of ["فعال‌سازی کسب‌وکار", "اعتبار کسب‌وکار", "استودیو وب‌سایت", "مرکز واردسازی", "مرکز خروجی", "استودیوی خلاقیت", "کد QR"]) {
      await expect(sidebar.getByText(hidden, { exact: true })).toHaveCount(0);
    }
    for (const preserved of ["اعضا", "تنظیمات", "تنظیمات سازمان"]) await expect(sidebar.getByText(preserved, { exact: true })).toBeVisible();
    await expect(page.getByText("اعلان مرورگر برای مدیران فروشگاه", { exact: true })).toHaveCount(0);

    const propertyTabs = page.getByRole("navigation", { name: "انتخاب ملک", exact: true });
    await expect(propertyTabs).toHaveCount(0);
    await expect(page.getByRole("link", { name: "دمو", exact: true })).toHaveCount(0);

    const breadcrumb = page.getByRole("navigation", { name: "مسیر صفحه", exact: true });
    await expect(breadcrumb).toContainText(selectedProperty.name);
    await expect(breadcrumb).not.toContainText(organizationId);
    await expect(breadcrumb).not.toContainText(propertyId);

    const disclosure = page.locator("details").filter({ has: page.getByText("اطلاعات منبع و بازبینی پیش‌نویس‌ها", { exact: true }) });
    await expect(disclosure).toBeVisible();
    expect(await disclosure.evaluate((node) => node.open)).toBe(false);
    expect(sourceReads).toHaveLength(0);
    const reviewResponse = page.waitForResponse((response) => new URL(response.url()).pathname === sourceReviewPath && response.request().method() === "GET");
    await disclosure.locator("summary").click();
    expect((await reviewResponse).status()).toBe(200);
    const sourceReadsAfterDisclosure = sourceReads.length;
    expect(sourceReadsAfterDisclosure).toBeGreaterThan(0);
    const section = page.locator("#hotel-draft-accommodations");
    const panel = section.locator("#hotel-draft-source-review");
    await expect(panel).toContainText("اتاق دوتخته");
    await expect(panel).toContainText("12,500,000");
    await expect(panel).toContainText("LEGACY-4");
    await expect(panel).not.toContainText("DO_NOT_RENDER_SOURCE_NOTE");
    await expect(panel).not.toContainText("DO_NOT_RENDER_PRIVATE_NOTE");
    await panel.getByRole("button", { name: "انتقال مقدارهای مجاز به پیش‌نویس", exact: true }).click();
    await expect.poll(() => sourceWrites.length).toBe(1);
    expect(sourceWrites[0]).toEqual({ path: `${sourceDraftPath}/source-prefill`, body: { version: 1 } });
    await expect.poll(() => sourceReads.length).toBeGreaterThan(sourceReadsAfterDisclosure);
    await expect(panel).toContainText("پیش‌نویس و بررسی منبع در حال تازه‌سازی است");
    await expect(panel.getByRole("button", { name: "انتقال مقدارهای مجاز به پیش‌نویس", exact: true })).toBeVisible();
    await panel.getByRole("button", { name: "انتقال مقدارهای مجاز به پیش‌نویس", exact: true }).click();
    await expect.poll(() => sourceWrites.length).toBe(2);
    expect(sourceWrites[1]).toEqual({ path: `${sourceDraftPath}/source-prefill`, body: { version: 2 } });
    await expect(panel).toContainText("مقدارهای مجاز منبع به پیش‌نویس منتقل شد");
    await expect(panel.getByRole("button", { name: "تأیید بزرگسال: 2", exact: true })).toBeVisible();
    await expect(panel.getByRole("button", { name: "تأیید کودک: 0", exact: true })).toHaveCount(0);
    await panel.getByRole("button", { name: "تأیید بزرگسال: 2", exact: true }).click();
    await expect.poll(() => sourceWrites.length).toBe(3);
    expect(sourceWrites[2]).toEqual({ path: `${sourceDraftPath}/source-confirmation`, body: { version: 3, fields: ["maxAdults"] } });
    await expect(panel).toContainText("این نامزد منبع به‌عنوان تأیید مدیر ثبت شد");

    await page.goto(`${appOrigin}/fa/dashboard/hotel-operations/${organizationId}/${trainingProperty.id}/accommodations/units`, { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(new RegExp(`/hotel-operations/${organizationId}/${trainingProperty.id}/accommodations/units$`));
    await expect(page.getByRole("navigation", { name: "انتخاب ملک", exact: true })).toHaveCount(0);
    await expect(page.getByText("این فضای آموزشی از عملیات واقعی هتل جداست.", { exact: true })).toBeVisible();

    await page.goto(`${appOrigin}/fa/dashboard/hotel-operations/${organizationId}/${trainingProperty.id}/rooms`, { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(new RegExp(`/hotel-operations/${organizationId}/${trainingProperty.id}/accommodations/units$`));
    await expect(page.getByText("این فضای آموزشی از عملیات واقعی هتل جداست.", { exact: true })).toBeVisible();

    await page.goto(`${appOrigin}/fa/dashboard/hotel-operations/${organizationId}/${trainingProperty.id}/accommodation-drafts`, { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(new RegExp(`/hotel-operations/${organizationId}/${trainingProperty.id}/accommodations/units$`));
    await expect(page.getByText("این فضای آموزشی از عملیات واقعی هتل جداست.", { exact: true })).toBeVisible();

    await sidebar.getByRole("link", { name: "مرکز رزروها", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/hotel-operations/${organizationId}/${trainingProperty.id}/reservations$`));
    await expect(page.getByRole("navigation", { name: "انتخاب ملک", exact: true })).toHaveCount(0);
    await page.goto(`${appOrigin}/fa/dashboard/hotel-operations/${organizationId}/${operationsProperty.id}/reservations`, { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(new RegExp(`/hotel-operations/${organizationId}/${operationsProperty.id}/reservations$`));
  } finally {
    await context.close();
  }
});
