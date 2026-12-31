"use client";

import { useState } from "react";

type Report = {
  id: string;
  idempotencyKey: string;
  status: string;
  amountRial: string;
  bankReference?: string;
  receiptAttached?: boolean;
  rejectionReason?: string;
};

const copy = {
  fa: { title: "گزارش‌های پرداخت", load: "مشاهده گزارش‌ها", empty: "گزارشی ثبت نشده است.", verify: "تأیید", reject: "رد", reason: "دلیل رد", error: "دریافت یا ثبت نتیجه ناموفق بود.", receipt: "رسید پیوست شده", rial: "ریال", submitted: "در انتظار بررسی", verified: "تأیید شده", rejected: "رد شده", view: "مشاهده رسید", note: "تأیید گزارش، مبلغ حساب رزرو را تغییر نمی‌دهد." },
  en: { title: "Payment reports", load: "View reports", empty: "No reports yet.", verify: "Verify", reject: "Reject", reason: "Rejection reason", error: "Unable to load or save.", receipt: "Receipt attached", rial: "Rial", submitted: "Awaiting review", verified: "Verified", rejected: "Rejected", view: "View receipt", note: "Verifying a report does not change the reservation balance." },
  ar: { title: "تقارير الدفع", load: "عرض التقارير", empty: "لا توجد تقارير.", verify: "تأكيد", reject: "رفض", reason: "سبب الرفض", error: "تعذر الجلب أو الحفظ.", receipt: "تم إرفاق الإيصال", rial: "ريال", submitted: "بانتظار المراجعة", verified: "مؤكد", rejected: "مرفوض", view: "عرض الإيصال", note: "تأكيد التقرير لا يغير رصيد الحجز." },
};

export function HotelRequestPaymentReview({ url, language }: { url: string; language: keyof typeof copy }) {
  const t = copy[language];
  const [reports, setReports] = useState<Report[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  async function load() {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw new Error("load");
    const data = await response.json() as { reports: Report[] };
    setReports(data.reports);
  }

  async function refresh() {
    setBusy(true);
    setError(false);
    try { await load(); } catch { setError(true); } finally { setBusy(false); }
  }

  async function review(report: Report, reject: boolean) {
    setBusy(true);
    setError(false);
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reject
          ? { action: "REJECT_BANK_TRANSFER", idempotencyKey: report.idempotencyKey, reason: reason.trim() }
          : { action: "VERIFY_BANK_TRANSFER", idempotencyKey: report.idempotencyKey }),
      });
      if (!response.ok) throw new Error("review");
      setRejectId(null);
      setReason("");
      await load();
    } catch { setError(true); } finally { setBusy(false); }
  }

  return <section className="space-y-2 border-t pt-3 text-sm">
    <button type="button" className="rounded border px-3 py-1" disabled={busy} onClick={() => void refresh()}>{t.load}</button>
    {error && <p role="alert" className="text-destructive">{t.error}</p>}
    {reports !== null && <div className="space-y-2">
      <h4 className="font-medium">{t.title}</h4>
      <p className="text-xs text-muted-foreground">{t.note}</p>
      {reports.length === 0 && <p>{t.empty}</p>}
      {reports.map(report => <div key={report.id} className="space-y-2 rounded border p-2">
        <p>{report.amountRial} {t.rial} · {report.status === "SUBMITTED" ? t.submitted : report.status === "VERIFIED" ? t.verified : t.rejected}</p>
        {report.bankReference && <p><bdi>{report.bankReference}</bdi></p>}
        {report.receiptAttached && <><p>{t.receipt}</p><a href={`${url}/${encodeURIComponent(report.id)}/receipt`} target="_blank" rel="noopener noreferrer" className="underline">{t.view}</a></>}
        {report.rejectionReason && <p>{report.rejectionReason}</p>}
        {report.status === "SUBMITTED" && <div className="flex flex-wrap gap-2">
          <button type="button" className="rounded border px-2 py-1" disabled={busy} onClick={() => void review(report, false)}>{t.verify}</button>
          <button type="button" className="rounded border px-2 py-1" disabled={busy} onClick={() => { setRejectId(report.id); setReason(""); }}>{t.reject}</button>
          {rejectId === report.id && <><input className="rounded border px-2" aria-label={t.reason} placeholder={t.reason} value={reason} maxLength={500} onChange={event => setReason(event.target.value)} />
            <button type="button" className="rounded border px-2 py-1" disabled={busy || !reason.trim()} onClick={() => void review(report, true)}>{t.reject}</button></>}
        </div>}
      </div>)}
    </div>}
  </section>;
}
