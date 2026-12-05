"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, LoaderCircle, RefreshCw } from "lucide-react";
import { hotelWorkspaceSectionHref } from "@/lib/hotel/dashboard/workspace-navigation";

type InventoryState = "NO_ACTIVE_ROOM_TYPES" | "NO_PHYSICAL_ROOMS" | "DAILY_INVENTORY_INCOMPLETE" | "CONFIGURED";
type SetupReadiness = {
  contractVersion: 1;
  scope: {
    organization: { id: string; name: string; vertical: "HOTEL"; effectiveRole: "SUPER_ADMIN" | "ADMIN" | "MANAGER"; activeCapabilities: string[] };
    property: { id: string; name: string; timezone: string; environment: "OPERATIONS" | "TRAINING"; environmentSource: "EXISTING_DEMO_MARKER" | "ACTIVE_PROPERTY_DEFAULT" };
  };
  businessDate: string;
  generatedAt: string;
  sourceAccommodation: { importedRows: number; matchedDrafts: number; draftsWithoutSourceMatch: number; matchedArchivedDrafts?: number; matchedPromotedDrafts?: number; sourceRowsWithoutOpenDraftOrPromotion?: number };
  operationalSetup: {
    inventory: { activeRoomTypes: number; activePhysicalRooms: number; outOfServicePhysicalRooms: number; roomTypesWithInventoryForBusinessDate: number; state: InventoryState };
    rates: { activeRatePlans: number; sourceTariffs: number; sourceTariffsWithoutConfirmedUnit: number; transactionEligibleSourceTariffs: number };
    amenities: { activePropertyAmenities: number };
    website: { activePublishedPages: number };
  };
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function counts(...values: unknown[]): boolean {
  return values.every(isCount);
}

export function parseHotelSetupReadiness(value: unknown, organizationId: string, propertyId: string): SetupReadiness | null {
  if (!isRecord(value) || value.contractVersion !== 1 || !isRecord(value.scope)
    || !isRecord(value.scope.organization) || !isRecord(value.scope.property)
    || value.scope.organization.id !== organizationId || value.scope.property.id !== propertyId
    || value.scope.organization.vertical !== "HOTEL"
    || !["SUPER_ADMIN", "ADMIN", "MANAGER"].includes(String(value.scope.organization.effectiveRole))
    || !isStringArray(value.scope.organization.activeCapabilities)
    || typeof value.scope.organization.name !== "string"
    || typeof value.scope.property.name !== "string" || typeof value.scope.property.timezone !== "string"
    || !["OPERATIONS", "TRAINING"].includes(String(value.scope.property.environment))
    || !["EXISTING_DEMO_MARKER", "ACTIVE_PROPERTY_DEFAULT"].includes(String(value.scope.property.environmentSource))
    || typeof value.businessDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value.businessDate)
    || typeof value.generatedAt !== "string" || !Number.isFinite(Date.parse(value.generatedAt))
    || !isRecord(value.sourceAccommodation) || !isRecord(value.operationalSetup)
    || !isRecord(value.operationalSetup.inventory) || !isRecord(value.operationalSetup.rates)
    || !isRecord(value.operationalSetup.amenities) || !isRecord(value.operationalSetup.website)) return null;

  const inventory = value.operationalSetup.inventory;
  const rates = value.operationalSetup.rates;
  if (!counts(value.sourceAccommodation.importedRows, value.sourceAccommodation.matchedDrafts, value.sourceAccommodation.draftsWithoutSourceMatch,
    inventory.activeRoomTypes, inventory.activePhysicalRooms, inventory.outOfServicePhysicalRooms, inventory.roomTypesWithInventoryForBusinessDate,
    rates.activeRatePlans, rates.sourceTariffs, rates.sourceTariffsWithoutConfirmedUnit, rates.transactionEligibleSourceTariffs,
    value.operationalSetup.amenities.activePropertyAmenities, value.operationalSetup.website.activePublishedPages)
    || !["NO_ACTIVE_ROOM_TYPES", "NO_PHYSICAL_ROOMS", "DAILY_INVENTORY_INCOMPLETE", "CONFIGURED"].includes(String(inventory.state))) return null;
  for (const key of ["matchedArchivedDrafts", "matchedPromotedDrafts", "sourceRowsWithoutOpenDraftOrPromotion"] as const) {
    if (key in value.sourceAccommodation && !isCount(value.sourceAccommodation[key])) return null;
  }

  return value as unknown as SetupReadiness;
}

