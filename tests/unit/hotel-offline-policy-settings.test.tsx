import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "node:test";
import { buildHotelOfflinePolicySettings, HotelOfflinePolicySettings, hotelReservationPolicyEndpoint, hotelOfflineTransferInstructionsEndpoint, normalizeHotelOfflineTransferInstructions, parseHotelOfflineTransferInstructions } from "../../components/hotel-operations/hotel-offline-policy-settings";

test("reservation policy endpoint encodes organization and property identifiers", () => {
  assert.equal(hotelReservationPolicyEndpoint("org/one", "property one"), "/api/organizations/org%2Fone/hotels/property%20one/reservations");
});

test("transfer instructions endpoint is property scoped and parser enforces nullable 1500 character contract", () => {
  assert.equal(hotelOfflineTransferInstructionsEndpoint("org/one", "property one"), "/api/organizations/org%2Fone/hotels/property%20one/offline-transfer-instructions");
  assert.equal(parseHotelOfflineTransferInstructions({ transferInstructions: null }), null);
  assert.equal(parseHotelOfflineTransferInstructions({ transferInstructions: "Bank note" }), "Bank note");
  assert.equal(parseHotelOfflineTransferInstructions({ transferInstructions: "x".repeat(1501) }), undefined);
  assert.equal(parseHotelOfflineTransferInstructions({ nope: "x" }), undefined);
  assert.equal(normalizeHotelOfflineTransferInstructions("  Pay by transfer  \n "), "Pay by transfer");
  assert.equal(normalizeHotelOfflineTransferInstructions(" \n "), null);
});

test("manager settings show the localized bank instruction editor with the agreed limit", () => {
  for (const locale of ["fa", "en", "ar"]) {
    const markup = renderToStaticMarkup(<HotelOfflinePolicySettings organizationId="org" propertyId="property" locale={locale} initialValues={{ manualConfirmationPolicy: "DISABLED", allowedOfflinePaymentMethods: [], minimumVerifiedDepositAmount: null }} />);
    assert.match(markup, /maxLength="1500"/);
    assert.match(markup, locale === "en" ? /Bank transfer instructions/ : locale === "fa" ? /راهنمای واریز بانکی/ : /تعليمات التحويل المصرفي/);
  }
});

test("manager cannot edit or save transfer instructions before the current property GET succeeds", () => {
  const markup = renderToStaticMarkup(<HotelOfflinePolicySettings organizationId="org" propertyId="property" locale="en" apiWired initialValues={{ manualConfirmationPolicy: "DISABLED", allowedOfflinePaymentMethods: [], minimumVerifiedDepositAmount: null }} />);
  assert.match(markup, /<textarea[^>]*disabled=""/);
  assert.match(markup, /<button[^>]*disabled=""[^>]*>Save transfer instructions/);
  assert.doesNotMatch(markup, /value="(?:old|previous property)"/);
});

test("disabled is the fail-closed payload and drops offline methods", () => {
  assert.deepEqual(buildHotelOfflinePolicySettings({ manualConfirmationPolicy: "DISABLED", allowedOfflinePaymentMethods: ["CASH", "BANK_TRANSFER"], minimumVerifiedDepositAmount: "500" }), {
    mode: "RESERVATION", manualConfirmationPolicy: "DISABLED", allowedOfflinePaymentMethods: [], minimumVerifiedDepositAmount: null, pendingPaymentMinutes: 15,
  });
});

test("pending payment deadline defaults to 15 and accepts only bounded whole minutes", () => {
  const base = { manualConfirmationPolicy: "CASH_ON_ARRIVAL" as const, allowedOfflinePaymentMethods: ["CASH"] as Array<"CASH" | "BANK_TRANSFER">, minimumVerifiedDepositAmount: null };
  assert.equal(buildHotelOfflinePolicySettings({ ...base, pendingPaymentMinutes: 4 }), null);
  assert.equal(buildHotelOfflinePolicySettings({ ...base, pendingPaymentMinutes: 10081 }), null);
  assert.equal(buildHotelOfflinePolicySettings({ ...base, pendingPaymentMinutes: 5.5 }), null);
  assert.equal(buildHotelOfflinePolicySettings(base)?.pendingPaymentMinutes, 15);
  assert.equal(buildHotelOfflinePolicySettings({ ...base, pendingPaymentMinutes: 60 })?.pendingPaymentMinutes, 60);
});

