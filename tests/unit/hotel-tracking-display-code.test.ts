import test from "node:test";
import assert from "node:assert/strict";
import { assertTrackingDisplayCode, createTrackingDisplayCode, normalizePublicTrackingCode, normalizeTrackingDisplayCode, trackingCodeLengthSchema } from "../../lib/hotel/tracking-display-code";

test("new display codes use exactly six decimal digits regardless of legacy settings", () => {
  for (const length of [6, 8, 10, 12]) {
    const code = createTrackingDisplayCode(length);
    assert.match(code, /^[0-9]{6}$/);
    assert.equal(normalizeTrackingDisplayCode(code), code);
    assert.equal(assertTrackingDisplayCode(code, code), true);
    assert.equal(assertTrackingDisplayCode(code, "000000"), code === "000000");
    assert.equal(assertTrackingDisplayCode(code, "123456"), code === "123456");
    assert.equal(assertTrackingDisplayCode(code, "!!!!!!"), false);
  }
  assert.equal(trackingCodeLengthSchema.safeParse(7).success, false);
  assert.equal(trackingCodeLengthSchema.safeParse(8).success, false);
});

test("public codes normalize mixed digit scripts and preserve leading zeros", () => {
  assert.equal(normalizePublicTrackingCode(" ۰١2۳٤5 "), "012345");
  assert.equal(normalizePublicTrackingCode("000000"), "000000");
  for (const input of ["ABC123", "12345", "1234567", "12 3456", "12345x"]) {
    assert.equal(normalizePublicTrackingCode(input), null);
  }
});

test("display codes are exactly six ASCII digits", () => {
  assert.equal(normalizeTrackingDisplayCode("012345"), "012345");
  assert.equal(normalizeTrackingDisplayCode(" 012345 "), "012345");
  assert.equal(normalizeTrackingDisplayCode("000000"), "000000");
  assert.equal(normalizeTrackingDisplayCode("12345"), null);
  assert.equal(normalizeTrackingDisplayCode("1234567"), null);
  assert.equal(normalizeTrackingDisplayCode("ABC123"), null);
  assert.equal(normalizeTrackingDisplayCode("abc-123"), null);
  assert.equal(normalizeTrackingDisplayCode("١٢٣٤٥٦"), "123456");
});

test("legacy requests may omit the display code but cannot supply an unbound or alphanumeric code", () => {
  assert.equal(assertTrackingDisplayCode(null), true);
  assert.equal(assertTrackingDisplayCode(null, "ABC123"), false);
  assert.equal(assertTrackingDisplayCode("ABC123", "XYZ123"), false);
  assert.equal(assertTrackingDisplayCode("012345", "012345"), true);
  assert.equal(assertTrackingDisplayCode("012345", "012346"), false);
  assert.equal(assertTrackingDisplayCode("012345", "12345"), false);
  assert.equal(assertTrackingDisplayCode("012345", "1234567"), false);
});
