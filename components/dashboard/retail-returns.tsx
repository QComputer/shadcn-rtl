"use client";

import { useCallback, useEffect, useState } from "react";
import { appFetch, appPath } from "@/lib/app-base-path";
import { formatPersianDate, toPersianDigits } from "@/lib/persian";

type ReturnLine = { orderItemId: string; name: string; variantName: string | null; sku: string | null; orderQuantity: number; requestedQuantity: number;
  receivedQuantity: number | null; restockQuantity: number | null; canRestock: boolean };
type ReturnRequest = { id: string; orderNumber: string; orderType: string; orderStatus: string; paymentStatus: string; reason: string; status: string;
  reviewNote: string | null; createdAt: string; items: ReturnLine[] };
type DraftLine = { received: string; restock: string };
const text = {
  fa: { title: "درخواست‌های بازگشت کالا", intro: "درخواست مشتری به معنی پذیرش مرجوعی یا بازپرداخت نیست. پس از دریافت فیزیکی کالا و بررسی وضعیت آن، تعداد قابل بازگشت به موجودی را ثبت کنید. این صفحه هیچ وضعیت پرداختی را تغییر نمی‌دهد.", refresh: "تازه‌سازی", loading: "در حال بارگذاری…", empty: "درخواستی ثبت نشده است.", reason: "دلیل مشتری", note: "یادداشت فروشگاه", received: "دریافتی", restock: "قابل بازگشت به موجودی", approve: "پذیرش درخواست", reject: "رد درخواست", complete: "ثبت دریافت و بررسی", busy: "در حال ثبت…", response: "برای پذیرش یا رد درخواست توضیح ثبت کنید.", error: "ذخیره انجام نشد؛ وضعیت را تازه‌سازی کنید.", noVariant: "کالای بدون گونه قابل افزایش خودکار موجودی نیست.", statuses: { REQUESTED: "در انتظار بررسی", APPROVED: "پذیرفته‌شده؛ منتظر دریافت کالا", REJECTED: "ردشده", COMPLETED: "دریافت و بررسی ثبت‌شده" }, order: "سفارش", paid: "پرداخت" },
  en: { title: "Product return requests", intro: "A customer request does not promise acceptance or a refund. After physically receiving and inspecting the goods, record only the quantity that can return to stock. This workflow never changes payment status.", refresh: "Refresh", loading: "Loading…", empty: "There are no return requests.", reason: "Customer reason", note: "Store note", received: "Physically received", restock: "Return to stock", approve: "Accept request", reject: "Decline request", complete: "Record receipt and inspection", busy: "Saving…", response: "Add a note when accepting or declining.", error: "Could not save. Refresh and try again.", noVariant: "Items without a stock variant cannot be restocked automatically.", statuses: { REQUESTED: "Awaiting review", APPROVED: "Accepted; waiting for goods", REJECTED: "Declined", COMPLETED: "Receipt and inspection recorded" }, order: "Order", paid: "Payment" },
} as const;

