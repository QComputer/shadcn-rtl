import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { getHotelStaffDashboardOperationalProperties, HotelStaffReceptionShortcut } from "@/components/hotel-operations/hotel-staff-dashboard";
import { getHotelWorkspaceSelectorProperties } from "@/components/hotel-operations/hotel-property-workspace";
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

test("Hotel workspace selectors and staff dashboard hide Training properties, including an all-Training empty state", () => {
  const parsed = readHotelStaffDashboardProperties(response, organizationId);
  assert.ok(parsed);
  const staffVisible = getHotelStaffDashboardOperationalProperties(parsed.scope.properties);
  assert.deepEqual(staffVisible.map(({ id }) => id), ["operations-property"]);
  assert.deepEqual(getHotelStaffDashboardOperationalProperties([parsed.scope.properties[1]]), []);

  const workspaceProperties = parsed.scope.properties.map(({ id, name, environment }) => ({ id, name, environment }));
  assert.deepEqual(getHotelWorkspaceSelectorProperties(workspaceProperties).map(({ id }) => id), ["operations-property"]);
  assert.deepEqual(getHotelWorkspaceSelectorProperties([workspaceProperties[1]]), []);
});

test("staff reception shortcut is localized and points only to the selected property queue", () => {
  const property = response.scope.properties[1];
  const cases = [
    { locale: "fa", label: "رفتن به صف پذیرش", direction: "rtl" },
    { locale: "en", label: "Open reception queue", direction: "ltr" },
    { locale: "ar", label: "فتح قائمة الاستقبال", direction: "rtl" },
  ] as const;

  for (const entry of cases) {
    const html = renderToStaticMarkup(createElement(HotelStaffReceptionShortcut, {
      organizationId: "org / selected",
      property,
      locale: entry.locale,
    }));

    assert.ok(html.includes(entry.label), `${entry.locale} exposes the reception action`);
    assert.ok(html.includes(`href="/${entry.locale}/dashboard/hotel-operations/org%20%2F%20selected/training-property/reservations"`));
    assert.ok(html.includes('min-h-11'));
  }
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
