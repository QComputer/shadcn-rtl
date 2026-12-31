import assert from "node:assert/strict";
import { before, mock, test } from "node:test";
import { NextRequest } from "next/server";

let rateResult: { allowed: boolean; storeUnavailable: boolean; retryAfterSeconds: number } = { allowed: true, storeUnavailable: false, retryAfterSeconds: 0 };
let tenant: { id: string; organizationId: string } | null = { id: "tenant-1", organizationId: "org-1" };
let requestRow: { id: string; trackingCode: string; status: string; paymentMethod: string; propertyId: string } | null = {
  id: "request-1", trackingCode: "123456", status: "RECEIVED", paymentMethod: "BANK_TRANSFER", propertyId: "property-1",
};
let serviceResult: { outcome: string; entry: { id: string; status: string; amountRial: bigint; bankReference?: string; receiptAttached?: boolean } | undefined } = {
  outcome: "APPLIED",
  entry: { id: "entry-1", status: "SUBMITTED", amountRial: BigInt(1000000) },
};
let serviceShouldThrow: Error | null = null;
const calls: Array<{ name: string; args: unknown[] }> = [];
class TestApiError extends Error { constructor(public status: number, message: string) { super(message); } }

const prisma = {
  hotelGuestBookingRequest: {
    findFirst: async (args: unknown) => { calls.push({ name: "request.findFirst", args: [args] }); return requestRow; },
  },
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
mock.module("@/lib/hotel/guest-request-payments/service", { namedExports: {
  createHotelGuestRequestPaymentService: () => ({
    submitBankTransfer: async (input: unknown) => {
      if (serviceShouldThrow) throw serviceShouldThrow;
      const inp = input as { bankReference: string | null; receiptPending: boolean };
      if (!inp.bankReference && !inp.receiptPending) return { outcome: "INVALID_INPUT", entry: undefined };
      calls.push({ name: "submitBankTransfer", args: [input] });
      return serviceResult;
    },
    verifyBankTransfer: async () => { calls.push({ name: "verifyBankTransfer", args: [] }); return serviceResult; },
    rejectBankTransfer: async () => { calls.push({ name: "rejectBankTransfer", args: [] }); return serviceResult; },
  }),
  hasPermission: () => true,
} });
mock.module("@/lib/hotel/guest-request-payments/prisma-repository", { namedExports: {
  createPrismaHotelGuestRequestPaymentRepository: (value: unknown) => { calls.push({ name: "createRepository", args: [value] }); return {}; },
} });
mock.module("@/lib/hotel/tracking-display-code", { namedExports: {
  normalizeTrackingDisplayCode: (value: string) => /^[0-9]{6}$/.test(value.trim()) ? value.trim() : null,
  assertTrackingDisplayCode: (stored: string, input: string) => stored === input,
} });
mock.module("@/lib/security/bounded-json", { namedExports: {
  readBoundedJson: async (request: Request) => request.json(),
} });
mock.module("@/lib/auth", { namedExports: {
  auth: async () => ({ user: { id: "guest-1" } }),
} });

let POST: typeof import("../../app/api/hotel/v1/requests/payments/route").POST;
before(async () => {
  POST = (await import("../../app/api/hotel/v1/requests/payments/route")).POST;
});

const reference = "ref-" + "x".repeat(44);
const params = {};
function reset() {
  rateResult = { allowed: true, storeUnavailable: false, retryAfterSeconds: 0 };
  tenant = { id: "tenant-1", organizationId: "org-1" };
  requestRow = { id: "request-1", trackingCode: "123456", status: "RECEIVED", paymentMethod: "BANK_TRANSFER", propertyId: "property-1" };
  serviceResult = { outcome: "APPLIED", entry: { id: "entry-1", status: "SUBMITTED", amountRial: BigInt(1000000) } };
  serviceShouldThrow = null;
  calls.length = 0;
}
function request(body: unknown = { reference, trackingCode: "123456", amountRial: "1000000", bankReference: "trace-1", idempotencyKey: "key-0001" }, origin = "https://app.example") {
  return new NextRequest("https://app.example/api/hotel/v1/requests/payments", {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("same-origin guard and missing body fail closed", async () => {
  reset();
  assert.equal((await POST(request(undefined, "https://attacker.example"), params)).status, 403);
  assert.equal(calls.length, 0);
});

test("rate limit and tenant resolution fail closed", async () => {
  reset();
  rateResult = { allowed: false, storeUnavailable: false, retryAfterSeconds: 5 };
  assert.equal((await POST(request(), params)).status, 429);
  reset();
  rateResult = { allowed: true, storeUnavailable: true, retryAfterSeconds: 0 };
  assert.equal((await POST(request(), params)).status, 503);
  reset();
  tenant = null;
  assert.equal((await POST(request(), params)).status, 404);
  assert.equal(calls.some((call) => call.name === "submitBankTransfer"), false);
});

test("tracking credentials resolve the request and gate payment eligibility", async () => {
  reset();
  requestRow = null;
  assert.equal((await POST(request(), params)).status, 404);
  assert.equal(calls.some((call) => call.name === "submitBankTransfer"), false);

  reset();
  requestRow = { ...requestRow!, trackingCode: "654321" };
  assert.equal((await POST(request(), params)).status, 404);

  reset();
  requestRow = { ...requestRow!, paymentMethod: "PAY_AT_HOTEL" };
  assert.equal((await POST(request(), params)).status, 400);
  assert.equal(calls.some((call) => call.name === "submitBankTransfer"), false);

  reset();
  requestRow = { ...requestRow!, status: "CONFIRMED" };
  assert.equal((await POST(request(), params)).status, 400);
  assert.equal(calls.some((call) => call.name === "submitBankTransfer"), false);
});

test("valid submission creates a SUBMITTED payment report", async () => {
  reset();
  const response = await POST(request(), params);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.outcome, "APPLIED");
  assert.equal(body.entry.id, "entry-1");
  assert.equal(body.entry.status, "SUBMITTED");
  const input = calls.find((call) => call.name === "submitBankTransfer")?.args[0] as { idempotencyKey: string; amountRial: bigint; bankReference: string | null; receiptPending: boolean };
  assert.equal(input.idempotencyKey, "key-0001");
  assert.equal(input.amountRial, BigInt(1000000));
  assert.equal(input.bankReference, "trace-1");
  assert.equal(input.receiptPending, false);
});

test("bank reference and receipt pending are passed through", async () => {
  reset();
  const response = await POST(request({ reference, trackingCode: "123456", amountRial: "500000", bankReference: "trace-123", receiptPending: true, idempotencyKey: "key-0002" }), params);
  assert.equal(response.status, 200);
  const input = calls.find((call) => call.name === "submitBankTransfer")?.args[0] as { bankReference: string | null; receiptPending: boolean; amountRial: bigint };
  assert.equal(input.bankReference, "trace-123");
  assert.equal(input.receiptPending, true);
  assert.equal(input.amountRial, BigInt(500000));
});

test("receipt-only submission with no bank reference is accepted", async () => {
  reset();
  const response = await POST(request({ reference, trackingCode: "123456", amountRial: "500000", bankReference: null, receiptPending: true, idempotencyKey: "key-0003" }), params);
  assert.equal(response.status, 200);
  const input = calls.find((call) => call.name === "submitBankTransfer")?.args[0] as { bankReference: string | null };
  assert.equal(input.bankReference, null);
});

test("validation rejects missing bank reference and no receipt pending", async () => {
  reset();
  const response = await POST(request({ reference, trackingCode: "123456", amountRial: "500000", bankReference: null, receiptPending: false, idempotencyKey: "key-0004" }), params);
  assert.equal(response.status, 409);
  assert.equal(calls.some((call) => call.name === "submitBankTransfer"), false);
});

test("service outcomes map to correct HTTP statuses", async () => {
  reset();
  serviceResult = { outcome: "NOT_FOUND", entry: undefined };
  assert.equal((await POST(request(), params)).status, 404);
  reset();
  serviceResult = { outcome: "UNAUTHORIZED", entry: undefined };
  assert.equal((await POST(request(), params)).status, 403);
  reset();
  serviceResult = { outcome: "INVALID_AMOUNT", entry: undefined };
  assert.equal((await POST(request(), params)).status, 409);
  reset();
  serviceResult = { outcome: "DUPLICATE_REFERENCE", entry: undefined };
  assert.equal((await POST(request(), params)).status, 409);
  reset();
  serviceResult = { outcome: "REPLAY", entry: { id: "entry-1", status: "SUBMITTED", amountRial: BigInt(1000000) } };
  const replayed = await POST(request(), params);
  assert.equal(replayed.status, 200);
  assert.equal((await replayed.json()).outcome, "REPLAY");
});

test("error responses are sanitized", async () => {
  reset();
  serviceShouldThrow = new Error("DATABASE_URL=secret; Prisma stack trace");
  const failed = await POST(request(), params);
  assert.equal(failed.status, 500);
  const failedBody = await failed.text();
  assert.deepEqual(JSON.parse(failedBody), { error: "Internal server error" });
  assert.doesNotMatch(failedBody, /DATABASE_URL|secret|Prisma|stack trace/i);
});
