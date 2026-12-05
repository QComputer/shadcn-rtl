import test from "node:test";
import assert from "node:assert/strict";
import { credentialAccountMode } from "../../lib/security/credential-account-mode";

test("organization staff with CUSTOMER global role use team authentication", () => {
  assert.equal(credentialAccountMode("CUSTOMER", true, true), "team");
  assert.equal(credentialAccountMode("CUSTOMER", true, false), "deny");
});
test("customer-only and non-team administrator authentication remain distinct", () => {
  assert.equal(credentialAccountMode("CUSTOMER", false, false), "customer");
  assert.equal(credentialAccountMode("SUPER_ADMIN", false, false), "other");
});
