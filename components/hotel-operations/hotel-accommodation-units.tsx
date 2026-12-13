"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { HotelAccommodationUnitActions } from "@/components/hotel-operations/hotel-accommodation-unit-actions";
import { hotelWorkspaceSectionHref } from "@/lib/hotel/dashboard/workspace-navigation";

type AccommodationUnitType = {
  id: string; version: number; category: string | null; slug: string; name: string; description: string | null;
  localizedContent: unknown; maxAdults: number; maxChildren: number; maxOccupancy: number;
  beds: unknown; sizeSqm: number | null; amenities: Array<{ id: string; key: string; label: string; isActive: boolean }>;
  isActive: boolean; deletedAt: string | null;
};
type DraftItem = {
  kind: "DRAFT"; id: string; version: number; temporaryCode: string; category: string; floor: string | null;
  layout: string | null; description: string | null; estimatedMinGuests: number | null; estimatedMaxGuests: number | null;
  maxAdults: number | null; maxChildren: number | null; maxOccupancy: number | null; beds: unknown; roomTypeId: string | null;
  source: { sourceCode: string; verificationState: "SOURCE_REVIEWED" | "SOURCE_IDENTIFIERS_VERIFIED" | "UNKNOWN"; reviewState: "REQUIRED" | "RESOLVED" | "NOT_APPLICABLE"; requiredFields: string[]; confirmedFields: string[]; pendingFields: string[] } | null;
  archivedAt: string | null; createdAt: string; updatedAt: string;
};
type UnitItem = {
  kind: "UNIT"; id: string; version: number; roomTypeId: string; code: string; floor: string | null;
  description: string | null; isActive: boolean; isOutOfService: boolean; deletedAt: string | null;
  createdAt: string; updatedAt: string; unitType: AccommodationUnitType;
  sizeSqmOverride?: number | null; effectiveSizeSqm?: number | null; sizeSqmState?: "INHERITED" | "OVERRIDDEN" | "UNKNOWN";
  sourceDraft?: { id: string; temporaryCode: string; sourceCode: string; verificationState: "SOURCE_REVIEWED" | "SOURCE_IDENTIFIERS_VERIFIED" | "UNKNOWN"; reviewState: "REQUIRED" | "RESOLVED" | "NOT_APPLICABLE"; requiredFields: string[]; confirmedFields: string[]; pendingFields: string[] } | null;
};
type Item = DraftItem | UnitItem;
type Envelope = { contractVersion: 1; scope: { organizationId: string; propertyId: string }; items: Item[]; nextCursor: string | null };

const readinessLabels = {
  fa: { draft: "آماده رزرو نیست: پیش‌نویس هنوز واحد فیزیکی نهایی نیست.", ok: "وضعیت عملیاتی: فعال و در سرویس", blocked: "مانع عملیاتی", inactive: "واحد غیرفعال است", archived: "واحد بایگانی شده است", out: "واحد خارج از سرویس است", type: "نوع واحد غیرفعال یا بایگانی شده است", note: "نرخ، ظرفیت و خالی بودن این واحد برای تاریخ مورد نظر جداگانه هنگام رزرو بررسی می‌شوند." },
  en: { draft: "Not ready for booking: this draft is not a finalized physical unit.", ok: "Operational status: active and in service", blocked: "Operational blocker", inactive: "Unit is inactive", archived: "Unit is archived", out: "Unit is out of service", type: "Unit type is inactive or archived", note: "Rate, availability and whether this unit is free are checked separately for the requested dates." },
  ar: { draft: "غير جاهز للحجز: المسودة ليست وحدة فعلية نهائية.", ok: "الحالة التشغيلية: نشطة وفي الخدمة", blocked: "عائق تشغيلي", inactive: "الوحدة غير نشطة", archived: "الوحدة مؤرشفة", out: "الوحدة خارج الخدمة", type: "نوع الوحدة غير نشط أو مؤرشف", note: "يتم التحقق من السعر والتوفر وشغور الوحدة بشكل منفصل للتواريخ المطلوبة." },
};

