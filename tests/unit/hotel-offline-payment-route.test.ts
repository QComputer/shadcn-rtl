import assert from "node:assert/strict";
import { before, mock, test } from "node:test";
import { NextRequest } from "next/server";

type Session = { user: { id: string; role: string; organizationId: string | null }; customerContext?: { organizationId: string } } | null;
let session: Session = { user: { id: "staff-1", role: "STAFF", organizationId: "org-1" } };
let bookingAllowed = true;
let reservationExists = true;
let customerIdentityActive = true;
let rawEntries: Array<Record<string, unknown>> = [];
let rawQueryError: Error | null = null;
let posReversalAvailable = false;
let posAvailable = false;
let reservationStatus = "PENDING_PAYMENT";
let instructions: string | null = null;
let serviceResult: unknown = { outcome: "APPLIED", entry: { id: "entry-1", method: "CASH", status: "VERIFIED", amountRial: BigInt(9000001) } };
const calls: Array<{ name: string; args: unknown[] }> = [];

class TestApiError extends Error { constructor(public status: number, message: string) { super(message); } }

const prisma = {
  hotelReservation: {
    findFirst: async (args: unknown) => { calls.push({ name: "reservation.findFirst", args: [args] }); return reservationExists ? { totalAmount: BigInt(9000376), paidAmount: BigInt(9000001), guestCustomerId: "guest-1", status: reservationStatus, currency: "IRR" } : null; },
  },
  customerIdentity: {
    findFirst: async (args: unknown) => { calls.push({ name: "customerIdentity.findFirst", args: [args] }); return customerIdentityActive ? { id: "identity-1" } : null; },
  },
  $queryRaw: async (query: { strings: string[] }) => {
    if (rawQueryError) throw rawQueryError;
    if (query.strings.join("").includes("pg_enum")) return [{ canRecordPos: posAvailable, reversalEnums: posReversalAvailable }];
    return rawEntries;
  },
};

mock.module("@/lib/api-guards", { namedExports: {
  ApiError: TestApiError,
  jsonError: (error: unknown) => Response.json({ error: error instanceof TestApiError ? error.message : "Internal server error" }, { status: error instanceof TestApiError ? error.status : 500 }),
  requireAuthSession: async () => { if (!session) throw new TestApiError(401, "Unauthorized"); return session; },
  requireSameOriginMutation: (request: Request) => { if (request.headers.get("origin") !== new URL(request.url).origin) throw new TestApiError(403, "Cross-origin request rejected"); },
} });
mock.module("@/lib/db-runtime", { namedExports: { prisma } });
mock.module("@/lib/hotel/services/booking-context", { namedExports: {
  authorizeHotelBookingActor: async (...args: unknown[]) => {
    calls.push({ name: "authorizeHotelBookingActor", args });
    const actor = args[1] as { role: string; customerContextVerified?: boolean };
    const organizationId = args[2];
    const propertyId = args[3];
    if (!bookingAllowed || organizationId !== "org-1" || propertyId !== "property-1" || (actor.role === "CUSTOMER" && !actor.customerContextVerified)) {
      throw new TestApiError(403, "Hotel property access denied");
    }
    return { organizationSlug: "synthetic-hotel" };
  },
} });
mock.module("@/lib/hotel/offline-payments/transfer-instructions.server", { namedExports: {
  readHotelTransferInstructions: async () => { calls.push({ name: "readInstructions", args: [] }); return instructions; },
  saveHotelTransferInstructions: async (_db: unknown, scope: unknown, text: string | null) => {
    calls.push({ name: "saveInstructions", args: [scope, text] });
    instructions = text;
  },
} });
mock.module("@/lib/hotel/offline-payments/service", { namedExports: {
  createHotelOfflinePaymentService: () => ({
    recordPos: async (...args: unknown[]) => { calls.push({ name: "recordPos", args }); return serviceResult; },
    recordCash: async (...args: unknown[]) => { calls.push({ name: "recordCash", args }); return serviceResult; },
    verifyBankTransfer: async (...args: unknown[]) => { calls.push({ name: "verifyBankTransfer", args }); return serviceResult; },
    submitBankTransfer: async (...args: unknown[]) => { calls.push({ name: "submitBankTransfer", args }); return serviceResult; },
    rejectBankTransfer: async (...args: unknown[]) => { calls.push({ name: "rejectBankTransfer", args }); return serviceResult; },
    reversePos: async (...args: unknown[]) => { calls.push({ name: "reversePos", args }); return serviceResult; },
    reverseCash: async (...args: unknown[]) => { calls.push({ name: "reverseCash", args }); return serviceResult; },
  }),
} });
mock.module("@/lib/hotel/offline-payments/prisma-repository", { namedExports: {
  createPrismaHotelOfflinePaymentRepository: (value: unknown) => { calls.push({ name: "createRepository", args: [value] }); return {}; },
} });
mock.module("@/lib/security/bounded-json", { namedExports: {
  readBoundedJson: async (request: Request) => request.json(),
} });

