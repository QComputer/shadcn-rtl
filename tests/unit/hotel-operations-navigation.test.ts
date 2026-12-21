import test from "node:test";
import assert from "node:assert/strict";
import { getDashboardRouteAccessDecision, isDashboardNavigationItemVisible, isNavigationItemVisibleForOrganizationContext } from "@/lib/dashboard/navigation-policy";
import { DASHBOARD_NAVIGATION_GROUPS } from "@/lib/dashboard/navigation-policy";
import { checkRouteAccess } from "@/lib/access-control";
import { hotelWorkspaceSectionHref, hotelWorkspaceSidebarHref, isHotelWorkspaceSidebarItemActive } from "@/lib/hotel/dashboard/workspace-navigation";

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

  assert.deepEqual(hotelGroup?.items, [
    "hotelStaffOverview",
    "hotelOperations",
    "hotelWebsite",
    "hotelToday",
    "hotelGuestRequests",
    "hotelRequestSettings",
    "hotelDrafts",
    "hotelRooms",
    "hotelReservations",
    "hotelRoomMedia",
  ]);
  assert.equal(settingsItems.includes("organizationSettings"), true);
  assert.equal(settingsItems.includes("hotelOperations"), false);
  assert.equal(settingsItems.includes("hotelWebsite"), false);

  assert.equal(isDashboardNavigationItemVisible("hotelOperations", "MANAGER", ["HOTEL_BOOKING"]), true);
  assert.equal(isDashboardNavigationItemVisible("hotelOperations", "MANAGER", ["HOTEL_WEBSITE"]), false);
  assert.equal(isDashboardNavigationItemVisible("hotelWebsite", "MANAGER", ["HOTEL_WEBSITE"]), true);
  assert.equal(isDashboardNavigationItemVisible("hotelWebsite", "MANAGER", ["HOTEL_BOOKING"]), false);
  assert.equal(isDashboardNavigationItemVisible("organizationSettings", "MANAGER", []), true);
});

test("Hotel-only sidebar hides generic platform entries without affecting other organization contexts", () => {
  const hidden = ["businessActivation", "reputation", "websiteStudio", "imports", "exports", "creativeStudio", "qrcode"] as const;
  for (const key of hidden) {
    assert.equal(isNavigationItemVisibleForOrganizationContext(key, "MANAGER", ["HOTEL_BOOKING"], "HOTEL"), false, key);
    assert.equal(isNavigationItemVisibleForOrganizationContext(key, "MANAGER", ["SHOP"], "SHOP"), true, key);
    assert.equal(isNavigationItemVisibleForOrganizationContext(key, "MANAGER", ["HOTEL_BOOKING", "SHOP"], "HOTEL"), true, key);
    assert.equal(isNavigationItemVisibleForOrganizationContext(key, "MANAGER", ["HOTEL_BOOKING", "APPOINTMENT"], "HOTEL"), true, key);
  }
  for (const key of ["members", "customerClub", "settings", "organizationSettings"] as const) {
    assert.equal(isNavigationItemVisibleForOrganizationContext(key, "MANAGER", ["HOTEL_BOOKING"], "HOTEL"), true, key);
  }
  assert.equal(isNavigationItemVisibleForOrganizationContext("websiteStudio", "SUPER_ADMIN", ["HOTEL_BOOKING"], null), true);
});

test("Hotel workspace section routes are direct and retain role-specific boundaries", () => {
  const managerOnly = [
    "/today",
    "/guest-requests",
    "/request-settings",
    "/accommodation-drafts",
    "/rooms",
  ];
  for (const suffix of managerOnly) {
    const path = `/fa/dashboard/hotel-operations/org/property${suffix}`;
    assert.equal(getDashboardRouteAccessDecision({ locale: "fa", pathname: path, role: "MANAGER", capabilities: ["HOTEL_BOOKING"] }).isAllowed, true, path);
    assert.equal(getDashboardRouteAccessDecision({ locale: "fa", pathname: path, role: "STAFF", capabilities: ["HOTEL_BOOKING"] }).isAllowed, false, path);
  }
  for (const suffix of ["/today", "/guest-requests", "/request-settings", "/accommodation-drafts", "/rooms", "/reservations"]) {
    const path = `/fa/dashboard/hotel-operations/org/property${suffix}`;
    assert.equal(getDashboardRouteAccessDecision({ locale: "fa", pathname: path, role: "MANAGER", capabilities: [] }).isAllowed, false, path);
  }
});

