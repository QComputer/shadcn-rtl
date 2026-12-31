import assert from "node:assert/strict";
import { before, mock, test } from "node:test";
import { NextRequest } from "next/server";

let rateResult: { allowed: boolean; storeUnavailable: boolean; retryAfterSeconds: number } = { allowed: true, storeUnavailable: false, retryAfterSeconds: 0 };
let tenant: { id: string; organizationId: string } | null = { id: "tenant-1", organizationId: "org-1" };
let requestRow: { id: string; trackingCode: string; status: string; paymentMethod: string; propertyId: string } | null = {
  id: "request-1", trackingCode: "123456", status: "RECEIVED", paymentMethod: "BANK_TRANSFER", propertyId: "property-1",
};
let payment: { id: string; organizationId: string; requestId: string; method: string; status: string; receiptKey: string | null } | null = {
  id: "payment-1", organizationId: "org-1", requestId: "request-1", method: "BANK_TRANSFER", status: "SUBMITTED", receiptKey: null,
};
let updateCount = 1;
let storageError: Error | null = null;
let receiptBytes = Buffer.from("private image");
let receiptType = "image/png";
const calls: Array<{ name: string; args: unknown[] }> = [];
class TestApiError extends Error { constructor(public status: number, message: string) { super(message); } }

const prisma = {
  hotelGuestBookingRequest: {
    findFirst: async (args: unknown) => { calls.push({ name: "request.findFirst", args: [args] }); return requestRow; },
  },
  hotelGuestRequestPayment: {
    findFirst: async (args: unknown) => { calls.push({ name: "payment.findFirst", args: [args] }); return payment; },
    updateMany: async (args: unknown) => { calls.push({ name: "payment.updateMany", args: [args] }); return { count: updateCount }; },
    count: async (args: unknown) => { calls.push({ name: "payment.count", args: [args] }); return 0; },
  },
  $transaction: async <T>(callback: (tx: { $queryRaw: (query: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>; hotelGuestRequestPayment: typeof prisma.hotelGuestRequestPayment }) => Promise<T>) => callback({
    $queryRaw: async () => [{ acquired: true }],
    hotelGuestRequestPayment: prisma.hotelGuestRequestPayment,
  }),
};

mock.module("@/lib/api-guards", { namedExports: {
  ApiError: TestApiError,
  jsonError: (error: unknown) => Response.json({ error: error instanceof TestApiError ? error.message : "Internal server error" }, { status: error instanceof TestApiError ? error.status : 500 }),
  requireSameOriginMutation: (request: Request) => { if (request.headers.get("origin") !== new URL(request.url).origin) throw new TestApiError(403, "Cross-origin request rejected"); },
} });
mock.module("@/lib/db-runtime", { namedExports: { prisma } });
mock.module("@/lib/hotel/services/hotel-publication.service", { namedExports: {
  resolveHotelTenantForHost: async (_host: string | null) => { calls.push({ name: "resolveTenant", args: [_host] }); return tenant; },
} });
mock.module("@/lib/hotel/guest-request-rate-limit.server", { namedExports: {
  checkHotelGuestRequestRateLimit: async () => { calls.push({ name: "rateLimit", args: [] }); return rateResult; },
} });
mock.module("@/lib/hotel/offline-payments/receipt-storage.server", { namedExports: {
  storeHotelPaymentReceipt: async (organizationId: string, buffer: Buffer, contentType: string) => {
    calls.push({ name: "storeReceipt", args: [organizationId, buffer, contentType] });
    if (storageError) throw storageError;
    return "11111111-1111-4111-8111-111111111111.png";
  },
  readHotelPaymentReceipt: async (organizationId: string, key: string) => {
    calls.push({ name: "readReceipt", args: [organizationId, key] });
    if (storageError) throw storageError;
    return { buffer: receiptBytes, contentType: receiptType };
  },
  removeHotelPaymentReceipt: async (organizationId: string, key: string) => { calls.push({ name: "removeReceipt", args: [organizationId, key] }); },
  hotelPaymentReceiptLockId: () => BigInt(1),
  hasPrivateHotelPaymentReceipt: async () => true,
} });
mock.module("@/lib/hotel/tracking-display-code", { namedExports: {
  normalizeTrackingDisplayCode: (value: string) => /^[0-9]{6}$/.test(value.trim()) ? value.trim() : null,
  assertTrackingDisplayCode: (stored: string, input: string) => stored === input,
} });
mock.module("@/lib/security/bounded-json", { namedExports: {
  readBoundedJson: async (request: Request) => request.json(),
} });

let POST: typeof import("../../app/api/hotel/v1/requests/payments/[paymentId]/receipt/route").POST;
let GET: typeof import("../../app/api/hotel/v1/requests/payments/[paymentId]/receipt/route").GET;
before(async () => {
  ({ POST, GET } = await import("../../app/api/hotel/v1/requests/payments/[paymentId]/receipt/route"));
});

const params = { params: Promise.resolve({ paymentId: "payment-1" }) };
function reset() {
  rateResult = { allowed: true, storeUnavailable: false, retryAfterSeconds: 0 };
  tenant = { id: "tenant-1", organizationId: "org-1" };
  requestRow = { id: "request-1", trackingCode: "123456", status: "RECEIVED", paymentMethod: "BANK_TRANSFER", propertyId: "property-1" };
  payment = { id: "payment-1", organizationId: "org-1", requestId: "request-1", method: "BANK_TRANSFER", status: "SUBMITTED", receiptKey: null };
  updateCount = 1;
  storageError = null;
  receiptBytes = Buffer.from("private image");
  receiptType = "image/png";
  calls.length = 0;
}
function uploadRequest(options: { origin?: string; type?: string; size?: number; fields?: Array<[string, string]> } = {}) {
  const body = new FormData();
  for (const [name, value] of options.fields ?? []) body.append(name, value);
  body.append("reference", "ref-" + "x".repeat(44));
  body.append("trackingCode", "123456");
  body.append("receipt", new File([new Uint8Array(options.size ?? 8)], "receipt.png", { type: options.type ?? "image/png" }));
  return new NextRequest("https://app.example/api/receipt", {
    method: "POST",
    headers: { origin: options.origin ?? "https://app.example" },
    body,
  });
}
function getRequest(options: { reference?: string; trackingCode?: string } = {}) {
  const url = new URL("https://app.example/api/receipt");
  if (options.reference) url.searchParams.set("reference", options.reference);
  if (options.trackingCode) url.searchParams.set("trackingCode", options.trackingCode);
  return new NextRequest(url.toString(), {
    method: "GET",
    headers: { origin: "https://app.example" },
  });
}

test("same-origin guard and missing credentials fail closed", async () => {
  reset();
  assert.equal((await POST(uploadRequest({ origin: "https://attacker.example" }), params)).status, 403);
  assert.equal(calls.some((call) => call.name === "storeReceipt"), false);
});

test("runtime rate limit and tenant resolution fail closed", async () => {
  reset();
  rateResult = { allowed: false, storeUnavailable: false, retryAfterSeconds: 5 };
  assert.equal((await POST(uploadRequest(), params)).status, 429);
  reset();
  rateResult = { allowed: true, storeUnavailable: true, retryAfterSeconds: 0 };
  assert.equal((await POST(uploadRequest(), params)).status, 503);
  reset();
  tenant = null;
  assert.equal((await POST(uploadRequest(), params)).status, 404);
  assert.equal(calls.some((call) => call.name === "storeReceipt"), false);
});

test("tracking credentials resolve the request and gate payment access", async () => {
  reset();
  requestRow = null;
  assert.equal((await POST(uploadRequest(), params)).status, 404);
  assert.equal(calls.some((call) => call.name === "storeReceipt"), false);

  reset();
  requestRow = { ...requestRow!, trackingCode: "654321" };
  assert.equal((await POST(uploadRequest(), params)).status, 404);
  assert.equal(calls.some((call) => call.name === "storeReceipt"), false);
});

test("guest upload attaches a private receipt to a submitted payment", async () => {
  reset();
  const response = await POST(uploadRequest(), params);
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { attached: true });
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const updateCall = calls.find((call) => call.name === "payment.updateMany")?.args[0] as { where: { receiptKey: string | null }; data: { receiptKey: string } };
  assert.equal(updateCall.data.receiptKey, "11111111-1111-4111-8111-111111111111.png");
  assert.equal(updateCall.where.receiptKey, null);
});

