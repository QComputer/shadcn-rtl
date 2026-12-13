"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BED_CAPACITY, type BedConfiguration } from "@/lib/hotel/domain/types";
import { summarizeUnitRateSetup } from "@/lib/hotel/dashboard/unit-rate-summary";
import { buildUnitTypeUpdatePayload, type UnitTypeEditValues } from "./hotel-accommodation-unit-type-payload";
import { makeHotelBedPayload, hotelBedsEqual, type HotelBedDraft } from "./hotel-bed-type-helpers";
import { HotelAccommodationUnitBedTypeSelect, HotelAccommodationUnitTypes as BedTypeManager, useHotelBedTypeCatalog } from "./hotel-bed-type-manager";
import { parseHotelAccommodationCategories, suggestUniqueUnitTypeSlug, unitTypeSafeError, type HotelAccommodationCategory, type UnitTypeAction } from "./hotel-accommodation-unit-type-catalog";

type Amenity = { id: string; key: string; label: string; isActive: boolean };
type UnitType = {
  id: string; version: number; categoryId: string | null; legacyCategoryValue: string | null; category?: string | null; slug: string; name: string; description: string | null;
  localizedContent: unknown; maxAdults: number; maxChildren: number; maxOccupancy: number; beds: unknown;
  sizeSqm: number | null; amenities: Amenity[]; isActive: boolean; deletedAt: string | null;
};
type BedRow = { id: number; kind: string; count: string; supported: boolean; bedTypeId?: string; bedTypeName?: string };

