import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { HotelOperationsOverview } from "@/components/hotel-operations/hotel-operations-overview";

test("manager Operations Overview links directly to the selected property's reservation center in each locale", () => {
  const cases = [
    { locale: "fa", label: "ورود به مرکز رزروها", direction: "rtl" },
    { locale: "en", label: "Open reservation center", direction: "ltr" },
    { locale: "ar", label: "فتح مركز الحجوزات", direction: "rtl" },
  ] as const;

  for (const entry of cases) {
    const html = renderToStaticMarkup(createElement(HotelOperationsOverview, {
      locale: entry.locale,
      organizationId: "org / selected",
      propertyId: "property?selected",
      propertyName: "Training Hotel",
    }));

    assert.ok(html.includes(entry.label), `${entry.locale} exposes a reservation-center shortcut`);
    assert.ok(html.includes(`href="/${entry.locale}/dashboard/hotel-operations/org%20%2F%20selected/property%3Fselected/reservations"`));
    assert.ok(html.includes(`dir="${entry.direction}"`));
  }
});
