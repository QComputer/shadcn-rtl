import Link from "next/link";
import { ArrowLeft, ArrowRight, BedDouble, ClipboardList, UserRound } from "lucide-react";
import { GuestClaimPanel } from "@/components/customer/guest-claim-panel";
import { buttonVariants } from "@/components/ui/button";

const copy = {
  fa: {
    title: "اقامت شما",
    intro: "برای هماهنگی اقامت و پیگیری درخواست‌ها از اینجا شروع کنید. ثبت درخواست و پیگیری آن به ساخت حساب نیاز ندارد.",
    requestTitle: "برنامه‌ریزی یا پیگیری درخواست",
    requestDescription: "با انتخاب اقامتگاه و تاریخ، درخواست هماهنگی را برای پذیرش بفرستید یا کد پیگیری خود را بررسی کنید.",
    requestAction: "درخواست اقامت یا پیگیری",
    accountTitle: "دسترسی امن به اقامت‌ها",
    accountDescription: "با حساب مشتری همین هتل وارد شوید تا اقامت‌های متصل‌شده به حساب را ببینید یا با تأیید جداگانه، اقامت مهمان را به حساب متصل کنید.",
    accountAction: "ورود به حساب مشتری",
    ownedTitle: "اقامت‌های حساب شما",
    ownedIntro: "فقط اقامت‌هایی نمایش داده می‌شوند که پس از احراز هویت و تأیید مالکیت به همین حساب متصل شده‌اند. عضویت باشگاه لازم نیست.",
    accessUnavailable: "اتصال امن سوابق مهمان در این محیط هنوز فعال نیست. می‌توانید بدون حساب با پذیرش هماهنگ کنید یا کد پیگیری درخواست را بررسی کنید.",
    signInAgain: "ورود با حساب دیگر",
  },
  en: {
    title: "Your stay",
    intro: "Start here to coordinate a stay or follow a request. You do not need an account to send or track a request.",
    requestTitle: "Plan or track a request",
    requestDescription: "Choose a property and dates to contact reception, or check a request with its tracking reference.",
    requestAction: "Request a stay or track it",
    accountTitle: "Secure access to stays",
    accountDescription: "Sign in to this hotel's customer account to see stays already attached to it, or explicitly claim a guest stay after separate verification.",
    accountAction: "Sign in to your customer account",
    ownedTitle: "Stays attached to your account",
    ownedIntro: "Only stays linked after identity and ownership checks appear here. Customer club membership is not required.",
    accessUnavailable: "Secure guest record linking is not enabled in this environment yet. You can still coordinate with reception or check a request using its reference.",
    signInAgain: "Sign in with another account",
  },
  ar: {
    title: "إقامتك",
    intro: "ابدأ من هنا لتنسيق الإقامة ومتابعة الطلبات. لا تحتاج إلى حساب لإرسال الطلب أو متابعته.",
    requestTitle: "خطط لإقامة أو تابع طلباً",
    requestDescription: "اختر المنشأة والتواريخ للتواصل مع الاستقبال، أو تحقق من الطلب باستخدام رمز المتابعة.",
    requestAction: "طلب إقامة أو متابعتها",
    accountTitle: "وصول آمن إلى الإقامات",
    accountDescription: "سجّل الدخول إلى حساب العملاء لدى هذا الفندق لعرض الإقامات المرتبطة به، أو اربط إقامة ضيف بعد تحقق وموافقة منفصلين.",
    accountAction: "تسجيل الدخول إلى حساب العملاء",
    ownedTitle: "الإقامات المرتبطة بحسابك",
    ownedIntro: "تظهر هنا الإقامات التي رُبطت بعد التحقق من الهوية والملكية. لا يلزم الانضمام إلى نادي العملاء.",
    accessUnavailable: "ربط سجلات الضيوف بشكل آمن غير مفعّل في هذه البيئة بعد. يمكنك التنسيق مع الاستقبال أو متابعة الطلب باستخدام رمزه.",
    signInAgain: "تسجيل الدخول بحساب آخر",
  },
} as const;

export function HotelGuestHome({ locale, customerSlug, stayAccessEnabled }: {
  locale: string;
  customerSlug: string | null;
  stayAccessEnabled: boolean;
}) {
  const language = locale === "en" || locale === "ar" ? locale : "fa";
  const text = copy[language];
  const dir = language === "en" ? "ltr" : "rtl";
  const loginUrl = `/${locale}/login?callbackUrl=${encodeURIComponent(`/${locale}/hotel-reservations/guest`)}`;
  const Arrow = dir === "rtl" ? ArrowLeft : ArrowRight;

  return <main className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 sm:py-12" dir={dir}>
    <header className="mb-8 max-w-3xl space-y-3">
      <p className="text-sm font-medium text-muted-foreground">{language === "fa" ? "همراه اقامت شما" : language === "ar" ? "معك طوال إقامتك" : "Here for your stay"}</p>
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{text.title}</h1>
      <p className="text-base leading-7 text-muted-foreground">{text.intro}</p>
    </header>

    <section aria-label={text.requestTitle} className="mb-5 rounded-2xl border bg-card p-5 shadow-sm sm:p-7">
      <div className="flex items-start gap-4">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-muted text-foreground" aria-hidden="true"><ClipboardList className="size-5" /></span>
        <div className="min-w-0 flex-1 space-y-2">
          <h2 className="text-lg font-semibold">{text.requestTitle}</h2>
          <p className="max-w-2xl text-sm leading-6 text-muted-foreground">{text.requestDescription}</p>
          <Link href="/" className={`${buttonVariants({ variant: "default" })} mt-2 min-h-11 w-full justify-between sm:w-auto`}>
            <span>{text.requestAction}</span><Arrow className="size-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>

    <section aria-label={text.accountTitle} className="rounded-2xl border bg-card p-5 shadow-sm sm:p-7">
      <div className="flex items-start gap-4">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-muted text-foreground" aria-hidden="true">{customerSlug ? <BedDouble className="size-5" /> : <UserRound className="size-5" />}</span>
        <div className="min-w-0 flex-1 space-y-3">
          <h2 className="text-lg font-semibold">{customerSlug ? text.ownedTitle : text.accountTitle}</h2>
          <p className="max-w-2xl text-sm leading-6 text-muted-foreground">{customerSlug ? text.ownedIntro : text.accountDescription}</p>
          {customerSlug ? <>
            {stayAccessEnabled ? <GuestClaimPanel locale={locale} slug={customerSlug} kind="HOTEL" /> : <p role="status" className="rounded-xl bg-muted/60 p-4 text-sm leading-6">{text.accessUnavailable}</p>}
            <Link href={loginUrl} className={`${buttonVariants({ variant: "outline" })} min-h-11 w-full sm:w-auto`}><span>{text.signInAgain}</span></Link>
          </> : <Link href={loginUrl} className={`${buttonVariants({ variant: "outline" })} min-h-11 w-full justify-between sm:w-auto`}>
            <span>{text.accountAction}</span><Arrow className="size-4" aria-hidden="true" />
          </Link>}
        </div>
      </div>
    </section>
  </main>;
}
