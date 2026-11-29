import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { customerReturnRequestInput, merchantReturnActionInput } from "@/lib/retail/returns.server";

describe("Retail return request contracts", () => {
  it("trims a customer reason and accepts bounded requested quantities", () => {
    assert.deepEqual(customerReturnRequestInput.parse({ reason: "  Wrong size  ", items: [{ orderItemId: "line-1", quantity: 2 }] }),
      { reason: "Wrong size", items: [{ orderItemId: "line-1", quantity: 2 }] });
  });

  it("rejects empty, duplicate, excessive and unknown customer fields", () => {
    assert.equal(customerReturnRequestInput.safeParse({ reason: "valid reason", items: [] }).success, false);
    assert.equal(customerReturnRequestInput.safeParse({ reason: "valid reason", items: [
      { orderItemId: "line-1", quantity: 1 }, { orderItemId: "line-1", quantity: 1 },
    ] }).success, false);
    assert.equal(customerReturnRequestInput.safeParse({ reason: "valid reason", items: [{ orderItemId: "line-1", quantity: 1001 }] }).success, false);
    assert.equal(customerReturnRequestInput.safeParse({ reason: "valid reason", items: [{ orderItemId: "line-1", quantity: 1 }], refund: true }).success, false);
  });

  it("requires a merchant note to decline and limits restocking to received units", () => {
    assert.equal(merchantReturnActionInput.safeParse({ action: "REJECT" }).success, false);
    assert.equal(merchantReturnActionInput.safeParse({ action: "REJECT", note: "  Inspected; item was not returned  " }).success, true);
    assert.equal(merchantReturnActionInput.safeParse({ action: "COMPLETE", items: [
      { orderItemId: "line-1", receivedQuantity: 1, restockQuantity: 2 },
    ] }).success, false);
    assert.equal(merchantReturnActionInput.safeParse({ action: "COMPLETE", items: [
      { orderItemId: "line-1", receivedQuantity: 1, restockQuantity: 1 },
    ] }).success, true);
  });
});
