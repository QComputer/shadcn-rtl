import assert from "node:assert/strict";
import { test } from "node:test";
import { isPublicStayWindowAllowed } from "@/lib/hotel/domain/public-stay-window";

const property = { timezone: "Asia/Tehran", minStayNights: 1, maxStayNights: 30 };
const now = new Date("2026-12-21T12:00:00Z");

test("public search and quote share the property-local stay window", () => {
  assert.equal(isPublicStayWindowAllowed(property, "2026-12-20", "2026-12-21", now), false);
  assert.equal(isPublicStayWindowAllowed(property, "2026-12-22", "2026-12-23", now), true);
  assert.equal(isPublicStayWindowAllowed(property, "2026-12-21", "2026-12-22", now), true);
});

test("uses the property day across UTC midnight and enforces stay limits", () => {
  const nearMidnight = new Date("2026-12-20T21:00:00Z");
  assert.equal(isPublicStayWindowAllowed(property, "2026-12-20", "2026-12-21", nearMidnight), false);
  assert.equal(isPublicStayWindowAllowed({ ...property, timezone: "UTC" }, "2026-12-20", "2026-12-21", nearMidnight), true);
  assert.equal(isPublicStayWindowAllowed({ ...property, minStayNights: 2 }, "2026-12-22", "2026-12-23", now), false);
  assert.equal(isPublicStayWindowAllowed({ ...property, maxStayNights: 60 }, "2026-12-22", "2027-01-23", now), false);
});
