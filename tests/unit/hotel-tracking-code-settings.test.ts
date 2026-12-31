import test, { mock, before } from "node:test";
import assert from "node:assert/strict";
import { ZodError } from "zod";

class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
const property = { id: "property-a", organizationId: "org-a", trackingCodeLength: 10, updatedAt: new Date("2026-12-20T00:00:00Z") };
let authChecks = 0;
const prisma = {
  hotelProperty: {
    async findFirst() { return null; },
  },
  organizationMember: {
    async findFirst() { return { id: "admin-membership" }; },
  },
};
mock.module("@/lib/db-runtime", { namedExports: { prisma } });
mock.module("@/lib/api-guards", { namedExports: {
  ApiError,
  requireSameOriginMutation() {},
  async requireAuthSession() { return { user: { id: "admin" } }; },
  jsonError(error: unknown) {
    if (error instanceof ZodError) return Response.json({ error: "Invalid request" }, { status: 400 });
    return Response.json({}, { status: error instanceof ApiError ? error.status : 500 });
  },
} });
mock.module("@/lib/hotel/management/api-adapter", { namedExports: {
  managementPrincipal: () => ({ role: "ADMIN", userId: "admin" }),
} });
mock.module("@/lib/hotel/services/booking-context", { namedExports: {
  async authorizeHotelBookingActor(db: unknown, _actor: unknown, org: string, id: string) {
    authChecks++;
    assert.equal(db, prisma, "authorization uses the same client as the route");
    if (org !== property.organizationId || id !== property.id) throw new ApiError(403, "Forbidden");
  },
} });
let patch: typeof import("../../app/api/organizations/[id]/hotels/[propertyId]/tracking-code-settings/route").PATCH;
before(async () => { patch = (await import("../../app/api/organizations/[id]/hotels/[propertyId]/tracking-code-settings/route")).PATCH; });
const request = (trackingCodeLength: number) => new Request("https://hotel.example/settings", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ trackingCodeLength }) }) as import("next/server").NextRequest;

test("tracking settings are fixed to six digits and reject legacy lengths", async () => {
  const revision = property.updatedAt.toISOString();
  const result = await patch(request(6), { params: Promise.resolve({ id: "org-a", propertyId: "property-a" }) });
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { trackingCodeLength: 6 });
  assert.equal(property.trackingCodeLength, 10);
  assert.equal(property.updatedAt.toISOString(), revision);
  const denied = await patch(request(10), { params: Promise.resolve({ id: "org-a", propertyId: "property-a" }) });
  assert.equal(denied.status, 400);
  assert.equal(property.trackingCodeLength, 10);
  assert.equal(property.updatedAt.toISOString(), revision);
  const foreign = await patch(request(6), { params: Promise.resolve({ id: "org-a", propertyId: "property-b" }) });
  assert.equal(foreign.status, 403);
  assert.equal(property.trackingCodeLength, 10);
  assert.equal(property.updatedAt.toISOString(), revision);
  assert.equal(authChecks, 3);
});