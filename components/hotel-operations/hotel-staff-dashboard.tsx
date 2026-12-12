"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { HotelDailyDashboard } from "./hotel-daily-dashboard";
import { hotelWorkspaceSectionHref } from "@/lib/hotel/dashboard/workspace-navigation";
import {
  readHotelStaffDashboardProperties,
  selectHotelStaffDashboardProperty,
  type HotelStaffDashboardPropertiesResponse,
} from "@/lib/hotel/dashboard/staff-properties";

const copy = {
  fa: {
    title: "نمای روزانه هتل",
    description: "پس از انتخاب ملک، شاخص‌های روزانه و صف‌های پذیرش همان ملک را ببینید. عملیات مجاز بر اساس نقش کارکنان است.",
    noOrganization: "برای این نشست، سازمان هتلی فعالی انتخاب نشده است.",
    property: "انتخاب ملک",
    choose: "یک ملک را انتخاب کنید",
    timezone: "منطقهٔ زمانی",
    operations: "عملیات",
    training: "آموزشی",
    reception: "رفتن به صف پذیرش",
    empty: "ملک عملیاتی فعالی برای مشاهده در دسترس نیست.",
    error: "اطلاعات ملک بارگذاری نشد یا دسترسی این نشست معتبر نیست.",
    retry: "تلاش دوباره",
  },
  en: {
    title: "Hotel daily overview",
    description: "Choose a property to review its daily metrics or open its reception queues. Available actions depend on your staff role.",
    noOrganization: "No active Hotel organization is selected for this session.",
    property: "Choose a property",
    choose: "Select a property",
    timezone: "Time zone",
    operations: "Operations",
    training: "Training",
    reception: "Open reception queue",
    empty: "No active operational properties are available to view.",
    error: "Property access could not be loaded or is no longer valid for this session.",
    retry: "Try again",
  },
  ar: {
    title: "نظرة يومية للفندق",
    description: "اختر عقاراً لمراجعة مؤشراته اليومية أو فتح قوائم الاستقبال. تعتمد الإجراءات المتاحة على دور الموظف.",
    noOrganization: "لم يتم اختيار مؤسسة فندقية نشطة لهذه الجلسة.",
    property: "اختيار العقار",
    choose: "اختر عقاراً",
    timezone: "المنطقة الزمنية",
    operations: "تشغيل",
    training: "تدريب",
    reception: "فتح قائمة الاستقبال",
    empty: "لا توجد عقارات تشغيلية نشطة متاحة للعرض.",
    error: "تعذر تحميل صلاحية العقار أو لم تعد صالحة لهذه الجلسة.",
    retry: "حاول مرة أخرى",
  },
} as const;

type StaffDashboardProperty = HotelStaffDashboardPropertiesResponse["scope"]["properties"][number];

export function getHotelStaffDashboardOperationalProperties(properties: readonly StaffDashboardProperty[]) {
  return properties.filter((property) => property.environment === "OPERATIONS");
}

export function HotelStaffReceptionShortcut({ organizationId, property, locale }: {
  organizationId: string;
  property: StaffDashboardProperty;
  locale: keyof typeof copy;
}) {
  const text = copy[locale];
  return <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
    <p className="text-sm text-muted-foreground"><bdi>{property.name}</bdi> · <bdi>{text.timezone}: {property.timezone}</bdi> · {property.environment === "TRAINING" ? text.training : text.operations}</p>
    <Link
      href={hotelWorkspaceSectionHref(locale, organizationId, property.id, "reservations")}
      className="inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {text.reception}
    </Link>
  </div>;
}

