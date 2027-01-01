import test from "node:test";
import assert from "node:assert/strict";
import { bindingBranchAfter, orderPathIsConfigurable, parseSecureUssdCall } from "../../lib/integrations/inoti-ussd/secure-call-parser";

const orderPath = "6655*87788778";
const bindingPath = "6655*87788778*5";

test("order menu, prompt and lookup use the full platform prefix", () => {
  assert.deepEqual(parseSecureUssdCall(orderPath, orderPath, null), { kind: "menu" });
  assert.deepEqual(parseSecureUssdCall(`${orderPath}*1`, orderPath, null), { kind: "prompt", command: "1" });
  assert.deepEqual(parseSecureUssdCall(`${orderPath}*4`, orderPath, null), { kind: "prompt", command: "4" });
  assert.deepEqual(parseSecureUssdCall(`${orderPath}*1*123456`, orderPath, null), { kind: "lookup", command: "1", trackingCode: "123456" });
  assert.deepEqual(parseSecureUssdCall(`${orderPath}*4*654321`, orderPath, null), { kind: "lookup", command: "4", trackingCode: "654321" });
});

test("binding call consumes the binding prefix and a 15-digit code", () => {
  assert.deepEqual(parseSecureUssdCall(`${bindingPath}*012345678901234`, orderPath, bindingPath), { kind: "binding", code: "012345678901234" });
  assert.deepEqual(parseSecureUssdCall(bindingPath, orderPath, bindingPath), { kind: "bindingMenu" });
  assert.equal(parseSecureUssdCall(`${bindingPath}*01234567890123`, orderPath, bindingPath).kind, "invalid");
});

test("legacy single-segment order path still works", () => {
  assert.deepEqual(parseSecureUssdCall("6655*1*123456", "6655", null), { kind: "lookup", command: "1", trackingCode: "123456" });
  assert.deepEqual(parseSecureUssdCall("6655*1", "6655", null), { kind: "prompt", command: "1" });
});

test("rejects unknown commands and malformed tracking tokens", () => {
  assert.equal(parseSecureUssdCall(`${orderPath}*9`, orderPath, null).kind, "invalid");
  assert.equal(parseSecureUssdCall(`${orderPath}*1*12*34`, orderPath, null).kind, "invalid");
  assert.equal(parseSecureUssdCall(`${orderPath}*1*12345678901234567890123456789012345678901234567890123456789012345`, orderPath, null).kind, "invalid");
});

test("order path validation and binding branch extraction", () => {
  assert.equal(orderPathIsConfigurable(orderPath), true);
  assert.equal(orderPathIsConfigurable("6655"), true);
  assert.equal(orderPathIsConfigurable("abc"), false);
  assert.equal(orderPathIsConfigurable("6655*87788778*"), false);
  assert.equal(bindingBranchAfter(orderPath, bindingPath), "5");
  assert.equal(bindingBranchAfter("6655", bindingPath), null);
  assert.equal(bindingBranchAfter(orderPath, null), null);
});