type LegacyPaymentSettings = {
  cardNumber?: string | null;
  paymentMethodInt?: number | null;
  paymentCondition?: boolean | null;
};

// A pending receipt can only be approved by explicitly identifying that receipt.
export function matchesSelectedLegacyReceipt(pendingId: string | null, selectedId?: string) {
  return pendingId ? selectedId === pendingId : selectedId === undefined;
}

export function legacyPaymentMessage(settings: unknown): string {
  const message = (settings as { legacyCheckoutMessage?: unknown } | null)?.legacyCheckoutMessage;
  return typeof message === "string" ? message.trim().slice(0, 500) : "";
}

export function legacyBankTransferEnabled(settings: LegacyPaymentSettings | null | undefined) {
  return Boolean(settings?.cardNumber?.trim() && (settings.paymentMethodInt === 0 || settings.paymentMethodInt === 1));
}

export function isLegacyTransferOrder(method: string | null | undefined, settings: LegacyPaymentSettings | null | undefined) {
  return legacyBankTransferEnabled(settings) &&
    (["BANK_TRANSFER", "CREDIT_CARD", "DEBIT_CARD"].includes(method ?? "") ||
      (method == null && settings?.paymentMethodInt === 1));
}
