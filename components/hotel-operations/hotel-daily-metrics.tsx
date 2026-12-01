import Link from "next/link";

const metricOrder = ["arrivals", "departures", "inHouse", "outOfService"] as const;

type MetricKey = (typeof metricOrder)[number];
type MetricUnit = "RESERVATIONS" | "GUESTS" | "ROOMS";
type DailyMetric =
  | { state: "AVAILABLE"; value: number; unit: MetricUnit; asOf: string; source: string }
  | { state: "UNAVAILABLE"; reason: "NO_SOURCE" | "SCHEMA_NOT_READY" | "NOT_CONFIGURED" | "NOT_IMPLEMENTED" | "PERMISSION_REQUIRED"; unit: MetricUnit };

const copy = {
  fa: { title: "وضعیت امروز", date: "تاریخ کاری", updated: "آخرین دریافت", refresh: "به‌روزرسانی", refreshing: "در حال به‌روزرسانی…", training: "محیط آموزشی", unavailable: "در دسترس نیست", roomsLink: "نمای اتاق‌ها و موجودی", labels: ["ورودهای امروز", "خروج‌های امروز", "مهمانان حاضر", "اتاق‌های خارج از سرویس"] },
  en: { title: "Today’s operations", date: "Business date", updated: "Last received", refresh: "Refresh", refreshing: "Refreshing…", training: "Training property", unavailable: "Unavailable", roomsLink: "View rooms and inventory", labels: ["Arrivals today", "Departures today", "In-house guests", "Out-of-service rooms"] },
  ar: { title: "عمليات اليوم", date: "تاريخ العمل", updated: "آخر استلام", refresh: "تحديث", refreshing: "جارٍ التحديث…", training: "منشأة تدريبية", unavailable: "غير متاح", roomsLink: "عرض الغرف والمخزون", labels: ["وصول اليوم", "مغادرة اليوم", "الضيوف المقيمون", "الغرف خارج الخدمة"] },
} as const;

const unitCopy: Record<keyof typeof copy, Record<MetricUnit, string>> = {
  fa: { RESERVATIONS: "رزرو", GUESTS: "مهمان", ROOMS: "اتاق" },
  en: { RESERVATIONS: "reservations", GUESTS: "guests", ROOMS: "rooms" },
  ar: { RESERVATIONS: "حجوزات", GUESTS: "ضيوف", ROOMS: "غرف" },
};

const unavailableDetails = {
  fa: { setup: "تنظیمات این شاخص کامل نشده است.", access: "دسترسی به این شاخص محدود است.", source: "هنوز داده‌ای برای این شاخص در دسترس نیست." },
  en: { setup: "This metric still needs to be configured.", access: "Access to this metric is restricted.", source: "Data for this metric is not available yet." },
  ar: { setup: "لم يكتمل إعداد هذا المؤشر.", access: "الوصول إلى هذا المؤشر محدود.", source: "بيانات هذا المؤشر غير متاحة بعد." },
} as const;

function unavailableDetail(reason: Extract<DailyMetric, { state: "UNAVAILABLE" }>["reason"], locale: keyof typeof copy) {
  const details = unavailableDetails[locale];
  if (reason === "PERMISSION_REQUIRED") return details.access;
  if (reason === "NOT_CONFIGURED") return details.setup;
  return details.source;
}

export function HotelDailyMetrics({
  locale,
  property,
  businessDate,
  generatedAt,
  metrics,
  roomsHref,
  onRefresh,
  refreshing,
}: {
  locale: keyof typeof copy;
  property: { name: string; timezone: string; environment: "OPERATIONS" | "TRAINING" };
  businessDate: string;
  generatedAt: string;
  metrics: Record<MetricKey, DailyMetric>;
  roomsHref?: string;
  onRefresh: () => void;
  refreshing: boolean;
}) {
  const text = copy[locale];
  const numbers = new Intl.NumberFormat(locale);
  // businessDate is already the property's local civil date; formatting its
  // UTC-safe representation avoids shifting a day in UTC+14/UTC-12 zones.
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" })
    .format(new Date(`${businessDate}T12:00:00Z`));
  const updatedTime = new Intl.DateTimeFormat(locale, { timeStyle: "short", timeZone: property.timezone })
    .format(new Date(generatedAt));
  const propertyName = property.environment === "TRAINING"
    ? ({ fa: "دمو", en: "Demo", ar: "تجريبي" } as const)[locale]
    : property.name;

  return (
    <section id="hotel-daily-operations" className="space-y-3 scroll-mt-24" dir={locale === "en" ? "ltr" : "rtl"}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{text.title}</h2>
          <p className="text-sm text-muted-foreground"><bdi>{propertyName}</bdi> · <bdi>{text.date}: {date}</bdi> · <bdi>{property.timezone}</bdi> · <bdi>{text.updated}: {updatedTime}</bdi></p>
        </div>
        <button type="button" onClick={onRefresh} disabled={refreshing} className="inline-flex min-h-11 items-center rounded-md border bg-background px-3 text-sm font-medium transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait disabled:opacity-60">
          {refreshing ? text.refreshing : text.refresh}
        </button>
        {property.environment === "TRAINING" && <p className="text-sm font-medium">{text.training}</p>}
      </header>
      <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {metricOrder.map((key, index) => {
          const metric = metrics[key];
          return (
            <div key={key} className="min-w-0 rounded-lg border bg-card p-4">
              <dt className="text-sm text-muted-foreground">{text.labels[index]}</dt>
              <dd className="mt-2 font-medium">
                {metric.state === "AVAILABLE"
                  ? <div className="flex items-baseline gap-2"><bdi className="text-2xl tabular-nums">{numbers.format(metric.value)}</bdi><span className="text-sm font-normal text-muted-foreground">{unitCopy[locale][metric.unit]}</span></div>
                  : <><span>{text.unavailable}</span><span className="ms-2 text-sm font-normal text-muted-foreground">({unitCopy[locale][metric.unit]})</span><span className="mt-1 block text-sm font-normal text-muted-foreground">{unavailableDetail(metric.reason, locale)}</span></>}
              </dd>
              {key === "outOfService" && roomsHref ? <p className="mt-3 text-sm"><Link href={roomsHref} className="font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{text.roomsLink}</Link></p> : null}
            </div>
          );
        })}
      </dl>
    </section>
  );
}
