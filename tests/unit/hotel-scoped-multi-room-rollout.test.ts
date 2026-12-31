import assert from "node:assert/strict";
import { test } from "node:test";
import { isScopedMultiRoomRolloutEnabled } from "@/lib/hotel/services/scoped-multi-room-rollout.server";

const scope = { organizationId: "org-damoon", propertyId: "property-damoon" };
const configured = JSON.stringify([scope]);

test("scoped multi-room rollout requires an exact organization and property pair", () => {
  assert.equal(isScopedMultiRoomRolloutEnabled(scope, configured), true);
  assert.equal(isScopedMultiRoomRolloutEnabled({ ...scope, organizationId: "org-other" }, configured), false);
  assert.equal(isScopedMultiRoomRolloutEnabled({ ...scope, propertyId: "property-other" }, configured), false);
  assert.equal(isScopedMultiRoomRolloutEnabled({ organizationId: "", propertyId: scope.propertyId }, configured), false);
});

test("missing and malformed configuration fails closed", () => {
  for (const value of ["", "invalid", "null", "[]", "{}", JSON.stringify([scope, { organizationId: "org-other" }]),
    JSON.stringify([{ ...scope, extra: true }]), JSON.stringify([{ ...scope, propertyId: "*" }])]) {
    assert.equal(isScopedMultiRoomRolloutEnabled(scope, value), false);
  }
});
