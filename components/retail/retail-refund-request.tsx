"use client";

import { useCallback, useEffect, useState } from "react";
import { appFetch } from "@/lib/app-base-path";

type Refund = { id: string; amount: string; reason: string; status: string; reviewNote: string | null; reviewedAt: string | null; completedAt: string | null; createdAt: string };
type State = { available: boolean; amount: string | null; request: Refund | null };
const copy = {
  fa: { title: "درخواست بازپرداخت", hint: "درخواست بازپرداخت کامل برای سفارش پرداخت‌شده ثبت کنید. فروشگاه آن را بررسی می‌کند؛ ثبت درخواست وجه را برنمی‌گرداند.", reason: "دلیل درخواست", submit: "ثبت درخواست", loading: "در حال بررسی…", empty: "برای این سفارش امکان درخواست بازپرداخت وجود ندارد.", statuses: { REQUESTED: "در انتظار بررسی فروشگاه", APPROVED: "درخواست تأیید شد؛ بازپرداخت هنوز ثبت نشده", REJECTED: "درخواست رد شد", COMPLETED: "بازپرداخت توسط فروشگاه ثبت شد" }, amount: "مبلغ قابل بررسی", note: "پاسخ فروشگاه", error: "ثبت درخواست انجام نشد. دوباره تلاش کنید." },
  en: { title: "Refund request", hint: "Request a full refund for this paid order. The store will review it; submitting a request does not return funds.", reason: "Reason", submit: "Submit request", loading: "Submitting…", empty: "A refund request is unavailable for this order.", statuses: { REQUESTED: "Waiting for store review", APPROVED: "Approved; refund has not been recorded yet", REJECTED: "Request declined", COMPLETED: "Store recorded the refund" }, amount: "Amount under review", note: "Store response", error: "Could not submit the request. Try again." },
} as const;

export function RetailRefundRequest({ orderNumber, organization, locale = "fa" }: { orderNumber: string; organization: string; locale?: string }) {
  const t = locale === "en" ? copy.en : copy.fa;
  const [state, setState] = useState<State | null>(null);
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [visible, setVisible] = useState(false);
  const endpoint = `/api/retail/v1/orders/${encodeURIComponent(orderNumber)}/refund?organization=${encodeURIComponent(organization)}`;
  const refresh = useCallback(async () => {
    try {
      const response = await appFetch(endpoint, { credentials: "same-origin", cache: "no-store" });
      if (!response.ok) { setVisible(false); return; }
      const result = await response.json() as State;
      setState(result); setVisible(true);
    } catch { setVisible(false); }
    finally { setLoading(false); }
  }, [endpoint]);
  useEffect(() => { void Promise.resolve().then(refresh); }, [refresh]);
  async function submit() {
    setSaving(true); setMessage("");
    try {
      const response = await appFetch(endpoint, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason: reason.trim() }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof body.error === "string" ? body.error : t.error);
      setReason(""); setMessage(t.statuses.REQUESTED); await refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : t.error); }
    finally { setSaving(false); }
  }
  if (loading || !visible || !state) return null;
  const activeRequest = state.request && ["REQUESTED", "APPROVED", "COMPLETED"].includes(state.request.status);
  return <section dir={locale === "en" ? "ltr" : "rtl"} aria-labelledby="retail-refund-title" className="space-y-3 rounded-2xl border border-border bg-card p-4 text-card-foreground sm:p-5">
    <h2 id="retail-refund-title" className="font-semibold">{t.title}</h2>
    <p className="text-sm leading-6 text-muted-foreground">{t.hint}</p>
    {state.available && <p className="text-sm"><span className="text-muted-foreground">{t.amount}: </span><bdi dir="ltr" className="font-semibold tabular-nums">{new Intl.NumberFormat(locale === "en" ? "en-US" : "fa-IR").format(Number(state.amount))} تومان</bdi></p>}
    {state.request && <div className="space-y-2 rounded-xl bg-muted/50 p-3 text-sm">
      <p className="font-medium">{t.statuses[state.request.status as keyof typeof t.statuses] ?? state.request.status}</p>
      <p className="text-muted-foreground">{state.request.reason}</p>
      {state.request.reviewNote && <p><span className="font-medium">{t.note}: </span>{state.request.reviewNote}</p>}
    </div>}
    {state.available && !activeRequest && <div className="space-y-3">
      <label htmlFor="retail-refund-reason" className="block text-sm font-medium">{t.reason}</label>
      <textarea id="retail-refund-reason" value={reason} onChange={event => setReason(event.target.value)} minLength={5} maxLength={500} rows={3} className="min-h-24 w-full rounded-xl border border-input bg-background p-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
      <button type="button" onClick={() => void submit()} disabled={saving || reason.trim().length < 5} className="min-h-11 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50">{saving ? t.loading : t.submit}</button>
    </div>}
    {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
    {!state.available && !state.request && <p className="text-sm text-muted-foreground">{t.empty}</p>}
  </section>;
}