let GET: typeof import("../../app/api/organizations/[id]/hotels/[propertyId]/reservations/[reservationId]/offline-payments/route").GET;
let POST: typeof import("../../app/api/organizations/[id]/hotels/[propertyId]/reservations/[reservationId]/offline-payments/route").POST;
let instructionsRoute: typeof import("../../app/api/organizations/[id]/hotels/[propertyId]/offline-transfer-instructions/route");
before(async () => {
  process.env.HOTEL_OPERATIONAL_RESERVATIONS_ENABLED = "1";
  process.env.HOTEL_OFFLINE_PAYMENT_OPERATIONAL_ENABLED = "1";
  ({ GET, POST } = await import("../../app/api/organizations/[id]/hotels/[propertyId]/reservations/[reservationId]/offline-payments/route"));
  instructionsRoute = await import("../../app/api/organizations/[id]/hotels/[propertyId]/offline-transfer-instructions/route");
});

const params = { params: Promise.resolve({ id: "org-1", propertyId: "property-1", reservationId: "reservation-1" }) };
function reset() {
  process.env.HOTEL_OPERATIONAL_RESERVATIONS_ENABLED = "1";
  process.env.HOTEL_OFFLINE_PAYMENT_OPERATIONAL_ENABLED = "1";
  session = { user: { id: "staff-1", role: "STAFF", organizationId: "org-1" } };
  bookingAllowed = true;
  reservationExists = true;
  customerIdentityActive = true;
  rawEntries = [];
  rawQueryError = null;
  posReversalAvailable = false;
  posAvailable = false;
  reservationStatus = "PENDING_PAYMENT";
  instructions = null;
  serviceResult = { outcome: "APPLIED", entry: { id: "entry-1", method: "CASH", status: "VERIFIED", amountRial: BigInt(9000001) } };
  calls.length = 0;
}
function request(body: unknown = { action: "RECORD_CASH", amountRial: "9000001" }, origin = "https://app.example") {
  return new NextRequest("https://app.example/api/offline-payments", {
    method: "POST",
    headers: { origin, "content-type": "application/json", "idempotency-key": "cash-key-0001" },
    body: JSON.stringify(body),
  });
}

test("disabled operational gates block reads and writes before auth or persistence", async () => {
  reset();
  delete process.env.HOTEL_OPERATIONAL_RESERVATIONS_ENABLED;
  assert.equal((await GET(new NextRequest("https://app.example/api/offline-payments"), params)).status, 503);
  process.env.HOTEL_OPERATIONAL_RESERVATIONS_ENABLED = "1";
  delete process.env.HOTEL_OFFLINE_PAYMENT_OPERATIONAL_ENABLED;
  assert.equal((await POST(request(), params)).status, 503);
  assert.equal(calls.length, 0);
});

test("mutation rejects cross-origin requests before authorization or database access", async () => {
  reset();
  const response = await POST(request(undefined, "https://attacker.example"), params);
  assert.equal(response.status, 403);
  assert.equal(calls.length, 0);
});

test("unauthenticated users and guests without the matching tenant context are denied", async () => {
  reset();
  session = null;
  assert.equal((await GET(new NextRequest("https://app.example/api/offline-payments"), params)).status, 401);
  session = { user: { id: "guest-1", role: "CUSTOMER", organizationId: "org-1" }, customerContext: { organizationId: "org-2" } };
  assert.equal((await POST(request(), params)).status, 403);
  assert.equal(calls.some((call) => call.name === "recordCash"), false);
});

test("wrong property authorization stops the request before reservation lookup", async () => {
  reset();
  const wrongPropertyParams = { params: Promise.resolve({ id: "org-1", propertyId: "property-other", reservationId: "reservation-1" }) };
  const response = await POST(request(), wrongPropertyParams);
  assert.equal(response.status, 403);
  assert.equal(calls.some((call) => call.name === "reservation.findFirst"), false);
});