export function HotelStaffDashboard({ organizationId, locale }: { organizationId: string | null; locale: string }) {
  const language = locale === "en" || locale === "ar" ? locale : "fa";
  const text = copy[language];
  const [response, setResponse] = useState<HotelStaffDashboardPropertiesResponse | null>(null);
  const [selectedPropertyId, setSelectedPropertyId] = useState("");
  const [selectedForOrganizationId, setSelectedForOrganizationId] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(organizationId));
  const [loadedOrganizationId, setLoadedOrganizationId] = useState<string | null>(null);
  const [failedForOrganizationId, setFailedForOrganizationId] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  function retry() {
    setFailedForOrganizationId(null);
    setLoading(true);
    setResponse(null);
    setSelectedPropertyId("");
    setSelectedForOrganizationId(null);
    setAttempt((current) => current + 1);
  }

  useEffect(() => {
    if (!organizationId) return;
    const controller = new AbortController();
    const url = `/api/organizations/${encodeURIComponent(organizationId)}/hotels/dashboard-properties`;

    fetch(url, { credentials: "same-origin", cache: "no-store", signal: controller.signal })
      .then(async (result) => {
        if (!result.ok) throw new Error("Hotel property scope request failed");
        const data = readHotelStaffDashboardProperties(await result.json(), organizationId);
        if (!data) throw new Error("Hotel property scope response did not match the selected organization");
        setResponse(data);
        setFailedForOrganizationId(null);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setFailedForOrganizationId(organizationId);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadedOrganizationId(organizationId);
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [organizationId, attempt]);

  const currentResponse = organizationId && response?.scope.organization.id === organizationId ? response : null;
  const properties = getHotelStaffDashboardOperationalProperties(currentResponse?.scope.properties ?? []);
  const selectedId = selectedForOrganizationId === organizationId ? selectedPropertyId : "";
  const property = selectHotelStaffDashboardProperty(properties, selectedId);
  const isLoading = Boolean(organizationId) && (loading || loadedOrganizationId !== organizationId);
  const failed = failedForOrganizationId === organizationId;
  const direction = language === "en" ? "ltr" : "rtl";

  return (
    <main className="mx-auto w-full max-w-6xl space-y-5 p-4 sm:p-6" dir={direction}>
      <header className="space-y-2">
        <h1 className="text-2xl font-bold">{text.title}</h1>
        <p className="text-sm text-muted-foreground">{text.description}</p>
      </header>
      {!organizationId ? <p className="rounded-lg border bg-card p-4 text-sm">{text.noOrganization}</p> : null}
      {isLoading ? <div aria-busy="true" className="h-28 animate-pulse rounded-lg border bg-muted/40" /> : null}
      {!isLoading && failed ? <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm">
        <p>{text.error}</p>
        <button type="button" onClick={retry} className="inline-flex min-h-11 items-center rounded-md border bg-background px-3 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{text.retry}</button>
      </div> : null}
      {!isLoading && !failed && currentResponse && properties.length === 0 ? <p className="rounded-lg border bg-card p-4 text-sm">{text.empty}</p> : null}
      {!isLoading && !failed && currentResponse && properties.length > 0 ? <section className="space-y-3 rounded-xl border bg-card p-4 sm:p-5">
        <label className="block max-w-2xl space-y-1.5 text-sm font-medium">
          <span>{text.property}</span>
          <select
            className="min-h-11 w-full rounded-md border bg-background px-3 font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            value={selectedId}
            onChange={(event) => {
              setSelectedPropertyId(event.target.value);
              setSelectedForOrganizationId(organizationId);
            }}
          >
            <option value="">{text.choose}</option>
            {properties.map((item) => <option key={item.id} value={item.id}>{item.name} · {text.operations}</option>)}
          </select>
        </label>
        {!selectedId ? <p className="text-sm text-muted-foreground">{text.choose}</p> : null}
        {property ? <>
          <HotelStaffReceptionShortcut organizationId={organizationId} property={property} locale={language} />
          <HotelDailyDashboard key={`${organizationId}:${property.id}`} organizationId={organizationId} propertyId={property.id} locale={language} />
        </> : null}
      </section> : null}
    </main>
  );
}
