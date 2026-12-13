"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { hotelOfflinePaymentEndpoint, parseHotelOfflinePaymentSummary, type HotelOfflinePaymentSummary } from "./hotel-offline-payments";

const labels = {
  fa: { title: "پرداخت اقامت", due: "مانده (ریال)", amount: "مبلغ واریز (ریال)", reference: "شماره پیگیری واریز", bankReference: "شماره پیگیری واریز", rejectionReason: "دلیل رد واریز", transferInstructions: "راهنمای واریز بانکی", submit: "ثبت واریز برای بررسی", refresh: "تازه‌سازی", pending: "ثبت‌شده؛ تأییدنشده", verified: "تأییدشده", rejected: "ردشده", reversed: "ثبت پرداخت برگشت داده شد", error: "دریافت یا ثبت اطلاعات پرداخت انجام نشد.", notice: "ثبت شماره واریز به معنی تأیید پرداخت یا رزرو نیست.", receipt: "تصویر رسید", upload: "بارگذاری رسید", view: "مشاهده رسید" },
  en: { title: "Stay payment", due: "Outstanding (Rial)", amount: "Transfer amount (Rial)", reference: "Transfer reference", bankReference: "Bank transfer reference", rejectionReason: "Reason the transfer was rejected", transferInstructions: "Bank transfer instructions", submit: "Submit transfer for review", refresh: "Refresh", pending: "Submitted; unverified", verified: "Verified", rejected: "Rejected", reversed: "Payment entry reversed", error: "Payment information could not be loaded or submitted.", notice: "Submitting a reference does not confirm payment or reservation.", receipt: "Receipt image", upload: "Upload receipt", view: "View receipt" },
  ar: { title: "دفع الإقامة", due: "المبلغ المتبقي (ريال إيراني)", amount: "مبلغ التحويل (ريال إيراني)", reference: "مرجع التحويل", bankReference: "مرجع التحويل المصرفي", rejectionReason: "سبب رفض التحويل", transferInstructions: "تعليمات التحويل المصرفي", submit: "إرسال التحويل للمراجعة", refresh: "تحديث", pending: "مرسل؛ غير مؤكد", verified: "تم التأكيد", rejected: "مرفوض", reversed: "تم عكس قيد الدفع", error: "تعذر تحميل معلومات الدفع أو إرسالها.", notice: "إرسال المرجع لا يعني تأكيد الدفع أو الحجز.", receipt: "صورة الإيصال", upload: "رفع الإيصال", view: "عرض الإيصال" },
} as const;

type GuestOfflinePaymentEntry = HotelOfflinePaymentSummary["entries"][number] & {
  bankReference?: string;
  rejectionReason?: string;
};

export type HotelGuestOfflinePaymentSummary = Omit<HotelOfflinePaymentSummary, "entries"> & { entries: GuestOfflinePaymentEntry[]; transferInstructions?: string | null };

export function parseHotelGuestOfflinePaymentSummary(value: unknown): HotelGuestOfflinePaymentSummary | null {
  const parsed = parseHotelOfflinePaymentSummary(value);
  if (!parsed) return null;
  const instructions = (value as Record<string, unknown>).transferInstructions;
  if (instructions !== undefined && instructions !== null && (typeof instructions !== "string" || instructions.length > 1500)) return null;
  return { ...parsed, ...(instructions === undefined ? {} : { transferInstructions: instructions as string | null }) };
}

export function HotelGuestOfflinePaymentEntryDetails({ entry, locale }: { entry: GuestOfflinePaymentEntry; locale: string }) {
  const t = labels[locale === "fa" || locale === "ar" ? locale : "en"];
  return <>
    {entry.method === "BANK_TRANSFER" && entry.bankReference ? <p>{t.bankReference}: <bdi dir="auto">{entry.bankReference}</bdi></p> : null}
    {entry.method === "BANK_TRANSFER" && entry.rejectionReason ? <p>{t.rejectionReason}: {entry.rejectionReason}</p> : null}
  </>;
}

export function HotelGuestTransferInstructions({ instructions, locale }: { instructions: string | null | undefined; locale: string }) {
  if (!instructions) return null;
  const t = labels[locale === "fa" || locale === "ar" ? locale : "en"];
  return <div className="rounded border p-3"><h4 className="font-medium">{t.transferInstructions}</h4><p className="whitespace-pre-wrap break-words" dir="auto">{instructions}</p></div>;
}