test("role matrix allows staff cash recording and guest transfer submission but restricts verification", async () => {
  reset();
  const recorded = await POST(request(), params);
  assert.equal(recorded.status, 200);
  assert.equal(calls.find((call) => call.name === "recordCash")?.args[0] && (calls.find((call) => call.name === "recordCash")!.args[0] as { actor: { permissions: string[] } }).actor.permissions[0], "hotel:offline-payment:record-cash");
  calls.length = 0;
  const verification = await POST(request({ action: "VERIFY_BANK_TRANSFER", ledgerEntryId: "ledger-1" }), params);
  assert.equal(verification.status, 403);
  assert.equal((await POST(request({ action: "REVERSE_CASH", ledgerEntryId: "ledger-1", reason: "correction" }), params)).status, 403);
  assert.equal(calls.some((call) => call.name === "verifyBankTransfer"), false);

  session = { user: { id: "guest-1", role: "CUSTOMER", organizationId: "org-1" }, customerContext: { organizationId: "org-1" } };
  calls.length = 0;
  const guestTransfer = await POST(request({ action: "SUBMIT_BANK_TRANSFER", amountRial: "9000001", bankReference: "trace-1" }), params);
  assert.equal(guestTransfer.status, 200);
  assert.equal(calls.some((call) => call.name === "submitBankTransfer"), true);
  calls.length = 0;
  const receiptOnly = await POST(request({ action: "SUBMIT_BANK_TRANSFER", amountRial: "9000001", bankReference: null, receiptPending: true }), params);
  assert.equal(receiptOnly.status, 200);
  const submitted = calls.find((call) => call.name === "submitBankTransfer")?.args[0] as { bankReference: string | null; receiptPending: boolean };
  assert.equal(submitted.bankReference, null);
  assert.equal(submitted.receiptPending, true);

  session = { user: { id: "admin-1", role: "ADMIN", organizationId: "org-1" } };
  calls.length = 0;
  const verified = await POST(request({ action: "VERIFY_BANK_TRANSFER", ledgerEntryId: "ledger-1" }), params);
  assert.equal(verified.status, 200);
  assert.equal(calls.some((call) => call.name === "verifyBankTransfer"), true);
  calls.length = 0;
  assert.equal((await POST(request({ action: "REJECT_BANK_TRANSFER", ledgerEntryId: "ledger-1", reason: "not matched" }), params)).status, 200);
  assert.equal((await POST(request({ action: "REVERSE_CASH", ledgerEntryId: "ledger-1", reason: "correction" }), params)).status, 200);
  assert.equal(calls.some((call) => call.name === "rejectBankTransfer"), true);
  assert.equal(calls.some((call) => call.name === "reverseCash"), true);
});

test("GET serializes money and does not expose database failures", async () => {
  reset();
  rawEntries = [{ id: "entry-1", method: "CASH", status: "VERIFIED", amountToman: BigInt(9000001), createdAt: new Date("2026-11-14T10:00:00.000Z"), verifiedAt: null }];
  const response = await GET(new NextRequest("https://app.example/api/offline-payments"), params);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await response.json(), {
    totalRial: "9000376", paidRial: "9000001", outstandingRial: "375",
    entries: [{ id: "entry-1", method: "CASH", status: "VERIFIED", amountRial: "9000001", createdAt: "2026-11-14T10:00:00.000Z", verifiedAt: null }],
  });

  session = { user: { id: "other-guest", role: "CUSTOMER", organizationId: "org-1" }, customerContext: { organizationId: "org-1" } };
  customerIdentityActive = false;
  const notOwner = await GET(new NextRequest("https://app.example/api/offline-payments"), params);
  assert.equal(notOwner.status, 404);

  reset();
  rawQueryError = new Error("DATABASE_URL=secret; Prisma stack trace");
  const failed = await GET(new NextRequest("https://app.example/api/offline-payments"), params);
  assert.equal(failed.status, 500);
  const failedBody = await failed.text();
  assert.deepEqual(JSON.parse(failedBody), { error: "Internal server error" });
  assert.doesNotMatch(failedBody, /DATABASE_URL|secret|Prisma|stack trace/i);
});


test("POS collection requires management and a compatible ledger schema", async () => {
  reset();
  const command = { action: "RECORD_POS", amountRial: "9000001", terminalReference: " POS-fixture " };
  assert.equal((await POST(request(command), params)).status, 403);
  session = { user: { id: "manager-1", role: "MANAGER", organizationId: "org-1" } };
  assert.equal((await POST(request(command), params)).status, 503);
  assert.equal(calls.some(({ name }) => name === "recordPos"), false);
  posAvailable = true;
  serviceResult = { outcome: "APPLIED", entry: { id: "pos-entry", method: "POS", status: "VERIFIED", amountRial: BigInt(9000001) } };
  assert.equal((await POST(request(command), params)).status, 200);
  const input = calls.find(({ name }) => name === "recordPos")?.args[0] as { actor: { permissions: string[] }; terminalReference: string; amountRial: bigint };
  assert.deepEqual(input.actor.permissions, ["hotel:offline-payment:record-pos"]);
  assert.equal(input.terminalReference, "POS-fixture");
  assert.equal(input.amountRial, BigInt(9000001));
});

