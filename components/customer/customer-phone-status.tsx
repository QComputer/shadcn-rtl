"use client";

import { useEffect, useState } from "react";
import { appFetch } from "@/lib/app-base-path";

const labels = {
  fa: { title: "شماره موبایل حساب", verified: "شماره تأیید شده است.", pending: "شماره موبایل هنوز تأیید نشده است.", unavailable: "تأیید شماره از طریق USSD فعلاً در دسترس نیست.", failed: "دریافت وضعیت شماره انجام نشد.", retry: "تلاش دوباره" },
  en: { title: "Account mobile number", verified: "Phone number verified.", pending: "Your mobile number is not verified yet.", unavailable: "USSD verification is currently unavailable.", failed: "Could not load phone status.", retry: "Retry" },
  ar: { title: "رقم الهاتف للحساب", verified: "تم التحقق من الرقم.", pending: "لم يتم التحقق من الرقم بعد.", unavailable: "التحقق عبر USSD غير متاح حالياً.", failed: "تعذر تحميل حالة الرقم.", retry: "إعادة المحاولة" },
};
const bindingLabels = {
  fa: { phone: "شماره موبایل", start: "شروع تأیید با USSD", dial: "این کد را با همان شماره موبایل شماره‌گیری کنید.", done: "بررسی تأیید", pending: "تأیید انجام نشد یا درخواست منقضی شده است.", cancel: "انصراف",
    boundOther: "این شماره موبایل قبلاً برای حساب دیگری تأیید شده است. حساب‌ها به صورت خودکار ادغام نمی‌شوند؛ لطفاً از حساب مالک شماره استفاده کنید یا با پشتیبانی تماس بگیرید.",
    differentPhone: "این حساب قبلاً با شماره موبایل دیگری تأیید شده است." },
  en: { phone: "Mobile number", start: "Start USSD verification", dial: "Dial this code from the same mobile number.", done: "Check verification", pending: "Verification is incomplete or expired.", cancel: "Cancel",
    boundOther: "This mobile number is already verified on another account. Accounts are not merged automatically; verify from the account that owns the number or contact support.",
    differentPhone: "This account is already verified with a different mobile number." },
  ar: { phone: "رقم الهاتف", start: "بدء التحقق عبر USSD", dial: "اطلب هذا الرمز من رقم الهاتف نفسه.", done: "التحقق من النتيجة", pending: "لم يكتمل التحقق أو انتهت صلاحيته.", cancel: "إلغاء",
    boundOther: "هذا الرقم محقق بالفعل على حساب آخر. لا يتم دميل الحسابات تلقائياً؛ تحقق من الحساب المالك للرقم أو اتصل بالدعم.",
    differentPhone: "هذا الحساب محقق بالفعل برقم هاتف آخر." },
};

export function CustomerPhoneStatus({ locale }: { locale: string }) {
  const t = labels[locale === "en" || locale === "ar" ? locale : "fa"];
  const b = bindingLabels[locale === "en" || locale === "ar" ? locale : "fa"];
  const conflictMessages = {
    fa: { PHONE_BOUND_OTHER: b.boundOther, USER_HAS_DIFFERENT_PHONE: b.differentPhone },
    en: { PHONE_BOUND_OTHER: b.boundOther, USER_HAS_DIFFERENT_PHONE: b.differentPhone },
    ar: { PHONE_BOUND_OTHER: b.boundOther, USER_HAS_DIFFERENT_PHONE: b.differentPhone },
  }[locale === "en" || locale === "ar" ? locale : "fa"];
  const [data, setData] = useState<{ verified: boolean; maskedPhone: string | null; verificationAvailable?: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [phone, setPhone] = useState("");
  const [challenge, setChallenge] = useState<{ challengeId: string; dial: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [bindingError, setBindingError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void appFetch("/api/auth/customer/phone-status", { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("unavailable");
        const result = await response.json();
        if (typeof result.verified !== "boolean") throw new Error("invalid");
        if (!controller.signal.aborted) setData(result);
      }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [retry]);
  async function bind(action: "ISSUE" | "COMPLETE") {
    setBusy(true); setBindingError("");
    try {
      const response = await appFetch("/api/auth/customer/phone-binding", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "ISSUE" ? { action, phone } : { action, challengeId: challenge?.challengeId }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        const code = typeof result.code === "string" ? result.code : "";
        setBindingError(code && (conflictMessages as Record<string, string>)[code] ? (conflictMessages as Record<string, string>)[code] : "");
        return;
      }
      if (action === "ISSUE" && typeof result.challengeId === "string" && typeof result.dial === "string") setChallenge(result);
      else if (action === "COMPLETE" && result.verified === true) { setChallenge(null); setPhone(""); setData(null); setRetry(n => n + 1); }
      else throw new Error("invalid");
    } catch { setBindingError(b.pending); } finally { setBusy(false); }
  }
  if (!data && !failed) return null;
  return <section className="space-y-2 rounded-lg border bg-card p-4" dir={locale === "en" ? "ltr" : "rtl"}>
    <h2 className="font-semibold">{t.title}</h2>
    {failed ? <><p role="status" className="text-sm text-muted-foreground">{t.failed}</p>
      <button className="text-sm underline" onClick={() => { setFailed(false); setData(null); setRetry(n => n + 1); }}>{t.retry}</button></>
      : <><p className="text-sm">{data?.verified ? t.verified : t.pending} {data?.verified && <bdi>{data.maskedPhone}</bdi>}</p>
        {!data?.verified && !data?.verificationAvailable && <p className="text-sm text-muted-foreground">{t.unavailable}</p>}
        {!data?.verified && data?.verificationAvailable && <div className="space-y-2">
          {challenge ? <><p className="text-sm">{b.dial} <bdi className="font-mono">{challenge.dial}</bdi></p>
            <button disabled={busy} onClick={() => void bind("COMPLETE")} className="rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground">{b.done}</button>
            <button disabled={busy} onClick={() => { setChallenge(null); setBindingError(""); }} className="px-3 text-sm underline">{b.cancel}</button></>
            : <form className="flex flex-wrap gap-2" onSubmit={event => { event.preventDefault(); void bind("ISSUE"); }}>
              <input aria-label={b.phone} placeholder={b.phone} dir="ltr" type="tel" required maxLength={32} value={phone} onChange={event => setPhone(event.target.value)} className="rounded-md border bg-background px-3 py-2" />
              <button disabled={busy || !phone.trim()} className="rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-50">{b.start}</button>
            </form>}
          {bindingError && <p role="alert" className="text-sm text-destructive">{bindingError}</p>}
        </div>}</>}
  </section>;
}
