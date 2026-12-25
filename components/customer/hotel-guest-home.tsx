import Link from "next/link";
import { ArrowLeft, ArrowRight, ClipboardList, UserRound } from "lucide-react";
import { HotelCustomerDashboard } from "@/components/customer/hotel-customer-dashboard";
import { buttonVariants } from "@/components/ui/button-variants";
import { readableTextOnHexColor } from "@/lib/color-contrast";

const copy = {
  fa: {
    title: "اقامت شما",
    intro: "برای ثبت درخواست، پیگیری مهمان یا ورود امن به اطلاعات متصل به حساب خود از اینجا شروع کنید.",
    request: "ثبت یا پیگیری درخواست",
    requestText: "برای هماهنگی با پذیرش، درخواست اقامت خود را بفرستید یا با کد پیگیری وضعیت درخواست مهمان را بررسی کنید.",
    account: "دسترسی امن مشتری",
    accountText: "برای دیدن درخواست‌ها و اقامت‌های متصل به حساب، وارد حساب مشتری همین هتل شوید. ورود به حساب به عضویت باشگاه نیاز ندارد.",
    login: "ورود به حساب مشتری",
  },
  en: {
    title: "Your stay",
    intro: "Start here to send a request, track a guest enquiry, or securely access information linked to your account.",
    request: "Create or track a request",
    requestText: "Send a stay request to reception or check a guest request with its tracking reference.",
    account: "Secure customer access",
    accountText: "Sign in to this hotel's customer account to see requests and stays linked to it. An account does not require club membership.",
    login: "Sign in to your customer account",
  },
  ar: {
    title: "إقامتك",
    intro: "ابدأ من هنا لإرسال طلب أو متابعة استفسار ضيف أو الوصول بأمان إلى المعلومات المرتبطة بحسابك.",
    request: "إنشاء طلب أو متابعته",
    requestText: "أرسل طلب إقامة إلى الاستقبال أو تحقق من طلب الضيف باستخدام رمز المتابعة.",
    account: "وصول آمن للعملاء",
    accountText: "سجّل الدخول إلى حساب العملاء لدى هذا الفندق لعرض الطلبات والإقامات المرتبطة به. الحساب لا يتطلب عضوية النادي.",
    login: "تسجيل الدخول إلى حساب العملاء",
  },
} as const;

export function HotelGuestHome({ locale, customerSlug, claimEnabled, brandColor = null, brandName = null, brandDirection = null }: {
  locale: string;
  customerSlug: string | null;
  claimEnabled: boolean;
  brandColor?: string | null;
  brandName?: string | null;
  brandDirection?: "A" | "D" | null;
}) {
  const language = locale === "en" || locale === "ar" ? locale : "fa";
  const text = copy[language];
  const dir = language === "en" ? "ltr" : "rtl";
  const publicHomeHref = language === "fa" ? "/" : `/${language}`;
  const signInUrl = `/${locale}/login/phone?callbackUrl=${encodeURIComponent(`/${locale}/hotel-reservations/guest`)}`;
  const Arrow = dir === "rtl" ? ArrowLeft : ArrowRight;
  const accent = brandColor && /^#[\da-f]{6}$/i.test(brandColor) ? brandColor : null;
  const accentText = readableTextOnHexColor(accent);
  const frame = brandDirection === "D" ? "rounded-3xl border-0 shadow-md" : "rounded-2xl border shadow-sm";

  if (customerSlug) return <HotelCustomerDashboard
    locale={locale}
    customerSlug={customerSlug}
    claimEnabled={claimEnabled}
    signInUrl={signInUrl}
    brandColor={brandColor}
    brandName={brandName}
    brandDirection={brandDirection}
  />;

  return <main className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 sm:py-12" dir={dir} data-hotel-guest-dashboard data-brand-direction={brandDirection} style={brandColor && /^#[\da-f]{6}$/i.test(brandColor) ? { borderTop: `3px solid ${brandColor}` } : undefined}>
    <header className="mb-8 max-w-3xl space-y-3">
      <p className="text-sm font-medium text-muted-foreground">{brandName ? `${brandName} · ` : ""}{language === "fa" ? "همراه اقامت شما" : language === "ar" ? "معك طوال إقامتك" : "Here for your stay"}</p>
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{text.title}</h1>
      <p className="text-base leading-7 text-muted-foreground">{text.intro}</p>
    </header>
    <div className="grid gap-5 md:grid-cols-2">
      <section aria-labelledby="guest-request-title" className={`${frame} bg-card p-5 sm:p-7`}>
        <div className="flex items-start gap-4"><span className="grid size-11 shrink-0 place-items-center rounded-xl bg-muted" aria-hidden="true"><ClipboardList className="size-5" /></span><div className="min-w-0 flex-1 space-y-3"><h2 id="guest-request-title" className="text-lg font-semibold">{text.request}</h2><p className="max-w-2xl text-sm leading-6 text-muted-foreground">{text.requestText}</p><Link href={publicHomeHref} className={`${buttonVariants({ variant: "default" })} mt-2 min-h-11 w-full justify-between sm:w-auto`} style={accent ? { backgroundColor: accent, borderColor: accent, color: accentText } : undefined}><span>{text.request}</span><Arrow className="size-4" aria-hidden="true" /></Link></div></div>
      </section>
      <section aria-labelledby="guest-account-title" className={`${frame} bg-card p-5 sm:p-7`}>
        <div className="flex items-start gap-4"><span className="grid size-11 shrink-0 place-items-center rounded-xl bg-muted" aria-hidden="true"><UserRound className="size-5" /></span><div className="min-w-0 flex-1 space-y-3"><h2 id="guest-account-title" className="text-lg font-semibold">{text.account}</h2><p className="max-w-2xl text-sm leading-6 text-muted-foreground">{text.accountText}</p><Link href={signInUrl} className={`${buttonVariants({ variant: "outline" })} mt-2 min-h-11 w-full justify-between sm:w-auto`}><span>{text.login}</span><Arrow className="size-4" aria-hidden="true" /></Link></div></div>
      </section>
    </div>
  </main>;
}