test("POS correction is restricted to management and fails closed before its migration", async () => {
  reset();
  const reversal = { action: "REVERSE_POS", ledgerEntryId: "pos-entry", reason: "Duplicate terminal entry" };
  assert.equal((await POST(request(reversal), params)).status, 403);
  session = { user: { id: "manager-1", role: "MANAGER", organizationId: "org-1" } };
  posAvailable = true;
  assert.equal((await POST(request(reversal), params)).status, 503);
  assert.equal(calls.some(({ name }) => name === "reversePos"), false);
  posReversalAvailable = true;
  serviceResult = { outcome: "REPLAY", entry: { id: "pos-entry", method: "POS", status: "REVERSED", amountRial: BigInt(9000001) } };
  const response = await POST(request(reversal), params);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).entry.amountRial, "9000001");
  const input = calls.find(({ name }) => name === "reversePos")?.args[0] as { actor: { permissions: string[] }; ledgerEntryId: string; reason: string };
  assert.deepEqual(input.actor.permissions, ["hotel:offline-payment:reverse-pos"]);
  assert.equal(input.ledgerEntryId, reversal.ledgerEntryId);
  assert.equal(input.reason, reversal.reason);
});

test("transfer references and rejection evidence are scoped to management and the reservation owner", async () => {
  reset();
  rawEntries = [
    { id: "bank", method: "BANK_TRANSFER", status: "REJECTED", amountToman: BigInt(10), reference: "fixture-bank-ref", rejectionReason: "Fixture evidence mismatch" },
    { id: "pos", method: "POS", status: "VERIFIED", amountToman: BigInt(15), reference: "fixture-terminal-ref" },
  ];
  const read = async () => (await GET(new NextRequest("https://app.example/api/offline-payments"), params)).json();
  const staff = await read();
  assert.equal(staff.canRecordPos, undefined);
  assert.equal(staff.entries[0].bankReference, undefined);
  assert.equal(staff.entries[0].rejectionReason, undefined);
  assert.equal(staff.entries[1].terminalReference, undefined);
  session = { user: { id: "guest-1", role: "CUSTOMER", organizationId: "org-1" }, customerContext: { organizationId: "org-1" } };
  const owner = await read();
  assert.equal(owner.entries[0].bankReference, "fixture-bank-ref");
  assert.equal(owner.entries[0].rejectionReason, "Fixture evidence mismatch");
  assert.equal(owner.entries[1].terminalReference, undefined);
  session = { user: { id: "manager-1", role: "MANAGER", organizationId: "org-1" } };
  posAvailable = true;
  const manager = await read();
  assert.equal(manager.canRecordPos, true);
  assert.equal(manager.entries[1].terminalReference, "fixture-terminal-ref");
});

test("property transfer instructions are managed privately and shown only for an eligible owned reservation", async () => {
  reset();
  const url = "https://app.example/api/offline-transfer-instructions";
  const save = (transferInstructions: string | null, origin = "https://app.example") => instructionsRoute.PATCH(
    new NextRequest(url, { method: "PATCH", headers: { origin }, body: JSON.stringify({ transferInstructions }) }), params,
  );
  const sample = "Synthetic transfer instructions";
  assert.equal((await save(sample)).status, 403);
  session = { user: { id: "manager-1", role: "MANAGER", organizationId: "org-1" } };
  assert.equal((await save(sample, "https://other.example")).status, 403);
  assert.equal((await save("x".repeat(1501))).status, 400);
  assert.equal(calls.some(({ name }) => name === "saveInstructions"), false);
  const stored = await save(`  ${sample}  `);
  assert.equal(stored.status, 200);
  assert.equal(stored.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await stored.json(), { transferInstructions: sample });
  assert.deepEqual(calls.find(({ name }) => name === "saveInstructions")?.args, [
    { organizationId: "org-1", propertyId: "property-1", organizationSlug: "synthetic-hotel", userId: "manager-1", role: "MANAGER" }, sample,
  ]);
  assert.deepEqual(await (await instructionsRoute.GET(new NextRequest(url), params)).json(), { transferInstructions: sample });
  session = { user: { id: "guest-1", role: "CUSTOMER", organizationId: "org-1" }, customerContext: { organizationId: "org-1" } };
  assert.equal((await instructionsRoute.GET(new NextRequest(url), params)).status, 403);
  const payment = new NextRequest("https://app.example/api/offline-payments");
  assert.equal((await (await GET(payment, params)).json()).transferInstructions, sample);
  reservationStatus = "EXPIRED";
  assert.equal((await (await GET(payment, params)).json()).transferInstructions, undefined);
  customerIdentityActive = false;
  assert.equal((await GET(payment, params)).status, 404);
});
