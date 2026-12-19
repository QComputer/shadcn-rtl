"use client";

import Link from "next/link";
import { ChevronLeft, ChevronRight, GraduationCap } from "lucide-react";
import { useEffect, useState } from "react";
import { readHotelWorkspaceSelectorResponse, type HotelWorkspaceSelectorResponse } from "@/lib/hotel/dashboard/workspace-properties";
import { hotelWorkspaceSectionHref, type HotelWorkspaceSection } from "@/lib/hotel/dashboard/workspace-navigation";

export type HotelWorkspaceProperty = {
  id: string;
  name: string;
  environment: "OPERATIONS" | "TRAINING";
};

export function getHotelWorkspaceSelectorProperties(properties: readonly HotelWorkspaceProperty[]) {
  return properties.filter((property) => property.environment === "OPERATIONS");
}

const copy = {
  fa: {
    dashboard: "داشبورد",
    home: "مدیریت هتل",
    operations: "عملیات هتل",
    website: "استودیو وب‌سایت هتل",
    today: "وضعیت امروز",
    guestRequests: "درخواست‌های مهمان",
    requestSettings: "تنظیم درخواست مهمان",
    drafts: "پیش‌نویس واحدها",
    rooms: "اتاق‌ها، نرخ‌ها و موجودی",
    media: "مدیریت تصاویر انواع واحد",
    accommodationTypes: "انواع واحدهای اقامتی",
    accommodationUnits: "واحدهای اقامتی",
    accommodationRates: "نرخ‌ها و تعرفه‌ها",
    accommodationInventory: "موجودی و دسترس‌پذیری",
    reservations: "مرکز رزروها",
    websiteRequests: "درخواست‌های مهمان",
    training: "دمو",
    trainingNotice: "این فضای آموزشی از عملیات واقعی هتل جداست.",
    breadcrumb: "مسیر صفحه",
    propertyTabs: "انتخاب ملک",
  },
  en: {
    dashboard: "Dashboard",
    home: "Hotel management",
    operations: "Hotel operations",
    website: "Hotel website studio",
    today: "Today’s overview",
    guestRequests: "Guest requests",
    requestSettings: "Guest request settings",
    drafts: "Accommodation drafts",
    rooms: "Rooms, rates & inventory",
    media: "Manage unit-type images",
    accommodationTypes: "Accommodation Unit Types",
    accommodationUnits: "Accommodation Units",
    accommodationRates: "Rates and Tariffs",
    accommodationInventory: "Inventory and Availability",
    reservations: "Reservation center",
    websiteRequests: "Guest requests",
    training: "Demo",
    trainingNotice: "This training workspace is separate from real Hotel operations.",
    breadcrumb: "Breadcrumb",
    propertyTabs: "Choose property",
  },
  ar: {
    dashboard: "لوحة التحكم",
    home: "إدارة الفندق",
    operations: "عمليات الفندق",
    website: "استوديو موقع الفندق",
    today: "نظرة اليوم",
    guestRequests: "طلبات الضيوف",
    requestSettings: "إعدادات طلبات الضيوف",
    drafts: "مسودات الإقامة",
    rooms: "الغرف والأسعار والمخزون",
    media: "إدارة صور أنواع الوحدات",
    accommodationTypes: "أنواع وحدات الإقامة",
    accommodationUnits: "وحدات الإقامة",
    accommodationRates: "الأسعار والتعرفة",
    accommodationInventory: "المخزون والتوافر",
    reservations: "مركز الحجوزات",
    websiteRequests: "طلبات الضيوف",
    training: "تجريبي",
    trainingNotice: "مساحة التدريب منفصلة عن عمليات الفندق الفعلية.",
    breadcrumb: "مسار التنقل",
    propertyTabs: "اختيار العقار",
  },
} as const;

