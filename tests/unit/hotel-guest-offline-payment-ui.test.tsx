import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "node:test";
import {
  HotelGuestOfflinePaymentEntryDetails,
  HotelGuestTransferInstructions,
  parseHotelGuestOfflinePaymentSummary,
} from "../../components/hotel-operations/hotel-guest-offline-payment";

const summary = {
  totalToman: "900",
  paidToman: "300",
  outstandingToman: "600",
};

test("guest offline payment shows optional transfer reference and rejection reason in FA/EN/AR", () => {
  const parsed = parseHotelGuestOfflinePaymentSummary({
    ...summary,
    entries: [{
      id: "transfer-1",
      method: "BANK_TRANSFER",
      status: "REJECTED",
      amountToman: "100",
      bankReference: "TR-12345",
      rejectionReason: "Reference did not match the transfer record.",
    }],
  });
  assert.ok(parsed);
  const entry = parsed.entries[0];
  assert.equal(entry.bankReference, "TR-12345");
  assert.equal(entry.rejectionReason, "Reference did not match the transfer record.");

  const expectedLabels = {
    fa: ["شماره پیگیری واریز", "دلیل رد واریز"],
    en: ["Bank transfer reference", "Reason the transfer was rejected"],
    ar: ["مرجع التحويل المصرفي", "سبب رفض التحويل"],
  };
  for (const locale of ["fa", "en", "ar"] as const) {
    const markup = renderToStaticMarkup(createElement(HotelGuestOfflinePaymentEntryDetails, { entry, locale }));
    assert.match(markup, /TR-12345/);
    assert.match(markup, /Reference did not match the transfer record\./);
    for (const label of expectedLabels[locale]) assert.ok(markup.includes(label), `${locale} renders its localized label: ${label}`);
  }
});

test("legacy and nullable guest payment fields remain valid and render no fabricated details", () => {
  const parsed = parseHotelGuestOfflinePaymentSummary({
    ...summary,
    entries: [{
      id: "legacy-transfer",
      method: "BANK_TRANSFER",
      status: "SUBMITTED",
      amountToman: "100",
      bankReference: null,
      rejectionReason: null,
    }],
  });
  assert.ok(parsed);
  const markup = renderToStaticMarkup(createElement(HotelGuestOfflinePaymentEntryDetails, { entry: parsed.entries[0], locale: "en" }));
  assert.equal(markup, "");

  const legacy = parseHotelGuestOfflinePaymentSummary({
    ...summary,
    entries: [{ id: "legacy", method: "BANK_TRANSFER", status: "SUBMITTED", amountToman: "100" }],
  });
  assert.ok(legacy);
  assert.equal(legacy.entries[0].bankReference, undefined);
  assert.equal(legacy.entries[0].rejectionReason, undefined);
});

test("guest payment summary accepts optional transfer instructions and renders them as escaped preformatted text", () => {
  const parsed = parseHotelGuestOfflinePaymentSummary({
    ...summary,
    transferInstructions: "Pay at Example Bank\nReference: <script>alert(1)</script>",
    entries: [],
  });
  assert.ok(parsed);
  assert.equal(parsed.transferInstructions, "Pay at Example Bank\nReference: <script>alert(1)</script>");
  for (const locale of ["fa", "en", "ar"] as const) {
    const markup = renderToStaticMarkup(createElement(HotelGuestTransferInstructions, { instructions: parsed.transferInstructions, locale }));
    assert.match(markup, /whitespace-pre-wrap/);
    assert.match(markup, /&lt;script&gt;/);
    assert.doesNotMatch(markup, /<script>/);
  }
  assert.equal(parseHotelGuestOfflinePaymentSummary({ ...summary, transferInstructions: "x".repeat(1501), entries: [] }), null);
});
