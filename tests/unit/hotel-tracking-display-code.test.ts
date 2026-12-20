import test from "node:test";
import assert from "node:assert/strict";
import { assertTrackingDisplayCode, createTrackingDisplayCode, normalizePublicTrackingCode, normalizeTrackingDisplayCode, trackingCodeLengthSchema } from "../../lib/hotel/tracking-display-code";

test("new display codes use six decimal digits regardless of legacy settings", () => {
  for (const length of [6, 8, 10, 12]) {
    const code = createTrackingDisplayCode(length);
    assert.match(code, /^\d{6}$/);
    assert.equal(normalizeTrackingDisplayCode(code.toLowerCase()), code);
    assert.equal(assertTrackingDisplayCode(code, code.toLowerCase()), true);
    assert.equal(assertTrackingDisplayCode(code, "!!!!!!"), false);
  }
  assert.equal(trackingCodeLengthSchema.safeParse(7).success, false);
});

test("public codes normalize mixed digit scripts and preserve leading zeros", () => {
  assert.equal(normalizePublicTrackingCode(" ۰١2۳٤5 "), "012345");
  assert.equal(normalizePublicTrackingCode("000000"), "000000");
  for (const input of ["ABC123", "12345", "1234567", "12 3456", "12345x"]) {
    assert.equal(normalizePublicTrackingCode(input), null);
  }
});

test("legacy requests may omit the display code but cannot supply an unbound code", () => {
  assert.equal(assertTrackingDisplayCode(null), true);
  assert.equal(assertTrackingDisplayCode(null, "ABC123"), false);
  assert.equal(assertTrackingDisplayCode("ABC123", "XYZ123"), false);
  assert.equal(normalizeTrackingDisplayCode(" ABC123 "), "ABC123");
  assert.equal(normalizeTrackingDisplayCode("abc-123"), null);
});
