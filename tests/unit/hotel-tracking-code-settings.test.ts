import test, { mock, before } from "node:test";
import assert from "node:assert/strict";
import type { Prisma } from "@prisma/client";

class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
const property = { id: "property-a", organizationId: "org-a", trackingCodeLength: 6, updatedAt: new Date("2026-12-20T00:00:00Z") };
let transactionCount = 0;
let authChecks = 0;
const tx = {
  organizationMember: { async findFirst() { return { id: "admin-membership" }; } },
  async $queryRaw(query: Prisma.Sql) {
    assert.match(query.sql, /UPDATE "HotelProperty" SET "trackingCodeLength" = \?/);
    assert.doesNotMatch(query.sql, /updatedAt/);
    const [length, id, org] = query.values;
    if (id !== property.id || org !== property.organizationId) return [];
    property.trackingCodeLength = Number(length);
    return [{ trackingCodeLength: property.trackingCodeLength }];
  },
};
mock.module("@/lib/db-runtime", { namedExports: { prisma: {
  async $transaction(fn: (client: typeof tx) => Promise<unknown>) { transactionCount++; return fn(tx); },
} } });
mock.module("@/lib/api-guards", { namedExports: {
  ApiError,
  requireSameOriginMutation() {},
  async requireAuthSession() { return { user: { id: "admin" } }; },
  jsonError(error: unknown) { return Response.json({}, { status: error instanceof ApiError ? error.status : 500 }); },
} });
mock.module("@/lib/hotel/management/api-adapter", { namedExports: {
  managementPrincipal: () => ({ role: "ADMIN", userId: "admin" }),
} });
mock.module("@/lib/hotel/services/booking-context", { namedExports: {
  async authorizeHotelBookingActor(db: unknown, _actor: unknown, org: string, id: string) {
    authChecks++;
    assert.equal(db, tx, "authorization is rechecked in the transaction");
    if (org !== property.organizationId || id !== property.id) throw new ApiError(403, "Forbidden");
  },
} });
let patch: typeof import("../../app/api/organizations/[id]/hotels/[propertyId]/tracking-code-settings/route").PATCH;
before(async () => { patch = (await import("../../app/api/organizations/[id]/hotels/[propertyId]/tracking-code-settings/route")).PATCH; });
const request = () => new Request("https://hotel.example/settings", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ trackingCodeLength: 10 }) }) as import("next/server").NextRequest;

test("tracking preference preserves the publication revision and denies a mismatched property", async () => {
  const revision = property.updatedAt.toISOString();
  const result = await patch(request(), { params: Promise.resolve({ id: "org-a", propertyId: "property-a" }) });
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { trackingCodeLength: 10 });
  assert.equal(property.updatedAt.toISOString(), revision);
  const denied = await patch(request(), { params: Promise.resolve({ id: "org-a", propertyId: "property-b" }) });
  assert.equal(denied.status, 403);
  assert.equal(property.trackingCodeLength, 10);
  assert.equal(property.updatedAt.toISOString(), revision);
  assert.equal(transactionCount, 2);
  assert.equal(authChecks, 2);
});
