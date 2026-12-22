"use client";
import { useEffect, useState } from "react";
import { appFetch } from "@/lib/app-base-path";

export function CustomerSsoEntry({ locale, slug }: { locale: string; slug: string }) {
  const fa = locale !== "en" && locale !== "ar";
  const ar = locale === "ar";
  const [available, setAvailable] = useState(false);
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void appFetch(`/api/auth/customer/config?organization=${encodeURIComponent(slug)}`, { cache: "no-store", signal: controller.signal })
      .then(async r => { if (r.ok) { const data = await r.json(); if (!controller.signal.aborted) setAvailable(data.ssoAvailable === true); } })
      .catch(() => {});
    return () => controller.abort();
  }, [slug]);
  async function start() {
    if (busy || !source.trim()) return;
    setBusy(true); setError(false);
    try {
      const response = await appFetch("/api/auth/customer/sso/start", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source: source.trim() }),
      });
      const data = await response.json();
      if (!response.ok || typeof data.next !== "string") throw new Error("unavailable");
      const next = new URL(data.next);
      if (next.protocol !== "https:" && !(process.env.NODE_ENV !== "production" && next.protocol === "http:" && next.hostname.endsWith(".localhost"))) throw new Error("unavailable");
      window.location.assign(next.href);
    } catch { setError(true); } finally { setBusy(false); }
  }
  if (!available) return null;
  return <details className="rounded-lg border bg-card p-4" dir={locale === "en" ? "ltr" : "rtl"}>
    <summary className="cursor-pointer font-medium">{fa ? "ورود با حساب سایت دیگر بازارباز" : ar ? "الدخول بحساب موقع آخر في بازارباز" : "Sign in from another Bazarbaaz site"}</summary>
    <form className="mt-3 space-y-3" onSubmit={event => { event.preventDefault(); void start(); }}>
      <p className="text-sm text-muted-foreground">{fa ? "شناسه یا دامنه سایتی را وارد کنید که در آن وارد حساب شده‌اید." : ar ? "أدخل اسم أو نطاق الموقع الذي سجلت الدخول فيه." : "Enter the site slug or domain where you are signed in."}</p>
      <label className="block text-sm">{fa ? "سایت مبدأ" : ar ? "الموقع المصدر" : "Source site"}
        <input required maxLength={128} value={source} onChange={event => setSource(event.target.value)} className="mt-1 block w-full rounded-md border bg-background p-2" dir="ltr" />
      </label>
      <button disabled={busy || !source.trim()} className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50">{fa ? "ادامه ورود امن" : ar ? "متابعة الدخول الآمن" : "Continue securely"}</button>
      {error && <p role="alert" className="text-sm text-destructive">{fa ? "ورود یکپارچه در دسترس نیست. از ورود همین سایت استفاده کنید." : ar ? "الدخول الموحد غير متاح. استخدم تسجيل الدخول هنا." : "Single sign-on is unavailable. Use this site's sign-in."}</p>}
    </form>
  </details>;
}