test("active policies require an offline method and deposits require a positive integer amount", () => {
  assert.equal(buildHotelOfflinePolicySettings({ manualConfirmationPolicy: "CASH_ON_ARRIVAL", allowedOfflinePaymentMethods: [], minimumVerifiedDepositAmount: null }), null);
  assert.equal(buildHotelOfflinePolicySettings({ manualConfirmationPolicy: "MINIMUM_VERIFIED_DEPOSIT", allowedOfflinePaymentMethods: ["BANK_TRANSFER"], minimumVerifiedDepositAmount: "0" }), null);
  assert.deepEqual(buildHotelOfflinePolicySettings({ manualConfirmationPolicy: "MINIMUM_VERIFIED_DEPOSIT", allowedOfflinePaymentMethods: ["BANK_TRANSFER", "BANK_TRANSFER"], minimumVerifiedDepositAmount: "250000" }), {
    mode: "RESERVATION", manualConfirmationPolicy: "MINIMUM_VERIFIED_DEPOSIT", allowedOfflinePaymentMethods: ["BANK_TRANSFER"], minimumVerifiedDepositAmount: "250000", pendingPaymentMinutes: 15,
  });
});

test("component renders provisional default, role note, and locale direction in fa/en/ar", () => {
  for (const locale of ["fa", "en", "ar"]) {
    const markup = renderToStaticMarkup(<HotelOfflinePolicySettings organizationId="org" propertyId="property" locale={locale} initialValues={{ manualConfirmationPolicy: "DISABLED", allowedOfflinePaymentMethods: [], minimumVerifiedDepositAmount: null }} />);
    assert.match(markup, /role="note"/);
    assert.match(markup, /provisional|موقت|مؤقتة/);
    assert.match(markup, /role="note"/);
    assert.match(markup, locale === "en" ? /dir="ltr"/ : /dir="rtl"/);
    assert.match(markup, /disabled/);
    assert.match(markup, /Pending payment deadline|مهلت پرداخت|مهلة دفع/);
    assert.match(markup, /value="15"/);
  }
});

test("a reloaded component reflects the persisted deadline in fa/en/ar", () => {
  for (const locale of ["fa", "en", "ar"]) {
    const markup = renderToStaticMarkup(<HotelOfflinePolicySettings organizationId="org" propertyId="property" locale={locale} initialValues={{ manualConfirmationPolicy: "CASH_ON_ARRIVAL", allowedOfflinePaymentMethods: ["CASH"], minimumVerifiedDepositAmount: null, pendingPaymentMinutes: 45 }} />);
    assert.match(markup, /value="45"/);
    assert.match(markup, /min="5"/);
    assert.match(markup, /max="10080"/);
  }
});

test("configured policy is described as not confirming a reservation and does not invent bank details", () => {
  const markup = renderToStaticMarkup(<HotelOfflinePolicySettings organizationId="org" propertyId="property" locale="en" initialValues={{ manualConfirmationPolicy: "CASH_ON_ARRIVAL", allowedOfflinePaymentMethods: ["CASH", "BANK_TRANSFER"], minimumVerifiedDepositAmount: null }} />);
  assert.match(markup, /does not confirm a reservation/);
  assert.doesNotMatch(markup, /IBAN|account number|bank details/i);
});

test("policy edits preserve both guest choices and explain the separate POS ledger workflow", () => {
  const guestChoices: Array<"CASH" | "BANK_TRANSFER"> = ["CASH", "BANK_TRANSFER"];
  const initialValues = { manualConfirmationPolicy: "CASH_ON_ARRIVAL" as const, allowedOfflinePaymentMethods: guestChoices, minimumVerifiedDepositAmount: null };
  const edited = buildHotelOfflinePolicySettings({ ...initialValues, pendingPaymentMinutes: 45 });
  assert.deepEqual(edited?.allowedOfflinePaymentMethods, guestChoices);
  assert.equal(edited?.pendingPaymentMinutes, 45);
  const markup = renderToStaticMarkup(<HotelOfflinePolicySettings organizationId="org" propertyId="property" locale="en" initialValues={initialValues} />);
  assert.match(markup, /Authorized managers record POS payments in the reservation ledger/);
  assert.equal((markup.match(/type="checkbox" checked=""/g) ?? []).length, 2);
});