test("property switching and sidebar navigation preserve the current Hotel workspace section", () => {
  const selected = "/fa/dashboard/hotel-operations/org%2Fid/property%20training/accommodations/units";
  assert.equal(
    hotelWorkspaceSidebarHref(selected, "fa", "hotelReservations", "/hotel-operations"),
    "/fa/dashboard/hotel-operations/org%2Fid/property%20training/reservations",
  );
  assert.equal(
    hotelWorkspaceSectionHref("fa", "org/id", "property training", "drafts"),
    "/fa/dashboard/hotel-operations/org%2Fid/property%20training/accommodations/units",
  );
  assert.equal(
    hotelWorkspaceSectionHref("fa", "org/id", "property training", "rooms"),
    "/fa/dashboard/hotel-operations/org%2Fid/property%20training/accommodations/units",
  );
  assert.equal(isHotelWorkspaceSidebarItemActive(selected, "fa", "hotelDrafts"), true);
  assert.equal(isHotelWorkspaceSidebarItemActive(selected, "fa", "hotelReservations"), false);
  assert.equal(isHotelWorkspaceSidebarItemActive("/fa/dashboard/hotel-website/org/property/requests", "fa", "hotelGuestRequests"), true);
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

test("legacy dashboard access guard recognizes every new property workspace without widening staff access", () => {
  const staff = { userId: "staff", userRole: "STAFF" as const, organizationId: "org" };
  assert.equal(checkRouteAccess("/fa/dashboard/hotel-staff", { ...staff, organizationCapabilities: ["HOTEL_BOOKING"] }).hasAccess, true);
  assert.equal(checkRouteAccess("/fa/dashboard/hotel-staff", { ...staff, organizationCapabilities: [] }).hasAccess, false);
  const operationsPaths = [
    "/dashboard/hotel-operations/org/property/today",
    "/dashboard/hotel-operations/org/property/guest-requests",
    "/dashboard/hotel-operations/org/property/request-settings",
    "/dashboard/hotel-operations/org/property/accommodation-drafts",
    "/dashboard/hotel-operations/org/property/rooms",
    "/dashboard/hotel-operations/org/property/accommodations/types",
    "/dashboard/hotel-operations/org/property/accommodations/units",
    "/dashboard/hotel-operations/org/property/accommodations/rates",
    "/dashboard/hotel-operations/org/property/accommodations/inventory",
  ];
  for (const route of operationsPaths) {
    assert.equal(checkRouteAccess(route, { userId: "manager", userRole: "MANAGER", organizationId: "org", organizationCapabilities: ["HOTEL_BOOKING"] }).hasAccess, true, route);
    assert.equal(checkRouteAccess(route, { userId: "manager", userRole: "MANAGER", organizationId: "org", organizationCapabilities: [] }).hasAccess, false, route);
    assert.equal(checkRouteAccess(route, { userId: "staff", userRole: "STAFF", organizationId: "org", organizationCapabilities: ["HOTEL_BOOKING"] }).hasAccess, false, route);
  }
  assert.equal(checkRouteAccess("/dashboard/hotel-website/org/property/requests", { userId: "manager", userRole: "MANAGER", organizationId: "org", organizationCapabilities: ["HOTEL_WEBSITE"] }).hasAccess, true);
  assert.equal(checkRouteAccess("/dashboard/hotel-website/org/property/requests", { userId: "manager", userRole: "MANAGER", organizationId: "org", organizationCapabilities: ["HOTEL_BOOKING"] }).hasAccess, false);
});

test("prelaunch reset requires an admin role and hotel capability in both dashboard policies", () => {
  const path = "/dashboard/hotel-operations/org/property/test-reset";
  for (const role of ["ADMIN", "SUPER_ADMIN", "MANAGER", "STAFF"] as const) {
    const allowed = role === "ADMIN" || role === "SUPER_ADMIN";
    const context = { userId: "user", userRole: role, organizationId: "org" };
    assert.equal(getDashboardRouteAccessDecision({ locale: "fa", pathname: "/fa" + path, role, capabilities: ["HOTEL_BOOKING"] }).isAllowed, allowed, role);
    assert.equal(checkRouteAccess(path, { ...context, organizationCapabilities: ["HOTEL_BOOKING"] }).hasAccess, allowed, role);
  }
  assert.equal(getDashboardRouteAccessDecision({ locale: "fa", pathname: "/fa" + path, role: "ADMIN", capabilities: [] }).isAllowed, false);
  assert.equal(checkRouteAccess(path, { userId: "user", userRole: "ADMIN", organizationId: "org", organizationCapabilities: [] }).hasAccess, false);
  assert.equal(checkRouteAccess(path, { userId: "user", userRole: "ADMIN", organizationCapabilities: ["HOTEL_BOOKING"] }).hasAccess, false);
});
