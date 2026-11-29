import assert from "node:assert/strict";
import { test } from "node:test";
import { customerRefundRequestInput, merchantRefundActionInput } from "@/lib/retail/refunds.server";

test("Retail refund request input trims and bounds the customer reason", () => {
  assert.equal(customerRefundRequestInput.parse({ reason: "  Size was not right  " }).reason, "Size was not right");
  assert.equal(customerRefundRequestInput.safeParse({ reason: "no" }).success, false);
  assert.equal(customerRefundRequestInput.safeParse({ reason: "r".repeat(501) }).success, false);
  assert.equal(customerRefundRequestInput.safeParse({ reason: "valid reason", amount: 1 }).success, false);
});

test("merchant refund actions require rejection reason and completed refund reference", () => {
  assert.equal(merchantRefundActionInput.safeParse({ action: "APPROVE" }).success, true);
  assert.equal(merchantRefundActionInput.safeParse({ action: "REJECT" }).success, false);
  assert.equal(merchantRefundActionInput.safeParse({ action: "REJECT", note: "  Duplicate order  " }).success, true);
  assert.equal(merchantRefundActionInput.safeParse({ action: "COMPLETE" }).success, false);
  assert.equal(merchantRefundActionInput.safeParse({ action: "COMPLETE", refundReference: "bank:txn-42/2026" }).success, true);
  assert.equal(merchantRefundActionInput.safeParse({ action: "COMPLETE", refundReference: "ref with spaces" }).success, false);
  assert.equal(merchantRefundActionInput.safeParse({ action: "COMPLETE", refundReference: "r".repeat(121) }).success, false);
});