test("only a submitted payment without an existing receipt can receive one", async () => {
  for (const invalid of [
    { ...payment!, status: "VERIFIED" },
    { ...payment!, receiptKey: "existing-key.png" },
  ]) {
    reset();
    payment = invalid;
    const denied = await POST(uploadRequest(), params);
    assert.ok([404, 409].includes(denied.status));
    assert.equal(calls.some((call) => call.name === "storeReceipt"), false);
  }
});

test("multipart size and type limits reject before private storage", async () => {
  reset();
  assert.equal((await POST(uploadRequest({ size: 5 * 1024 * 1024 + 1 }), params)).status, 413);
  assert.equal((await POST(uploadRequest({ type: "image/gif" }), params)).status, 415);
  assert.equal(calls.some((call) => call.name === "storeReceipt"), false);
});

test("storage failure returns sanitized error without payment state changes", async () => {
  reset();
  storageError = new Error("persistent storage internal path secret");
  const failed = await POST(uploadRequest(), params);
  assert.equal(failed.status, 500);
  const failedBody = await failed.text();
  assert.doesNotMatch(failedBody, /internal path|secret/i);
  assert.equal(calls.some((call) => call.name === "payment.updateMany"), false);
});

test("database no-op triggers receipt cleanup", async () => {
  reset();
  updateCount = 0;
  const conflict = await POST(uploadRequest(), params);
  assert.equal(conflict.status, 409);
  assert.equal(calls.some((call) => call.name === "payment.updateMany"), true);
  assert.equal(calls.some((call) => call.name === "removeReceipt"), true);
});

