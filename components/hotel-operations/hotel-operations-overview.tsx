import Link from "next/link";
import { ArrowUpLeft, ArrowUpRight, CalendarDays, Building2, ClipboardList } from "lucide-react";
import { hotelWorkspaceSectionHref } from "@/lib/hotel/dashboard/workspace-navigation";

const labels = {
  fa: { title: "نمای کلی عملیات", intro: "بخش‌های مدیریت این ملک از منوی هتل در دسترس هستند.", today: "مشاهدهٔ وضعیت امروز", reservations: "ورود به مرکز رزروها", property: "ملک انتخاب‌شده", guestPage: "مشاهدهٔ صفحهٔ درخواست مهمان" },
  en: { title: "Operations overview", intro: "Use the Hotel sidebar to open this property’s workspaces.", today: "View today’s overview", reservations: "Open reservation center", property: "Selected property", guestPage: "Open guest request page" },
  ar: { title: "نظرة عامة على العمليات", intro: "استخدم قائمة الفندق لفتح مساحات العمل لهذا العقار.", today: "عرض نظرة اليوم", reservations: "فتح مركز الحجوزات", property: "العقار المحدد", guestPage: "فتح صفحة طلبات الضيوف" },
} as const;

export function HotelOperationsOverview({ locale, organizationId, propertyId, propertyName }: { locale: string; organizationId: string; propertyId: string; propertyName: string }) {
  const language = locale === "en" || locale === "ar" ? locale : "fa";
  const text = labels[language];
  const Arrow = language === "en" ? ArrowUpRight : ArrowUpLeft;
  return <section className="flex flex-wrap items-center justify-between gap-5 rounded-xl border bg-card p-5 sm:p-6" dir={language === "en" ? "ltr" : "rtl"}>
    <div className="flex min-w-0 items-start gap-3">
      <Building2 className="mt-1 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="min-w-0 space-y-1">
        <h2 className="font-semibold">{text.title}</h2>
        <p className="text-sm text-muted-foreground">{text.intro}</p>
        <p className="text-sm"><span className="text-muted-foreground">{text.property}: </span><bdi>{propertyName}</bdi></p>
      </div>
    </div>
    <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2">
      <Link href={hotelWorkspaceSectionHref(locale, organizationId, propertyId, "today")} className="inline-flex min-h-11 items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <CalendarDays className="h-4 w-4" aria-hidden="true" />
        {text.today}
        <Arrow className="h-4 w-4" aria-hidden="true" />
      </Link>
      <Link href={hotelWorkspaceSectionHref(locale, organizationId, propertyId, "reservations")} className="inline-flex min-h-11 items-center gap-2 rounded-md border bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <ClipboardList className="h-4 w-4" aria-hidden="true" />
        {text.reservations}
        <Arrow className="h-4 w-4" aria-hidden="true" />
      </Link>
      <Link href={`/${locale}/hotel/${encodeURIComponent(organizationId)}/${encodeURIComponent(propertyId)}`} className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {text.guestPage}
        <Arrow className="h-4 w-4" aria-hidden="true" />
      </Link>
    </div>
  </section>;
}
