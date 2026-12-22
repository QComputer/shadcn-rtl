import assert from "node:assert/strict";
import { test } from "node:test";
import { isLegacyTransferOrder, legacyBankTransferEnabled, legacyPaymentMessage, matchesSelectedLegacyReceipt } from "../../lib/legacy-order-payment";

test("bank transfer respects the existing organization payment settings", () => {
  assert.equal(legacyBankTransferEnabled({ cardNumber: "123", paymentMethodInt: 0 }), true);
  assert.equal(legacyBankTransferEnabled({ cardNumber: "123", paymentMethodInt: 1 }), true);
  assert.equal(legacyBankTransferEnabled({ cardNumber: "123", paymentMethodInt: 2 }), false);
  assert.equal(legacyBankTransferEnabled({ cardNumber: " ", paymentMethodInt: 1 }), false);
  assert.equal(isLegacyTransferOrder("CASH", { cardNumber: "123", paymentMethodInt: 0 }), false);
  assert.equal(isLegacyTransferOrder("CASH", { cardNumber: "123", paymentMethodInt: 1 }), false);
  assert.equal(isLegacyTransferOrder("BANK_TRANSFER", { cardNumber: "123", paymentMethodInt: 0 }), true);
  assert.equal(legacyPaymentMessage({ legacyCheckoutMessage: "  پیام  " }), "پیام");
  assert.equal(legacyPaymentMessage(null), "");
});

test("approval identifies the exact pending receipt", () => {
  assert.equal(matchesSelectedLegacyReceipt("receipt-a", "receipt-a"), true);
  assert.equal(matchesSelectedLegacyReceipt("receipt-a"), false);
  assert.equal(matchesSelectedLegacyReceipt("receipt-a", "receipt-b"), false);
  assert.equal(matchesSelectedLegacyReceipt(null, "receipt-a"), false);
  assert.equal(matchesSelectedLegacyReceipt(null), true);
});
