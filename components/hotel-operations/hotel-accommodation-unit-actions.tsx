"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { accommodationUnitSafeError } from "./hotel-accommodation-unit-type-catalog";

type TypeOption = { id: string; name: string; version: number; maxAdults: number; maxChildren: number; maxOccupancy: number; beds: unknown; sizeSqm: number | null; amenities: Array<{ id: string; label: string; isActive: boolean }>; isActive: boolean; deletedAt: string | null };
type DraftItem = { kind: "DRAFT"; id: string; version: number; temporaryCode: string; category: string; floor: string | null; layout: string | null; description: string | null; estimatedMinGuests: number | null; estimatedMaxGuests: number | null; maxAdults: number | null; maxChildren: number | null; maxOccupancy: number | null; beds: unknown; roomTypeId: string | null; source: { reviewState: "REQUIRED" | "RESOLVED" | "NOT_APPLICABLE"; requiredFields: string[]; confirmedFields: string[]; pendingFields: string[] } | null };
type UnitItem = { kind: "UNIT"; id: string; version: number; roomTypeId: string; code: string; floor: string | null; description: string | null; isActive: boolean; isOutOfService: boolean; sizeSqmOverride?: number | null };
type DraftBedRow = { key: number; type: string; count: string };

function parseDraftBedRows(value: unknown): DraftBedRow[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry, key) => {
    const record = entry && typeof entry === "object" ? entry as Record<string, unknown> : {};
    return { key, type: typeof record.type === "string" ? record.type : "", count: typeof record.count === "number" && Number.isSafeInteger(record.count) ? String(record.count) : "" };
  });
}
function displayDraftBeds(value: unknown, unknownLabel: string) {
  if (!Array.isArray(value) || value.length === 0) return unknownLabel;
  return value.map((entry) => {
    const record = entry && typeof entry === "object" ? entry as Record<string, unknown> : {};
    const type = typeof record.type === "string" && record.type.trim() ? record.type : unknownLabel;
    const count = typeof record.count === "number" ? String(record.count) : unknownLabel;
    return `${count} × ${type}`;
  }).join(", ");
}