export function isInventorySetupComplete(state: InventoryState) {
  return state === "CONFIGURED";
}

type Locale = "fa" | "en" | "ar";
const copy = {
  fa: {
    title: "آمادگی راه‌اندازی هتل", subtitle: "وضعیت ثبت‌شدهٔ تنظیمات این ملک؛ جدا از آمار عملیاتی امروز.",
    notice: "این اطلاعات تکمیل تنظیمات را نشان می‌دهد و به‌تنهایی به معنی امکان رزرو، فروش یا پرداخت نیست.",
    generated: "آخرین دریافت", businessDate: "تاریخ کاری ملک", retry: "تلاش دوباره", refreshing: "در حال تازه‌سازی",
    loading: "در حال دریافت وضعیت تنظیمات هتل…", unavailable: "وضعیت تنظیمات در دسترس نیست. دوباره تلاش کنید.", forbidden: "دسترسی به وضعیت تنظیمات این ملک مجاز نیست.",
    source: "منبع و تطبیق پیش‌نویس‌ها", imported: "ردیف‌های واردشده", matched: "پیش‌نویس‌های دارای تطبیق کد دقیق", unmatched: "پیش‌نویس‌های بدون تطبیق منبع", archived: "پیش‌نویس‌های بایگانی‌شدهٔ منطبق", promoted: "واحدهای ارتقایافتهٔ منطبق", resolvedRows: "ردیف‌های بدون پیش‌نویس باز یا ارتقا", reviewNeeded: "موارد نیازمند بررسی", noUnmatched: "در این شمارش، پیش‌نویس بدون تطبیق منبع وجود ندارد.", sourceNote: "این داده‌های منبع، مشخصات عملیاتی تأییدشده نیستند.", draftsLink: "بازبینی پیش‌نویس واحدها",
    inventory: "واحدها و پوشش موجودی روز", roomTypes: "نوع اتاق فعال", physicalRooms: "اتاق فیزیکی فعال", outOfService: "اتاق خارج از سرویس", coverage: "نوع اتاق دارای ردیف موجودی", inventoryComplete: "پوشش روزانه ثبت شده", noTypes: "نوع اتاق فعالی ثبت نشده", noRooms: "اتاق فیزیکی فعالی ثبت نشده", inventoryGap: "پوشش موجودی این روز کامل نیست", roomsLink: "مدیریت واحدهای اقامتی",
    rates: "نرخ‌ها و تعرفه‌های منبع", activePlans: "برنامهٔ نرخ فعال", sourceTariffs: "تعرفهٔ منبع", missingUnit: "تعرفه بدون واحد قیمت‌گذاری تأییدشده", eligible: "تعرفهٔ منبع دارای نشان صلاحیت تراکنش", noPlans: "برنامهٔ نرخ فعالی ثبت نشده", plansExist: "برنامهٔ نرخ فعال ثبت شده", tariffNote: "نشان تعرفهٔ منبع، قیمت فعال یا امکان رزرو را ثابت نمی‌کند.", ratesLink: "مدیریت نرخ‌ها و تعرفه‌ها",
    amenities: "امکانات ملک", activeAmenities: "امکان فعال ملک", noAmenities: "امکان فعالی ثبت نشده", amenitiesLink: "مدیریت انواع واحدهای اقامتی",
    website: "انتشار وب‌سایت هتل", publishedPages: "صفحهٔ منتشرشدهٔ فعال", noPages: "صفحهٔ منتشرشدهٔ فعالی ثبت نشده", websiteLink: "مدیریت وب‌سایت هتل",
    complete: "تکمیل‌شده", incomplete: "نیازمند تکمیل", configuredCount: "تعداد ثبت‌شده", refreshFailed: "به‌روزرسانی ناموفق بود؛ دادهٔ دریافت‌شده قبلی نمایش داده می‌شود.",
  },
  en: {
    title: "Hotel setup readiness", subtitle: "Recorded setup for this property, separate from today’s operational metrics.",
    notice: "These setup indicators do not by themselves enable reservations, sales, or payments.",
    generated: "Last received", businessDate: "Property business date", retry: "Retry", refreshing: "Refreshing",
    loading: "Loading hotel setup status…", unavailable: "Setup status is unavailable. Try again.", forbidden: "You are not authorized to view setup status for this property.",
    source: "Source and draft reconciliation", imported: "Imported rows", matched: "Drafts matched by exact code", unmatched: "Drafts without a source match", archived: "Matched archived drafts", promoted: "Matched promoted units", resolvedRows: "Rows without an open draft or promotion", reviewNeeded: "Review needed", noUnmatched: "No unmatched drafts in this count.", sourceNote: "Source observations are not operationally verified facts.", draftsLink: "Review accommodation drafts",
    inventory: "Units and daily inventory coverage", roomTypes: "Active room types", physicalRooms: "Active physical rooms", outOfService: "Out of service", coverage: "Room types with inventory rows", inventoryComplete: "Daily coverage is recorded", noTypes: "No active room types are recorded", noRooms: "No active physical rooms are recorded", inventoryGap: "Daily inventory coverage is incomplete", roomsLink: "Manage accommodation units",
    rates: "Rates and source tariffs", activePlans: "Active rate plans", sourceTariffs: "Source tariffs", missingUnit: "Source tariffs without a confirmed pricing unit", eligible: "Source tariffs marked transaction-eligible", noPlans: "No active rate plans are recorded", plansExist: "Active rate plans are recorded", tariffNote: "A source-tariff flag does not establish an active price or booking availability.", ratesLink: "Manage rates and tariffs",
    amenities: "Property amenities", activeAmenities: "Active property amenities", noAmenities: "No active property amenities are recorded", amenitiesLink: "Manage accommodation unit types",
    website: "Hotel website publication", publishedPages: "Active published pages", noPages: "No active published pages are recorded", websiteLink: "Manage Hotel Website",
    complete: "Configured", incomplete: "Setup incomplete", configuredCount: "Recorded count", refreshFailed: "Refresh failed; showing the previously received data.",
  },
  ar: {
    title: "جاهزية إعداد الفندق", subtitle: "الإعدادات المسجلة لهذا العقار، منفصلة عن مؤشرات التشغيل اليومية.",
    notice: "مؤشرات الإعداد هذه لا تتيح الحجز أو البيع أو الدفع بحد ذاتها.",
    generated: "آخر استلام", businessDate: "تاريخ العمل للعقار", retry: "إعادة المحاولة", refreshing: "جارٍ التحديث",
    loading: "جارٍ تحميل حالة إعداد الفندق…", unavailable: "حالة الإعداد غير متاحة. حاول مرة أخرى.", forbidden: "غير مصرح لك بعرض حالة إعداد هذا العقار.",
    source: "المصدر ومطابقة المسودات", imported: "السجلات المستوردة", matched: "مسودات مطابقة للرمز الدقيق", unmatched: "مسودات بلا تطابق مصدر", archived: "مسودات مؤرشفة مطابقة", promoted: "وحدات مطورة مطابقة", resolvedRows: "سجلات بلا مسودة مفتوحة أو ترقية", reviewNeeded: "تحتاج إلى مراجعة", noUnmatched: "لا توجد مسودات غير مطابقة ضمن هذا العدد.", sourceNote: "ملاحظات المصدر ليست حقائق تشغيلية مؤكدة.", draftsLink: "مراجعة مسودات أماكن الإقامة",
    inventory: "الوحدات وتغطية مخزون اليوم", roomTypes: "أنواع الغرف النشطة", physicalRooms: "الغرف الفعلية النشطة", outOfService: "خارج الخدمة", coverage: "أنواع الغرف ذات سجلات مخزون", inventoryComplete: "تغطية اليوم مسجلة", noTypes: "لا توجد أنواع غرف نشطة مسجلة", noRooms: "لا توجد غرف فعلية نشطة مسجلة", inventoryGap: "تغطية مخزون اليوم غير مكتملة", roomsLink: "إدارة وحدات الإقامة",
    rates: "الأسعار وتعريفات المصدر", activePlans: "خطط الأسعار النشطة", sourceTariffs: "تعريفات المصدر", missingUnit: "تعريفات بلا وحدة تسعير مؤكدة", eligible: "تعريفات مصدر موسومة بأنها مؤهلة للمعاملات", noPlans: "لا توجد خطط أسعار نشطة مسجلة", plansExist: "خطط أسعار نشطة مسجلة", tariffNote: "وسم تعريفة المصدر لا يثبت سعراً نشطاً أو توفر الحجز.", ratesLink: "إدارة الأسعار والتعريفات",
    amenities: "مرافق العقار", activeAmenities: "مرافق العقار النشطة", noAmenities: "لا توجد مرافق نشطة مسجلة", amenitiesLink: "إدارة أنواع وحدات الإقامة",
    website: "نشر موقع الفندق", publishedPages: "الصفحات المنشورة النشطة", noPages: "لا توجد صفحات منشورة نشطة", websiteLink: "إدارة موقع الفندق",
    complete: "مهيأ", incomplete: "الإعداد غير مكتمل", configuredCount: "العدد المسجل", refreshFailed: "تعذر التحديث؛ يتم عرض البيانات المستلمة سابقاً.",
  },
} as const;