export function HotelPropertyWorkspaceHeader({
  locale,
  organization,
  property,
  properties,
  section,
  accommodationSection,
  effectiveRole,
}: {
  locale: string;
  organization: { id: string; name: string };
  property: HotelWorkspaceProperty;
  properties: readonly HotelWorkspaceProperty[];
  section: HotelWorkspaceSection;
  accommodationSection?: Extract<HotelWorkspaceSection, "accommodationTypes" | "accommodationUnits" | "accommodationRates" | "accommodationInventory">;
  effectiveRole: "ADMIN" | "MANAGER" | "STAFF" | "SUPER_ADMIN";
}) {
  const language = locale === "en" || locale === "ar" ? locale : "fa";
  const text = copy[language];
  const isRtl = language !== "en";
  const sectionName = text[section];
  const DirectionalChevron = isRtl ? ChevronLeft : ChevronRight;
  const expectedCapability = section === "website" || section === "websiteRequests" ? "HOTEL_WEBSITE" : "HOTEL_BOOKING";
  const scopeKey = `${organization.id}:${property.id}:${section}:${effectiveRole}`;
  const [authorizedSelection, setAuthorizedSelection] = useState<{ scopeKey: string; response: HotelWorkspaceSelectorResponse } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/organizations/${encodeURIComponent(organization.id)}/hotels/dashboard-properties`, {
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) throw new Error("Hotel property selector unavailable");
      return response.json() as Promise<unknown>;
    }).then((payload) => {
      const validated = readHotelWorkspaceSelectorResponse(payload, {
        organizationId: organization.id,
        organizationName: organization.name,
        propertyId: property.id,
        role: effectiveRole,
        capability: expectedCapability,
      });
      if (validated && !controller.signal.aborted) setAuthorizedSelection({ scopeKey, response: validated });
    }).catch(() => {
      // The server-rendered property list remains authorized by the page context.
    });
    return () => controller.abort();
  }, [effectiveRole, expectedCapability, organization.id, organization.name, property.id, scopeKey]);

  const currentSelection = authorizedSelection?.scopeKey === scopeKey ? authorizedSelection.response : null;
  const visibleProperties = getHotelWorkspaceSelectorProperties(currentSelection?.scope.properties ?? properties);
  const currentProperty = visibleProperties.find((item) => item.id === property.id) ?? property;
  const currentPropertyLabel = currentProperty.environment === "TRAINING" ? text.training : currentProperty.name;

  return (
    <div className="space-y-3" dir={isRtl ? "rtl" : "ltr"}>
      <nav aria-label={text.breadcrumb} className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <Link href={`/${locale}/dashboard`} className="rounded-sm hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{text.dashboard}</Link>
        <DirectionalChevron className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="max-w-[35vw] truncate" title={organization.name}>{organization.name}</span>
        <DirectionalChevron className="h-4 w-4 shrink-0" aria-hidden="true" />
        <bdi className="max-w-[35vw] truncate font-medium text-foreground" title={currentPropertyLabel}>{currentPropertyLabel}</bdi>
        {accommodationSection && <>
          <DirectionalChevron className="h-4 w-4 shrink-0" aria-hidden="true" />
          <Link href={hotelWorkspaceSectionHref(locale, organization.id, property.id, "operations")} className="rounded-sm hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{text.operations}</Link>
        </>}
        <DirectionalChevron className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span aria-current="page" className="min-w-0 truncate">{sectionName}</span>
      </nav>

      <h1 className="text-2xl font-bold">{sectionName}</h1>

      {visibleProperties.length > 1 && <nav aria-label={text.propertyTabs} className="flex max-w-full gap-2 overflow-x-auto pb-1">
        {visibleProperties.map((item) => {
          const label = item.environment === "TRAINING" ? text.training : item.name;
          const href = hotelWorkspaceSectionHref(locale, organization.id, item.id, section);
          const active = item.id === property.id;
          return <Link
            key={item.id}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-md border px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${active ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted"}`}
          >
            {item.environment === "TRAINING" && <GraduationCap className="h-4 w-4" aria-hidden="true" />}
            <bdi>{label}</bdi>
          </Link>;
        })}
      </nav>}

      {accommodationSection ? <nav aria-label={language === "fa" ? "بخش‌های مدیریت اقامتگاه" : language === "ar" ? "أقسام إدارة الإقامة" : "Accommodation management sections"} className="grid min-w-0 max-w-full grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        {(["accommodationTypes", "accommodationUnits", "accommodationRates", "accommodationInventory"] as const).map((item) => <Link
          key={item}
          href={hotelWorkspaceSectionHref(locale, organization.id, property.id, item)}
          aria-current={item === accommodationSection ? "page" : undefined}
          className={`inline-flex min-h-11 min-w-0 items-center justify-center whitespace-normal rounded-md border px-2 py-2 text-center text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-4 ${item === accommodationSection ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted"}`}
        >{text[item]}</Link>)}
      </nav> : null}

      {currentProperty.environment === "TRAINING" && <p className="flex items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm" role="status">
        <GraduationCap className="h-4 w-4 shrink-0" aria-hidden="true" />
        {text.trainingNotice}
      </p>}
    </div>
  );
}
