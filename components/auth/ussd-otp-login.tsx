"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { signIn } from "next-auth/react";
import { appPath } from "@/lib/app-base-path";
import { safeCustomerPhoneLoginCallback } from "@/lib/customer-auth/phone-login-callback";

type Props = {
  organization: { slug: string; name: string; logo: string | null } | null;
  locale: string;
  callbackUrl?: string;
  dialPath: string | null;
};

export function UssdOtpLogin({ organization, locale, callbackUrl, dialPath }: Props) {
  const router = useRouter();
  const [otp, setOtp] = useState(["", "", "", ""]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expiryCountdown, setExpiryCountdown] = useState(0);
  const inputs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (expiryCountdown <= 0) return;
    const timer = setTimeout(() => setExpiryCountdown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [expiryCountdown]);

  const orgName = organization?.name ?? "";
  const orgSlug = organization?.slug ?? "";
  const telHref = dialPath ? `tel:*${dialPath.replace(/^\*/, "")}#` : null;

  const verifyOtp = async (code: string) => {
    if (loading) return;
    if (expiryCountdown <= 0 && expiryCountdown !== 0) return;
    setLoading(true);
    setError(null);
    const result = await signIn("customer-phone", { otp: code, organization: orgSlug, redirect: false });
    if (result?.error) {
      setError("کد تأیید نامعتبر یا منقضی شده است.");
      setOtp(["", "", "", ""]);
      inputs.current[0]?.focus();
    } else {
      const fallback = appPath(`/${locale}`);
      router.push(appPath(safeCustomerPhoneLoginCallback(callbackUrl, locale, window.location.origin, fallback)));
      router.refresh();
    }
    setLoading(false);
  };

  const handleOtpChange = (index: number, value: string) => {
    const digit = value.replace(/\D/g, "").slice(-1);
    const next = [...otp];
    next[index] = digit;
    setOtp(next);
    if (digit && index < 3) inputs.current[index + 1]?.focus();
    const code = next.join("");
    if (code.length === 4 && next.every((d) => d)) void verifyOtp(code);
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const paste = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 4);
    const next = paste.split("");
    while (next.length < 4) next.push("");
    setOtp(next);
    if (next.every((d) => d)) void verifyOtp(next.join(""));
  };

  return (
    <div className="mx-auto w-full max-w-sm space-y-6 p-4" dir="rtl">
      <div className="space-y-2 text-center">
        <h1 className="text-2xl font-semibold">ورود یا ثبت‌نام</h1>
        {orgName && <p className="text-muted-foreground text-sm">{orgName}</p>}
      </div>
      <div className="space-y-4">
        {telHref && (
          <a href={telHref} className="block w-full rounded-md bg-primary px-4 py-2 text-center text-primary-foreground">
            شماره‌گیری کد USSD برای دریافت کد
          </a>
        )}
        <p className="text-center text-sm text-muted-foreground">پس از شماره‌گیری، کد ۴ رقمی را وارد کنید.</p>
        <div className="flex justify-center gap-2" dir="ltr" onPaste={handlePaste}>
          {otp.map((d, i) => (
            <input
              key={i}
              ref={(el) => { inputs.current[i] = el; }}
              type="text"
              inputMode="numeric"
              maxLength={1}
              value={d}
              onChange={(e) => handleOtpChange(i, e.target.value)}
              className="h-12 w-12 rounded-md border text-center text-lg"
              disabled={loading}
            />
          ))}
        </div>
        {error && <p className="text-center text-sm text-destructive">{error}</p>}
        <button
          onClick={() => void verifyOtp(otp.join(""))}
          disabled={loading || otp.some((d) => !d)}
          className="w-full rounded-md bg-primary px-4 py-2 text-primary-foreground disabled:opacity-50"
        >
          {loading ? "..." : "تأیید"}
        </button>
      </div>
    </div>
  );
}