const bedKinds = Object.keys(BED_CAPACITY) as BedConfiguration["kind"][];
const bedTypesUnavailableText = { fa: "فهرست نوع تخت در دسترس نیست؛ فقط تغییر تخت سفارشی مسدود است.", en: "The bed type catalog is unavailable. Changes to custom beds are blocked.", ar: "قائمة أنواع الأسرّة غير متاحة؛ تغييرات الأسرّة المخصصة متوقفة." };
const legacyCategoryChoice = "__hotel_legacy_category__";
const localeKeys = ["fa", "en", "ar"] as const;
const catalogCopy = {
  fa: { categoryEmpty: "بدون دسته‌بندی", categoryArchived: "بایگانی‌شده", legacyCategory: "دسته‌بندی قدیمی", categoryManagement: "مدیریت دسته‌بندی‌ها", createCategory: "افزودن دسته‌بندی سفارشی", editCategory: "ویرایش دسته‌بندی", saveCategory: "ذخیره دسته‌بندی", categoryName: "نام دسته‌بندی", categoryOrder: "ترتیب نمایش", categoryKey: "شناسه ثابت", assignedCount: "نوع واحد متصل", confirmCategoryArchive: "این دسته‌بندی بایگانی شود؟ تخصیص‌های فعلی حفظ می‌شوند.", categoryArchivedLabel: "دسته‌بندی بایگانی شد؛ تخصیص‌های فعلی حفظ شدند.", archivedCategoryAssignment: "دسته‌بندی بایگانی شده و برای تخصیص جدید قابل انتخاب نیست.", fixedStandardLabels: "نام دسته‌بندی‌های استاندارد ثابت است؛ فقط ترتیب نمایش را تغییر دهید.", categoryCatalogUnavailable: "فهرست دسته‌بندی‌های ملک در دسترس نیست. پس از بررسی اتصال دوباره تلاش کنید.", slugHint: "شناسه پیشنهادی است و می‌توانید آن را ویرایش کنید.", slugConflict: "این شناسه کوتاه در این ملک استفاده شده است. شناسه دیگری وارد کنید.", invalidInput: "ورودی‌ها را بررسی کنید؛ ظرفیت، تخت‌ها، دسته‌بندی و ترتیب نمایش باید معتبر باشند.", forbidden: "دسترسی لازم برای این تغییر را ندارید. نقش و ملک انتخاب‌شده را بررسی کنید.", notFound: "نوع واحد یا دسته‌بندی پیدا نشد. فهرست را تازه کنید.", unavailable: "مدیریت اقامتگاه موقتاً در دسترس نیست. پس از بررسی وضعیت پایگاه‌داده دوباره تلاش کنید.", archiveConflict: "نوع یا دسته‌بندی تغییر کرده است. فهرست را تازه کنید و دوباره تلاش کنید.", requestFailed: "ذخیره انجام نشد. وضعیت اتصال را بررسی کنید و دوباره تلاش کنید.", bedsLabel: { single: "یک‌نفره", double: "دونفره", queen: "کویین", king: "کینگ", sofa: "مبل تخت‌خواب‌شو", bunk: "تخت دوطبقه", crib: "تخت کودک" } },
  en: { categoryEmpty: "No category", categoryArchived: "Archived", legacyCategory: "Legacy category", categoryManagement: "Manage categories", createCategory: "Add custom category", editCategory: "Edit category", saveCategory: "Save category", categoryName: "Category name", categoryOrder: "Display order", categoryKey: "Stable key", assignedCount: "Assigned unit types", confirmCategoryArchive: "Archive this category? Existing assignments will be preserved.", categoryArchivedLabel: "Category archived; existing assignments were preserved.", archivedCategoryAssignment: "This category is archived and cannot be assigned to new unit types.", fixedStandardLabels: "Standard category names are fixed; change display order only.", categoryCatalogUnavailable: "Accommodation categories are unavailable. Check the connection and try again.", slugHint: "This identifier is suggested and can be edited.", slugConflict: "This short identifier is already used by this property. Choose another one.", invalidInput: "Review the fields: capacity, beds, category, and display order must be valid.", forbidden: "You do not have access to make this change. Check your role and selected property.", notFound: "The unit type or category could not be found. Refresh the list.", unavailable: "Accommodation management is temporarily unavailable. Check database readiness and try again.", archiveConflict: "The type or category changed. Refresh the list and try again.", requestFailed: "The change could not be saved. Check the connection and try again.", bedsLabel: { single: "Single", double: "Double", queen: "Queen", king: "King", sofa: "Sofa bed", bunk: "Bunk bed", crib: "Crib" } },
  ar: { categoryEmpty: "بلا فئة", categoryArchived: "مؤرشفة", legacyCategory: "فئة قديمة", categoryManagement: "إدارة الفئات", createCategory: "إضافة فئة مخصصة", editCategory: "تعديل الفئة", saveCategory: "حفظ الفئة", categoryName: "اسم الفئة", categoryOrder: "ترتيب العرض", categoryKey: "مفتاح ثابت", assignedCount: "أنواع الوحدات المرتبطة", confirmCategoryArchive: "هل تريد أرشفة هذه الفئة؟ ستُحفظ التخصيصات الحالية.", categoryArchivedLabel: "أُرشفت الفئة مع الحفاظ على التخصيصات الحالية.", archivedCategoryAssignment: "هذه الفئة مؤرشفة ولا يمكن تعيينها لأنواع وحدات جديدة.", fixedStandardLabels: "أسماء الفئات القياسية ثابتة؛ غيّر ترتيب العرض فقط.", categoryCatalogUnavailable: "فئات الإقامة غير متاحة. تحقق من الاتصال وحاول مجددًا.", slugHint: "هذا المعرّف مقترح ويمكنك تعديله.", slugConflict: "المعرّف المختصر مستخدم بالفعل في هذا العقار. اختر معرّفًا آخر.", invalidInput: "راجع الحقول: يجب أن تكون السعة والأسرّة والفئة وترتيب العرض صحيحة.", forbidden: "ليست لديك صلاحية إجراء هذا التغيير. تحقق من دورك والعقار المحدد.", notFound: "تعذر العثور على نوع الوحدة أو الفئة. حدّث القائمة.", unavailable: "إدارة الإقامة غير متاحة مؤقتًا. تحقق من جاهزية قاعدة البيانات وحاول مجددًا.", archiveConflict: "تغير النوع أو الفئة. حدّث القائمة وحاول مجددًا.", requestFailed: "تعذر حفظ التغيير. تحقق من الاتصال وحاول مجددًا.", bedsLabel: { single: "سرير مفرد", double: "سرير مزدوج", queen: "سرير كوين", king: "سرير كينغ", sofa: "أريكة سرير", bunk: "سرير بطابقين", crib: "سرير طفل" } },
} as const;
const copy = {
  fa: { title: "انواع واحدهای اقامتی", intro: "ظرفیت، تخت و امکانات را روی نوع واحد تعریف کنید. واحدهای فیزیکی این مقادیر را به ارث می‌برند.", none: "هنوز نوعی برای این ملک ثبت نشده است.", create: "ایجاد نوع واحد", edit: "ویرایش نوع", save: "ذخیره نوع", cancel: "انصراف", archive: "بایگانی", confirmArchive: "این نوع واحد بایگانی شود؟", slug: "شناسه کوتاه", category: "دسته‌بندی", unknownCategory: "دسته‌بندی نامشخص", name: "نام نوع", description: "توضیحات", localizedDescription: "توضیحات ترجمه‌شده", adults: "ظرفیت بزرگسال", children: "ظرفیت کودک (صفر مقدار مشخص است)", total: "ظرفیت کل", size: "مساحت (مترمربع)", sizeUnknown: "مساحت ثبت نشده", beds: "ترکیب تخت‌ها", bedType: "نوع تخت", count: "تعداد", addBed: "افزودن تخت", amenities: "امکانات نوع واحد", amenityUnavailable: "فهرست امکانات در دسترس نیست؛ اکنون نمی‌توان امکانات را افزود یا تغییر داد.", amenitySaveFailed: "اطلاعات نوع ثبت شد یا بدون تغییر ماند، اما امکانات به‌روزرسانی نشد. دوباره تلاش کنید.", noChanges: "تغییری برای ذخیره وجود ندارد.", active: "نوع فعال است", loading: "در حال بارگذاری…", failed: "انجام نشد. اطلاعات را بازبینی کنید و دوباره تلاش کنید.", conflict: "نوع تغییر کرده است. فهرست را تازه کنید.", unavailable: "فهرست انواع واحد در دسترس نیست.", scopeError: "پاسخ با ملک انتخاب‌شده مطابقت ندارد.", inherit: "ویژگی‌های استاندارد واحد فیزیکی از این نوع به ارث می‌رسند.", unsupported: "تصاویر و ویژگی‌های دسترس‌پذیری در قرارداد فعلی مدیریت هتل موجود نیستند.", unsupportedBed: "ترکیب تخت قدیمی پشتیبانی‌نشده است؛ تا زمان اصلاح آن را تغییر ندهید.", unknown: "نامشخص", activeBadge: "فعال", inactiveBadge: "غیرفعال", archivedBadge: "بایگانی‌شده" },
  en: { title: "Accommodation Unit Types", intro: "Set capacity, beds, and amenities on the unit type. Physical units inherit these attributes.", none: "No accommodation unit types are set up for this property.", create: "Create unit type", edit: "Edit type", save: "Save unit type", cancel: "Cancel", archive: "Archive", confirmArchive: "Archive this unit type?", slug: "Short identifier", category: "Category", unknownCategory: "Category unknown", name: "Type name", description: "Description", localizedDescription: "Localized descriptions", adults: "Adult capacity", children: "Child capacity (zero is explicit)", total: "Total capacity", size: "Area (m²)", sizeUnknown: "Area not provided", beds: "Bed configuration", bedType: "Bed type", count: "Count", addBed: "Add bed", amenities: "Unit type amenities", amenityUnavailable: "Amenity list unavailable; amenities cannot be added or changed right now.", amenitySaveFailed: "Unit type fields were saved or left unchanged, but amenities were not updated. Reopen the type and try again.", noChanges: "There are no changes to save.", active: "Type is active", loading: "Loading…", failed: "Could not save. Check the fields and try again.", conflict: "This type changed. Refresh the list and try again.", unavailable: "Unit types are unavailable.", scopeError: "The response does not match the selected property.", inherit: "Physical units inherit these standard attributes from this type.", unsupported: "Media and accessibility profile fields are unavailable in the current Hotel management contract.", unsupportedBed: "This legacy bed configuration is unsupported. Leave it unchanged until it can be reviewed.", unknown: "Unknown", activeBadge: "Active", inactiveBadge: "Inactive", archivedBadge: "Archived" },
  ar: { title: "أنواع وحدات الإقامة", intro: "حدد السعة والأسرّة والمرافق على نوع الوحدة. ترث الوحدات الفعلية هذه السمات.", none: "لم تُعد أنواع وحدات إقامة لهذا العقار بعد.", create: "إنشاء نوع وحدة", edit: "تعديل النوع", save: "حفظ نوع الوحدة", cancel: "إلغاء", archive: "أرشفة", confirmArchive: "أرشفة نوع الوحدة هذا؟", slug: "معرّف مختصر", category: "الفئة", unknownCategory: "الفئة غير معروفة", name: "اسم النوع", description: "الوصف", localizedDescription: "أوصاف مترجمة", adults: "سعة البالغين", children: "سعة الأطفال (الصفر قيمة صريحة)", total: "السعة الإجمالية", size: "المساحة (م²)", sizeUnknown: "لم تُحدد المساحة", beds: "تكوين الأسرّة", bedType: "نوع السرير", count: "العدد", addBed: "إضافة سرير", amenities: "مرافق نوع الوحدة", amenityUnavailable: "قائمة المرافق غير متاحة؛ لا يمكن إضافة المرافق أو تغييرها الآن.", amenitySaveFailed: "حُفظت حقول نوع الوحدة أو تُركت كما هي، لكن لم تُحدّث المرافق. افتح النوع مجددًا وحاول مرة أخرى.", noChanges: "لا توجد تغييرات لحفظها.", active: "النوع نشط", loading: "جارٍ التحميل…", failed: "تعذر الحفظ. تحقق من الحقول وحاول مرة أخرى.", conflict: "تغير هذا النوع. حدّث القائمة وحاول مرة أخرى.", unavailable: "أنواع الوحدات غير متاحة.", scopeError: "الاستجابة لا تطابق العقار المحدد.", inherit: "ترث الوحدات الفعلية السمات القياسية من هذا النوع.", unsupported: "حقول الوسائط وإمكانية الوصول غير متاحة في عقد إدارة الفندق الحالي.", unsupportedBed: "تكوين الأسرّة القديم غير مدعوم. اتركه دون تغيير حتى تتم مراجعته.", unknown: "غير معروف", activeBadge: "نشط", inactiveBadge: "غير نشط", archivedBadge: "مؤرشف" },
} as const;