const labels = {
  fa: {
    title: "واحدهای اقامتی", intro: "پیش‌نویس‌ها و واحدهای نهایی این ملک را در یک فهرست مدیریت کنید.", search: "جست‌وجوی کد، نوع یا توضیحات",
    kind: "نوع نمایش", all: "همه", drafts: "پیش‌نویس‌ها", finalized: "واحدهای نهایی", review: "بازبینی", anyReview: "همه", reviewNeeded: "نیازمند بازبینی", reviewDone: "بازبینی‌شده یا بدون نیاز", type: "نوع واحد", anyType: "همه انواع",
    floor: "طبقه", active: "وضعیت فعالیت", anyActivity: "همه وضعیت‌ها", activeOnly: "فعال", inactiveOnly: "غیرفعال",
    service: "وضعیت سرویس", anyService: "همه وضعیت‌ها", inService: "در سرویس", outOfService: "خارج از سرویس",
    archived: "نمایش بایگانی‌شده‌ها", apply: "اعمال فیلترها", reload: "بارگذاری دوباره", next: "موارد بیشتر", newUnitNote: "واحد فیزیکی تازه خارج از سرویس ثبت می‌شود و نرخ، موجودی، رزرو یا انتشار را فعال نمی‌کند.",
    loading: "در حال بارگذاری…", unavailable: "فهرست واحدها در دسترس نیست. دوباره تلاش کنید.", scopeError: "پاسخ دریافتی با ملک انتخاب‌شده مطابقت ندارد.",
    empty: "موردی با این فیلترها پیدا نشد.", emptyMore: "در این بخش موردی نیست؛ برای ادامه موارد بیشتری بارگذاری کنید.", draft: "پیش‌نویس واحد", unit: "واحد اقامتی", source: "منبع بازبینی‌شده؛ نه تأیید عملیاتی", unknownSource: "منبع نامشخص",
    confirmed: "مقادیر تأییدشده مدیر", reviewRequired: "نیازمند بازبینی", reviewResolved: "بازبینی منبع انجام شده", reviewNotRequired: "بازبینی منبع لازم نیست", unitDescription: "توضیحات واحد", typeDescription: "توضیحات نوع", typeUnknown: "نوع نامشخص", guests: "ظرفیت مهمانان", estimates: "بازه تخمینی مهمان", createType: "ایجاد نوع واحد",
    adults: "بزرگسال", children: "کودک", total: "نفر در مجموع", beds: "تخت‌ها", amenities: "امکانات نوع واحد", size: "مساحت", unknown: "نامشخص",
    archivedBadge: "بایگانی‌شده", inactiveBadge: "غیرفعال", outBadge: "خارج از سرویس", inBadge: "در سرویس", inherited: "ارث‌رسیده از نوع", overridden: "تنظیم‌شده برای واحد", sourceUnit: "پیش‌نویس منبع",
    createDraft: "ایجاد پیش‌نویس واحد", createUnit: "ثبت واحد فیزیکی", draftCode: "کد موقت", unitCode: "کد واحد", physicalDescription: "توضیحات تکمیلی", category: "دسته‌بندی", save: "ذخیره", noTypes: "برای ثبت واحد فیزیکی ابتدا نوع واحد ایجاد کنید.", typesUnavailable: "فهرست انواع واحد در دسترس نیست. دوباره تلاش کنید.", createFailed: "ثبت انجام نشد. اطلاعات را بازبینی کنید.", typePreview: "ویژگی‌های موروثی", identifiers: "شناسه‌های منبع بررسی‌شده",
  },
  en: {
    title: "Accommodation Units", intro: "Manage this property's drafts and finalized units in one list.", search: "Search code, type, or description",
    kind: "Show", all: "All units", drafts: "Drafts", finalized: "Finalized units", review: "Review", anyReview: "All review states", reviewNeeded: "Review required", reviewDone: "Resolved or not required", type: "Unit type", anyType: "All types",
    floor: "Floor", active: "Activity", anyActivity: "All activity", activeOnly: "Active", inactiveOnly: "Inactive",
    service: "Service status", anyService: "All service states", inService: "In service", outOfService: "Out of service",
    archived: "Include archived", apply: "Apply filters", reload: "Reload", next: "Load more", newUnitNote: "New physical units start out of service. This does not activate rates, inventory, booking, or publication.",
    loading: "Loading…", unavailable: "The unit list is unavailable. Try again.", scopeError: "The response does not match the selected property.",
    empty: "No items match these filters.", emptyMore: "No items on this page. Load more to continue.", draft: "Accommodation draft", unit: "Accommodation unit", source: "Source reviewed; not operational approval", unknownSource: "Source unknown",
    confirmed: "Manager-confirmed values", reviewRequired: "Review required", reviewResolved: "Source review complete", reviewNotRequired: "No source review required", unitDescription: "Unit description", typeDescription: "Type description", typeUnknown: "Type unavailable", guests: "Guest capacity", estimates: "Estimated guest range", createType: "Create a unit type",
    adults: "Adults", children: "Children", total: "total", beds: "Beds", amenities: "Unit type amenities", size: "Area", unknown: "Unknown",
    archivedBadge: "Archived", inactiveBadge: "Inactive", outBadge: "Out of service", inBadge: "In service", inherited: "Inherited from type", overridden: "Set for this unit", sourceUnit: "Source draft",
    createDraft: "Create unit draft", createUnit: "Add physical unit", draftCode: "Temporary code", unitCode: "Unit code", physicalDescription: "Supplementary description", category: "Category", save: "Save", noTypes: "Create an accommodation unit type before adding a physical unit.", typesUnavailable: "Unit types are unavailable. Try again.", createFailed: "Could not save this item. Check the fields and try again.", typePreview: "Inherited attributes", identifiers: "Source identifiers verified",
  },
  ar: {
    title: "وحدات الإقامة", intro: "أدر المسودات والوحدات النهائية لهذا العقار من قائمة واحدة.", search: "ابحث بالرمز أو النوع أو الوصف",
    kind: "العرض", all: "كل الوحدات", drafts: "المسودات", finalized: "الوحدات النهائية", review: "المراجعة", anyReview: "كل الحالات", reviewNeeded: "تتطلب المراجعة", reviewDone: "مكتملة أو غير مطلوبة", type: "نوع الوحدة", anyType: "كل الأنواع",
    floor: "الطابق", active: "النشاط", anyActivity: "كل الحالات", activeOnly: "نشط", inactiveOnly: "غير نشط",
    service: "حالة الخدمة", anyService: "كل حالات الخدمة", inService: "في الخدمة", outOfService: "خارج الخدمة",
    archived: "تضمين المؤرشف", apply: "تطبيق عوامل التصفية", reload: "إعادة التحميل", next: "تحميل المزيد", newUnitNote: "تبدأ الوحدة الفعلية الجديدة خارج الخدمة. لا يؤدي ذلك إلى تفعيل الأسعار أو المخزون أو الحجز أو النشر.",
    loading: "جارٍ التحميل…", unavailable: "قائمة الوحدات غير متاحة. حاول مرة أخرى.", scopeError: "الاستجابة لا تطابق العقار المحدد.",
    empty: "لا توجد عناصر تطابق عوامل التصفية.", emptyMore: "لا توجد عناصر في هذه الصفحة. حمّل المزيد للمتابعة.", draft: "مسودة وحدة إقامة", unit: "وحدة إقامة", source: "تمت مراجعة المصدر؛ ليس اعتمادًا تشغيليًا", unknownSource: "المصدر غير معروف",
    confirmed: "قيم أكدها المدير", reviewRequired: "تتطلب المراجعة", reviewResolved: "اكتملت مراجعة المصدر", reviewNotRequired: "مراجعة المصدر غير مطلوبة", unitDescription: "وصف الوحدة", typeDescription: "وصف النوع", typeUnknown: "النوع غير متاح", guests: "سعة الضيوف", estimates: "نطاق الضيوف التقديري", createType: "إنشاء نوع وحدة",
    adults: "بالغون", children: "أطفال", total: "الإجمالي", beds: "الأسرّة", amenities: "مرافق نوع الوحدة", size: "المساحة", unknown: "غير معروف",
    archivedBadge: "مؤرشف", inactiveBadge: "غير نشط", outBadge: "خارج الخدمة", inBadge: "في الخدمة", inherited: "موروث من النوع", overridden: "محدد لهذه الوحدة", sourceUnit: "مسودة المصدر",
    createDraft: "إنشاء مسودة وحدة", createUnit: "إضافة وحدة فعلية", draftCode: "رمز مؤقت", unitCode: "رمز الوحدة", physicalDescription: "وصف إضافي", category: "الفئة", save: "حفظ", noTypes: "أنشئ نوع وحدة إقامة قبل إضافة وحدة فعلية.", typesUnavailable: "أنواع الوحدات غير متاحة. حاول مرة أخرى.", createFailed: "تعذر حفظ العنصر. تحقق من الحقول وحاول مرة أخرى.", typePreview: "السمات الموروثة", identifiers: "تم التحقق من معرّفات المصدر",
  },
} as const;

