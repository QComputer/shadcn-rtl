"use client";

import { useCallback, useEffect, useState } from "react";
import { appFetch, appPath } from "@/lib/app-base-path";
import { formatPersianDate, formatToman, toPersianDigits } from "@/lib/persian";

type Locale = "fa" | "en";
type Refund = { id: string; orderNumber: string; amount: string; total: string; reason: string; status: string; reviewNote: string | null;
  refundReference: string | null; createdAt: string; reviewedAt: string | null; completedAt: string | null; paymentMethod: string | null;
  customer: { name: string | null; phone: string | null } | null };
const text = {
  fa: { title: "درخواست‌های بازپرداخت", intro: "بازپرداخت فقط برای سفارش نقدی یا انتقال بانکی ثبت می‌شود. ابتدا وجه را واقعاً به مشتری برگردانید و سپس شناسه انتقال/رسید را ثبت کنید؛ سامانه هیچ تراکنش پرداختی اجرا نمی‌کند.", reload: "به‌روزرسانی", loading: "در حال بارگذاری…", empty: "درخواستی ثبت نشده است.", customer: "مشتری", reason: "دلیل مشتری", note: "یادداشت بررسی", reference: "شناسه انتقال یا رسید بازپرداخت", approve: "تأیید درخواست", reject: "رد درخواست", complete: "ثبت بازپرداخت انجام‌شده", busy: "در حال ثبت…", approved: "درخواست تأیید شد؛ پس از انجام بازپرداخت خارجی، آن را ثبت کنید.", rejected: "درخواست رد شد.", completed: "بازپرداخت ثبت شد.", error: "ذخیره انجام نشد؛ وضعیت را تازه‌سازی کنید.", status: { REQUESTED: "در انتظار بررسی", APPROVED: "تأییدشده؛ بازپرداخت ثبت نشده", REJECTED: "ردشده", COMPLETED: "بازپرداخت ثبت‌شده" }, noProvider: "این فرایند دستی است؛ هیچ درگاه یا ارائه‌دهنده‌ای فراخوانی نمی‌شود." },
  en: { title: "Refund requests", intro: "Refunds can currently be recorded for cash or bank-transfer orders. Return the funds first, then enter the transfer or receipt reference. This workflow never initiates a payment transaction.", reload: "Refresh", loading: "Loading…", empty: "There are no refund requests.", customer: "Customer", reason: "Customer reason", note: "Review note", reference: "Refund transfer or receipt reference", approve: "Approve request", reject: "Decline request", complete: "Record completed refund", busy: "Saving…", approved: "Request approved. Record it only after completing the external refund.", rejected: "Request declined.", completed: "Refund recorded.", error: "Could not save. Refresh the request and try again.", status: { REQUESTED: "Awaiting review", APPROVED: "Approved; refund not recorded", REJECTED: "Declined", COMPLETED: "Refund recorded" }, noProvider: "This is a manual workflow; no payment provider is called." },
} as const;

