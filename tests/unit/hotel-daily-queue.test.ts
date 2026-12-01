import assert from "node:assert/strict";
import test from "node:test";
import { isHotelDailyQueuePage, type HotelDailyQueuePage } from "../../lib/hotel/management/daily-queue";

const arrivals: HotelDailyQueuePage = {
  contractVersion: 1,
  queue: "ARRIVALS",
  businessDate: "2027-08-08",
  timezone: "Asia/Tehran",
  items: [{
    id: "reservation-1",
    reference: "R-100",
    status: "CONFIRMED",
    checkIn: "2027-08-08",
    checkOut: "2027-08-10",
    checkedInAt: null,
    checkedOutAt: null,
    primaryGuest: { fullName: "Guest One" },
    roomType: { id: "room-type-1", name: "Standard" },
    assigned: true,
    currentRoom: { id: "room-1", code: "101" },
  }],
  nextCursor: "opaque-next-page",
};

test("accepts a scoped daily queue page with its opaque keyset cursor", () => {
  assert.equal(isHotelDailyQueuePage(arrivals, "ARRIVALS"), true);
  assert.equal(arrivals.nextCursor, "opaque-next-page");
});

test("rejects queue mismatches, bad business dates, and invalid room assignment projections", () => {
  assert.equal(isHotelDailyQueuePage(arrivals, "DEPARTURES"), false);
  assert.equal(isHotelDailyQueuePage({ ...arrivals, businessDate: "2027-02-31" }, "ARRIVALS"), false);
  assert.equal(isHotelDailyQueuePage({ ...arrivals, items: [{ ...arrivals.items[0], assigned: true, currentRoom: null }] }, "ARRIVALS"), false);
});

test("enforces dashboard-matched date predicates for departures and in-house stays", () => {
  const departure: HotelDailyQueuePage = {
    ...arrivals,
    queue: "DEPARTURES",
    items: [{ ...arrivals.items[0], status: "CHECKED_IN", checkIn: "2027-08-06", checkOut: "2027-08-08", assigned: true }],
  };
  const inHouse: HotelDailyQueuePage = {
    ...arrivals,
    queue: "IN_HOUSE",
    items: [{ ...arrivals.items[0], status: "CHECKED_IN", checkIn: "2027-08-07", checkOut: "2027-08-09", assigned: true }],
  };
  assert.equal(isHotelDailyQueuePage(departure, "DEPARTURES"), true);
  assert.equal(isHotelDailyQueuePage(inHouse, "IN_HOUSE"), true);
  assert.equal(isHotelDailyQueuePage({ ...departure, items: [{ ...departure.items[0], checkOut: "2027-08-09" }] }, "DEPARTURES"), false);
  assert.equal(isHotelDailyQueuePage({ ...inHouse, items: [{ ...inHouse.items[0], checkOut: "2027-08-08" }] }, "IN_HOUSE"), false);
});

test("rejects unsupported contract versions, invalid timezones, and over-limit pages", () => {
  assert.equal(isHotelDailyQueuePage({ ...arrivals, contractVersion: 2 }, "ARRIVALS"), false);
  assert.equal(isHotelDailyQueuePage({ ...arrivals, timezone: "not/a-zone" }, "ARRIVALS"), false);
  assert.equal(isHotelDailyQueuePage({ ...arrivals, items: Array.from({ length: 51 }, () => arrivals.items[0]) }, "ARRIVALS"), false);
});
