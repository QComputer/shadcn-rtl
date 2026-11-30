import assert from "node:assert/strict";
import test from "node:test";
import { getDashboardRouteAccessDecision, isDashboardNavigationItemVisible } from "@/lib/dashboard/navigation-policy";
import { readHotelStaffDashboardProperties, selectHotelStaffDashboardProperty } from "@/lib/hotel/dashboard/staff-properties";

const organizationId = "hotel-org";
const response = {
  contractVersion: 1,
  scope: {
    organization: {
      id: organizationId,
      name: "Example Hotel Group",
      vertical: "HOTEL",
      effectiveRole: "STAFF",
      activeCapabilities: ["HOTEL_BOOKING"],
    },
    properties: [
      { id: "operations-property", name: "City Hotel", slug: "city", timezone: "Asia/Tehran", environment: "OPERATIONS", environmentSource: "ACTIVE_PROPERTY_DEFAULT" },
      { id: "training-property", name: "Training Hotel", slug: "training", timezone: "Asia/Tehran", environment: "TRAINING", environmentSource: "EXISTING_DEMO_MARKER" },
    ],
  },
} as const;

test("STAFF property scope accepts only the matching Hotel organization and read capability", () => {
  assert.deepEqual(readHotelStaffDashboardProperties(response, organizationId)?.scope.properties.map(({ id }) => id), ["operations-property", "training-property"]);
  assert.equal(readHotelStaffDashboardProperties(response, "another-org"), null);
  assert.equal(readHotelStaffDashboardProperties({ ...response, scope: { ...response.scope, organization: { ...response.scope.organization, effectiveRole: "MANAGER" } } }, organizationId), null);
  assert.equal(readHotelStaffDashboardProperties({ ...response, scope: { ...response.scope, organization: { ...response.scope.organization, activeCapabilities: [] } } }, organizationId), null);
  assert.equal(readHotelStaffDashboardProperties({ ...response, scope: { ...response.scope, organization: { ...response.scope.organization, vertical: "SHOP" } } }, organizationId), null);
});

test("property selection is explicit and cannot produce an aggregate or arbitrary first property", () => {
  const parsed = readHotelStaffDashboardProperties(response, organizationId);
  assert.ok(parsed);
  assert.equal(selectHotelStaffDashboardProperty(parsed.scope.properties, ""), null);
  assert.equal(selectHotelStaffDashboardProperty(parsed.scope.properties, "unknown-property"), null);
  assert.equal(selectHotelStaffDashboardProperty(parsed.scope.properties, "training-property")?.environment, "TRAINING");
  assert.equal(selectHotelStaffDashboardProperty(parsed.scope.properties, "operations-property")?.environment, "OPERATIONS");
});

test("STAFF receives only the read-only Hotel dashboard route and sidebar link", () => {
  assert.equal(isDashboardNavigationItemVisible("hotelStaffOverview", "STAFF", ["HOTEL_BOOKING"]), true);
  assert.equal(isDashboardNavigationItemVisible("hotelStaffOverview", "STAFF", []), false);
  assert.equal(isDashboardNavigationItemVisible("hotelStaffOverview", "ADMIN", ["HOTEL_BOOKING"]), false);
  assert.equal(isDashboardNavigationItemVisible("hotelStaffOverview", "SUPER_ADMIN", ["HOTEL_BOOKING"]), false);

  const staff = getDashboardRouteAccessDecision({ locale: "fa", pathname: "/fa/dashboard/hotel-staff", role: "STAFF", capabilities: ["HOTEL_BOOKING"] });
  assert.equal(staff.isAllowed, true);
  assert.equal(staff.requiredCapability, null);
  for (const role of ["ADMIN", "MANAGER", "SUPER_ADMIN"] as const) {
    assert.equal(getDashboardRouteAccessDecision({ locale: "fa", pathname: "/fa/dashboard/hotel-staff", role, capabilities: ["HOTEL_BOOKING"] }).isAllowed, false);
  }
  assert.equal(getDashboardRouteAccessDecision({ locale: "fa", pathname: "/fa/dashboard/hotel-staff", role: "STAFF", capabilities: [] }).isAllowed, false);
});
