import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { HotelDailyMetrics } from "../../components/hotel-operations/hotel-daily-metrics";
import { isHotelDashboardForScope } from "../../components/hotel-operations/hotel-daily-dashboard";
import { refreshMatches } from "../../lib/hotel/management/reservation-center-feedback";

test("daily metrics never reuse a snapshot outside its organization and property scope", () => {
  const dashboard = {
    scope: { organization: { id: "org-a" }, property: { id: "property-a" } },
  } as Parameters<typeof isHotelDashboardForScope>[0];

  assert.equal(isHotelDashboardForScope(dashboard, "org-a", "property-a"), true);
  assert.equal(isHotelDashboardForScope(dashboard, "org-b", "property-a"), false);
  assert.equal(isHotelDashboardForScope(dashboard, "org-a", "property-b"), false);
  assert.equal(isHotelDashboardForScope(null, "org-a", "property-a"), false);
});

test("reservation refresh events only refresh the matching organization and property", () => {
  const scope = { organizationId: "org-a", propertyId: "property-a" };
  assert.equal(refreshMatches(scope, scope), true);
  assert.equal(refreshMatches({ organizationId: "org-b", propertyId: "property-a" }, scope), false);
  assert.equal(refreshMatches({ organizationId: "org-a", propertyId: "property-b" }, scope), false);
  assert.equal(refreshMatches(null, scope), false);
});

test("daily Hotel metrics preserve priority, real zero and training scope in every locale", () => {
  const unavailable = { state: "UNAVAILABLE", reason: "NO_SOURCE", unit: "GUESTS" } as const;
  const cases = [
    { locale: "en", direction: "ltr", arrivals: "Arrivals today", departures: "Departures today", unavailable: "Unavailable", training: "Training property", reservationUnit: "reservations", guestUnit: "guests" },
    { locale: "fa", direction: "rtl", arrivals: "ورودهای امروز", departures: "خروج‌های امروز", unavailable: "در دسترس نیست", training: "محیط آموزشی", reservationUnit: "رزرو", guestUnit: "مهمان" },
    { locale: "ar", direction: "rtl", arrivals: "وصول اليوم", departures: "مغادرة اليوم", unavailable: "غير متاح", training: "منشأة تدريبية", reservationUnit: "حجوزات", guestUnit: "ضيوف" },
  ] as const;

  for (const entry of cases) {
    const props = {
      locale: entry.locale,
      property: { name: "Example Hotel", timezone: "Pacific/Kiritimati", environment: "TRAINING" as const },
      businessDate: "2026-11-30",
      generatedAt: "2026-11-30T12:30:00.000Z",
      roomsHref: `/${entry.locale}/dashboard/hotel-operations/org-a/property-a/accommodations/units`,
      metrics: {
        arrivals: { state: "AVAILABLE", value: 0, unit: "RESERVATIONS", asOf: "2026-11-30", source: "fixture" } as const,
        departures: unavailable,
        inHouse: unavailable,
        outOfService: unavailable,
      },
      onRefresh: () => {},
      refreshing: false,
    };
    const html = renderToStaticMarkup(createElement(HotelDailyMetrics, props));
    assert.ok(html.includes(`dir="${entry.direction}"`));
    assert.ok(html.indexOf(entry.arrivals) < html.indexOf(entry.departures));
    assert.ok(html.includes(`>${new Intl.NumberFormat(entry.locale).format(0)}</bdi>`));
    assert.ok(html.includes(entry.reservationUnit));
    assert.ok(html.includes(entry.guestUnit));
    assert.equal(html.split(`<span>${entry.unavailable}</span>`).length - 1, 3);
    assert.ok(html.includes(entry.training));
    assert.ok(html.includes("<bdi>Pacific/Kiritimati</bdi>"));
    assert.ok(html.includes(new Intl.DateTimeFormat(entry.locale, { dateStyle: "long", timeZone: "UTC" }).format(new Date("2026-11-30T12:00:00Z"))));
    assert.ok(html.includes(entry.locale === "en" ? "Business date" : entry.locale === "ar" ? "تاريخ العمل" : "تاریخ کاری"));
    assert.ok(html.includes(entry.locale === "en" ? "Last received" : entry.locale === "ar" ? "آخر استلام" : "آخرین دریافت"));
    assert.ok(html.includes(entry.locale === "en" ? "Refresh" : entry.locale === "ar" ? "تحديث" : "به‌روزرسانی"));
    assert.ok(html.includes(entry.locale === "en" ? "View rooms and inventory" : entry.locale === "ar" ? "عرض الغرف والمخزون" : "نمای اتاق‌ها و موجودی"));
    assert.ok(html.includes(`href="/${entry.locale}/dashboard/hotel-operations/org-a/property-a/accommodations/units"`));
    const readOnlyMetrics = renderToStaticMarkup(createElement(HotelDailyMetrics, { ...props, roomsHref: undefined }));
    assert.ok(!readOnlyMetrics.includes("View rooms and inventory") && !readOnlyMetrics.includes("نمای اتاق‌ها و موجودی") && !readOnlyMetrics.includes("عرض الغرف والمخزون"));

    const operations = renderToStaticMarkup(createElement(HotelDailyMetrics, {
      ...props,
      property: { ...props.property, environment: "OPERATIONS" },
    }));
    assert.ok(!operations.includes(entry.training));
  }
});
