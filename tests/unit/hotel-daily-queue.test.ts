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

test("rejects unsupported contract versions, invalid timezones, and over-limit pages", () => {
  assert.equal(isHotelDailyQueuePage({ ...arrivals, contractVersion: 2 }, "ARRIVALS"), false);
  assert.equal(isHotelDailyQueuePage({ ...arrivals, timezone: "not/a-zone" }, "ARRIVALS"), false);
  assert.equal(isHotelDailyQueuePage({ ...arrivals, items: Array.from({ length: 51 }, () => arrivals.items[0]) }, "ARRIVALS"), false);
});
