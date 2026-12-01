import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { HotelWorkspaceNavigation } from "../../components/hotel-operations/hotel-workspace-navigation";
import { hotelWorkspaceSectionHref, isHotelWorkspaceSidebarItemActive } from "../../lib/hotel/dashboard/workspace-navigation";

test("Hotel workspace shortcuts are localized and stay within the authorized property scope", () => {
  const cases = [
    { locale: "en", direction: "ltr", title: "Hotel workspace", reservation: "Reservation center" },
    { locale: "fa", direction: "rtl", title: "میز کار هتل", reservation: "مرکز رزروها" },
    { locale: "ar", direction: "rtl", title: "مساحة عمل الفندق", reservation: "مركز الحجوزات" },
  ] as const;

  for (const entry of cases) {
    const html = renderToStaticMarkup(createElement(HotelWorkspaceNavigation, {
      locale: entry.locale,
      organizationId: "org / selected",
      propertyId: "property?selected",
    }));

    assert.ok(html.includes(`<nav aria-label="${entry.title}" dir="${entry.direction}"`));
    assert.ok(html.includes(entry.reservation));
    for (const target of [
      "hotel-daily-operations",
      "hotel-stay-requests",
      "hotel-request-reception",
    ]) {
      assert.ok(html.includes(`href="#${target}"`), `${entry.locale} exposes ${target}`);
    }
    assert.ok(html.includes("/org%20%2F%20selected/property%3Fselected/reservations"));
    assert.ok(html.includes(`/org%20%2F%20selected/property%3Fselected/accommodations/units`));
    assert.ok(html.includes(`/org%20%2F%20selected/property%3Fselected/accommodations/types`));
  }
});

test("Accommodation sections stay property-scoped and select only their matching sidebar entry", () => {
  const sections = ["accommodationTypes", "accommodationUnits", "accommodationRates", "accommodationInventory"] as const;
  const paths = sections.map((section) => hotelWorkspaceSectionHref("fa", "org / selected", "property?selected", section));

  assert.deepEqual(paths.map((path) => path.split("/").slice(-1)[0]), ["types", "units", "rates", "inventory"]);
  assert.ok(paths.every((path) => path.includes("org%20%2F%20selected/property%3Fselected/accommodations/")));
  assert.equal(isHotelWorkspaceSidebarItemActive(paths[0], "fa", "hotelRooms"), true);
  assert.equal(isHotelWorkspaceSidebarItemActive(paths[0], "fa", "hotelDrafts"), false);
  assert.equal(isHotelWorkspaceSidebarItemActive(paths[1], "fa", "hotelRooms"), false);
  assert.equal(isHotelWorkspaceSidebarItemActive(paths[1], "fa", "hotelDrafts"), true);
});
