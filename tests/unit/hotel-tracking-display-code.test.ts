import test from "node:test";
import assert from "node:assert/strict";
import { assertTrackingDisplayCode, createTrackingDisplayCode, normalizeTrackingDisplayCode, trackingCodeLengthSchema } from "../../lib/hotel/tracking-display-code";

test("display codes use configured lengths and uppercase alphanumeric characters", () => {
  for (const length of [6, 8, 10, 12]) {
    const code = createTrackingDisplayCode(length);
    assert.equal(code.length, length);
    assert.match(code, /^[A-Z0-9]+$/);
    assert.equal(normalizeTrackingDisplayCode(code.toLowerCase()), code);
    assert.equal(assertTrackingDisplayCode(code, code.toLowerCase()), true);
    assert.equal(assertTrackingDisplayCode(code, "!!!!!!"), false);
  }
  assert.equal(trackingCodeLengthSchema.safeParse(7).success, false);
  assert.throws(() => createTrackingDisplayCode(7));
});

test("legacy requests may omit the display code but cannot supply an unbound code", () => {
  assert.equal(assertTrackingDisplayCode(null), true);
  assert.equal(assertTrackingDisplayCode(null, "ABC123"), false);
  assert.equal(assertTrackingDisplayCode("ABC123", "XYZ123"), false);
  assert.equal(normalizeTrackingDisplayCode(" ABC123 "), "ABC123");
  assert.equal(normalizeTrackingDisplayCode("abc-123"), null);
});