const copy = {
  fa: { actions: "مدیریت واحد", edit: "ویرایش", finalize: "نهایی‌سازی واحد", reviewSource: "بازبینی منبع و نوع", saveReview: "ذخیره بازبینی", save: "ذخیره تغییرات", cancel: "انصراف", archive: "بایگانی", confirmArchive: "بایگانی این مورد؟", code: "کد واحد", type: "نوع واحد", category: "دسته‌بندی", floor: "طبقه", layout: "چیدمان", estimatedMin: "حداقل مهمان تخمینی", estimatedMax: "حداکثر مهمان تخمینی", description: "توضیحات تکمیلی", sizeOverride: "مساحت اختصاصی واحد (مترمربع)", reset: "بازنشانی به مقدار نوع", typeInherited: "ظرفیت، تخت و امکانات از نوع واحد گرفته می‌شوند.", noTypes: "برای نهایی‌سازی ابتدا یک نوع فعال انتخاب کنید.", typesUnavailable: "فهرست انواع واحد در دسترس نیست؛ پیش از ذخیره دوباره تلاش کنید.", createType: "ایجاد نوع واحد", editBeds: "ویرایش ترکیب تخت‌ها", addBed: "افزودن تخت", removeBed: "حذف تخت", bedType: "نوع تخت", count: "تعداد", physicalCodeConfirm: "کد فیزیکی را تأیید می‌کنم", confirmReview: "بازبینی عملیاتی این واحد را تأیید می‌کنم", setInService: "قرار دادن در سرویس", setOutOfService: "خارج از سرویس کردن", failed: "ذخیره انجام نشد. اطلاعات را تازه کنید و دوباره تلاش کنید.", invalid: "فیلدهای الزامی و محدودیت‌های نمایش‌داده‌شده را بررسی کنید.", forbidden: "اجازهٔ تغییر این ملک را ندارید؛ دسترسی مدیر را بررسی کنید.", notFound: "این رکورد دیگر در دسترس نیست؛ فهرست را تازه کنید.", unavailable: "سرویس مدیریت واحد اکنون در دسترس نیست؛ بعداً دوباره تلاش کنید یا با مدیر تماس بگیرید.", noChanges: "تغییری برای ذخیره ثبت نشده است.", conflict: "رکورد تغییر کرده یا با دادهٔ دیگری تداخل دارد؛ فهرست را تازه کنید و دوباره تلاش کنید.", required: "تأیید صریح فیلدهای معتبر", unknownBlocks: "مقادیر نامشخص یا ناسازگار باید پیش از نهایی‌سازی از مسیر بازبینی منبع حل شوند.", sourceUnavailable: "شناسه یا نسخه منبع قابل تأیید نیست؛ این مورد را از مسیر بازبینی منبع بررسی کنید.", reviewCategory: "دسته‌بندی منبع", reviewFloor: "طبقه", reviewDescription: "توضیحات", reviewAdults: "ظرفیت بزرگسال", reviewChildren: "ظرفیت کودک", reviewOccupancy: "ظرفیت کل", reviewBeds: "ترکیب تخت‌ها", useExisting: "نوع موجود", working: "در حال ذخیره…", typePreview: "ویژگی‌های موروثی", size: "مساحت", beds: "تخت‌ها", amenities: "امکانات", unknown: "نامشخص" },
  en: { actions: "Manage unit", edit: "Edit", finalize: "Finalize unit", reviewSource: "Review source and type", saveReview: "Save review", save: "Save changes", cancel: "Cancel", archive: "Archive", confirmArchive: "Archive this item?", code: "Unit code", type: "Unit type", category: "Category", floor: "Floor", layout: "Layout", estimatedMin: "Estimated minimum guests", estimatedMax: "Estimated maximum guests", description: "Supplementary description", sizeOverride: "Unit-specific area (m²)", reset: "Reset to type value", typeInherited: "Capacity, beds, and amenities are inherited from the unit type.", noTypes: "Select an active unit type before finalizing.", typesUnavailable: "The unit type list is unavailable. Try again before saving.", createType: "Create a unit type", editBeds: "Edit bed configuration", addBed: "Add bed", removeBed: "Remove bed", bedType: "Bed type", count: "Count", physicalCodeConfirm: "I confirm this physical unit code", confirmReview: "I confirm this unit has been operationally reviewed", setInService: "Set in service", setOutOfService: "Set out of service", failed: "Could not save. Refresh the information and try again.", invalid: "Check required fields and the displayed value limits.", forbidden: "You are not allowed to change this property. Ask an authorized manager.", notFound: "This record is no longer available. Refresh the list.", unavailable: "Unit management is temporarily unavailable. Try again later or contact an administrator.", noChanges: "There are no changes to save.", conflict: "This record changed or conflicts with another record. Refresh and try again.", required: "Confirm the source facts and type match", unknownBlocks: "Unknown or conflicting values must be resolved through source review before finalization.", sourceUnavailable: "The source identifier or revision cannot be verified. Continue through source review.", reviewCategory: "Source category", reviewFloor: "Floor", reviewDescription: "Description", reviewAdults: "Adult capacity", reviewChildren: "Child capacity", reviewOccupancy: "Total capacity", reviewBeds: "Bed configuration", useExisting: "Existing type", working: "Saving…", typePreview: "Inherited attributes", size: "Area", beds: "Beds", amenities: "Amenities", unknown: "Unknown" },
  ar: { actions: "إدارة الوحدة", edit: "تعديل", finalize: "إنهاء الوحدة", reviewSource: "مراجعة المصدر والنوع", saveReview: "حفظ المراجعة", save: "حفظ التغييرات", cancel: "إلغاء", archive: "أرشفة", confirmArchive: "أرشفة هذا العنصر؟", code: "رمز الوحدة", type: "نوع الوحدة", category: "الفئة", floor: "الطابق", layout: "التصميم", estimatedMin: "الحد الأدنى التقديري للضيوف", estimatedMax: "الحد الأقصى التقديري للضيوف", description: "وصف إضافي", sizeOverride: "مساحة خاصة بالوحدة (م²)", reset: "إعادة إلى قيمة النوع", typeInherited: "السعة والأسرّة والمرافق موروثة من نوع الوحدة.", noTypes: "اختر نوع وحدة نشطًا قبل الإنهاء.", typesUnavailable: "قائمة أنواع الوحدات غير متاحة. حاول مجددًا قبل الحفظ.", createType: "إنشاء نوع وحدة", editBeds: "تعديل تكوين الأسرّة", addBed: "إضافة سرير", removeBed: "إزالة السرير", bedType: "نوع السرير", count: "العدد", physicalCodeConfirm: "أؤكد رمز الوحدة الفعلية", confirmReview: "أؤكد أن هذه الوحدة خضعت لمراجعة تشغيلية", setInService: "وضعها في الخدمة", setOutOfService: "إخراجها من الخدمة", failed: "تعذر الحفظ. حدّث المعلومات وحاول مرة أخرى.", invalid: "تحقق من الحقول المطلوبة والحدود المعروضة للقيم.", forbidden: "لا تملك صلاحية تغيير هذا العقار. تواصل مع مدير مخوّل.", notFound: "لم يعد هذا السجل متاحًا؛ حدّث القائمة.", unavailable: "إدارة الوحدات غير متاحة مؤقتًا. حاول لاحقًا أو تواصل مع المسؤول.", noChanges: "لا توجد تغييرات لحفظها.", conflict: "تغير هذا السجل أو يتعارض مع سجل آخر. حدّث القائمة وحاول مجددًا.", required: "أكد الحقول الصالحة صراحةً", unknownBlocks: "يجب حل القيم المجهولة أو المتعارضة من خلال مراجعة المصدر قبل الإنهاء.", sourceUnavailable: "تعذر التحقق من معرّف المصدر أو إصداره. تابع من خلال مراجعة المصدر.", reviewCategory: "فئة المصدر", reviewFloor: "الطابق", reviewDescription: "الوصف", reviewAdults: "سعة البالغين", reviewChildren: "سعة الأطفال", reviewOccupancy: "السعة الإجمالية", reviewBeds: "تكوين الأسرّة", useExisting: "نوع موجود", working: "جارٍ الحفظ…", typePreview: "السمات الموروثة", size: "المساحة", beds: "الأسرّة", amenities: "المرافق", unknown: "غير معروف" },
} as const;

