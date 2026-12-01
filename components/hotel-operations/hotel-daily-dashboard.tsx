"use client";

import { useEffect, useState } from "react";
import { HotelDailyMetrics } from "./hotel-daily-metrics";
import { refreshMatches, reservationCenterRefreshEvent } from "@/lib/hotel/management/reservation-center-feedback";
import { hotelWorkspaceSectionHref } from "@/lib/hotel/dashboard/workspace-navigation";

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

export function isHotelDashboardForScope(dashboard: Dashboard | null, organizationId: string, propertyId: string) {
  return dashboard?.scope.organization.id === organizationId && dashboard.scope.property.id === propertyId;
}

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

export function HotelDailyDashboard({ organizationId, propertyId, locale, canAccessRooms = false }: {
  organizationId: string;
  propertyId: string;
  locale: "fa" | "en" | "ar";
  canAccessRooms?: boolean;
}) {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [failedScope, setFailedScope] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [requestNumber, setRequestNumber] = useState(0);
  const requestScope = `${organizationId}\u0000${propertyId}`;
  const failed = failedScope === requestScope;

  function refresh() {
    setFailedScope(null);
    setIsLoading(true);
    setRequestNumber((current) => current + 1);
  }

  useEffect(() => {
    const listener = (event: Event) => {
      if (refreshMatches((event as CustomEvent<unknown>).detail, { organizationId, propertyId })) refresh();
    };
    window.addEventListener(reservationCenterRefreshEvent, listener);
    return () => window.removeEventListener(reservationCenterRefreshEvent, listener);
  }, [organizationId, propertyId]);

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
        setFailedScope(null);
        setDashboard(data);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setFailedScope(requestScope);
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });

    return () => controller.abort();
  }, [organizationId, propertyId, requestNumber, requestScope]);

  const currentDashboard = isHotelDashboardForScope(dashboard, organizationId, propertyId) ? dashboard : null;

  if (!currentDashboard && failed) return <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm">
    <p>{requestError[locale]}</p>
    <button type="button" className="inline-flex min-h-11 items-center rounded-md border bg-background px-3 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={refresh}>{retryText[locale]}</button>
  </div>;
  if (!currentDashboard) return <div aria-busy="true" className="h-40 animate-pulse rounded-lg border bg-muted/40" />;

  return <div className="space-y-2">
    <HotelDailyMetrics
      locale={locale}
      property={currentDashboard.scope.property}
      businessDate={currentDashboard.businessDate}
      generatedAt={currentDashboard.generatedAt}
      metrics={currentDashboard.metrics}
      roomsHref={canAccessRooms ? hotelWorkspaceSectionHref(locale, organizationId, propertyId, "accommodationUnits") : undefined}
      onRefresh={refresh}
      refreshing={isLoading}
    />
    {failed && <p role="status" className="text-sm text-destructive">{refreshError[locale]}</p>}
  </div>;
}
