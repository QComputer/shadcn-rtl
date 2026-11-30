import test from "node:test";
import assert from "node:assert/strict";
import { getDashboardRouteAccessDecision, isDashboardNavigationItemVisible } from "@/lib/dashboard/navigation-policy";
import { DASHBOARD_NAVIGATION_GROUPS } from "@/lib/dashboard/navigation-policy";
import { checkRouteAccess } from "@/lib/access-control";

test("Hotel operations requires its own capability and a management role at both route policies", () => {
  for (const role of ["ADMIN", "MANAGER"] as const) {
    assert.equal(isDashboardNavigationItemVisible("hotelOperations", role, ["HOTEL_BOOKING"]), true);
    assert.equal(isDashboardNavigationItemVisible("hotelOperations", role, ["HOTEL_WEBSITE"]), false);
    for (const path of ["/hotel-operations", "/hotel-operations/org/property"]) {
      assert.equal(getDashboardRouteAccessDecision({ locale: "fa", pathname: `/fa/dashboard${path}`, role, capabilities: ["HOTEL_BOOKING"] }).isAllowed, true);
      assert.equal(getDashboardRouteAccessDecision({ locale: "fa", pathname: `/fa/dashboard${path}`, role, capabilities: ["HOTEL_WEBSITE"] }).isAllowed, false);
      assert.equal(checkRouteAccess(`/dashboard${path}`, { userId: "manager", userRole: role, organizationId: "org", organizationCapabilities: ["HOTEL_BOOKING"] }).hasAccess, true);
      assert.equal(checkRouteAccess(`/dashboard${path}`, { userId: "manager", userRole: role, organizationId: "org", organizationCapabilities: ["HOTEL_WEBSITE"] }).hasAccess, false);
    }
  }
  assert.equal(isDashboardNavigationItemVisible("hotelOperations", "STAFF", ["HOTEL_BOOKING"]), false);
  assert.equal(isDashboardNavigationItemVisible("hotelOperations", "SUPER_ADMIN", []), true);
});

test("Hotel links have a dedicated capability-filtered group while shared settings stay in their group", () => {
  const hotelGroup = DASHBOARD_NAVIGATION_GROUPS.find((group) => group.key === "hotel");
  const settingsGroup = DASHBOARD_NAVIGATION_GROUPS.find((group) => group.key === "teamAndSettings");
  const settingsItems: readonly string[] = settingsGroup?.items ?? [];

  assert.deepEqual(hotelGroup?.items, ["hotelStaffOverview", "hotelOperations", "hotelWebsite"]);
  assert.equal(settingsItems.includes("organizationSettings"), true);
  assert.equal(settingsItems.includes("hotelOperations"), false);
  assert.equal(settingsItems.includes("hotelWebsite"), false);

  assert.equal(isDashboardNavigationItemVisible("hotelOperations", "MANAGER", ["HOTEL_BOOKING"]), true);
  assert.equal(isDashboardNavigationItemVisible("hotelOperations", "MANAGER", ["HOTEL_WEBSITE"]), false);
  assert.equal(isDashboardNavigationItemVisible("hotelWebsite", "MANAGER", ["HOTEL_WEBSITE"]), true);
  assert.equal(isDashboardNavigationItemVisible("hotelWebsite", "MANAGER", ["HOTEL_BOOKING"]), false);
  assert.equal(isDashboardNavigationItemVisible("organizationSettings", "MANAGER", []), true);
});

test("reservation center dashboard route admits authorized reception roles while preserving hotel capability gating", () => {
  const path = "/fa/dashboard/hotel-operations/org/property/reservations";
  for (const role of ["ADMIN", "MANAGER", "STAFF"] as const) {
    assert.equal(getDashboardRouteAccessDecision({ locale: "fa", pathname: path, role, capabilities: ["HOTEL_BOOKING"] }).isAllowed, true);
    assert.equal(getDashboardRouteAccessDecision({ locale: "fa", pathname: path, role, capabilities: [] }).isAllowed, false);
    assert.equal(checkRouteAccess("/dashboard/hotel-operations/org/property/reservations", { userId: "staff", userRole: role, organizationId: "org", organizationCapabilities: ["HOTEL_BOOKING"] }).hasAccess, true);
  }
  assert.equal(getDashboardRouteAccessDecision({ locale: "fa", pathname: path, role: "STAFF", capabilities: ["HOTEL_WEBSITE"] }).isAllowed, false);
  assert.equal(getDashboardRouteAccessDecision({ locale: "fa", pathname: path, role: "USER", capabilities: ["HOTEL_BOOKING"] }).isAllowed, false);
});