export function HotelSetupReadiness({ organizationId, propertyId, locale }: { organizationId: string; propertyId: string; locale: string }) {
  const language: Locale = locale === "en" || locale === "ar" ? locale : "fa";
  const t = copy[language];
  const direction = language === "en" ? "ltr" : "rtl";
  const requestScope = `${organizationId}\u0000${propertyId}`;
  const [snapshot, setSnapshot] = useState<{ scope: string; value: SetupReadiness } | null>(null);
  const [failure, setFailure] = useState<{ scope: string; kind: "forbidden" | "unavailable" } | null>(null);
  const [loadingScope, setLoadingScope] = useState<string | null>(requestScope);
  const [retry, setRetry] = useState(0);
  const current = snapshot?.scope === requestScope ? snapshot.value : null;
  const currentFailure = failure?.scope === requestScope ? failure.kind : null;
  const loading = loadingScope === requestScope || (!current && currentFailure === null);

  function refresh() {
    setLoadingScope(requestScope);
    setRetry((value) => value + 1);
  }

  useEffect(() => {
    const controller = new AbortController();
    const url = `/api/organizations/${encodeURIComponent(organizationId)}/hotels/${encodeURIComponent(propertyId)}/readiness`;
    fetch(url, { credentials: "same-origin", cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) {
          const error = new Error(response.status === 401 || response.status === 403 ? "forbidden" : "unavailable");
          throw error;
        }
        return response.json() as Promise<unknown>;
      })
      .then((payload) => {
        const parsed = parseHotelSetupReadiness(payload, organizationId, propertyId);
        if (!parsed) throw new Error("unavailable");
        if (!controller.signal.aborted) {
          setSnapshot({ scope: requestScope, value: parsed });
          setFailure(null);
        }
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        if (!controller.signal.aborted) {
          const kind = error instanceof Error && error.message === "forbidden" ? "forbidden" : "unavailable";
          setFailure({ scope: requestScope, kind });
          if (kind === "forbidden") setSnapshot((value) => value?.scope === requestScope ? null : value);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingScope(null);
      });
    return () => controller.abort();
  }, [organizationId, propertyId, requestScope, retry]);

  const number = (value: number) => new Intl.NumberFormat(language === "fa" ? "fa-IR" : language === "ar" ? "ar" : "en").format(value);
  const workspaceLink = (section: "accommodationUnits" | "accommodationTypes" | "accommodationRates" | "website", label: string) => <Link
    href={hotelWorkspaceSectionHref(language, organizationId, propertyId, section)}
    className="inline-flex min-h-10 items-center rounded-md border bg-background px-3 py-2 text-sm font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
  >{label}</Link>;
  const readiness = current;

  if (!readiness && loading) return <section aria-label={t.title} aria-busy="true" dir={direction} className="flex min-h-28 items-center gap-3 rounded-xl border bg-card p-5 text-sm text-muted-foreground">
    <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />{t.loading}
  </section>;

  if (!readiness && currentFailure) return <section aria-label={t.title} dir={direction} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm">
    <p role="alert" className="flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden="true" />{currentFailure === "forbidden" ? t.forbidden : t.unavailable}</p>
    <button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-md border bg-background px-3 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={refresh}>
      <RefreshCw className="h-4 w-4" aria-hidden="true" />{t.retry}
    </button>
  </section>;

  if (!readiness) return null;
  const inventory = readiness.operationalSetup.inventory;
  const inventoryComplete = isInventorySetupComplete(inventory.state);
  const inventoryLabel = inventoryComplete ? t.complete : inventory.state === "NO_ACTIVE_ROOM_TYPES" ? t.noTypes : inventory.state === "NO_PHYSICAL_ROOMS" ? t.noRooms : t.inventoryGap;
  const statusClass = inventoryComplete
    ? "border-emerald-600/25 bg-emerald-600/10 text-emerald-800 dark:text-emerald-200"
    : "border-amber-600/25 bg-amber-600/10 text-amber-900 dark:text-amber-100";

  return <section aria-labelledby="hotel-setup-readiness-title" dir={direction} className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 space-y-1">
        <h2 id="hotel-setup-readiness-title" className="text-lg font-semibold">{t.title}</h2>
        <p className="text-sm text-muted-foreground">{t.subtitle}</p>
      </div>
      <button type="button" className="inline-flex min-h-10 items-center gap-2 rounded-md border bg-background px-3 text-sm font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60" disabled={loading} onClick={refresh}>
        {loading ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-4 w-4" aria-hidden="true" />}{loading ? t.refreshing : t.retry}
      </button>
    </header>
    <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
      <span>{t.businessDate}: <bdi>{readiness.businessDate}</bdi></span>
      <span>{readiness.scope.property.timezone}</span>
      <span>{t.generated}: <time dateTime={readiness.generatedAt}><bdi>{readiness.generatedAt}</bdi></time></span>
    </div>
    <p className="rounded-md bg-muted/50 p-3 text-sm text-muted-foreground">{t.notice}</p>
    {currentFailure && <p role="status" className="text-sm text-destructive">{t.refreshFailed}</p>}

    <div className="grid gap-3 xl:grid-cols-2 2xl:grid-cols-3">
      <article className="flex min-w-0 flex-col gap-3 rounded-lg border p-4">
        <div><h3 className="font-semibold">{t.source}</h3><p className="mt-1 text-xs text-muted-foreground">{t.sourceNote}</p></div>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div><dt className="text-muted-foreground">{t.imported}</dt><dd className="mt-1 text-lg font-semibold tabular-nums">{number(readiness.sourceAccommodation.importedRows)}</dd></div>
          <div><dt className="text-muted-foreground">{t.matched}</dt><dd className="mt-1 text-lg font-semibold tabular-nums">{number(readiness.sourceAccommodation.matchedDrafts)}</dd></div>
          <div className="col-span-2"><dt className="text-muted-foreground">{t.unmatched}</dt><dd className="mt-1 flex items-center gap-2 font-semibold tabular-nums">
            {readiness.sourceAccommodation.draftsWithoutSourceMatch > 0 && <AlertCircle className="h-4 w-4 text-amber-600" aria-hidden="true" />}
            {number(readiness.sourceAccommodation.draftsWithoutSourceMatch)} <span className="font-normal text-muted-foreground">{readiness.sourceAccommodation.draftsWithoutSourceMatch > 0 ? t.reviewNeeded : t.noUnmatched}</span>
          </dd></div>
          {readiness.sourceAccommodation.matchedArchivedDrafts !== undefined && <div><dt className="text-muted-foreground">{t.archived}</dt><dd className="mt-1 font-semibold tabular-nums">{number(readiness.sourceAccommodation.matchedArchivedDrafts)}</dd></div>}
          {readiness.sourceAccommodation.matchedPromotedDrafts !== undefined && <div><dt className="text-muted-foreground">{t.promoted}</dt><dd className="mt-1 font-semibold tabular-nums">{number(readiness.sourceAccommodation.matchedPromotedDrafts)}</dd></div>}
          {readiness.sourceAccommodation.sourceRowsWithoutOpenDraftOrPromotion !== undefined && <div className="col-span-2"><dt className="text-muted-foreground">{t.resolvedRows}</dt><dd className="mt-1 font-semibold tabular-nums">{number(readiness.sourceAccommodation.sourceRowsWithoutOpenDraftOrPromotion)}</dd></div>}
        </dl>
        <div className="mt-auto">{workspaceLink("accommodationUnits", t.draftsLink)}</div>
      </article>

      <article className="flex min-w-0 flex-col gap-3 rounded-lg border p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{t.inventory}</h3><span className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-xs ${statusClass}`}>
          {inventoryComplete ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> : <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />}{inventoryComplete ? t.complete : t.incomplete}
        </span></div>
        <p className={`text-sm ${inventoryComplete ? "text-emerald-800 dark:text-emerald-200" : "text-amber-900 dark:text-amber-100"}`}>{inventoryLabel}</p>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div><dt className="text-muted-foreground">{t.roomTypes}</dt><dd className="mt-1 text-lg font-semibold tabular-nums">{number(inventory.activeRoomTypes)}</dd></div>
          <div><dt className="text-muted-foreground">{t.physicalRooms}</dt><dd className="mt-1 text-lg font-semibold tabular-nums">{number(inventory.activePhysicalRooms)}</dd></div>
          <div><dt className="text-muted-foreground">{t.outOfService}</dt><dd className="mt-1 font-medium tabular-nums">{number(inventory.outOfServicePhysicalRooms)}</dd></div>
          <div><dt className="text-muted-foreground">{t.coverage}</dt><dd className="mt-1 font-medium tabular-nums">{number(inventory.roomTypesWithInventoryForBusinessDate)} / {number(inventory.activeRoomTypes)}</dd></div>
        </dl>
        <div className="mt-auto">{workspaceLink("accommodationUnits", t.roomsLink)}</div>
      </article>

      <article className="flex min-w-0 flex-col gap-3 rounded-lg border p-4">
        <div><h3 className="font-semibold">{t.rates}</h3><p className="mt-1 text-xs text-muted-foreground">{t.tariffNote}</p></div>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div><dt className="text-muted-foreground">{t.activePlans}</dt><dd className="mt-1 text-lg font-semibold tabular-nums">{number(readiness.operationalSetup.rates.activeRatePlans)}</dd><dd className="text-xs text-muted-foreground">{readiness.operationalSetup.rates.activeRatePlans > 0 ? t.plansExist : t.noPlans}</dd></div>
          <div><dt className="text-muted-foreground">{t.sourceTariffs}</dt><dd className="mt-1 text-lg font-semibold tabular-nums">{number(readiness.operationalSetup.rates.sourceTariffs)}</dd></div>
          <div><dt className="text-muted-foreground">{t.missingUnit}</dt><dd className="mt-1 font-medium tabular-nums">{number(readiness.operationalSetup.rates.sourceTariffsWithoutConfirmedUnit)}</dd></div>
          <div><dt className="text-muted-foreground">{t.eligible}</dt><dd className="mt-1 font-medium tabular-nums">{number(readiness.operationalSetup.rates.transactionEligibleSourceTariffs)}</dd></div>
        </dl>
        <div className="mt-auto">{workspaceLink("accommodationRates", t.ratesLink)}</div>
      </article>

      <article className="flex min-w-0 flex-col gap-3 rounded-lg border p-4">
        <h3 className="font-semibold">{t.amenities}</h3>
        <dl className="text-sm"><dt className="text-muted-foreground">{t.activeAmenities}</dt><dd className="mt-1 text-lg font-semibold tabular-nums">{number(readiness.operationalSetup.amenities.activePropertyAmenities)}</dd><dd className="text-xs text-muted-foreground">{readiness.operationalSetup.amenities.activePropertyAmenities === 0 ? t.noAmenities : t.configuredCount}</dd></dl>
        <div className="mt-auto">{workspaceLink("accommodationTypes", t.amenitiesLink)}</div>
      </article>

      <article className="flex min-w-0 flex-col gap-3 rounded-lg border p-4">
        <h3 className="font-semibold">{t.website}</h3>
        <dl className="text-sm"><dt className="text-muted-foreground">{t.publishedPages}</dt><dd className="mt-1 text-lg font-semibold tabular-nums">{number(readiness.operationalSetup.website.activePublishedPages)}</dd><dd className="text-xs text-muted-foreground">{readiness.operationalSetup.website.activePublishedPages === 0 ? t.noPages : t.configuredCount}</dd></dl>
        <div className="mt-auto">{workspaceLink("website", t.websiteLink)}</div>
      </article>
    </div>
  </section>;
}
