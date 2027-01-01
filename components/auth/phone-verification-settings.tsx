"use client";

import { useEffect, useState } from "react";
import { appFetch } from "@/lib/app-base-path";

type PhoneStatus = { verified: boolean; maskedPhone: string | null; verificationAvailable?: boolean };

const labels = {
  fa: {
    title: "تأیید شماره موبایل",
    verified: "شماره موبایل شما تأیید شده است.",
    pending: "شماره موبایل شما هنوز تأیید نشده است.",
    unavailable: "تأیید شماره از طریق USSD فعلاً در دسترس نیست.",
    failed: "دریافت وضعیت تأیید انجام نشد.",
    retry: "تلاش دوباره",
    phone: "شماره موبایل",
    start: "شروع تأیید با USSD",
    dial: "این کد را با همان شماره موبایل شماره‌گیری کنید.",
    done: "بررسی تأیید",
    pendingVerify: "تأیید انجام نشد یا درخواست منقضی شده است.",
    cancel: "انصراف",
    another: "تأیید شماره دیگر",
    boundOther: "این شماره موبایل قبلاً برای حساب دیگری تأیید شده است. حساب‌ها به صورت خودکار ادغام نمی‌شوند؛ لطفاً از حساب مالک شماره استفاده کنید یا با پشتیبانی تماس بگیرید.",
    differentPhone: "این حساب قبلاً با شماره موبایل دیگری تأیید شده است.",
  },
  en: {
    title: "Mobile phone verification",
    verified: "Your mobile number is verified.",
    pending: "Your mobile number is not verified yet.",
    unavailable: "USSD verification is currently unavailable.",
    failed: "Could not load phone verification status.",
    retry: "Retry",
    phone: "Mobile number",
    start: "Start USSD verification",
    dial: "Dial this code from the same mobile number.",
    done: "Check verification",
    pendingVerify: "Verification is incomplete or expired.",
    cancel: "Cancel",
    another: "Verify another number",
    boundOther: "This mobile number is already verified on another account. Accounts are not merged automatically; verify from the account that owns the number or contact support.",
    differentPhone: "This account is already verified with a different mobile number.",
  },
  ar: {
    title: "تحقق من رقم الهاتف",
    verified: "تم تحقق من رقم الهاتف الخاص بك.",
    pending: "لم يتم تحقق من رقم الهاتف بعد.",
    unavailable: "التحقق عبر USSD غير متاح حالياً.",
    failed: "تعذر تحميل حالة التحقق من الهاتف.",
    retry: "إعادة المحاولة",
    phone: "رقم الهاتف",
    start: "بدء التحقق عبر USSD",
    dial: "اتصال به هذا الرمز من نفس رقم الهاتف.",
    done: "التحقق من النتيجة",
    pendingVerify: "لم يكتمل التحقق أو انتهت صلاحيته.",
    cancel: "إلغاء",
    another: "تحقق من رقم آخر",
    boundOther: "هذا الرقم محقق بالفعل على حساب آخر. لا يتم دميل الحسابات تلقائياً؛ تحقق من الحساب المالك للرقم أو اتصل بالدعم.",
    differentPhone: "هذا الحساب محقق بالفعل برقم هاتف آخر.",
  },
};

const conflictMessages = {
  fa: {
    PHONE_BOUND_OTHER: labels.fa.boundOther,
    USER_HAS_DIFFERENT_PHONE: labels.fa.differentPhone,
  },
  en: {
    PHONE_BOUND_OTHER: labels.en.boundOther,
    USER_HAS_DIFFERENT_PHONE: labels.en.differentPhone,
  },
  ar: {
    PHONE_BOUND_OTHER: labels.ar.boundOther,
    USER_HAS_DIFFERENT_PHONE: labels.ar.differentPhone,
  },
};

