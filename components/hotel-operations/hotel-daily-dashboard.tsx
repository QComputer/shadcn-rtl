"use client";

import { useEffect, useState } from "react";
import { HotelDailyMetrics } from "./hotel-daily-metrics";

type MetricUnit = "RESERVATIONS" | "GUESTS" | "ROOMS";
type Metric =
  | { state: "AVAILABLE"; value: number; asOf: string; source: string; unit: MetricUnit }
  | { state: "UNAVAILABLE"; reason: "NO_SOURCE" | "SCHEMA_NOT_READY" | "NOT_CONFIGURED" | "NOT_IMPLEMENTED" | "PERMISSION_REQUIRED"; unit: MetricUnit };

type Dashboard = {
  businessDate: string;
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

export function HotelDailyDashboard({ organizationId, propertyId, locale }: {
  organizationId: string;
  propertyId: string;
  locale: "fa" | "en" | "ar";
}) {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [failed, setFailed] = useState(false);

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
      });

    return () => controller.abort();
  }, [organizationId, propertyId]);

  if (failed) return <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm">{requestError[locale]}</p>;
  if (!dashboard) return <div aria-busy="true" className="h-40 animate-pulse rounded-lg border bg-muted/40" />;

  return <HotelDailyMetrics
    locale={locale}
    property={dashboard.scope.property}
    businessDate={dashboard.businessDate}
    metrics={dashboard.metrics}
  />;
}