export function HotelGuestOfflinePayment({ organizationId, propertyId, reservationId, locale }: { organizationId: string; propertyId: string; reservationId: string; locale: string }) {
  const t = labels[locale === "fa" || locale === "ar" ? locale : "en"];
  const endpoint = hotelOfflinePaymentEndpoint(organizationId, propertyId, reservationId);
  const [summary, setSummary] = useState<HotelGuestOfflinePaymentSummary | null>(null);
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [receipts, setReceipts] = useState<Record<string, File | undefined>>({});
  const [newReceipt, setNewReceipt] = useState<File | null>(null);
  const retry = useRef<{ fingerprint: string; key: string } | null>(null);
  const refresh = useCallback(async () => {
    const response = await fetch(endpoint, { credentials: "same-origin", cache: "no-store" });
    const parsed = response.ok ? parseHotelGuestOfflinePaymentSummary(await response.json()) : null;
    if (!parsed) throw new Error("Payment status unavailable");
    setSummary(parsed);
  }, [endpoint]);
  useEffect(() => { void refresh().catch(() => setError(t.error)); }, [refresh, t.error]);
  async function submit() {
    if (!/^[1-9][0-9]{0,14}$/.test(amount) || (!reference.trim() && !newReceipt) || reference.trim().length > 160 || !globalThis.crypto?.randomUUID || (newReceipt && (newReceipt.size > 5 * 1024 * 1024 || !["image/jpeg", "image/png", "image/webp"].includes(newReceipt.type)))) { setError(t.error); return; }
    const fingerprint = JSON.stringify([amount, reference.trim(), Boolean(newReceipt)]);
    const key = retry.current?.fingerprint === fingerprint ? retry.current.key : crypto.randomUUID();
    retry.current = { fingerprint, key };
    setBusy(true); setError("");
    try {
      const response = await fetch(endpoint, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", "idempotency-key": key }, body: JSON.stringify({ action: "SUBMIT_BANK_TRANSFER", amountRial: amount, bankReference: reference.trim() || null, receiptPending: Boolean(newReceipt) }) });
      const data = await response.json().catch(() => null);
      if (!response.ok || !["APPLIED", "REPLAY"].includes(data?.outcome) || data?.entry?.status !== "SUBMITTED" || typeof data?.entry?.id !== "string") throw new Error("Transfer submission failed");
      if (newReceipt && !data.entry.receiptAttached) await sendReceipt(data.entry.id, newReceipt);
      retry.current = null; setAmount(""); setReference(""); setNewReceipt(null); await refresh();
    } catch { setError(t.error); } finally { setBusy(false); }
  }
  async function sendReceipt(entryId: string, file: File) {
    const body = new FormData(); body.append("receipt", file);
    const response = await fetch(`${endpoint}/${encodeURIComponent(entryId)}/receipt`, { method: "POST", credentials: "same-origin", body });
    const data = await response.json().catch(() => null);
    if (!response.ok || data?.attached !== true) throw new Error("Receipt upload failed");
  }
  async function uploadReceipt(entryId: string) {
    const file = receipts[entryId];
    if (!file || file.size > 5 * 1024 * 1024 || !["image/jpeg", "image/png", "image/webp"].includes(file.type)) { setError(t.error); return; }
    setBusy(true); setError("");
    try {
      await sendReceipt(entryId, file);
      setReceipts((current) => ({ ...current, [entryId]: undefined })); await refresh();
    } catch { setError(t.error); } finally { setBusy(false); }
  }
  return <section className="space-y-2 rounded border p-3" aria-label={t.title}><h3 className="font-semibold">{t.title}</h3>
    <p>{t.notice}</p>{summary ? <><p>{t.due}: <bdi>{summary.outstandingRial}</bdi></p><HotelGuestTransferInstructions instructions={summary.transferInstructions} locale={locale} /><ul>{summary.entries.map((entry) => <li key={entry.id}>{entry.method}: <bdi>{entry.amountRial}</bdi> {locale === "fa" ? "ریال" : locale === "ar" ? "ريال إيراني" : "IRR"} — {entry.status === "VERIFIED" ? t.verified : entry.status === "REJECTED" ? t.rejected : entry.status === "REVERSED" ? t.reversed : t.pending}
      <HotelGuestOfflinePaymentEntryDetails entry={entry} locale={locale} />
      {entry.method === "BANK_TRANSFER" && entry.hasReceipt ? <a href={`${endpoint}/${encodeURIComponent(entry.id)}/receipt`} target="_blank" rel="noopener noreferrer"> {t.view}</a> : null}
      {entry.method === "BANK_TRANSFER" && entry.status === "SUBMITTED" && !entry.hasReceipt ? <div><label>{t.receipt}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setReceipts((current) => ({ ...current, [entry.id]: event.target.files?.[0] }))} /></label><button type="button" disabled={busy || !receipts[entry.id]} onClick={() => void uploadReceipt(entry.id)}>{t.upload}</button></div> : null}</li>)}</ul></> : null}
    <label className="block">{t.amount}<input className="block w-full rounded border p-2" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
    <label className="block">{t.reference}<input className="block w-full rounded border p-2" value={reference} onChange={(e) => setReference(e.target.value)} /></label>
    <label className="block">{t.receipt}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setNewReceipt(e.target.files?.[0] ?? null)} /></label>
    <button type="button" disabled={busy} onClick={() => void submit()}>{t.submit}</button>{" "}<button type="button" disabled={busy} onClick={() => void refresh().catch(() => setError(t.error))}>{t.refresh}</button>{error ? <p role="alert">{error}</p> : null}</section>;
}
