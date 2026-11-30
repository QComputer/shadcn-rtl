import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { HotelWorkspaceNavigation } from "../../components/hotel-operations/hotel-workspace-navigation";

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
      "hotel-draft-accommodations",
      "hotel-operational-workspace",
    ]) {
      assert.ok(html.includes(`href="#${target}"`), `${entry.locale} exposes ${target}`);
    }
    assert.ok(html.includes("/org%20%2F%20selected/property%3Fselected/reservations"));
  }
});
