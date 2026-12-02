import assert from "node:assert/strict";
import { test } from "node:test";
import { safeCustomerPhoneLoginCallback } from "../../lib/customer-auth/phone-login-callback";

const origin = "https://damoon-hotel.ir";
const fallback = "/en/dashboard";

test("customer phone sign-in resumes supported same-tenant hotel journeys", () => {
  const stay = "property=damoon-hotel&checkIn=2027-05-10&checkOut=2027-05-13&adults=2&guests=2&children=1&childAges=7";
  const canonicalStay = "property=damoon-hotel&checkIn=2027-05-10&checkOut=2027-05-13&adults=2&guests=2&children=1&childAges=7";
  assert.equal(safeCustomerPhoneLoginCallback(`/en/hotel-reservations/start?${stay}`, "en", origin, fallback), `/en/hotel-reservations/start?${canonicalStay}`);
  assert.equal(safeCustomerPhoneLoginCallback(`${origin}/en/hotel-reservations/start?${stay}`, "en", origin, fallback), `/en/hotel-reservations/start?${canonicalStay}`, "same-origin absolute stay callbacks normalize to the allowlisted relative route");
  assert.equal(safeCustomerPhoneLoginCallback(`/hotel-reservations/start?${stay}`, "fa", origin, "/fa/dashboard"), `/hotel-reservations/start?${canonicalStay}`, "Persian default-locale paths may omit /fa");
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
    "/en/hotel-reservations/start?property=damoon-hotel",
    "/en/hotel-reservations/start?property=damoon-hotel&checkIn=2027-02-31&checkOut=2027-03-02&adults=2&guests=2&children=0",
    "/en/hotel-reservations/start?property=damoon-hotel&checkIn=2027-05-10&checkOut=2027-05-13&adults=2&guests=2&children=0&reservationId=private",
    "/en/hotel-reservations/start?property=damoon-hotel&property=other-hotel&checkIn=2027-05-10&checkOut=2027-05-13&adults=2&guests=2&children=0",
    "/en/hotel-reservations/start?property=damoon-hotel&checkIn=2027-05-10&checkOut=2027-05-13&adults=2&guests=2&children=1&childAges=18",
    "/en/hotel-reservations/start?property=damoon-hotel&checkIn=2027-05-10&checkOut=2027-05-13&adults=2&guests=2&children=0&token=private",
    `${origin}/en/hotel-reservations/start?property=other-hotel&checkIn=2027-05-10&checkOut=2027-05-13&adults=2&guests=2&children=0&quoteId=private`,
    "/en/hotel-reservations/start?property=damoon-hotel&checkIn=2027-05-10&checkOut=2027-05-13&adults=2&guests=3&children=0",
    "/en/hotel-reservations/start?property=damoon-hotel&checkIn=2027-05-10&checkOut=2027-05-13&adults=2&guests=2&children=2&childAges=7",
    "/en/hotel-reservations/start?property=damoon-hotel&checkIn=2027-05-10&checkOut=2027-05-13&adults=2&guests=2&children=0#resume",
    "/en/hotel-reservations/start#token=private",
    "/en/hotel-reservations/%2fother/property",
  ]) {
    assert.equal(safeCustomerPhoneLoginCallback(callback, "en", origin, fallback), fallback, `reject ${callback}`);
  }
});
