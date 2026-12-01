import Link from "next/link";
import { ArrowUpLeft, ArrowUpRight, CalendarDays, Building2 } from "lucide-react";
import { hotelWorkspaceSectionHref } from "@/lib/hotel/dashboard/workspace-navigation";

const labels = {
  fa: { title: "نمای کلی عملیات", intro: "بخش‌های مدیریت این ملک از منوی هتل در دسترس هستند.", today: "مشاهدهٔ وضعیت امروز", property: "ملک انتخاب‌شده" },
  en: { title: "Operations overview", intro: "Use the Hotel sidebar to open this property’s workspaces.", today: "View today’s overview", property: "Selected property" },
  ar: { title: "نظرة عامة على العمليات", intro: "استخدم قائمة الفندق لفتح مساحات العمل لهذا العقار.", today: "عرض نظرة اليوم", property: "العقار المحدد" },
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
    <Link href={hotelWorkspaceSectionHref(locale, organizationId, propertyId, "today")} className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <CalendarDays className="h-4 w-4" aria-hidden="true" />
      {text.today}
      <Arrow className="h-4 w-4" aria-hidden="true" />
    </Link>
  </section>;
}
