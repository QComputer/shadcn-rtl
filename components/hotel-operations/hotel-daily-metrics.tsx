const metricOrder = ["arrivals", "departures", "inHouse", "outOfService"] as const;

type MetricKey = (typeof metricOrder)[number];
type DailyMetric =
  | { state: "AVAILABLE"; value: number; asOf: string; source: string }
  | { state: "UNAVAILABLE"; reason: "NO_SOURCE" | "SCHEMA_NOT_READY" | "NOT_CONFIGURED" | "NOT_IMPLEMENTED" | "PERMISSION_REQUIRED" };

const copy = {
  fa: { title: "وضعیت امروز", training: "محیط آموزشی", unavailable: "در دسترس نیست", labels: ["ورودهای امروز", "خروج‌های امروز", "مهمانان حاضر", "اتاق‌های خارج از سرویس"] },
  en: { title: "Today’s operations", training: "Training property", unavailable: "Unavailable", labels: ["Arrivals today", "Departures today", "In-house guests", "Out-of-service rooms"] },
  ar: { title: "عمليات اليوم", training: "منشأة تدريبية", unavailable: "غير متاح", labels: ["وصول اليوم", "مغادرة اليوم", "الضيوف المقيمون", "الغرف خارج الخدمة"] },
} as const;

export function HotelDailyMetrics({
  locale,
  property,
  metrics,
}: {
  locale: keyof typeof copy;
  property: { name: string; timezone: string; environment: "OPERATIONS" | "TRAINING" };
  metrics: Record<MetricKey, DailyMetric>;
}) {
  const text = copy[locale];
  const numbers = new Intl.NumberFormat(locale);

  return (
    <section className="space-y-3" dir={locale === "en" ? "ltr" : "rtl"}>
      <header>
        <h2 className="text-lg font-semibold">{text.title}</h2>
        <p className="text-sm text-muted-foreground"><bdi>{property.name}</bdi> · <bdi>{property.timezone}</bdi></p>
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
                  ? <bdi className="text-2xl tabular-nums">{numbers.format(metric.value)}</bdi>
                  : text.unavailable}
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