function parseLocalized(value: unknown): { fa: string; en: string; ar: string } {
  if (!value || typeof value !== "object") return { fa: "", en: "", ar: "" };
  const record = value as Record<string, unknown>;
  return { fa: typeof record.fa === "string" ? record.fa : "", en: typeof record.en === "string" ? record.en : "", ar: typeof record.ar === "string" ? record.ar : "" };
}
function parseBeds(value: unknown): BedRow[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry, id) => {
    const record = entry && typeof entry === "object" ? entry as Record<string, unknown> : {};
    const kind = typeof record.kind === "string" ? record.kind : "";
    const count = typeof record.count === "number" && Number.isSafeInteger(record.count) ? String(record.count) : "";
    const bedTypeId = typeof record.bedTypeId === "string" && record.bedTypeId ? record.bedTypeId : undefined;
    const bedTypeName = typeof record.bedTypeName === "string" && record.bedTypeName ? record.bedTypeName : undefined;
    return { id, kind, count, supported: bedKinds.includes(kind as BedConfiguration["kind"]) && Boolean(count), ...(bedTypeId ? { bedTypeId } : {}), ...(bedTypeName ? { bedTypeName } : {}) };
  });
}
export function HotelAccommodationUnitTypes({ organizationId, propertyId, propertyTimezone = "Asia/Tehran", locale, canManage }: {
  organizationId: string; propertyId: string; propertyTimezone?: string; locale: string; canManage: boolean;
}) {
  const currentLocale = locale === "en" || locale === "ar" ? locale : "fa";
  const text = useMemo(() => ({ ...copy[currentLocale], ...catalogCopy[currentLocale] }), [currentLocale]);
  const baseUrl = `/api/organizations/${encodeURIComponent(organizationId)}/hotels/${encodeURIComponent(propertyId)}`;
  const bedTypeCatalog = useHotelBedTypeCatalog(baseUrl, organizationId, propertyId);
  const [types, setTypes] = useState<UnitType[]>([]);
  const [rateSummary, setRateSummary] = useState<{ scope: string; from: string; to: string; plans: Array<{ id: string; roomTypeId: string; name: string; baseNightlyRate: string; currency: string; cancellationPolicyId: string | null }>; policies: Array<{ id: string; isActive: boolean }>; inventory: Array<{ roomTypeId: string; available: number | null }> } | null>(null);
  const [rateSummaryState, setRateSummaryState] = useState<"loading" | "ready" | "unavailable">("loading");
  const rateCopy = {
    fa: { title: "وضعیت آمادگی رزرو و نرخ‌های فعال", none: "طرح نرخ فعالی ثبت نشده است", pending: "در حال دریافت وضعیت نرخ و موجودی…", unavailable: "وضعیت نرخ و موجودی در دسترس نیست.", policy: "قانون لغو فعال ندارد", noInventory: "وضعیت موجودی برخی شب‌ها مشخص نیست", noCapacity: "برای بعضی شب‌ها ظرفیت خالی صفر یا نامشخص است؛ واحدهای در سرویس و رزروهای آن تاریخ را بررسی کنید", incomplete: "آماده رزرو نیست یا نیاز به بررسی دارد", review: "شرایط اولیه رزرو برای این بازه فراهم است؛ اتاق مشخص و شرایط درخواست هنگام رزرو بررسی می‌شوند", range: "بررسی اولیه هفت شب از", rateLink: "مدیریت نرخ‌ها", inventoryLink: "بررسی موجودی", archived: "نوع غیرفعال یا بایگانی‌شده است" },
    en: { title: "Active rate plans", none: "No active rate plan", pending: "Loading rates and inventory…", unavailable: "Rate and inventory status is unavailable.", policy: "No active cancellation policy", noInventory: "Inventory is missing for some nights", noCapacity: "Sellable capacity is zero or unknown for some nights", incomplete: "Issues requiring review", review: "Rates and inventory are recorded; final booking eligibility and approvals require verification", range: "Initial seven-night check from", rateLink: "Manage rates", inventoryLink: "Check inventory", archived: "This type is inactive or archived" },
    ar: { title: "خطط الأسعار الفعالة", none: "لا توجد خطة سعر فعالة", pending: "جارٍ تحميل الأسعار والمخزون…", unavailable: "حالة الأسعار والمخزون غير متاحة.", policy: "لا توجد سياسة إلغاء فعالة", noInventory: "المخزون غير مسجل لبعض الليالي", noCapacity: "السعة القابلة للبيع صفر أو غير معروفة لبعض الليالي", incomplete: "عناصر تحتاج إلى مراجعة", review: "الأسعار والمخزون مسجلان؛ يلزم التحقق من أهلية الحجز والموافقات", range: "فحص أولي لسبع ليال من", rateLink: "إدارة الأسعار", inventoryLink: "فحص المخزون", archived: "النوع غير فعال أو مؤرشف" },
  }[currentLocale];
  useEffect(() => {
    if (!canManage) return;
    const controller = new AbortController();
    const parts = new Intl.DateTimeFormat("en", { timeZone: propertyTimezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
    const part = (key: string) => parts.find((value) => value.type === key)?.value ?? "00";
    const from = `${part("year")}-${part("month")}-${part("day")}`;
    const end = new Date(`${from}T00:00:00.000Z`); end.setUTCDate(end.getUTCDate() + 7);
    const to = end.toISOString().slice(0, 10);
    setRateSummary(null); setRateSummaryState("loading");
    fetch(`${baseUrl}/operations?from=${from}&to=${to}`, { credentials: "same-origin", cache: "no-store", signal: controller.signal })
      .then(async (response) => { if (!response.ok) throw new Error("unavailable"); return response.json(); })
      .then((body) => {
        if (controller.signal.aborted) return;
        if (body?.property?.id !== propertyId || body?.range?.from !== from || body?.range?.to !== to || !Array.isArray(body.ratePlans) || !Array.isArray(body.inventory) || !Array.isArray(body.cancellationPolicies)) throw new Error("scope");
        setRateSummary({ scope: `${organizationId}:${propertyId}`, from, to, plans: body.ratePlans, policies: body.cancellationPolicies, inventory: body.inventory }); setRateSummaryState("ready");
      }).catch(() => { if (!controller.signal.aborted) setRateSummaryState("unavailable"); });
    return () => controller.abort();
  }, [baseUrl, organizationId, propertyId, propertyTimezone, canManage]);

  const [categoryCatalog, setCategoryCatalog] = useState<{ organizationId: string; propertyId: string; options: HotelAccommodationCategory[]; available: boolean } | null>(null);
  const categoryCatalogMatchesScope = categoryCatalog?.organizationId === organizationId && categoryCatalog?.propertyId === propertyId;
  const categoryOptions = categoryCatalogMatchesScope ? categoryCatalog.options : [];
  const categoryCatalogAvailable = categoryCatalogMatchesScope && categoryCatalog.available;
  const [categorySelection, setCategorySelection] = useState("");
  const [categoryManagerOpen, setCategoryManagerOpen] = useState(false);
  const [categoryEditorOpen, setCategoryEditorOpen] = useState(false);
  const [categoryEditorId, setCategoryEditorId] = useState<string | null>(null);
  const [categoryLabels, setCategoryLabels] = useState({ fa: "", en: "", ar: "" });
  const [categorySortOrder, setCategorySortOrder] = useState("0");
  const [categoryBusy, setCategoryBusy] = useState(false);
  const [categoryError, setCategoryError] = useState("");
  const [amenities, setAmenities] = useState<Amenity[]>([]);
  const [amenityAvailable, setAmenityAvailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [scopeError, setScopeError] = useState(false);
  const [editorId, setEditorId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [localized, setLocalized] = useState({ fa: "", en: "", ar: "" });
  const [adults, setAdults] = useState("");
  const [children, setChildren] = useState("");
  const [total, setTotal] = useState("");
  const [size, setSize] = useState("");
  const [bedRows, setBedRows] = useState<BedRow[]>([]);
  const [selectedAmenities, setSelectedAmenities] = useState<string[]>([]);
  const [active, setActive] = useState(true);
  const [reload, setReload] = useState(0);
  const [categoryReload, setCategoryReload] = useState(0);

  const categoryLabel = (item: UnitType) => {
    if (item.categoryId) {
      const option = categoryOptions.find((entry) => entry.id === item.categoryId);
      if (option) return `${option.labels[currentLocale]}${option.archivedAt ? ` · ${text.categoryArchived}` : ""}`;
    }
    return item.legacyCategoryValue ? `${text.legacyCategory}: ${item.legacyCategoryValue}` : text.unknownCategory;
  };
  const bedLabel = (kind: string) => {
    return Object.hasOwn(text.bedsLabel, kind) ? text.bedsLabel[kind as keyof typeof text.bedsLabel] : `${kind} · ${text.unknown}`;
  };
  const errorMessage = (status: number, action: UnitTypeAction, code?: unknown) => {
    const errorKey = unitTypeSafeError(status, action, code);
    if (errorKey === "slug-conflict") return text.slugConflict;
    if (errorKey === "conflict") return text.conflict;
    if (errorKey === "archive-conflict") return text.archiveConflict;
    if (errorKey === "invalid") return text.invalidInput;
    if (errorKey === "forbidden") return text.forbidden;
    if (errorKey === "not-found") return text.notFound;
    if (errorKey === "unavailable") return text.unavailable;
    if (errorKey === "category-archived") return text.archivedCategoryAssignment;
    if (errorKey === "standard-category-labels-fixed") return text.fixedStandardLabels;
    return text.requestFailed;
  };
  const refreshCategoryCatalog = () => setCategoryReload((value) => value + 1);

  const loadTypes = useCallback(async (signal?: AbortSignal) => {
    setLoading(true); setError(""); setScopeError(false);
    try {
      const response = await fetch(`${baseUrl}/unit-types?includeArchived=true&active=ALL`, { cache: "no-store", credentials: "same-origin", signal });
      if (!response.ok) throw new Error("unavailable");
      const payload: unknown = await response.json();
      if (!payload || typeof payload !== "object") throw new Error("scope");
      const envelope = payload as { contractVersion?: unknown; scope?: { organizationId?: unknown; propertyId?: unknown }; items?: unknown };
      if (envelope.contractVersion !== 1 || envelope.scope?.organizationId !== organizationId || envelope.scope?.propertyId !== propertyId || !Array.isArray(envelope.items)) throw new Error("scope");
      setTypes(envelope.items as UnitType[]);
    } catch (loadError) {
      if (loadError instanceof Error && loadError.name === "AbortError") return;
      setError(loadError instanceof Error && loadError.message === "scope" ? text.scopeError : text.unavailable);
      setScopeError(loadError instanceof Error && loadError.message === "scope");
    } finally { if (!signal?.aborted) setLoading(false); }
  }, [baseUrl, organizationId, propertyId, text]);

  // Reload the scoped type catalog after a save or archive action.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { const controller = new AbortController(); void loadTypes(controller.signal); return () => controller.abort(); }, [loadTypes, reload]);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`${baseUrl}/amenities?active=ALL`, { cache: "no-store", credentials: "same-origin", signal: controller.signal }).then(async (response) => response.ok ? response.json() as Promise<unknown> : null).then((payload) => {
      if (controller.signal.aborted || !payload || typeof payload !== "object") return;
      const envelope = payload as { contractVersion?: unknown; scope?: { organizationId?: unknown; propertyId?: unknown }; items?: unknown };
      if (envelope.contractVersion === 1 && envelope.scope?.organizationId === organizationId && envelope.scope?.propertyId === propertyId && Array.isArray(envelope.items)) {
        setAmenities(envelope.items as Amenity[]); setAmenityAvailable(true);
      }
    }).catch(() => undefined);
    return () => controller.abort();
  }, [baseUrl, organizationId, propertyId]);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`${baseUrl}/accommodation-categories?includeArchived=true`, { cache: "no-store", credentials: "same-origin", signal: controller.signal })
      .then(async (response) => response.ok ? parseHotelAccommodationCategories(await response.json() as unknown, organizationId, propertyId) : null)
      .then((catalog) => {
        if (controller.signal.aborted) return;
        if (catalog) {
          setCategoryCatalog({ organizationId, propertyId, options: catalog, available: true });
        } else {
          setCategoryCatalog({ organizationId, propertyId, options: [], available: false });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setCategoryCatalog({ organizationId, propertyId, options: [], available: false });
      });
    return () => controller.abort();
  }, [baseUrl, organizationId, propertyId, categoryReload]);

  function startCreate() {
    setEditorId(null); setEditorOpen(true); setSlug(""); setSlugEdited(false); setCategorySelection(""); setName(""); setDescription(""); setLocalized({ fa: "", en: "", ar: "" });
    setAdults(""); setChildren(""); setTotal(""); setSize(""); setBedRows([]); setSelectedAmenities([]); setActive(true); setError("");
  }
  function startEdit(item: UnitType) {
    setEditorId(item.id); setEditorOpen(true); setSlug(item.slug); setSlugEdited(true); setCategorySelection(item.categoryId ?? (item.legacyCategoryValue ? legacyCategoryChoice : "")); setName(item.name); setDescription(item.description ?? "");
    setLocalized(parseLocalized(item.localizedContent)); setAdults(String(item.maxAdults)); setChildren(String(item.maxChildren)); setTotal(String(item.maxOccupancy));
    setSize(item.sizeSqm === null ? "" : String(item.sizeSqm)); setBedRows(parseBeds(item.beds));
    setSelectedAmenities(item.amenities.map((amenity) => amenity.id)); setActive(item.isActive); setError("");
  }

  function startCreateCategory() {
    setCategoryEditorId(null); setCategoryEditorOpen(true); setCategoryLabels({ fa: "", en: "", ar: "" });
    setCategorySortOrder(String((Math.max(-10, ...categoryOptions.map((item) => item.sortOrder)) + 10))); setCategoryError("");
  }

  function startEditCategory(item: HotelAccommodationCategory) {
    setCategoryEditorId(item.id); setCategoryEditorOpen(true); setCategoryLabels(item.labels); setCategorySortOrder(String(item.sortOrder)); setCategoryError("");
  }

  async function saveCategory(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const sortOrder = Number(categorySortOrder);
    if (Object.values(categoryLabels).some((label) => !label.trim()) || !Number.isSafeInteger(sortOrder) || sortOrder < 0 || sortOrder > 1000) {
      setCategoryError(text.invalidInput); return;
    }
    const existing = categoryEditorId ? categoryOptions.find((item) => item.id === categoryEditorId) : undefined;
    if (categoryEditorId && !existing) { setCategoryError(text.conflict); return; }
    const labelsChanged = !existing || localeKeys.some((key) => categoryLabels[key].trim() !== existing.labels[key]);
    const orderChanged = !existing || sortOrder !== existing.sortOrder;
    if (existing && (!labelsChanged || !existing.permittedActions.rename) && (!orderChanged || !existing.permittedActions.reorder)) {
      setCategoryError(text.noChanges); return;
    }
    const payload = categoryEditorId
      ? { expectedVersion: existing!.version, ...(labelsChanged && existing!.permittedActions.rename ? { labels: { fa: categoryLabels.fa.trim(), en: categoryLabels.en.trim(), ar: categoryLabels.ar.trim() } } : {}), ...(orderChanged && existing!.permittedActions.reorder ? { sortOrder } : {}) }
      : { labels: { fa: categoryLabels.fa.trim(), en: categoryLabels.en.trim(), ar: categoryLabels.ar.trim() }, sortOrder };
    setCategoryBusy(true); setCategoryError("");
    try {
      const response = await fetch(`${baseUrl}/accommodation-categories${categoryEditorId ? `/${encodeURIComponent(categoryEditorId)}` : ""}`, {
        method: categoryEditorId ? "PATCH" : "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null) as { code?: unknown } | null;
        setCategoryError(errorMessage(response.status, "category", result?.code)); return;
      }
      setCategoryEditorOpen(false); setCategoryError(""); refreshCategoryCatalog();
    } catch { setCategoryError(text.requestFailed); }
    finally { setCategoryBusy(false); }
  }

  async function archiveCategory(item: HotelAccommodationCategory) {
    if (!canManage || !item.permittedActions.archive || !window.confirm(text.confirmCategoryArchive)) return;
    setCategoryBusy(true); setCategoryError("");
    try {
      const response = await fetch(`${baseUrl}/accommodation-categories/${encodeURIComponent(item.id)}`, {
        method: "DELETE", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedVersion: item.version }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null) as { code?: unknown } | null;
        setCategoryError(errorMessage(response.status, "archive", result?.code)); return;
      }
      setCategoryError(text.categoryArchivedLabel); refreshCategoryCatalog();
    } catch { setCategoryError(text.requestFailed); }
    finally { setCategoryBusy(false); }
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim() || !adults || !children || !total || (!editorId && !slug.trim())) { setError(text.failed); return; }
    const existing = editorId ? types.find((item) => item.id === editorId) : undefined;
    if (editorId && !existing) { setError(text.conflict); return; }
    const currentBeds: HotelBedDraft[] = bedRows.map(({ kind, count, bedTypeId, bedTypeName }) => ({
      kind: kind as HotelBedDraft["kind"], count: Number(count),
      ...(bedTypeId ? { bedTypeId } : {}), ...(bedTypeName ? { bedTypeName } : {}),
    }));
    const originalBedDrafts = editorId ? parseBeds(types.find((item) => item.id === editorId)?.beds).map(({ kind, count, bedTypeId, bedTypeName }) => ({
      kind: kind as HotelBedDraft["kind"], count: Number(count),
      ...(bedTypeId ? { bedTypeId } : {}), ...(bedTypeName ? { bedTypeName } : {}),
    })) : [];
    const bedsChanged = !editorId || !hotelBedsEqual(originalBedDrafts, currentBeds);
    if (bedsChanged && (!currentBeds.length || currentBeds.length > 20 || currentBeds.some((row) => !bedKinds.includes(row.kind as BedConfiguration["kind"]) || !Number.isSafeInteger(row.count) || row.count < 1))) { setError(text.failed); return; }
    if (bedsChanged && currentBeds.some((row) => row.bedTypeId) && !bedTypeCatalog.available) { setError(bedTypesUnavailableText[currentLocale]); return; }
    let bedPayload: UnitTypeEditValues["beds"];
    try {
      bedPayload = !bedsChanged && Array.isArray(existing?.beds) ? existing.beds as UnitTypeEditValues["beds"] : currentBeds.map((row, index) => {
        const original = editorId && Array.isArray(existing?.beds) ? existing.beds[bedRows[index].id] : null;
        const previous = original && typeof original === "object" && !Array.isArray(original) ? original as Record<string, unknown> : null;
        const widthCm = previous?.kind === row.kind && previous?.bedTypeId === row.bedTypeId && typeof previous?.widthCm === "number" ? previous.widthCm : undefined;
        if (row.bedTypeId) {
          const payload = makeHotelBedPayload(row, bedTypeCatalog.available);
          if ("kind" in payload) return { ...payload, ...(widthCm === undefined ? {} : { widthCm }) };
          throw new Error("Custom bed type is unavailable");
        }
        return { kind: row.kind, count: row.count, ...(widthCm === undefined ? {} : { widthCm }) };
      });
    } catch { setError(bedTypesUnavailableText[currentLocale]); return; }
    const amenityIds = selectedAmenities.slice().sort();
    const amenitiesChanged = !editorId || JSON.stringify(amenityIds) !== JSON.stringify(existing!.amenities.map((amenity) => amenity.id).sort());
    const payload = editorId
      ? buildUnitTypeUpdatePayload(existing!.version, existing!, {
        categoryId: categorySelection === legacyCategoryChoice ? null : categorySelection || null, name, description, localizedContent: localized,
        maxAdults: adults, maxChildren: children, maxOccupancy: total, sizeSqm: size,
        beds: bedPayload, isActive: active,
      })
      : {
        slug: slug.trim(), categoryId: categorySelection === legacyCategoryChoice ? null : categorySelection || null, name: name.trim(), description: description.trim(),
        localizedContent: { fa: localized.fa, en: localized.en, ar: localized.ar },
        maxAdults: Number(adults), maxChildren: Number(children), maxOccupancy: Number(total),
        sizeSqm: size.trim() ? Number(size) : null, beds: bedPayload,
      };
    const typeFieldsChanged = !editorId || Object.keys(payload).length > 1;
    if (editorId && !typeFieldsChanged && !amenitiesChanged) { setError(text.noChanges); return; }
    setBusy(true); setError("");
    try {
      let savedId = editorId;
      if (typeFieldsChanged) {
        const response = await fetch(`${baseUrl}/unit-types${editorId ? `/${encodeURIComponent(editorId)}` : ""}`, { method: editorId ? "PATCH" : "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
        if (!response.ok) { const result = await response.json().catch(() => null) as { code?: unknown } | null; setError(errorMessage(response.status, editorId ? "update" : "create", result?.code)); return; }
        const result = await response.json() as { item?: { id?: string } };
        savedId = editorId ?? result.item?.id ?? null;
      }
      if (savedId && amenityAvailable && amenitiesChanged) {
        const amenityResponse = await fetch(`${baseUrl}/room-types/${encodeURIComponent(savedId)}/amenities`, { method: "PUT", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ amenityIds: selectedAmenities }) });
        if (!amenityResponse.ok) { setEditorId(null); setEditorOpen(false); setReload((value) => value + 1); refreshCategoryCatalog(); setError(text.amenitySaveFailed); return; }
      }
      setEditorId(null); setEditorOpen(false); setReload((value) => value + 1); refreshCategoryCatalog();
    } catch { setError(text.requestFailed); }
    finally { setBusy(false); }
  }

  async function archive(item: UnitType) {
    if (!canManage || !window.confirm(text.confirmArchive)) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`${baseUrl}/unit-types/${encodeURIComponent(item.id)}`, { method: "DELETE", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ expectedVersion: item.version }) });
      if (!response.ok) { const result = await response.json().catch(() => null) as { code?: unknown } | null; setError(errorMessage(response.status, "archive", result?.code)); return; }
      setReload((value) => value + 1); refreshCategoryCatalog();
    } catch { setError(text.requestFailed); }
    finally { setBusy(false); }
  }

  return <section className="space-y-4 rounded-xl border bg-card p-4" dir={locale === "fa" || locale === "ar" ? "rtl" : "ltr"}>
    <header className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-semibold">{text.title}</h2><p className="mt-1 text-sm text-muted-foreground">{text.intro}</p><p className="mt-2 text-xs text-muted-foreground" role="status">{text.unsupported}</p></div>{canManage ? <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={!categoryCatalogAvailable || categoryBusy} onClick={() => setCategoryManagerOpen((open) => !open)}>{text.categoryManagement}</Button><Button type="button" onClick={startCreate}>{text.create}</Button></div> : null}</header>
    {canManage ? <BedTypeManager baseUrl={baseUrl} locale={locale} items={bedTypeCatalog.items} available={bedTypeCatalog.available} loading={bedTypeCatalog.loading} refresh={bedTypeCatalog.refresh} /> : null}
    {error ? <p role="alert" className={`rounded-md border p-3 text-sm ${scopeError ? "border-destructive text-destructive" : "border-amber-500/40 text-amber-800"}`}>{error}</p> : null}
    {!categoryCatalogAvailable ? <p role="status" className="rounded-md border border-amber-500/40 p-3 text-sm">{text.categoryCatalogUnavailable}</p> : null}
    {categoryManagerOpen && canManage && categoryCatalogAvailable ? <section className="space-y-3 rounded-lg border p-4" aria-label={text.categoryManagement}>
      <header className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{text.categoryManagement}</h3><Button type="button" size="sm" disabled={categoryBusy} onClick={startCreateCategory}>{text.createCategory}</Button></header>
      {categoryError ? <p role="alert" className="text-sm text-destructive">{categoryError}</p> : null}
      <ul className="grid gap-2 sm:grid-cols-2">{categoryOptions.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3" data-category-id={item.id}>
        <div><p className="font-medium">{item.labels[currentLocale]}{item.archivedAt ? ` · ${text.categoryArchived}` : ""}</p><p className="text-xs text-muted-foreground"><bdi dir="ltr">{item.key ?? item.id}</bdi> · {text.assignedCount}: {item.assignedUnitTypeCount} · {text.categoryOrder}: {item.sortOrder}</p></div>
        <div className="flex gap-2">{item.permittedActions.rename || item.permittedActions.reorder ? <Button type="button" size="sm" variant="outline" disabled={categoryBusy} onClick={() => startEditCategory(item)}>{text.editCategory}</Button> : null}{item.permittedActions.archive ? <Button type="button" size="sm" variant="outline" disabled={categoryBusy} onClick={() => void archiveCategory(item)}>{text.archive}</Button> : null}</div>
      </li>)}</ul>
      {categoryEditorOpen ? <form onSubmit={saveCategory} className="grid gap-3 rounded-md border bg-muted/20 p-3 sm:grid-cols-2">
        <h4 className="font-medium sm:col-span-2">{categoryEditorId ? text.editCategory : text.createCategory}</h4>
        {categoryEditorId ? (() => { const current = categoryOptions.find((item) => item.id === categoryEditorId); return current?.key ? <div className="space-y-1"><Label htmlFor="unit-category-key">{text.categoryKey}</Label><Input id="unit-category-key" value={current.key} readOnly dir="ltr" /></div> : null; })() : null}
        {localeKeys.map((key) => <div key={key} className="space-y-1"><Label htmlFor={`unit-category-label-${key}`}>{text.categoryName} ({key.toUpperCase()})</Label><Input id={`unit-category-label-${key}`} value={categoryLabels[key]} disabled={Boolean(categoryEditorId && !categoryOptions.find((item) => item.id === categoryEditorId)?.permittedActions.rename)} onChange={(event) => setCategoryLabels((current) => ({ ...current, [key]: event.target.value }))} required /></div>)}
        <div className="space-y-1"><Label htmlFor="unit-category-sort-order">{text.categoryOrder}</Label><Input id="unit-category-sort-order" type="number" min="0" max="1000" step="1" value={categorySortOrder} disabled={Boolean(categoryEditorId && !categoryOptions.find((item) => item.id === categoryEditorId)?.permittedActions.reorder)} onChange={(event) => setCategorySortOrder(event.target.value)} required /></div>
        <div className="flex gap-2 sm:col-span-2"><Button type="submit" disabled={categoryBusy}>{categoryBusy ? text.loading : text.saveCategory}</Button><Button type="button" variant="outline" disabled={categoryBusy} onClick={() => setCategoryEditorOpen(false)}>{text.cancel}</Button></div>
      </form> : null}
    </section> : null}
    {loading ? <p role="status" className="text-sm">{text.loading}</p> : null}
    {!loading && !error && !types.length ? <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{text.none}</p> : null}
    <ul className="grid gap-3 xl:grid-cols-2">{types.map((item) => <li key={item.id} data-unit-type-id={item.id} className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-semibold">{item.name}</h3><p className="text-sm text-muted-foreground">{categoryLabel(item)} · <bdi dir="ltr">{item.slug}</bdi></p></div><div className="flex gap-2">{item.deletedAt ? <span className="rounded-full border px-3 py-1 text-xs">{text.archivedBadge}</span> : <span className="rounded-full border px-3 py-1 text-xs">{item.isActive ? text.activeBadge : text.inactiveBadge}</span>}{canManage && !item.deletedAt ? <><Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => startEdit(item)}>{text.edit}</Button><Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void archive(item)}>{text.archive}</Button></> : null}</div></div>
      {canManage ? <div className="space-y-1 rounded-md border p-3 text-sm" data-unit-rate-summary>
        <p className="font-medium">{rateCopy.title}</p>
        {rateSummaryState !== "ready" || !rateSummary || rateSummary.scope !== `${organizationId}:${propertyId}` ? <p role="status">{rateSummaryState === "unavailable" ? rateCopy.unavailable : rateCopy.pending}</p> : (() => {
          const { plans, reasons: issues } = summarizeUnitRateSetup(item, rateSummary);
          const issueText = { inactive: rateCopy.archived, noRate: rateCopy.none, noPolicy: rateCopy.policy, missingInventory: rateCopy.noInventory, noCapacity: rateCopy.noCapacity };
          const reasons = issues.map((issue) => issueText[issue]);
          return <><p className="text-xs text-muted-foreground">{rateCopy.range} <bdi>{rateSummary.from} – {rateSummary.to}</bdi></p>{plans.length ? <ul>{plans.map((plan) => <li key={plan.id}>{plan.name} · <bdi>{BigInt(plan.baseNightlyRate).toLocaleString(currentLocale === "fa" ? "fa-IR" : currentLocale === "ar" ? "ar" : "en")}</bdi> {plan.currency === "IRR" ? (currentLocale === "fa" ? "ریال" : currentLocale === "ar" ? "ريال إيراني" : "IRR") : plan.currency}</li>)}</ul> : <p>{rateCopy.none}</p>}<p role="status">{reasons.length ? `${rateCopy.incomplete}: ${reasons.join("؛ ")}` : rateCopy.review}</p></>;
        })()}
        <p><a className="underline" href={`/${locale}/dashboard/hotel-operations/${encodeURIComponent(organizationId)}/${encodeURIComponent(propertyId)}/accommodations/rates`}>{rateCopy.rateLink}</a> · <a className="underline" href={`/${locale}/dashboard/hotel-operations/${encodeURIComponent(organizationId)}/${encodeURIComponent(propertyId)}/accommodations/inventory`}>{rateCopy.inventoryLink}</a></p>
      </div> : null}
      <p className="text-sm">{text.adults}: {item.maxAdults} · {text.children}: {item.maxChildren} · {text.total}: {item.maxOccupancy}</p>
      {item.description ? <p className="text-sm text-muted-foreground">{item.description}</p> : null}
      {parseLocalized(item.localizedContent)[locale === "en" || locale === "ar" ? locale : "fa"] ? <p className="text-sm text-muted-foreground">{parseLocalized(item.localizedContent)[locale === "en" || locale === "ar" ? locale : "fa"]}</p> : null}
      <p className="text-sm text-muted-foreground">{text.size}: {item.sizeSqm ?? text.unknown}{item.sizeSqm ? " m²" : ""}</p>
      <p className="text-sm text-muted-foreground">{text.beds}: {Array.isArray(item.beds) && item.beds.length ? item.beds.map((bed) => { const entry = bed as { kind?: unknown; count?: unknown; bedTypeName?: unknown }; return `${String(entry.count ?? "?")} × ${typeof entry.bedTypeName === "string" ? entry.bedTypeName : bedLabel(String(entry.kind ?? "?"))}`; }).join(", ") : text.unknown}</p>
      {item.amenities.length ? <p className="text-sm text-muted-foreground">{text.amenities}: {item.amenities.map((amenity) => amenity.label).join(", ")}</p> : null}
    </li>)}</ul>
    {editorOpen ? <form onSubmit={save} className="grid gap-4 rounded-lg border bg-muted/20 p-4 sm:grid-cols-2">
      <h3 className="font-semibold sm:col-span-2">{editorId ? text.edit : text.create}</h3>
      {!editorId ? <div className="space-y-1"><Label htmlFor="unit-type-slug">{text.slug}</Label><Input id="unit-type-slug" value={slug} maxLength={100} onChange={(event) => { setSlugEdited(true); setSlug(event.target.value); }} required /><p className="text-xs text-muted-foreground">{text.slugHint}</p></div> : null}
      <div className="space-y-1"><Label htmlFor="unit-type-category">{text.category}</Label><select id="unit-type-category" className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={categorySelection} disabled={!categoryCatalogAvailable} onChange={(event) => setCategorySelection(event.target.value)}><option value="">{text.categoryEmpty}</option>{categorySelection === legacyCategoryChoice && editorId ? <option value={legacyCategoryChoice} disabled>{text.legacyCategory}: {types.find((item) => item.id === editorId)?.legacyCategoryValue}</option> : null}{categoryOptions.filter((option) => option.permittedActions.assign || option.id === categorySelection).map((option) => <option key={option.id} value={option.id} disabled={!option.permittedActions.assign}>{option.labels[currentLocale]}{option.archivedAt ? ` · ${text.categoryArchived}` : ""}</option>)}</select></div>
      <div className="space-y-1"><Label htmlFor="unit-type-name">{text.name}</Label><Input id="unit-type-name" value={name} onChange={(event) => { const nextName = event.target.value; setName(nextName); if (!editorId && !slugEdited) setSlug(nextName.trim() ? suggestUniqueUnitTypeSlug(nextName, types.map((item) => item.slug)) : ""); }} required /></div>
      <div className="space-y-1 sm:col-span-2"><Label htmlFor="unit-type-description">{text.description}</Label><Input id="unit-type-description" value={description} onChange={(event) => setDescription(event.target.value)} /></div>
      <fieldset className="grid gap-3 rounded-md border p-3 sm:col-span-2 sm:grid-cols-3"><legend className="px-1 text-sm font-medium">{text.localizedDescription}</legend>{(["fa", "en", "ar"] as const).map((lang) => <div key={lang} className="space-y-1"><Label htmlFor={`unit-type-description-${lang}`}>{lang.toUpperCase()}</Label><Input id={`unit-type-description-${lang}`} value={localized[lang]} onChange={(event) => setLocalized((current) => ({ ...current, [lang]: event.target.value }))} /></div>)}</fieldset>
      <div className="space-y-1"><Label htmlFor="unit-type-adults">{text.adults}</Label><Input id="unit-type-adults" type="number" min="1" step="1" value={adults} onChange={(event) => setAdults(event.target.value)} required /></div>
      <div className="space-y-1"><Label htmlFor="unit-type-children">{text.children}</Label><Input id="unit-type-children" type="number" min="0" step="1" value={children} onChange={(event) => setChildren(event.target.value)} required /></div>
      <div className="space-y-1"><Label htmlFor="unit-type-total">{text.total}</Label><Input id="unit-type-total" type="number" min="1" step="1" value={total} onChange={(event) => setTotal(event.target.value)} required /></div>
      <div className="space-y-1"><Label htmlFor="unit-type-size">{text.size}</Label><Input id="unit-type-size" type="number" min="1" step="1" value={size} onChange={(event) => setSize(event.target.value)} /></div>
      <fieldset className="space-y-2 rounded-md border p-3 sm:col-span-2"><legend className="px-1 text-sm font-medium">{text.beds}</legend>{bedRows.map((row) => <div key={row.id} className="grid grid-cols-[1fr_7rem_auto] items-end gap-2"><HotelAccommodationUnitBedTypeSelect locale={locale} items={bedTypeCatalog.items} available={bedTypeCatalog.available} value={row.bedTypeId ?? row.kind} legacyType={row.bedTypeName ?? (!row.supported ? row.kind : undefined)} onChange={(selection) => setBedRows((current) => current.map((entry) => entry.id === row.id ? { ...entry, kind: selection.kind, bedTypeId: selection.bedTypeId, bedTypeName: selection.bedTypeName, supported: true } : entry))} /><div className="space-y-1"><Label htmlFor={`bed-count-${row.id}`}>{text.count}</Label><Input id={`bed-count-${row.id}`} type="number" min="1" step="1" value={row.count} onChange={(event) => setBedRows((current) => current.map((entry) => entry.id === row.id ? { ...entry, count: event.target.value } : entry))} /></div><Button type="button" variant="outline" onClick={() => setBedRows((current) => current.filter((entry) => entry.id !== row.id))}>×</Button></div>)}{bedRows.some((row) => !row.supported) ? <p role="status" className="text-xs text-amber-800">{text.unsupportedBed}</p> : null}<Button type="button" variant="outline" onClick={() => setBedRows((rows) => [...rows, { id: (rows.at(-1)?.id ?? -1) + 1, kind: "", count: "1", supported: true }])}>{text.addBed}</Button></fieldset>
      <fieldset className="space-y-2 rounded-md border p-3 sm:col-span-2"><legend className="px-1 text-sm font-medium">{text.amenities}</legend>{amenityAvailable ? <div className="grid gap-2 sm:grid-cols-2">{amenities.map((amenity) => <label key={amenity.id} className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={selectedAmenities.includes(amenity.id)} onChange={(event) => setSelectedAmenities((ids) => event.target.checked ? [...ids, amenity.id] : ids.filter((id) => id !== amenity.id))} />{amenity.label}{amenity.isActive ? "" : ` · ${text.inactiveBadge}`}</label>)}</div> : <p className="text-xs text-muted-foreground">{text.amenityUnavailable}</p>}</fieldset>
      {editorId ? <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} />{text.active}</label> : null}
      <p className="text-xs text-muted-foreground sm:col-span-2">{text.inherit}</p>
      {error ? <p role="alert" className="text-sm text-destructive sm:col-span-2">{error}</p> : null}
      <div className="flex gap-2 sm:col-span-2"><Button type="submit" disabled={busy || !name.trim() || !adults || !children || !total || !bedRows.length}>{busy ? text.loading : text.save}</Button><Button type="button" variant="outline" disabled={busy} onClick={() => { setEditorId(null); setEditorOpen(false); }}>{text.cancel}</Button></div>
    </form> : null}
    {!amenityAvailable && editorId !== null ? <p className="text-xs text-muted-foreground">{text.amenityUnavailable}</p> : null}
  </section>;
}