const confirmedFields = ["floor", "description", "maxAdults", "maxChildren", "maxOccupancy", "beds"] as const;
type ConfirmedField = typeof confirmedFields[number];

export function HotelAccommodationUnitActions({ item, types, baseUrl, typesHref, typesUnavailable, locale, canManage, onSaved }: {
  item: DraftItem | UnitItem;
  types: TypeOption[];
  baseUrl: string;
  typesHref: string;
  typesUnavailable: boolean;
  locale: string;
  canManage: boolean;
  onSaved: () => void;
}) {
  const text = copy[locale === "en" || locale === "ar" ? locale : "fa"];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [code, setCode] = useState(item.kind === "DRAFT" ? item.temporaryCode : item.code);
  const [category, setCategory] = useState(item.kind === "DRAFT" ? item.category : "");
  const [floor, setFloor] = useState(item.floor ?? "");
  const [layout, setLayout] = useState(item.kind === "DRAFT" ? item.layout ?? "" : "");
  const [description, setDescription] = useState(item.description ?? "");
  const [unitTypeId, setUnitTypeId] = useState(item.roomTypeId ?? "");
  const [draftAdults, setDraftAdults] = useState(item.kind === "DRAFT" && item.maxAdults !== null ? String(item.maxAdults) : "");
  const [draftChildren, setDraftChildren] = useState(item.kind === "DRAFT" && item.maxChildren !== null ? String(item.maxChildren) : "");
  const [draftOccupancy, setDraftOccupancy] = useState(item.kind === "DRAFT" && item.maxOccupancy !== null ? String(item.maxOccupancy) : "");
  const [estimatedMin, setEstimatedMin] = useState(item.kind === "DRAFT" && item.estimatedMinGuests !== null ? String(item.estimatedMinGuests) : "");
  const [estimatedMax, setEstimatedMax] = useState(item.kind === "DRAFT" && item.estimatedMaxGuests !== null ? String(item.estimatedMaxGuests) : "");
  const [draftBeds, setDraftBeds] = useState<DraftBedRow[]>(item.kind === "DRAFT" ? parseDraftBedRows(item.beds) : []);
  const [editDraftBeds, setEditDraftBeds] = useState(false);
  const [draftBedsChanged, setDraftBedsChanged] = useState(false);
  const [sizeOverride, setSizeOverride] = useState(item.kind === "UNIT" && item.sizeSqmOverride ? String(item.sizeSqmOverride) : "");
  const [physicalCode, setPhysicalCode] = useState("");
  const [codeConfirmed, setCodeConfirmed] = useState(false);
  const [reviewConfirmed, setReviewConfirmed] = useState(false);
  const [fields, setFields] = useState<ConfirmedField[]>([]);
  const [reviewFields, setReviewFields] = useState<string[]>(item.kind === "DRAFT" ? item.source?.confirmedFields ?? [] : []);
  const activeTypes = types.filter((type) => type.isActive && !type.deletedAt);
  const selectedType = types.find((type) => type.id === unitTypeId);
  const requiredCapacityFields: ConfirmedField[] = item.kind === "DRAFT"
    ? (["maxAdults", "maxChildren", "maxOccupancy", "beds"] as const).filter((field) => {
      const value = item[field];
      return field === "beds" ? value !== null && value !== undefined : typeof value === "number";
    })
    : [];
  const missingCapacityConfirmations = requiredCapacityFields.some((field) => !fields.includes(field));

  async function request(url: string, method: "POST" | "PATCH" | "DELETE", payload?: unknown) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(url, { method, credentials: "same-origin", cache: "no-store", headers: payload === undefined ? undefined : { "Content-Type": "application/json" }, body: payload === undefined ? undefined : JSON.stringify(payload) });
      if (!response.ok) {
        const result = await response.json().catch(() => null) as { code?: unknown } | null;
        setError(text[accommodationUnitSafeError(response.status, result?.code)]);
        return false;
      }
      onSaved();
      return true;
    } catch {
      setError(text.failed);
      return false;
    } finally {
      setBusy(false);
    }
  }

  function saveEdit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (item.kind === "UNIT") {
      const numericSize = sizeOverride.trim() ? Number(sizeOverride) : null;
      if (numericSize !== null && (!Number.isInteger(numericSize) || numericSize < 1)) { setError(text.invalid); return; }
      void request(`${baseUrl}/units/${encodeURIComponent(item.id)}`, "PATCH", {
        expectedVersion: item.version, code: code.trim(), floor: floor.trim() || null, description: description.trim() || null,
        roomTypeId: unitTypeId, sizeSqmOverride: numericSize,
      });
      return;
    }
    if ((estimatedMin.trim() === "") !== (estimatedMax.trim() === "") || (estimatedMin.trim() && Number(estimatedMin) > Number(estimatedMax))) { setError(text.invalid); return; }
    const payload: Record<string, unknown> = { version: item.version };
    if (code.trim() !== item.temporaryCode) payload.temporaryCode = code.trim();
    if (category.trim() !== item.category) payload.category = category.trim();
    if ((floor.trim() || null) !== item.floor) payload.floor = floor.trim() || null;
    if ((layout.trim() || null) !== item.layout) payload.layout = layout.trim() || null;
    if ((description.trim() || null) !== item.description) payload.description = description.trim() || null;
    if ((unitTypeId || null) !== item.roomTypeId) payload.roomTypeId = unitTypeId || null;
    if (draftAdults !== (item.maxAdults === null ? "" : String(item.maxAdults))) payload.maxAdults = draftAdults.trim() ? Number(draftAdults) : null;
    if (draftChildren !== (item.maxChildren === null ? "" : String(item.maxChildren))) payload.maxChildren = draftChildren.trim() ? Number(draftChildren) : null;
    if (draftOccupancy !== (item.maxOccupancy === null ? "" : String(item.maxOccupancy))) payload.maxOccupancy = draftOccupancy.trim() ? Number(draftOccupancy) : null;
    if (estimatedMin !== (item.estimatedMinGuests === null ? "" : String(item.estimatedMinGuests))) payload.estimatedMinGuests = estimatedMin.trim() ? Number(estimatedMin) : null;
    if (estimatedMax !== (item.estimatedMaxGuests === null ? "" : String(item.estimatedMaxGuests))) payload.estimatedMaxGuests = estimatedMax.trim() ? Number(estimatedMax) : null;
    if (editDraftBeds && draftBedsChanged) {
      if (!draftBeds.length || draftBeds.some((bed) => !bed.type.trim() || !Number.isSafeInteger(Number(bed.count)) || Number(bed.count) < 1)) { setError(text.invalid); return; }
      payload.beds = draftBeds.map((bed) => ({ type: bed.type.trim(), count: Number(bed.count) }));
    }
    if (Object.keys(payload).length === 1) { setError(text.noChanges); return; }
    void request(`${baseUrl}/units/drafts/${encodeURIComponent(item.id)}`, "PATCH", payload);
  }

  function finalize(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (item.kind !== "DRAFT" || !codeConfirmed || !unitTypeId || !physicalCode.trim() || missingCapacityConfirmations) return;
    void request(`${baseUrl}/units/drafts/${encodeURIComponent(item.id)}/finalize`, "POST", {
      expectedVersion: item.version, roomTypeId: unitTypeId, physicalRoomCode: physicalCode.trim(),
      confirmPhysicalRoomCode: true, confirmFields: fields,
    });
  }

  function saveSourceReview(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (item.kind !== "DRAFT" || item.source?.reviewState !== "REQUIRED" || !unitTypeId) return;
    void request(`${baseUrl}/units/drafts/${encodeURIComponent(item.id)}/review`, "POST", {
      expectedVersion: item.version, roomTypeId: unitTypeId, confirmedFields: reviewFields.filter((field) => field !== "unitType" && field !== "source"),
    });
  }

  async function archive() {
    if (!window.confirm(text.confirmArchive)) return;
    if (item.kind === "DRAFT") await request(`${baseUrl}/units/drafts/${encodeURIComponent(item.id)}/archive`, "POST", { version: item.version });
    else await request(`${baseUrl}/units/${encodeURIComponent(item.id)}`, "DELETE", { expectedVersion: item.version });
  }

  async function deleteUnit() {
    if (item.kind !== "UNIT" || item.isActive || !item.isOutOfService) return;
    const confirmation = locale === "en" ? "Permanently delete this unit?" : locale === "ar" ? "حذف هذه الوحدة نهائياً؟" : "این واحد برای همیشه حذف شود؟";
    if (!window.confirm(confirmation)) return;
    await request(`${baseUrl}/units/${encodeURIComponent(item.id)}/permanent-delete`, "POST", { expectedVersion: item.version });
  }

  async function changeOperationalStatus() {
    if (item.kind !== "UNIT" || !reviewConfirmed) return;
    await request(`${baseUrl}/units/${encodeURIComponent(item.id)}/operational-status`, "PATCH", {
      expectedVersion: item.version, status: item.isOutOfService ? "IN_SERVICE" : "OUT_OF_SERVICE", confirmedOperationalReview: true,
    });
  }

  if (!canManage) return null;
  return <details className="rounded-md border p-3">
    <summary className="cursor-pointer text-sm font-medium">{text.actions}</summary>
    <div className="mt-3 space-y-4">
      <form onSubmit={saveEdit} className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1"><Label htmlFor={`unit-code-${item.id}`}>{text.code}</Label><Input id={`unit-code-${item.id}`} value={code} onChange={(event) => setCode(event.target.value)} required /></div>
        {item.kind === "DRAFT" ? <div className="space-y-1"><Label htmlFor={`draft-category-${item.id}`}>{text.category}</Label><Input id={`draft-category-${item.id}`} value={category} onChange={(event) => setCategory(event.target.value)} required /></div> : null}
        <div className="space-y-1"><Label htmlFor={`unit-floor-${item.id}`}>{text.floor}</Label><Input id={`unit-floor-${item.id}`} value={floor} onChange={(event) => setFloor(event.target.value)} /></div>
        {item.kind === "DRAFT" ? <div className="space-y-1"><Label htmlFor={`draft-layout-${item.id}`}>{text.layout}</Label><Input id={`draft-layout-${item.id}`} value={layout} onChange={(event) => setLayout(event.target.value)} /></div> : null}
        {item.kind === "DRAFT" ? <>
          <div className="space-y-1"><Label htmlFor={`draft-estimated-min-${item.id}`}>{text.estimatedMin}</Label><Input id={`draft-estimated-min-${item.id}`} type="number" min="1" max="100" step="1" value={estimatedMin} onChange={(event) => setEstimatedMin(event.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor={`draft-estimated-max-${item.id}`}>{text.estimatedMax}</Label><Input id={`draft-estimated-max-${item.id}`} type="number" min="1" max="100" step="1" value={estimatedMax} onChange={(event) => setEstimatedMax(event.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor={`draft-adults-${item.id}`}>{text.reviewAdults}</Label><Input id={`draft-adults-${item.id}`} type="number" min="1" max="100" step="1" value={draftAdults} onChange={(event) => setDraftAdults(event.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor={`draft-children-${item.id}`}>{text.reviewChildren}</Label><Input id={`draft-children-${item.id}`} type="number" min="0" max="100" step="1" value={draftChildren} onChange={(event) => setDraftChildren(event.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor={`draft-occupancy-${item.id}`}>{text.reviewOccupancy}</Label><Input id={`draft-occupancy-${item.id}`} type="number" min="1" max="100" step="1" value={draftOccupancy} onChange={(event) => setDraftOccupancy(event.target.value)} /></div>
          <fieldset className="space-y-2 rounded-md border p-3 sm:col-span-2"><legend className="px-1 text-sm font-medium">{text.beds}</legend>
            {!editDraftBeds ? <><p className="text-sm text-muted-foreground">{displayDraftBeds(item.beds, text.unknown)}</p><Button type="button" variant="outline" disabled={busy} onClick={() => setEditDraftBeds(true)}>{text.editBeds}</Button></> : <>
              {draftBeds.map((bed) => <div key={bed.key} className="grid grid-cols-[1fr_7rem_auto] items-end gap-2">
                <label className="space-y-1 text-sm"><span>{text.bedType}</span><Input value={bed.type} maxLength={80} onChange={(event) => { setDraftBedsChanged(true); setDraftBeds((current) => current.map((entry) => entry.key === bed.key ? { ...entry, type: event.target.value } : entry)); }} /></label>
                <label className="space-y-1 text-sm"><span>{text.count}</span><Input type="number" min="1" max="100" step="1" value={bed.count} onChange={(event) => { setDraftBedsChanged(true); setDraftBeds((current) => current.map((entry) => entry.key === bed.key ? { ...entry, count: event.target.value } : entry)); }} /></label>
                <Button type="button" variant="outline" disabled={busy || draftBeds.length <= 1} onClick={() => { setDraftBedsChanged(true); setDraftBeds((current) => current.filter((entry) => entry.key !== bed.key)); }}>{text.removeBed}</Button>
              </div>)}
              <Button type="button" variant="outline" disabled={busy || draftBeds.length >= 20} onClick={() => { setDraftBedsChanged(true); setDraftBeds((current) => [...current, { key: (current.at(-1)?.key ?? -1) + 1, type: "", count: "1" }]); }}>{text.addBed}</Button>
            </>}
          </fieldset>
        </> : null}
        <div className="space-y-1 sm:col-span-2"><Label htmlFor={`unit-description-${item.id}`}>{text.description}</Label><Input id={`unit-description-${item.id}`} value={description} onChange={(event) => setDescription(event.target.value)} /></div>
        <label className="space-y-1 text-sm"><span>{text.type}</span><select className="h-10 w-full rounded-md border bg-background px-3" value={unitTypeId} onChange={(event) => setUnitTypeId(event.target.value)}><option value="">{text.useExisting}</option>{types.map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}</select></label>
        {selectedType ? <p className="rounded-md bg-muted/50 p-3 text-xs sm:col-span-2"><b>{text.typePreview}:</b> {selectedType.maxAdults} · {selectedType.maxChildren} · {selectedType.maxOccupancy} {text.reviewOccupancy}; {text.size}: {selectedType.sizeSqm ?? text.unknown}; {text.beds}: {Array.isArray(selectedType.beds) ? selectedType.beds.map((bed) => { const entry = bed as { kind?: unknown; count?: unknown; bedTypeName?: unknown }; return `${String(entry.count ?? "?")} × ${String(entry.bedTypeName ?? entry.kind ?? "?")}`; }).join(", ") || text.unknown : text.unknown}; {text.amenities}: {selectedType.amenities.map((amenity) => amenity.label).join(", ") || text.unknown}</p> : null}
        {item.kind === "UNIT" ? <div className="space-y-1"><Label htmlFor={`unit-size-${item.id}`}>{text.sizeOverride}</Label><Input id={`unit-size-${item.id}`} type="number" min="1" step="1" value={sizeOverride} onChange={(event) => setSizeOverride(event.target.value)} /><button type="button" className="text-xs underline underline-offset-2" onClick={() => setSizeOverride("")}>{text.reset}</button></div> : null}
        {item.kind === "UNIT" ? <p className="text-xs text-muted-foreground sm:col-span-2">{text.typeInherited}</p> : null}
        {error ? <p role="alert" className="text-sm text-destructive sm:col-span-2">{error}</p> : null}
        <div className="flex gap-2 sm:col-span-2"><Button type="submit" disabled={busy || !code.trim()}>{busy ? text.working : text.save}</Button><Button type="button" variant="outline" disabled={busy} onClick={() => void archive()}>{text.archive}</Button>{item.kind === "UNIT" && !item.isActive && item.isOutOfService ? <Button type="button" variant="destructive" disabled={busy} onClick={() => void deleteUnit()}>{locale === "en" ? "Delete permanently" : locale === "ar" ? "حذف نهائي" : "حذف دائمی"}</Button> : null}</div>
      </form>
      {item.kind === "DRAFT" && item.source?.reviewState === "REQUIRED" ? <form onSubmit={saveSourceReview} className="space-y-3 rounded-md border border-amber-500/40 bg-muted/30 p-3">
        <h4 className="font-medium">{text.reviewSource}</h4>
        <label className="space-y-1 text-sm"><span>{text.type}</span><select className="h-10 w-full rounded-md border bg-background px-3" value={unitTypeId} onChange={(event) => setUnitTypeId(event.target.value)} required><option value="">{text.useExisting}</option>{activeTypes.map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}</select></label>
        {selectedType ? <p className="rounded-md bg-muted/50 p-3 text-xs"><b>{text.typePreview}:</b> {selectedType.maxAdults} · {selectedType.maxChildren} · {selectedType.maxOccupancy}; {text.size}: {selectedType.sizeSqm ?? text.unknown}</p> : null}
        {item.source.requiredFields.includes("source") ? <p role="alert" className="text-sm text-amber-800">{text.sourceUnavailable}</p> : null}
        <fieldset className="space-y-2"><legend className="text-sm font-medium">{text.required}</legend>{item.source.requiredFields.filter((field) => field !== "unitType" && field !== "source").map((field) => {
          const value = field === "category" ? item.category : field === "floor" ? item.floor : field === "description" ? item.description : field === "beds" ? item.beds : item[field as keyof DraftItem];
          const present = field === "beds" ? Array.isArray(value) && value.length > 0 : field === "maxChildren" ? typeof value === "number" : typeof value === "number" || (typeof value === "string" && Boolean(value.trim()));
          const label = field === "category" ? text.reviewCategory : field === "floor" ? text.reviewFloor : field === "description" ? text.reviewDescription : field === "maxAdults" ? text.reviewAdults : field === "maxChildren" ? text.reviewChildren : field === "maxOccupancy" ? text.reviewOccupancy : text.reviewBeds;
          return <label key={field} className={`flex items-start gap-2 text-sm ${present ? "" : "text-muted-foreground"}`}><input className="mt-1" type="checkbox" disabled={!present} checked={reviewFields.includes(field)} onChange={(event) => setReviewFields((current) => event.target.checked ? [...current, field] : current.filter((entry) => entry !== field))} />{label}</label>;
        })}</fieldset>
        {item.source.pendingFields.length ? <p className="text-xs text-muted-foreground">{text.unknownBlocks}</p> : null}
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <Button type="submit" disabled={busy || typesUnavailable || !unitTypeId || item.source.requiredFields.includes("source") || item.source.requiredFields.some((field) => field !== "unitType" && !reviewFields.includes(field))}>{busy ? text.working : text.saveReview}</Button>
      </form> : null}
      {item.kind === "DRAFT" ? <form onSubmit={finalize} className="space-y-3 rounded-md bg-muted/50 p-3">
        <h4 className="font-medium">{text.finalize}</h4>
        {typesUnavailable || !activeTypes.length ? <p role={typesUnavailable ? "alert" : "status"} className="text-sm text-amber-800">{typesUnavailable ? text.typesUnavailable : text.noTypes} <a className="underline underline-offset-2" href={typesHref} target="_blank" rel="noreferrer">{text.createType}</a></p> : null}
        <label className="space-y-1 text-sm"><span>{text.type}</span><select className="h-10 w-full rounded-md border bg-background px-3" value={unitTypeId} onChange={(event) => setUnitTypeId(event.target.value)} required><option value="">{text.useExisting}</option>{activeTypes.map((type) => <option key={type.id} value={type.id}>{type.name} · {type.maxAdults}/{type.maxChildren}/{type.maxOccupancy}</option>)}</select></label>
        {selectedType ? <p className="rounded-md bg-muted/50 p-3 text-xs"><b>{text.typePreview}:</b> {selectedType.maxAdults} · {selectedType.maxChildren} · {selectedType.maxOccupancy} {text.reviewOccupancy}; {text.size}: {selectedType.sizeSqm ?? text.unknown}; {text.beds}: {Array.isArray(selectedType.beds) ? selectedType.beds.map((bed) => { const entry = bed as { kind?: unknown; count?: unknown; bedTypeName?: unknown }; return `${String(entry.count ?? "?")} × ${String(entry.bedTypeName ?? entry.kind ?? "?")}`; }).join(", ") || text.unknown : text.unknown}; {text.amenities}: {selectedType.amenities.map((amenity) => amenity.label).join(", ") || text.unknown}</p> : null}
        <div className="space-y-1"><Label htmlFor={`physical-code-${item.id}`}>{text.code}</Label><Input id={`physical-code-${item.id}`} value={physicalCode} onChange={(event) => setPhysicalCode(event.target.value)} required /></div>
        <label className="flex items-start gap-2 text-sm"><input className="mt-1" type="checkbox" checked={codeConfirmed} onChange={(event) => setCodeConfirmed(event.target.checked)} />{text.physicalCodeConfirm}</label>
        <fieldset className="space-y-2"><legend className="text-sm font-medium">{text.required}</legend>{confirmedFields.map((field) => {
          const value = item[field as keyof DraftItem];
          const available = field === "floor" ? Boolean(item.floor?.trim()) : field === "description" ? Boolean(item.description?.trim()) : field === "beds" ? Boolean(item.beds) : typeof value === "number";
          const label = field === "floor" ? text.reviewFloor : field === "description" ? text.reviewDescription : field === "maxAdults" ? text.reviewAdults : field === "maxChildren" ? text.reviewChildren : field === "maxOccupancy" ? text.reviewOccupancy : text.reviewBeds;
          return <label key={field} className={`flex items-start gap-2 text-sm ${available ? "" : "text-muted-foreground"}`}><input className="mt-1" type="checkbox" disabled={!available} checked={fields.includes(field)} onChange={(event) => setFields((current) => event.target.checked ? [...current, field] : current.filter((entry) => entry !== field))} />{label}</label>;
        })}</fieldset>
        <p className="text-xs text-muted-foreground">{text.unknownBlocks}</p>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <Button type="submit" disabled={busy || typesUnavailable || !unitTypeId || !physicalCode.trim() || !codeConfirmed || missingCapacityConfirmations || item.source?.reviewState === "REQUIRED"}>{busy ? text.working : text.finalize}</Button>
      </form> : <div className="space-y-2">
        <label className="flex items-start gap-2 text-sm"><input className="mt-1" type="checkbox" checked={reviewConfirmed} onChange={(event) => setReviewConfirmed(event.target.checked)} />{text.confirmReview}</label>
        <Button type="button" variant="outline" disabled={busy || !reviewConfirmed} onClick={() => void changeOperationalStatus()}>{busy ? text.working : item.isOutOfService ? text.setInService : text.setOutOfService}</Button>
      </div>}
    </div>
  </details>;
}
