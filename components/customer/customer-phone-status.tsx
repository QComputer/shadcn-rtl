"use client";

import { useEffect, useState } from "react";
import { appFetch } from "@/lib/app-base-path";

const labels = {
  fa: { title: "شماره موبایل حساب", verified: "شماره تأیید شده است.", pending: "شماره موبایل هنوز تأیید نشده است.", unavailable: "تأیید شماره از طریق USSD فعلاً در دسترس نیست.", failed: "دریافت وضعیت شماره انجام نشد.", retry: "تلاش دوباره" },
  en: { title: "Account mobile number", verified: "Phone number verified.", pending: "Your mobile number is not verified yet.", unavailable: "USSD verification is currently unavailable.", failed: "Could not load phone status.", retry: "Retry" },
  ar: { title: "رقم الهاتف للحساب", verified: "تم التحقق من الرقم.", pending: "لم يتم التحقق من الرقم بعد.", unavailable: "التحقق عبر USSD غير متاح حالياً.", failed: "تعذر تحميل حالة الرقم.", retry: "إعادة المحاولة" },
};

export function CustomerPhoneStatus({ locale }: { locale: string }) {
  const t = labels[locale === "en" || locale === "ar" ? locale : "fa"];
  const [data, setData] = useState<{ verified: boolean; maskedPhone: string | null } | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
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
  if (!data && !failed) return null;
  return <section className="space-y-2 rounded-lg border bg-card p-4" dir={locale === "en" ? "ltr" : "rtl"}>
    <h2 className="font-semibold">{t.title}</h2>
    {failed ? <><p role="status" className="text-sm text-muted-foreground">{t.failed}</p>
      <button className="text-sm underline" onClick={() => { setFailed(false); setData(null); setRetry(n => n + 1); }}>{t.retry}</button></>
      : <><p className="text-sm">{data?.verified ? t.verified : t.pending} {data?.verified && <bdi>{data.maskedPhone}</bdi>}</p>
        {!data?.verified && <p className="text-sm text-muted-foreground">{t.unavailable}</p>}</>}
  </section>;
}
