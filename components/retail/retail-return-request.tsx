"use client";

import { useCallback, useEffect, useState } from "react";
import { appFetch } from "@/lib/app-base-path";

type ReturnItem = { orderItemId: string; name: string; variantName: string | null; sku: string | null; quantity: number; remainingQuantity: number; canRestock: boolean };
type ReturnCase = { id: string; reason: string; status: string; reviewNote: string | null; createdAt: string;
  items: Array<{ orderItemId: string; name: string; variantName: string | null; sku: string | null; requestedQuantity: number; receivedQuantity: number | null; restockQuantity: number | null }> };
type State = { available: boolean; hasActiveRequest: boolean; items: ReturnItem[]; requests: ReturnCase[] };
const copy = {
  fa: { title: "درخواست بازگشت کالا", hint: "این فرم فقط درخواست شما را به فروشگاه می‌فرستد؛ پذیرش و هماهنگی بازگشت با فروشگاه است. ثبت درخواست وضعیت پرداخت را تغییر نمی‌دهد.", reason: "دلیل درخواست", submit: "ارسال درخواست", busy: "در حال ارسال…", unavailable: "درخواست بازگشت پس از ثبت تحویل سفارش در دسترس است.", empty: "برای این سفارش کالایی برای درخواست باقی نمانده است.", status: { REQUESTED: "در انتظار بررسی فروشگاه", APPROVED: "درخواست پذیرفته شد؛ با فروشگاه برای تحویل کالا هماهنگ کنید", REJECTED: "درخواست پذیرفته نشد", COMPLETED: "دریافت و بررسی کالا ثبت شد" }, previous: "درخواست‌های قبلی", storeNote: "پاسخ فروشگاه", quantity: "تعداد در سفارش", requestQuantity: "تعداد درخواستی", received: "دریافتی از مشتری", restocked: "قابل بازگشت به موجودی", error: "درخواست ثبت نشد. وضعیت را تازه‌سازی کنید." },
  en: { title: "Request a product return", hint: "This form sends a request to the store. The store decides and coordinates the return. Submitting does not change payment status.", reason: "Reason", submit: "Send request", busy: "Sending…", unavailable: "Return requests are available after the order is recorded as handed over.", empty: "No order quantity remains available to request.", status: { REQUESTED: "Waiting for store review", APPROVED: "Request accepted; coordinate the physical return with the store", REJECTED: "Request declined", COMPLETED: "Receipt and inspection recorded" }, previous: "Previous requests", storeNote: "Store response", quantity: "Purchased quantity", requestQuantity: "Requested quantity", received: "Received from customer", restocked: "Return to stock", error: "Could not submit the request. Refresh and try again." },
} as const;

export function RetailReturnRequest({ orderNumber, organization, locale = "fa" }: { orderNumber: string; organization: string; locale?: string }) {
  const t = locale === "en" ? copy.en : copy.fa;
  const [state, setState] = useState<State | null>(null);
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const endpoint = `/api/retail/v1/orders/${encodeURIComponent(orderNumber)}/return?organization=${encodeURIComponent(organization)}`;
  const refresh = useCallback(async () => {
    try {
      const response = await appFetch(endpoint, { credentials: "same-origin", cache: "no-store" });
      if (!response.ok) { setState(null); return; }
      setState(await response.json() as State);
    } catch { setState(null); }
    finally { setLoading(false); }
  }, [endpoint]);
  useEffect(() => { void Promise.resolve().then(refresh); }, [refresh]);

  async function submit() {
    if (!state) return;
    const items = Object.entries(quantities).flatMap(([orderItemId, value]) => {
      const quantity = Number(value);
      const maximum = state.items.find(item => item.orderItemId === orderItemId)?.remainingQuantity ?? 0;
      return Number.isInteger(quantity) && quantity > 0 && quantity <= maximum ? [{ orderItemId, quantity }] : [];
    });
    setSaving(true); setMessage("");
    try {
      const response = await appFetch(endpoint, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason: reason.trim(), items }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof body.error === "string" ? body.error : t.error);
      setReason(""); setQuantities({}); setMessage(t.status.REQUESTED); await refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : t.error); }
    finally { setSaving(false); }
  }
  if (loading || !state) return null;
  const hasLines = state.items.some(item => item.remainingQuantity > 0);
  return <section dir={locale === "en" ? "ltr" : "rtl"} aria-labelledby="retail-return-title" className="space-y-4 rounded-2xl border border-border bg-card p-4 text-card-foreground sm:p-5">
    <header><h2 id="retail-return-title" className="font-semibold">{t.title}</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">{t.hint}</p></header>
    {state.requests.length > 0 && <div className="space-y-3">{state.requests.map(request => <article key={request.id} className="space-y-2 rounded-xl bg-muted/50 p-3 text-sm">
      <p className="font-medium">{t.status[request.status as keyof typeof t.status] ?? request.status}</p><p className="text-muted-foreground">{request.reason}</p>
      <ul className="space-y-1">{request.items.map(item => <li key={item.orderItemId}>{item.name}{item.variantName ? ` · ${item.variantName}` : ""} — {item.requestedQuantity}</li>)}</ul>
      {request.reviewNote && <p><span className="font-medium">{t.storeNote}: </span>{request.reviewNote}</p>}
    </article>)}</div>}
    {state.available && !state.hasActiveRequest && hasLines && <div className="space-y-4">
      <ul className="space-y-3">{state.items.filter(item => item.remainingQuantity > 0).map(item => <li key={item.orderItemId} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3">
        <div className="min-w-0"><p className="text-sm font-medium">{item.name}{item.variantName ? ` · ${item.variantName}` : ""}</p>{item.sku && <p className="font-mono text-xs text-muted-foreground" dir="ltr">{item.sku}</p>}<p className="mt-1 text-xs text-muted-foreground">{t.quantity}: {item.quantity}</p></div>
        <label className="grid gap-1 text-xs">{t.requestQuantity}<input type="number" min="0" max={item.remainingQuantity} step="1" inputMode="numeric" value={quantities[item.orderItemId] ?? ""} onChange={event => setQuantities(current => ({ ...current, [item.orderItemId]: event.target.value }))} className="min-h-10 w-24 rounded-lg border bg-background px-2 text-sm" /></label>
      </li>)}</ul>
      <label className="grid gap-1.5 text-sm">{t.reason}<textarea value={reason} onChange={event => setReason(event.target.value)} minLength={5} maxLength={500} rows={3} className="min-h-20 rounded-xl border border-input bg-background p-3" /></label>
      <button type="button" onClick={() => void submit()} disabled={saving || reason.trim().length < 5 || !Object.values(quantities).some(value => Number(value) > 0)} className="min-h-11 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50">{saving ? t.busy : t.submit}</button>
    </div>}
    {!state.available && !state.hasActiveRequest && !hasLines && <p className="text-sm text-muted-foreground">{t.empty}</p>}
    {!state.available && !state.hasActiveRequest && hasLines && <p className="text-sm text-muted-foreground">{t.unavailable}</p>}
    {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
    {state.requests.length > 1 && <p className="text-xs text-muted-foreground">{t.previous}: {state.requests.length}</p>}
  </section>;
}
