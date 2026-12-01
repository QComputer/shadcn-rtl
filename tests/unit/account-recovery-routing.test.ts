import assert from "node:assert/strict";
import { test } from "node:test";
import { isCustomDomainApplicationPath, isHotelGuestApplicationPath } from "@/lib/custom-domain-routing";

test("recovery stays on the shared application surface for tenant custom domains", () => {
  for (const path of ["/forgot-password", "/fa/forgot-password", "/en/forgot-password", "/ar/forgot-password"]) {
    assert.equal(isCustomDomainApplicationPath(path), true);
  }
  for (const path of ["/shop", "/shop/product/kids-adidas-100", "/fa/shop", "/forgot-password/unrelated", "/forgot-password-extra"]) {
    assert.equal(isCustomDomainApplicationPath(path), false);
  }
  assert.equal(isCustomDomainApplicationPath("/fa/login"), true);
  assert.equal(isCustomDomainApplicationPath("/fa/dashboard/settings"), true);
});

test("hotel guest accounts use only the explicit reservation routes", () => {
  for (const path of ["/hotel-reservations/org/property", "/fa/hotel-reservations/org/property", "/en/hotel-reservations/org/property", "/ar/hotel-reservations/org/property"]) {
    assert.equal(isHotelGuestApplicationPath(path), true);
  }
  for (const path of ["/hotel-reservations/guest", "/fa/hotel-reservations/guest", "/en/hotel-reservations/guest", "/ar/hotel-reservations/guest"]) {
    assert.equal(isHotelGuestApplicationPath(path), true);
  }
  for (const path of ["/hotel-reservations/start", "/fa/hotel-reservations/start", "/en/hotel-reservations/start", "/ar/hotel-reservations/start", "/hotel-reservations/claims", "/fa/hotel-reservations/claims", "/en/hotel-reservations/claims", "/ar/hotel-reservations/claims"]) {
    assert.equal(isHotelGuestApplicationPath(path), true);
  }
  for (const path of ["/hotel/org/property", "/fa/hotel/org/property", "/en/hotel/org/property", "/ar/hotel/org/property", "/hotel/org-123/property-456", "/en/hotel/org_1/property-2/"]) {
    assert.equal(isHotelGuestApplicationPath(path), true);
  }
  for (const path of ["/hotel-reservations", "/hotel-reservations/org", "/hotel-reservations/start/extra", "/hotel-reservations/org/property/extra", "/hotel-reservations-extra/org/property", "/hotel", "/hotel/org", "/hotel/org/property/extra", "/hotel/org/property/rooms", "/hotel-extra/org/property"]) {
    assert.equal(isHotelGuestApplicationPath(path), false);
  }
});
