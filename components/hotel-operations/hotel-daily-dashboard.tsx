"use client";

import { useEffect, useState } from "react";
import { HotelDailyMetrics } from "./hotel-daily-metrics";

type MetricUnit = "RESERVATIONS" | "GUESTS" | "ROOMS";
type Metric =
  | { state: "AVAILABLE"; value: number; asOf: string; source: string; unit: MetricUnit }
  | { state: "UNAVAILABLE"; reason: "NO_SOURCE" | "SCHEMA_NOT_READY" | "NOT_CONFIGURED" | "NOT_IMPLEMENTED" | "PERMISSION_REQUIRED"; unit: MetricUnit };

type Dashboard = {
  businessDate: string;
  generatedAt: string;
  scope: {
    organization: { id: string };
    property: { id: string; name: string; timezone: string; environment: "OPERATIONS" | "TRAINING" };
  };
  metrics: { arrivals: Metric; departures: Metric; inHouse: Metric; outOfService: Metric };
};

const requestError = {
  fa: "وضعیت امروز بارگذاری نشد. صفحه را تازه کنید یا با پشتیبانی تماس بگیرید.",
  en: "Today’s operations could not be loaded. Refresh the page or contact support.",
  ar: "تعذر تحميل حالة اليوم. حدّث الصفحة أو تواصل مع الدعم.",
} as const;

const retryText = {
  fa: "تلاش دوباره",
  en: "Try again",
  ar: "حاول مرة أخرى",
} as const;

const refreshError = {
  fa: "به‌روزرسانی انجام نشد؛ آخرین دادهٔ دریافت‌شده نمایش داده می‌شود.",
  en: "Refresh failed. Showing the last data received.",
  ar: "تعذر التحديث. يتم عرض آخر بيانات تم استلامها.",
} as const;

export function HotelDailyDashboard({ organizationId, propertyId, locale }: {
  organizationId: string;
  propertyId: string;
  locale: "fa" | "en" | "ar";
}) {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [failed, setFailed] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [requestNumber, setRequestNumber] = useState(0);

  function refresh() {
    setFailed(false);
    setIsLoading(true);
    setRequestNumber((current) => current + 1);
  }

  useEffect(() => {
    const controller = new AbortController();
    const url = `/api/organizations/${encodeURIComponent(organizationId)}/hotels/${encodeURIComponent(propertyId)}/dashboard`;

    fetch(url, { credentials: "same-origin", cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Hotel dashboard request failed");
        return response.json() as Promise<Dashboard>;
      })
      .then((data) => {
        if (data.scope.organization.id !== organizationId || data.scope.property.id !== propertyId) {
          throw new Error("Hotel dashboard scope mismatch");
        }
        setDashboard(data);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });

    return () => controller.abort();
  }, [organizationId, propertyId, requestNumber]);

  if (!dashboard && failed) return <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm">
    <p>{requestError[locale]}</p>
    <button type="button" className="inline-flex min-h-11 items-center rounded-md border bg-background px-3 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={refresh}>{retryText[locale]}</button>
  </div>;
  if (!dashboard) return <div aria-busy="true" className="h-40 animate-pulse rounded-lg border bg-muted/40" />;

  return <div className="space-y-2">
    <HotelDailyMetrics
      locale={locale}
      property={dashboard.scope.property}
      businessDate={dashboard.businessDate}
      generatedAt={dashboard.generatedAt}
      metrics={dashboard.metrics}
      onRefresh={refresh}
      refreshing={isLoading}
    />
    {failed && <p role="status" className="text-sm text-destructive">{refreshError[locale]}</p>}
  </div>;
}