export function RetailReturns({ locale }: { locale: "fa" | "en" }) {
  const t = text[locale];
  const [requests, setRequests] = useState<ReturnRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Record<string, DraftLine>>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await appFetch("/api/dashboard/retail/returns", { credentials: "same-origin", cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(typeof body.error === "string" ? body.error : t.error);
      setRequests(Array.isArray(body.requests) ? body.requests as ReturnRequest[] : []);
    } catch (error) { setMessage(error instanceof Error ? error.message : t.error); }
    finally { setLoading(false); }
  }, [t.error]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  async function act(request: ReturnRequest, action: "APPROVE" | "REJECT" | "COMPLETE") {
    const note = notes[request.id]?.trim();
    if (action !== "COMPLETE" && !note) { setMessage(t.response); return; }
    const items = action === "COMPLETE" ? request.items.map(item => {
      const draft = drafts[request.id]?.[item.orderItemId];
      return { orderItemId: item.orderItemId, receivedQuantity: Number(draft?.received ?? "0"), restockQuantity: Number(draft?.restock ?? "0") };
    }) : undefined;
    setBusyId(request.id); setMessage("");
    try {
      const response = await appFetch(`/api/dashboard/retail/returns/${encodeURIComponent(request.id)}`, { method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json" }, body: JSON.stringify({ action, ...(note ? { note } : {}), ...(items ? { items } : {}) }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof body.error === "string" ? body.error : t.error);
      setMessage(t.statuses[action === "APPROVE" ? "APPROVED" : action === "REJECT" ? "REJECTED" : "COMPLETED"]);
      await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : t.error); }
    finally { setBusyId(null); }
  }

  const status = (value: string) => t.statuses[value as keyof typeof t.statuses] ?? value;
  return <main dir={locale === "fa" ? "rtl" : "ltr"} className="mx-auto max-w-5xl space-y-5 px-4 py-6 sm:px-6">
    <header className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border bg-card p-5"><div><h1 className="text-xl font-bold">{t.title}</h1><p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">{t.intro}</p></div>
      <button type="button" onClick={() => void load()} disabled={loading} className="min-h-10 rounded-xl border px-4 text-sm">{loading ? t.loading : t.refresh}</button></header>
    {message && <p role="status" className="rounded-xl border bg-muted/50 p-3 text-sm">{message}</p>}
    {loading && requests.length === 0 ? <p role="status" className="rounded-2xl border bg-card p-6 text-sm text-muted-foreground">{t.loading}</p>
      : requests.length === 0 ? <p className="rounded-2xl border bg-card p-6 text-sm text-muted-foreground">{t.empty}</p>
      : <section className="grid gap-4">{requests.map(request => <article key={request.id} className="space-y-4 rounded-2xl border bg-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><a href={appPath(`/${locale}/dashboard/retail-orders?query=${encodeURIComponent(request.orderNumber)}`)} className="font-mono font-semibold underline underline-offset-4" dir="ltr">{request.orderNumber}</a>
          <p className="mt-1 text-xs text-muted-foreground">{t.order}: {request.orderType === "DELIVERY" ? (locale === "fa" ? "ارسال" : "Delivery") : (locale === "fa" ? "دریافت حضوری" : "Pickup")} · {t.paid}: {request.paymentStatus}</p></div>
          <span className="rounded-full border px-3 py-1 text-xs font-semibold">{status(request.status)}</span></div>
        <p className="text-sm"><span className="text-muted-foreground">{t.reason}: </span>{request.reason}</p>
        <ul className="space-y-2">{request.items.map(item => {
          const draft = drafts[request.id]?.[item.orderItemId] ?? { received: String(item.requestedQuantity), restock: String(item.canRestock ? item.requestedQuantity : 0) };
          return <li key={item.orderItemId} className="space-y-2 rounded-xl bg-muted/40 p-3 text-sm"><div><p className="font-medium">{item.name}{item.variantName ? ` · ${item.variantName}` : ""}</p>{item.sku && <p className="font-mono text-xs text-muted-foreground" dir="ltr">{item.sku}</p>}<p className="mt-1 text-xs text-muted-foreground">{locale === "fa" ? "درخواست" : "Requested"}: {toPersianDigits(item.requestedQuantity)} · {locale === "fa" ? "در سفارش" : "In order"}: {toPersianDigits(item.orderQuantity)}</p></div>
            {request.status === "APPROVED" && <div className="flex flex-wrap gap-3">{([["received", t.received], ["restock", t.restock]] as const).map(([key, label]) => <label key={key} className="grid gap-1 text-xs">{label}<input type="number" min={0} max={key === "received" ? item.requestedQuantity : Number(draft.received)} step="1" inputMode="numeric" disabled={key === "restock" && !item.canRestock} value={draft[key]} onChange={event => setDrafts(current => {
              const next = { ...draft, [key]: event.target.value };
              if (key === "received" && Number(next.restock) > Number(next.received)) next.restock = next.received;
              return { ...current, [request.id]: { ...current[request.id], [item.orderItemId]: next } };
            })} className="min-h-10 w-28 rounded-lg border bg-background px-2 text-sm disabled:opacity-50" /></label>)}{!item.canRestock && <p className="self-end text-xs text-muted-foreground">{t.noVariant}</p>}</div>}
            {request.status === "COMPLETED" && item.receivedQuantity !== null && <p className="text-xs text-muted-foreground">{t.received}: {toPersianDigits(item.receivedQuantity)} · {t.restock}: {toPersianDigits(item.restockQuantity ?? 0)}</p>}
          </li>;
        })}</ul>
        {request.reviewNote && <p className="rounded-xl bg-muted/50 p-3 text-sm">{request.reviewNote}</p>}
        {request.status === "REQUESTED" && <div className="space-y-3 border-t pt-4"><label className="grid gap-1.5 text-sm">{t.note}<textarea rows={2} maxLength={500} value={notes[request.id] ?? ""} onChange={event => setNotes(current => ({ ...current, [request.id]: event.target.value }))} className="min-h-16 rounded-xl border bg-background p-3" /></label>
          <div className="flex flex-wrap gap-2"><button type="button" disabled={busyId === request.id || !notes[request.id]?.trim()} onClick={() => void act(request, "APPROVE")} className="min-h-10 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50">{busyId === request.id ? t.busy : t.approve}</button><button type="button" disabled={busyId === request.id || !notes[request.id]?.trim()} onClick={() => void act(request, "REJECT")} className="min-h-10 rounded-xl border border-destructive/50 px-4 text-sm text-destructive disabled:opacity-50">{t.reject}</button></div>
        </div>}
        {request.status === "APPROVED" && <div className="space-y-3 border-t pt-4"><label className="grid gap-1.5 text-sm">{t.note}<textarea rows={2} maxLength={500} value={notes[request.id] ?? ""} onChange={event => setNotes(current => ({ ...current, [request.id]: event.target.value }))} className="min-h-16 rounded-xl border bg-background p-3" /></label>
          <button type="button" disabled={busyId === request.id || !request.items.some(item => Number(drafts[request.id]?.[item.orderItemId]?.received ?? item.requestedQuantity) > 0)} onClick={() => void act(request, "COMPLETE")} className="min-h-10 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50">{busyId === request.id ? t.busy : t.complete}</button>
        </div>}
        <p className="text-xs text-muted-foreground">{locale === "fa" ? formatPersianDate(new Date(request.createdAt)) : new Date(request.createdAt).toLocaleString("en-US")} · {locale === "fa" ? toPersianDigits(request.items.length) : request.items.length}</p>
      </article>)}</section>}
  </main>;
}
