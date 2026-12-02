import assert from "node:assert/strict";
import { test } from "node:test";
import { safeCustomerPhoneLoginCallback } from "../../lib/customer-auth/phone-login-callback";

const origin = "https://damoon-hotel.ir";
const fallback = "/en/dashboard";

test("customer phone sign-in resumes supported same-tenant hotel journeys", () => {
  assert.equal(safeCustomerPhoneLoginCallback("/en/hotel-reservations/start", "en", origin, fallback), "/en/hotel-reservations/start");
  assert.equal(safeCustomerPhoneLoginCallback("/hotel-reservations/start", "fa", origin, "/fa/dashboard"), "/hotel-reservations/start", "Persian default-locale paths may omit /fa");
  assert.equal(safeCustomerPhoneLoginCallback("/en/hotel-reservations/guest", "en", origin, fallback), "/en/hotel-reservations/guest");
  assert.equal(safeCustomerPhoneLoginCallback("/en/hotel-reservations/claims", "en", origin, fallback), "/en/hotel-reservations/claims");
  assert.equal(safeCustomerPhoneLoginCallback("/en/dashboard", "en", origin, fallback), "/en/dashboard");
  assert.equal(safeCustomerPhoneLoginCallback(`${origin}/en/hotel-reservations/org/property`, "en", origin, fallback), "/en/hotel-reservations/org/property", "same-origin absolute callbacks are normalized to a relative path");
});

test("customer phone sign-in rejects cross-tenant, unsupported and credential-bearing callbacks", () => {
  for (const callback of [
    "https://other-hotel.example/en/hotel-reservations/start",
    "//other-hotel.example/en/hotel-reservations/start",
    "/fa/hotel-reservations/start",
    "/en/hotel-reservations/unsupported",
    "/en/login/phone",
    "/en/hotel-reservations/start?checkIn=2027-01-01",
    "/en/hotel-reservations/start#resume",
    "/en/hotel-reservations/start?token=private",
    "/en/hotel-reservations/start#token=private",
    "/en/hotel-reservations/%2fother/property",
  ]) {
    assert.equal(safeCustomerPhoneLoginCallback(callback, "en", origin, fallback), fallback, `reject ${callback}`);
  }
});