function isEnvelope(value: unknown, organizationId: string, propertyId: string): value is Envelope {
  if (!value || typeof value !== "object") return false;
  const body = value as Partial<Envelope>;
  const isStringArray = (entry: unknown): entry is string[] => Array.isArray(entry) && entry.every((value) => typeof value === "string");
  const isSource = (entry: unknown): boolean => entry === null || Boolean(entry && typeof entry === "object" &&
    typeof (entry as DraftItem["source"] & object).sourceCode === "string" &&
    ["REQUIRED", "RESOLVED", "NOT_APPLICABLE"].includes(String((entry as DraftItem["source"] & object).reviewState)) &&
    isStringArray((entry as DraftItem["source"] & object).requiredFields) &&
    isStringArray((entry as DraftItem["source"] & object).confirmedFields) &&
    isStringArray((entry as DraftItem["source"] & object).pendingFields));
  const isItem = (entry: unknown): boolean => {
    if (!entry || typeof entry !== "object") return false;
    const item = entry as Record<string, unknown>;
    if (typeof item.id !== "string" || typeof item.version !== "number") return false;
    if (item.kind === "DRAFT") return typeof item.temporaryCode === "string" && isSource(item.source);
    if (item.kind !== "UNIT" || typeof item.code !== "string" || !item.unitType || typeof item.unitType !== "object") return false;
    const unitType = item.unitType as Record<string, unknown>;
    return typeof unitType.id === "string" && typeof unitType.name === "string" && Array.isArray(unitType.amenities) && isSource(item.sourceDraft);
  };
  return body.contractVersion === 1 && body.scope?.organizationId === organizationId && body.scope?.propertyId === propertyId
    && Array.isArray(body.items) && (body.nextCursor === null || typeof body.nextCursor === "string")
    && body.items.every(isItem);
}