export function PhoneVerificationSettings({ locale, organizationId }: { locale: string; organizationId?: string | null }) {
  const lang = locale === "en" || locale === "ar" ? locale : "fa";
  const t = labels[lang];
  const conflicts = conflictMessages[lang];
  const [data, setData] = useState<PhoneStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [showBind, setShowBind] = useState(false);
  const [phone, setPhone] = useState("");
  const [challenge, setChallenge] = useState<{ challengeId: string; dial: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [bindingError, setBindingError] = useState<string | false>(false);

  useEffect(() => {
    const controller = new AbortController();
    void appFetch("/api/auth/phone/status", { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("unavailable");
        const result = await response.json();
        if (typeof result.verified !== "boolean") throw new Error("invalid");
        if (!controller.signal.aborted) setData(result);
      }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [retry]);

  async function bind(action: "ISSUE" | "COMPLETE") {
    setBusy(true);
    setBindingError(false);
    try {
      const body: Record<string, string> = { action };
      if (action === "ISSUE") {
        body.phone = phone;
        if (organizationId) body.organizationId = organizationId;
      } else {
        body.challengeId = challenge?.challengeId ?? "";
      }
      const response = await appFetch("/api/auth/phone/binding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        const code = typeof result.code === "string" ? result.code : "";
        setBindingError(code && conflicts[code as keyof typeof conflicts] ? conflicts[code as keyof typeof conflicts] : t.pendingVerify);
        return;
      }
      if (action === "ISSUE" && typeof result.challengeId === "string" && typeof result.dial === "string") setChallenge(result);
      else if (action === "COMPLETE" && result.verified === true) {
        setChallenge(null);
        setPhone("");
        setShowBind(false);
        setRetry(current => current + 1);
      } else setBindingError(t.pendingVerify);
    } catch {
      setBindingError(t.pendingVerify);
    } finally {
      setBusy(false);
    }
  }

  if (!data && !failed) return null;
  return (
    <section className="space-y-2 rounded-lg border bg-card p-4" dir={locale === "en" ? "ltr" : "rtl"}>
      <h2 className="font-semibold">{t.title}</h2>
      {failed ? (
        <>
          <p role="status" className="text-sm text-muted-foreground">{t.failed}</p>
          <button className="text-sm underline" onClick={() => { setFailed(false); setData(null); setRetry(current => current + 1); }}>{t.retry}</button>
        </>
      ) : data?.verified && !showBind ? (
        <div className="space-y-2">
          <p className="text-sm">{t.verified} {data.maskedPhone && <bdi>{data.maskedPhone}</bdi>}</p>
          <button disabled={busy} className="text-sm underline" onClick={() => { setShowBind(true); setChallenge(null); setPhone(""); setBindingError(false); }}>{t.another}</button>
        </div>
      ) : (
        <div className="space-y-2">
          {!data?.verified && <p className="text-sm">{t.pending}</p>}
          {!data?.verificationAvailable && <p className="text-sm text-muted-foreground">{t.unavailable}</p>}
          {data?.verificationAvailable && (showBind || !data?.verified) && (challenge
            ? <>
                <p className="text-sm">{t.dial} <bdi className="font-mono">{challenge.dial}</bdi></p>
                <button disabled={busy} onClick={() => void bind("COMPLETE")} className="rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground">{t.done}</button>
                <button disabled={busy} onClick={() => { setChallenge(null); setBindingError(false); }} className="px-3 text-sm underline">{t.cancel}</button>
              </>
            : <form className="flex flex-wrap gap-2" onSubmit={event => { event.preventDefault(); void bind("ISSUE"); }}>
                <input aria-label={t.phone} placeholder={t.phone} dir="ltr" type="tel" required maxLength={32} value={phone} onChange={event => setPhone(event.target.value)} className="rounded-md border bg-background px-3 py-2" />
                <button disabled={busy || !phone.trim()} className="rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-50">{t.start}</button>
              </form>)}
          {typeof bindingError === "string" && <p role="alert" className="text-sm text-destructive">{bindingError}</p>}
        </div>
      )}
    </section>
  );
}