test("guest download requires valid credentials and existing receipt", async () => {
  reset();
  payment = { ...payment!, receiptKey: "11111111-1111-4111-8111-111111111111.png" };
  const downloaded = await GET(getRequest({ reference: "ref-" + "x".repeat(44), trackingCode: "123456" }), params);
  assert.equal(downloaded.status, 200);
  assert.equal(downloaded.headers.get("content-type"), "image/png");
  assert.equal(downloaded.headers.get("cache-control"), "private, no-store");
  assert.equal(downloaded.headers.get("x-content-type-options"), "nosniff");
  assert.equal(await downloaded.text(), "private image");

  reset();
  payment = { ...payment!, receiptKey: null };
  assert.equal((await GET(getRequest({ reference: "ref-" + "x".repeat(44), trackingCode: "123456" }), params)).status, 404);

  reset();
  payment = { ...payment!, receiptKey: "11111111-1111-4111-8111-111111111111.png" };
  requestRow = null;
  assert.equal((await GET(getRequest({ reference: "ref-" + "x".repeat(44), trackingCode: "123456" }), params)).status, 404);
});

test("storage error on download does not reveal receipt key", async () => {
  reset();
  payment = { ...payment!, receiptKey: "11111111-1111-4111-8111-111111111111.png" };
  storageError = new Error("private key path secret");
  const failed = await GET(getRequest({ reference: "ref-" + "x".repeat(44), trackingCode: "123456" }), params);
  assert.equal(failed.status, 500);
  const body = await failed.text();
  assert.doesNotMatch(body, /private key|secret|11111111/i);
});