function displaySourceState(value: "SOURCE_REVIEWED" | "SOURCE_IDENTIFIERS_VERIFIED" | "UNKNOWN", text: { source: string; identifiers: string; unknownSource: string }) {
  return value === "SOURCE_REVIEWED" ? text.source : value === "SOURCE_IDENTIFIERS_VERIFIED" ? text.identifiers : text.unknownSource;
}

function displayDraftBeds(value: unknown, unknownLabel: string) {
  if (!Array.isArray(value) || value.length === 0) return unknownLabel;
  return value.map((entry) => {
    if (!entry || typeof entry !== "object") return unknownLabel;
    const bed = entry as { type?: unknown; count?: unknown };
    const count = typeof bed.count === "number" ? String(bed.count) : unknownLabel;
    const type = typeof bed.type === "string" && bed.type.trim() ? bed.type : unknownLabel;
    return `${count} × ${type}`;
  }).join(", ");
}

export function HotelAccommodationUnits({ organizationId, propertyId, locale, canManage }: { organizationId: string; propertyId: string; locale: string; canManage: boolean }) {
  const text = labels[locale === "en" || locale === "ar" ? locale : "fa"];
  const baseUrl = `/api/organizations/${encodeURIComponent(organizationId)}/hotels/${encodeURIComponent(propertyId)}`;
  const typesHref = hotelWorkspaceSectionHref(locale, organizationId, propertyId, "accommodationTypes");
  const [types, setTypes] = useState<AccommodationUnitType[]>([]);
  const [typesUnavailable, setTypesUnavailable] = useState(false);
  const [kind, setKind] = useState<"ALL" | "DRAFT" | "UNIT">("ALL");
  const [review, setReview] = useState<"ALL" | "REQUIRED" | "NOT_REQUIRED">("ALL");
  const [unitTypeId, setUnitTypeId] = useState("");
  const [floor, setFloor] = useState("");
  const [search, setSearch] = useState("");
  const [active, setActive] = useState<"ALL" | "ACTIVE" | "INACTIVE">("ALL");
  const [operationalStatus, setOperationalStatus] = useState<"ALL" | "IN_SERVICE" | "OUT_OF_SERVICE">("ALL");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [applied, setApplied] = useState({ kind, review, unitTypeId, floor, search, active, operationalStatus, includeArchived });
  const [items, setItems] = useState<Item[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [cursorToLoad, setCursorToLoad] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<"unavailable" | "scope" | null>(null);
  const [actionError, setActionError] = useState("");
  const [creating, setCreating] = useState(false);
  const [draftCode, setDraftCode] = useState("");
  const [draftTypeId, setDraftTypeId] = useState("");
  const [draftFloor, setDraftFloor] = useState("");
  const [draftDescription, setDraftDescription] = useState("");
  const [unitCode, setUnitCode] = useState("");
  const [unitTypeIdInput, setUnitTypeIdInput] = useState("");
  const [unitFloor, setUnitFloor] = useState("");
  const [unitDescription, setUnitDescription] = useState("");
  const typeNames = useMemo(() => new Map(types.map((item) => [item.id, item.name])), [types]);
  const selectedUnitType = types.find((item) => item.id === unitTypeIdInput);
  const selectedDraftType = types.find((item) => item.id === draftTypeId);
  const loadSequence = useRef(0);

  useEffect(() => {
    let controller = new AbortController();
    const refreshTypes = () => {
      controller.abort();
      controller = new AbortController();
      const { signal } = controller;
      fetch(`${baseUrl}/unit-types?active=ALL`, { cache: "no-store", credentials: "same-origin", signal })
      .then(async (response) => response.ok ? response.json() as Promise<unknown> : null)
      .then((payload) => {
        if (signal.aborted) return;
        if (!payload || typeof payload !== "object") { setTypesUnavailable(true); return; }
        const body = payload as { contractVersion?: unknown; scope?: { organizationId?: unknown; propertyId?: unknown }; items?: unknown };
        if (body.contractVersion !== 1 || body.scope?.organizationId !== organizationId || body.scope?.propertyId !== propertyId || !Array.isArray(body.items)) { setTypesUnavailable(true); return; }
        setTypes(body.items as AccommodationUnitType[]);
        setTypesUnavailable(false);
      }).catch(() => { if (!signal.aborted) setTypesUnavailable(true); });
    };
    refreshTypes();
    window.addEventListener("focus", refreshTypes);
    return () => { window.removeEventListener("focus", refreshTypes); controller.abort(); };
  }, [baseUrl, organizationId, propertyId]);

  const load = useCallback(async (cursor: string | null, replace: boolean) => {
    const sequence = ++loadSequence.current;
    setLoading(true);
    setError(null);
    const query = new URLSearchParams({ kind: applied.kind, includeArchived: String(applied.includeArchived), active: applied.active, operationalStatus: applied.operationalStatus, limit: "25" });
    if (applied.review !== "ALL") query.set("review", applied.review);
    if (applied.unitTypeId) query.set("unitTypeId", applied.unitTypeId);
    if (applied.floor.trim()) query.set("floor", applied.floor.trim());
    if (applied.search.trim()) query.set("search", applied.search.trim());
    if (cursor) query.set("cursor", cursor);
    try {
      const response = await fetch(`${baseUrl}/units?${query}`, { cache: "no-store", credentials: "same-origin" });
      if (!response.ok) throw new Error("unavailable");
      const payload: unknown = await response.json();
      if (sequence !== loadSequence.current) return;
      if (!isEnvelope(payload, organizationId, propertyId)) {
        setError("scope");
        return;
      }
      setItems((current) => replace ? payload.items : [...current, ...payload.items]);
      setNextCursor(payload.nextCursor);
    } catch {
      if (sequence === loadSequence.current) setError("unavailable");
    } finally {
      if (sequence === loadSequence.current) setLoading(false);
    }
  }, [applied, baseUrl, organizationId, propertyId]);

  // Reload the property-scoped list whenever the applied independent filters change.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(null, true); }, [load]);

  function applyFilters(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setApplied({ kind, review, unitTypeId, floor, search, active, operationalStatus, includeArchived });
  }

  async function create(payload: unknown) {
    setCreating(true);
    setActionError("");
    try {
      const response = await fetch(`${baseUrl}/units`, { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      if (!response.ok) { setActionError(text.createFailed); return; }
      await response.json();
      await load(null, true);
      setDraftCode(""); setDraftFloor(""); setDraftDescription("");
      setUnitCode(""); setUnitFloor(""); setUnitDescription("");
    } catch { setActionError(text.unavailable); }
    finally { setCreating(false); }
  }

  return <section className="space-y-4 rounded-xl border bg-card p-4" dir={locale === "fa" || locale === "ar" ? "rtl" : "ltr"}>
    <header className="space-y-1"><h2 className="text-xl font-semibold">{text.title}</h2><p className="text-sm text-muted-foreground">{text.intro}</p></header>
    {canManage ? <div className="grid gap-3 md:grid-cols-2">
      <details className="rounded-lg border p-3"><summary className="cursor-pointer font-medium">{text.createDraft}</summary><form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); void create({ kind: "DRAFT", draft: { temporaryCode: draftCode.trim(), roomTypeId: draftTypeId, floor: draftFloor.trim() || null, description: draftDescription.trim() || null } }); }}>
        <div className="space-y-1"><Label htmlFor="new-draft-code">{text.draftCode}</Label><Input id="new-draft-code" value={draftCode} onChange={(event) => setDraftCode(event.target.value)} required /></div>
        <div className="space-y-1"><Label htmlFor="new-draft-type">{text.type}</Label><select id="new-draft-type" className="h-10 w-full rounded-md border bg-background px-3" value={draftTypeId} onChange={(event) => setDraftTypeId(event.target.value)}><option value="">{text.anyType}</option>{types.filter((item) => item.isActive && !item.deletedAt).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><a className="text-xs underline underline-offset-2" href={typesHref} target="_blank" rel="noreferrer">{text.createType}</a></div>
        {typesUnavailable ? <p role="alert" className="text-xs text-destructive sm:col-span-2">{text.typesUnavailable}</p> : null}
        <div className="space-y-1"><Label htmlFor="new-draft-floor">{text.floor}</Label><Input id="new-draft-floor" value={draftFloor} onChange={(event) => setDraftFloor(event.target.value)} /></div>
        {selectedDraftType ? <div className="rounded-md bg-muted/50 p-3 text-xs sm:col-span-2"><b>{text.typePreview}:</b> {selectedDraftType.maxAdults} {text.adults} · {selectedDraftType.maxChildren} {text.children} · {selectedDraftType.maxOccupancy} {text.total}; {text.size}: {selectedDraftType.sizeSqm ?? text.unknown}; {text.beds}: {displayDraftBeds(selectedDraftType.beds, text.unknown)}; {text.amenities}: {selectedDraftType.amenities.filter((amenity) => amenity.isActive).map((amenity) => amenity.label).join(", ") || text.unknown}</div> : null}
        <div className="space-y-1 sm:col-span-2"><Label htmlFor="new-draft-description">{text.physicalDescription}</Label><Input id="new-draft-description" value={draftDescription} onChange={(event) => setDraftDescription(event.target.value)} /></div>
        <Button type="submit" disabled={creating || typesUnavailable || !draftCode.trim() || !draftTypeId}>{creating ? text.loading : text.save}</Button>
      </form></details>
      <details className="rounded-lg border p-3"><summary className="cursor-pointer font-medium">{text.createUnit}</summary><form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); void create({ kind: "UNIT", unit: { roomTypeId: unitTypeIdInput, code: unitCode.trim(), floor: unitFloor.trim() || undefined, description: unitDescription.trim() || undefined } }); }}>
        <div className="space-y-1"><Label htmlFor="new-unit-code">{text.unitCode}</Label><Input id="new-unit-code" value={unitCode} onChange={(event) => setUnitCode(event.target.value)} required /></div>
        <div className="space-y-1"><Label htmlFor="new-unit-type">{text.type}</Label><select id="new-unit-type" className="h-10 w-full rounded-md border bg-background px-3" value={unitTypeIdInput} onChange={(event) => setUnitTypeIdInput(event.target.value)} required><option value="">{text.anyType}</option>{types.filter((item) => item.isActive && !item.deletedAt).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><a className="text-xs underline underline-offset-2" href={typesHref} target="_blank" rel="noreferrer">{text.createType}</a></div>
        {typesUnavailable ? <p role="alert" className="text-xs text-destructive sm:col-span-2">{text.typesUnavailable}</p> : null}
        {selectedUnitType ? <div className="space-y-1 rounded-md bg-muted/50 p-3 text-xs sm:col-span-2"><p className="font-medium">{text.typePreview}: {selectedUnitType.name}</p><p>{text.guests}: {selectedUnitType.maxAdults} {text.adults} · {selectedUnitType.maxChildren} {text.children} · {selectedUnitType.maxOccupancy} {text.total}</p><p>{text.size}: {selectedUnitType.sizeSqm ?? text.unknown}{selectedUnitType.sizeSqm ? " m²" : ""} · {text.beds}: {Array.isArray(selectedUnitType.beds) && selectedUnitType.beds.length ? selectedUnitType.beds.map((bed) => { const entry = bed as { kind?: unknown; count?: unknown; bedTypeName?: unknown }; return `${String(entry.count ?? "?")} × ${String(entry.bedTypeName ?? entry.kind ?? "?")}`; }).join(", ") : text.unknown}</p><p>{text.amenities}: {selectedUnitType.amenities.length ? selectedUnitType.amenities.filter((amenity) => amenity.isActive).map((amenity) => amenity.label).join(", ") || text.unknown : text.unknown}</p></div> : null}
        <div className="space-y-1"><Label htmlFor="new-unit-floor">{text.floor}</Label><Input id="new-unit-floor" value={unitFloor} onChange={(event) => setUnitFloor(event.target.value)} /></div>
        <div className="space-y-1 sm:col-span-2"><Label htmlFor="new-unit-description">{text.physicalDescription}</Label><Input id="new-unit-description" value={unitDescription} onChange={(event) => setUnitDescription(event.target.value)} /></div>
        {!types.some((item) => item.isActive && !item.deletedAt) ? <p role={typesUnavailable ? "alert" : "status"} className="text-sm text-amber-800 sm:col-span-2">{typesUnavailable ? text.typesUnavailable : text.noTypes}</p> : null}
        <p className="text-xs text-muted-foreground sm:col-span-2">{text.newUnitNote}</p>
        <Button type="submit" disabled={creating || !unitCode.trim() || !unitTypeIdInput}>{creating ? text.loading : text.save}</Button>
      </form></details>
      {actionError ? <p role="alert" className="text-sm text-destructive md:col-span-2">{actionError}</p> : null}
    </div> : null}
    <form onSubmit={applyFilters} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2 lg:grid-cols-4">
      <label className="space-y-1 text-sm"><span>{text.kind}</span><select className="h-10 w-full rounded-md border bg-background px-3" value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}><option value="ALL">{text.all}</option><option value="DRAFT">{text.drafts}</option><option value="UNIT">{text.finalized}</option></select></label>
      <label className="space-y-1 text-sm"><span>{text.review}</span><select className="h-10 w-full rounded-md border bg-background px-3" value={review} onChange={(event) => setReview(event.target.value as typeof review)}><option value="ALL">{text.anyReview}</option><option value="REQUIRED">{text.reviewNeeded}</option><option value="NOT_REQUIRED">{text.reviewDone}</option></select></label>
      <label className="space-y-1 text-sm"><span>{text.type}</span><select className="h-10 w-full rounded-md border bg-background px-3" value={unitTypeId} onChange={(event) => setUnitTypeId(event.target.value)}><option value="">{text.anyType}</option>{types.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <div className="space-y-1"><Label htmlFor="accommodation-floor-filter">{text.floor}</Label><Input id="accommodation-floor-filter" value={floor} onChange={(event) => setFloor(event.target.value)} /></div>
      <div className="space-y-1"><Label htmlFor="accommodation-search-filter">{text.search}</Label><Input id="accommodation-search-filter" value={search} onChange={(event) => setSearch(event.target.value)} /></div>
      <label className="space-y-1 text-sm"><span>{text.active}</span><select className="h-10 w-full rounded-md border bg-background px-3" value={active} onChange={(event) => setActive(event.target.value as typeof active)}><option value="ALL">{text.anyActivity}</option><option value="ACTIVE">{text.activeOnly}</option><option value="INACTIVE">{text.inactiveOnly}</option></select></label>
      <label className="space-y-1 text-sm"><span>{text.service}</span><select className="h-10 w-full rounded-md border bg-background px-3" value={operationalStatus} onChange={(event) => setOperationalStatus(event.target.value as typeof operationalStatus)}><option value="ALL">{text.anyService}</option><option value="IN_SERVICE">{text.inService}</option><option value="OUT_OF_SERVICE">{text.outOfService}</option></select></label>
      <label className="flex min-h-10 items-center gap-2 self-end text-sm"><input type="checkbox" checked={includeArchived} onChange={(event) => setIncludeArchived(event.target.checked)} />{text.archived}</label>
      <div className="flex items-end gap-2"><Button type="submit" disabled={loading}>{text.apply}</Button><Button type="button" variant="outline" disabled={loading} onClick={() => void load(null, true)}>{text.reload}</Button></div>
    </form>
    {error ? <p role="alert" className="rounded-md border border-destructive/40 p-3 text-sm text-destructive">{error === "scope" ? text.scopeError : text.unavailable}</p> : null}
    {loading && items.length === 0 ? <p role="status" className="text-sm">{text.loading}</p> : null}
    {!loading && !error && items.length === 0 ? <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{nextCursor ? text.emptyMore : text.empty}</p> : null}
    <ul className="grid gap-3 xl:grid-cols-2">
      {items.map((item) => item.kind === "DRAFT" ? <li key={`draft:${item.id}`} className="space-y-3 rounded-lg border p-4">
        <p className="rounded-md border border-amber-500/40 p-2 text-sm">{readinessLabels[locale === "fa" || locale === "ar" ? locale : "en"].draft}</p>
        <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-semibold">{item.temporaryCode}</h3><p className="text-sm text-muted-foreground">{text.draft} · {item.category || text.typeUnknown}{typeNames.get(item.roomTypeId ?? "") ? ` · ${typeNames.get(item.roomTypeId ?? "")}` : ""}{item.floor ? ` · ${text.floor}: ${item.floor}` : ""}</p>{item.source ? <p className="text-xs text-muted-foreground">{item.source.sourceCode} · {displaySourceState(item.source.verificationState, text)}{item.source.confirmedFields.length ? ` · ${text.confirmed}: ${item.source.confirmedFields.join(", ")}` : ""}</p> : null}</div><div className="flex flex-wrap gap-2">{item.source?.reviewState === "REQUIRED" ? <span className="rounded-full border border-amber-500/50 px-3 py-1 text-xs">{text.reviewRequired}</span> : item.source?.reviewState === "RESOLVED" ? <span className="rounded-full border border-green-600/40 px-3 py-1 text-xs">{text.reviewResolved}</span> : <span className="rounded-full border px-3 py-1 text-xs">{text.reviewNotRequired}</span>}</div></div>
        <p className="text-sm">{text.guests}: {item.maxAdults ?? text.unknown} {text.adults} · {item.maxChildren ?? text.unknown} {text.children} · {item.maxOccupancy ?? text.unknown} {text.total}</p>
        {item.estimatedMinGuests !== null || item.estimatedMaxGuests !== null ? <p className="text-xs text-muted-foreground">{text.estimates}: {item.estimatedMinGuests ?? text.unknown}–{item.estimatedMaxGuests ?? text.unknown}</p> : null}
        <p className="text-sm text-muted-foreground">{text.beds}: {displayDraftBeds(item.beds, text.unknown)}</p>
        {item.description ? <p className="text-sm text-muted-foreground">{item.description}</p> : null}
        {item.archivedAt ? <span className="inline-flex rounded-full border px-3 py-1 text-xs">{text.archivedBadge}</span> : null}
        <HotelAccommodationUnitActions key={`${item.id}:${item.version}`} item={item} types={types} baseUrl={baseUrl} typesHref={typesHref} typesUnavailable={typesUnavailable} locale={locale} canManage={canManage} onSaved={() => void load(null, true)} />
      </li> : <li key={`unit:${item.id}`} className="space-y-3 rounded-lg border p-4">
        {(() => { const copy = readinessLabels[locale === "fa" || locale === "ar" ? locale : "en"]; const reasons = [!item.isActive && copy.inactive, item.deletedAt && copy.archived, item.isOutOfService && copy.out, (item.unitType.isActive === false || item.unitType.deletedAt) && copy.type].filter(Boolean); return <div className="rounded-md border p-2 text-sm"><p>{reasons.length ? `${copy.blocked}: ${reasons.join("؛ ")}` : copy.ok}</p><p className="text-xs text-muted-foreground">{copy.note}</p></div>; })()}
        <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-semibold">{item.code}</h3><p className="text-sm text-muted-foreground">{item.unitType.name} · {text.unit}{item.floor ? ` · ${text.floor}: ${item.floor}` : ""}</p></div><div className="flex flex-wrap gap-2">{item.isOutOfService ? <span className="rounded-full border border-amber-500/50 px-3 py-1 text-xs">{text.outBadge}</span> : <span className="rounded-full border border-green-600/40 px-3 py-1 text-xs">{text.inBadge}</span>}{!item.isActive ? <span className="rounded-full border px-3 py-1 text-xs">{text.inactiveBadge}</span> : null}{item.deletedAt ? <span className="rounded-full border px-3 py-1 text-xs">{text.archivedBadge}</span> : null}</div></div>
        <p className="text-sm">{text.guests}: {item.unitType.maxAdults} {text.adults} · {item.unitType.maxChildren} {text.children} · {item.unitType.maxOccupancy} {text.total}</p>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground"><span>{text.size}: {item.effectiveSizeSqm ?? item.unitType.sizeSqm ?? text.unknown}{(item.effectiveSizeSqm ?? item.unitType.sizeSqm) ? " m²" : ""} · {item.sizeSqmState === "OVERRIDDEN" ? text.overridden : item.sizeSqmState === "INHERITED" ? text.inherited : text.unknown}</span><span>{text.beds}: {Array.isArray(item.unitType.beds) && item.unitType.beds.length ? item.unitType.beds.map((bed) => { const entry = bed as { kind?: unknown; count?: unknown; bedTypeName?: unknown }; return `${String(entry.count ?? "?")} × ${String(entry.bedTypeName ?? entry.kind ?? "?")}`; }).join(", ") : text.unknown}</span></div>
        {item.unitType.amenities.length ? <p className="text-sm text-muted-foreground">{text.amenities}: {item.unitType.amenities.filter((amenity) => amenity.isActive).map((amenity) => amenity.label).join(", ") || text.unknown}</p> : null}
        {item.sourceDraft ? <p className="text-xs text-muted-foreground">{text.sourceUnit}: {item.sourceDraft.temporaryCode} · {item.sourceDraft.sourceCode} · {displaySourceState(item.sourceDraft.verificationState, text)} · {item.sourceDraft.reviewState === "REQUIRED" ? text.reviewRequired : item.sourceDraft.reviewState === "RESOLVED" ? text.reviewResolved : text.reviewNotRequired}{item.sourceDraft.confirmedFields.length ? ` · ${text.confirmed}: ${item.sourceDraft.confirmedFields.join(", ")}` : ""}</p> : null}
        {item.description || item.unitType.description ? <p className="text-sm text-muted-foreground">{item.description ? `${text.unitDescription}: ${item.description}` : `${text.typeDescription}: ${item.unitType.description}`}</p> : null}
        {typeNames.get(item.roomTypeId) ? null : <p className="text-xs text-amber-800">{text.typeUnknown}</p>}
        <HotelAccommodationUnitActions key={`${item.id}:${item.version}`} item={item} types={types} baseUrl={baseUrl} typesHref={typesHref} typesUnavailable={typesUnavailable} locale={locale} canManage={canManage} onSaved={() => void load(null, true)} />
      </li>)}
    </ul>
    {nextCursor ? <div className="flex justify-center"><Button type="button" variant="outline" disabled={loading} onClick={() => { setCursorToLoad(nextCursor); void load(nextCursor, false); }}>{loading && cursorToLoad ? text.loading : text.next}</Button></div> : null}
  </section>;
}