export function RetailRefunds({ locale }: { locale: Locale }) {
  const t = text[locale];
  const [requests, setRequests] = useState<Refund[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [reference, setReference] = useState("");
  const [message, setMessage] = useState("");
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await appFetch("/api/dashboard/retail/refunds", { credentials: "same-origin", cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(typeof body.error === "string" ? body.error : t.error);
      setRequests(Array.isArray(body.requests) ? body.requests as Refund[] : []);
    } catch (error) { setMessage(error instanceof Error ? error.message : t.error); }
    finally { setLoading(false); }
  }, [t.error]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  async function act(id: string, action: "APPROVE" | "REJECT" | "COMPLETE") {
    setBusyId(id); setMessage("");
    try {
      const response = await appFetch(`/api/dashboard/retail/refunds/${encodeURIComponent(id)}`, { method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json" }, body: JSON.stringify({ action,
          ...(note.trim() ? { note: note.trim() } : {}), ...(action === "COMPLETE" ? { refundReference: reference.trim() } : {}) }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof body.error === "string" ? body.error : t.error);
      setMessage(action === "APPROVE" ? t.approved : action === "REJECT" ? t.rejected : t.completed);
      setSelected(null); setNote(""); setReference(""); await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : t.error); }
    finally { setBusyId(null); }
  }
  const status = (value: string) => t.status[value as keyof typeof t.status] ?? value;
  return <main dir={locale === "fa" ? "rtl" : "ltr"} className="mx-auto max-w-5xl space-y-5 px-4 py-6 sm:px-6">
    <header className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border bg-card p-5">
      <div><h1 className="text-xl font-bold">{t.title}</h1><p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">{t.intro}</p></div>
      <button type="button" onClick={() => void load()} disabled={loading} className="min-h-10 rounded-xl border px-4 text-sm">{loading ? t.loading : t.reload}</button>
    </header>
    {message && <p role="status" className="rounded-xl border bg-muted/50 p-3 text-sm">{message}</p>}
    {loading && requests.length === 0 ? <p role="status" className="rounded-2xl border bg-card p-6 text-sm text-muted-foreground">{t.loading}</p>
      : requests.length === 0 ? <p className="rounded-2xl border bg-card p-6 text-sm text-muted-foreground">{t.empty}</p>
      : <section className="grid gap-4">{requests.map(request => <article key={request.id} className="space-y-4 rounded-2xl border bg-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><a href={appPath(`/${locale}/dashboard/retail-orders?query=${encodeURIComponent(request.orderNumber)}`)} className="font-mono font-semibold underline underline-offset-4" dir="ltr">{request.orderNumber}</a><p className="mt-1 text-sm text-muted-foreground">{t.customer}: {request.customer?.name ?? "—"}{request.customer?.phone ? ` · ${request.customer.phone}` : ""}</p></div><span className="rounded-full border px-3 py-1 text-xs font-semibold">{status(request.status)}</span></div>
        <div className="grid gap-3 text-sm sm:grid-cols-2"><p><span className="text-muted-foreground">{t.reason}: </span>{request.reason}</p><p><span className="text-muted-foreground">{locale === "fa" ? "مبلغ" : "Amount"}: </span><bdi dir="ltr" className="font-semibold">{formatToman(Number(request.amount))}</bdi></p><p><span className="text-muted-foreground">{locale === "fa" ? "ثبت" : "Submitted"}: </span>{locale === "fa" ? formatPersianDate(new Date(request.createdAt)) : new Date(request.createdAt).toLocaleString("en-US")}</p></div>
        {request.reviewNote && <p className="rounded-xl bg-muted/50 p-3 text-sm">{request.reviewNote}</p>}
        {request.refundReference && <p className="text-sm"><span className="text-muted-foreground">{t.reference}: </span><bdi dir="ltr" className="font-mono">{request.refundReference}</bdi></p>}
        {request.status === "REQUESTED" && <div className="space-y-3 border-t pt-4">
          <label className="grid gap-1.5 text-sm">{t.note}<textarea rows={2} maxLength={500} value={selected === request.id ? note : ""} onChange={event => { setSelected(request.id); setNote(event.target.value); }} className="min-h-16 rounded-xl border bg-background p-3" /></label>
          <div className="flex flex-wrap gap-2"><button type="button" disabled={busyId === request.id} onClick={() => void act(request.id, "APPROVE")} className="min-h-10 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50">{busyId === request.id ? t.busy : t.approve}</button><button type="button" disabled={busyId === request.id || !note.trim()} onClick={() => void act(request.id, "REJECT")} className="min-h-10 rounded-xl border border-destructive/50 px-4 text-sm text-destructive disabled:opacity-50">{t.reject}</button></div>
        </div>}
        {request.status === "APPROVED" && <div className="space-y-3 border-t pt-4"><p className="text-sm text-muted-foreground">{t.noProvider}</p><label className="grid gap-1.5 text-sm">{t.reference}<input dir="ltr" value={selected === request.id ? reference : ""} onChange={event => { setSelected(request.id); setReference(event.target.value); }} maxLength={120} className="min-h-11 rounded-xl border bg-background px-3" /></label><label className="grid gap-1.5 text-sm">{t.note}<textarea rows={2} maxLength={500} value={selected === request.id ? note : ""} onChange={event => { setSelected(request.id); setNote(event.target.value); }} className="min-h-16 rounded-xl border bg-background p-3" /></label><button type="button" disabled={busyId === request.id || !reference.trim()} onClick={() => void act(request.id, "COMPLETE")} className="min-h-10 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50">{busyId === request.id ? t.busy : t.complete}</button></div>}
      </article>)}</section>}
    <p className="text-xs text-muted-foreground">{locale === "fa" ? toPersianDigits(requests.length) : requests.length} · {t.noProvider}</p>
  </main>;
}
