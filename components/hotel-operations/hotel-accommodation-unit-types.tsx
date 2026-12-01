"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BED_CAPACITY, type BedConfiguration } from "@/lib/hotel/domain/types";
import { buildUnitTypeUpdatePayload } from "./hotel-accommodation-unit-type-payload";

type Amenity = { id: string; key: string; label: string; isActive: boolean };
type UnitType = {
  id: string; version: number; category: string | null; slug: string; name: string; description: string | null;
  localizedContent: unknown; maxAdults: number; maxChildren: number; maxOccupancy: number; beds: unknown;
  sizeSqm: number | null; amenities: Amenity[]; isActive: boolean; deletedAt: string | null;
};
type BedRow = { id: number; kind: string; count: string; supported: boolean };

const bedKinds = Object.keys(BED_CAPACITY) as BedConfiguration["kind"][];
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
    return { id, kind, count, supported: bedKinds.includes(kind as BedConfiguration["kind"]) && Boolean(count) };
  });
}
function canonicalBeds(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => {
    const record = entry && typeof entry === "object" ? entry as Record<string, unknown> : {};
    return { kind: typeof record.kind === "string" ? record.kind : "", count: typeof record.count === "number" ? record.count : null };
  });
}

export function HotelAccommodationUnitTypes({ organizationId, propertyId, locale, canManage }: {
  organizationId: string; propertyId: string; locale: string; canManage: boolean;
}) {
  const text = copy[locale === "en" || locale === "ar" ? locale : "fa"];
  const baseUrl = `/api/organizations/${encodeURIComponent(organizationId)}/hotels/${encodeURIComponent(propertyId)}`;
  const [types, setTypes] = useState<UnitType[]>([]);
  const [amenities, setAmenities] = useState<Amenity[]>([]);
  const [amenityAvailable, setAmenityAvailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [scopeError, setScopeError] = useState(false);
  const [editorId, setEditorId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [slug, setSlug] = useState("");
  const [category, setCategory] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [localized, setLocalized] = useState({ fa: "", en: "", ar: "" });
  const [adults, setAdults] = useState("");
  const [children, setChildren] = useState("");
  const [total, setTotal] = useState("");
  const [size, setSize] = useState("");
  const [bedRows, setBedRows] = useState<BedRow[]>([]);
  const [originalBeds, setOriginalBeds] = useState("");
  const [selectedAmenities, setSelectedAmenities] = useState<string[]>([]);
  const [active, setActive] = useState(true);
  const [reload, setReload] = useState(0);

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

  function startCreate() {
    setEditorId(null); setEditorOpen(true); setSlug(""); setCategory(""); setName(""); setDescription(""); setLocalized({ fa: "", en: "", ar: "" });
    setAdults(""); setChildren(""); setTotal(""); setSize(""); setBedRows([]); setOriginalBeds(""); setSelectedAmenities([]); setActive(true); setError("");
  }
  function startEdit(item: UnitType) {
    setEditorId(item.id); setEditorOpen(true); setSlug(item.slug); setCategory(item.category ?? ""); setName(item.name); setDescription(item.description ?? "");
    setLocalized(parseLocalized(item.localizedContent)); setAdults(String(item.maxAdults)); setChildren(String(item.maxChildren)); setTotal(String(item.maxOccupancy));
    setSize(item.sizeSqm === null ? "" : String(item.sizeSqm)); setBedRows(parseBeds(item.beds)); setOriginalBeds(JSON.stringify(canonicalBeds(item.beds)));
    setSelectedAmenities(item.amenities.map((amenity) => amenity.id)); setActive(item.isActive); setError("");
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim() || !adults || !children || !total || (!editorId && !slug.trim())) { setError(text.failed); return; }
    const existing = editorId ? types.find((item) => item.id === editorId) : undefined;
    if (editorId && !existing) { setError(text.conflict); return; }
    const currentBeds = bedRows.map(({ kind, count }) => ({ kind, count: Number(count) }));
    const bedsChanged = !editorId || JSON.stringify(canonicalBeds(currentBeds)) !== originalBeds;
    if (bedsChanged && (!currentBeds.length || currentBeds.length > 20 || currentBeds.some((row) => !bedKinds.includes(row.kind as BedConfiguration["kind"]) || !Number.isSafeInteger(row.count) || row.count < 1))) { setError(text.failed); return; }
    const amenityIds = selectedAmenities.slice().sort();
    const amenitiesChanged = !editorId || JSON.stringify(amenityIds) !== JSON.stringify(existing!.amenities.map((amenity) => amenity.id).sort());
    const payload = editorId
      ? buildUnitTypeUpdatePayload(existing!.version, existing!, {
        category, name, description, localizedContent: localized,
        maxAdults: adults, maxChildren: children, maxOccupancy: total, sizeSqm: size,
        beds: currentBeds, isActive: active,
      })
      : {
        slug: slug.trim(), category: category.trim() || null, name: name.trim(), description: description.trim(),
        localizedContent: { fa: localized.fa, en: localized.en, ar: localized.ar },
        maxAdults: Number(adults), maxChildren: Number(children), maxOccupancy: Number(total),
        sizeSqm: size.trim() ? Number(size) : null, beds: currentBeds,
      };
    const typeFieldsChanged = !editorId || Object.keys(payload).length > 1;
    if (editorId && !typeFieldsChanged && !amenitiesChanged) { setError(text.noChanges); return; }
    setBusy(true); setError("");
    try {
      let savedId = editorId;
      if (typeFieldsChanged) {
        const response = await fetch(`${baseUrl}/unit-types${editorId ? `/${encodeURIComponent(editorId)}` : ""}`, { method: editorId ? "PATCH" : "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
        if (!response.ok) { setError(response.status === 409 ? text.conflict : text.failed); return; }
        const result = await response.json() as { item?: { id?: string } };
        savedId = editorId ?? result.item?.id ?? null;
      }
      if (savedId && amenityAvailable && amenitiesChanged) {
        const amenityResponse = await fetch(`${baseUrl}/room-types/${encodeURIComponent(savedId)}/amenities`, { method: "PUT", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ amenityIds: selectedAmenities }) });
        if (!amenityResponse.ok) { setEditorId(null); setEditorOpen(false); setReload((value) => value + 1); setError(text.amenitySaveFailed); return; }
      }
      setEditorId(null); setEditorOpen(false); setReload((value) => value + 1);
    } catch { setError(text.failed); }
    finally { setBusy(false); }
  }

  async function archive(item: UnitType) {
    if (!canManage || !window.confirm(text.confirmArchive)) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`${baseUrl}/unit-types/${encodeURIComponent(item.id)}`, { method: "DELETE", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ expectedVersion: item.version }) });
      if (!response.ok) { setError(response.status === 409 ? text.conflict : text.failed); return; }
      setReload((value) => value + 1);
    } catch { setError(text.failed); }
    finally { setBusy(false); }
  }

  return <section className="space-y-4 rounded-xl border bg-card p-4" dir={locale === "fa" || locale === "ar" ? "rtl" : "ltr"}>
    <header className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-semibold">{text.title}</h2><p className="mt-1 text-sm text-muted-foreground">{text.intro}</p><p className="mt-2 text-xs text-muted-foreground" role="status">{text.unsupported}</p></div>{canManage ? <Button type="button" onClick={startCreate}>{text.create}</Button> : null}</header>
    {error ? <p role="alert" className={`rounded-md border p-3 text-sm ${scopeError ? "border-destructive text-destructive" : "border-amber-500/40 text-amber-800"}`}>{error}</p> : null}
    {loading ? <p role="status" className="text-sm">{text.loading}</p> : null}
    {!loading && !error && !types.length ? <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{text.none}</p> : null}
    <ul className="grid gap-3 xl:grid-cols-2">{types.map((item) => <li key={item.id} className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-semibold">{item.name}</h3><p className="text-sm text-muted-foreground">{item.category ?? text.unknownCategory} · <bdi dir="ltr">{item.slug}</bdi></p></div><div className="flex gap-2">{item.deletedAt ? <span className="rounded-full border px-3 py-1 text-xs">{text.archivedBadge}</span> : <span className="rounded-full border px-3 py-1 text-xs">{item.isActive ? text.activeBadge : text.inactiveBadge}</span>}{canManage && !item.deletedAt ? <><Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => startEdit(item)}>{text.edit}</Button><Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void archive(item)}>{text.archive}</Button></> : null}</div></div>
      <p className="text-sm">{text.adults}: {item.maxAdults} · {text.children}: {item.maxChildren} · {text.total}: {item.maxOccupancy}</p>
      {item.description ? <p className="text-sm text-muted-foreground">{item.description}</p> : null}
      {parseLocalized(item.localizedContent)[locale === "en" || locale === "ar" ? locale : "fa"] ? <p className="text-sm text-muted-foreground">{parseLocalized(item.localizedContent)[locale === "en" || locale === "ar" ? locale : "fa"]}</p> : null}
      <p className="text-sm text-muted-foreground">{text.size}: {item.sizeSqm ?? text.unknown}{item.sizeSqm ? " m²" : ""}</p>
      <p className="text-sm text-muted-foreground">{text.beds}: {Array.isArray(item.beds) && item.beds.length ? item.beds.map((bed) => { const entry = bed as { kind?: unknown; count?: unknown }; return `${String(entry.count ?? "?")} × ${String(entry.kind ?? "?")}`; }).join(", ") : text.unknown}</p>
      {item.amenities.length ? <p className="text-sm text-muted-foreground">{text.amenities}: {item.amenities.map((amenity) => amenity.label).join(", ")}</p> : null}
    </li>)}</ul>
    {editorOpen ? <form onSubmit={save} className="grid gap-4 rounded-lg border bg-muted/20 p-4 sm:grid-cols-2">
      <h3 className="font-semibold sm:col-span-2">{editorId ? text.edit : text.create}</h3>
      {!editorId ? <div className="space-y-1"><Label htmlFor="unit-type-slug">{text.slug}</Label><Input id="unit-type-slug" value={slug} onChange={(event) => setSlug(event.target.value)} required /></div> : null}
      <div className="space-y-1"><Label htmlFor="unit-type-category">{text.category}</Label><Input id="unit-type-category" value={category} onChange={(event) => setCategory(event.target.value)} /></div>
      <div className="space-y-1"><Label htmlFor="unit-type-name">{text.name}</Label><Input id="unit-type-name" value={name} onChange={(event) => setName(event.target.value)} required /></div>
      <div className="space-y-1 sm:col-span-2"><Label htmlFor="unit-type-description">{text.description}</Label><Input id="unit-type-description" value={description} onChange={(event) => setDescription(event.target.value)} /></div>
      <fieldset className="grid gap-3 rounded-md border p-3 sm:col-span-2 sm:grid-cols-3"><legend className="px-1 text-sm font-medium">{text.localizedDescription}</legend>{(["fa", "en", "ar"] as const).map((lang) => <div key={lang} className="space-y-1"><Label htmlFor={`unit-type-description-${lang}`}>{lang.toUpperCase()}</Label><Input id={`unit-type-description-${lang}`} value={localized[lang]} onChange={(event) => setLocalized((current) => ({ ...current, [lang]: event.target.value }))} /></div>)}</fieldset>
      <div className="space-y-1"><Label htmlFor="unit-type-adults">{text.adults}</Label><Input id="unit-type-adults" type="number" min="1" step="1" value={adults} onChange={(event) => setAdults(event.target.value)} required /></div>
      <div className="space-y-1"><Label htmlFor="unit-type-children">{text.children}</Label><Input id="unit-type-children" type="number" min="0" step="1" value={children} onChange={(event) => setChildren(event.target.value)} required /></div>
      <div className="space-y-1"><Label htmlFor="unit-type-total">{text.total}</Label><Input id="unit-type-total" type="number" min="1" step="1" value={total} onChange={(event) => setTotal(event.target.value)} required /></div>
      <div className="space-y-1"><Label htmlFor="unit-type-size">{text.size}</Label><Input id="unit-type-size" type="number" min="1" step="1" value={size} onChange={(event) => setSize(event.target.value)} /></div>
      <fieldset className="space-y-2 rounded-md border p-3 sm:col-span-2"><legend className="px-1 text-sm font-medium">{text.beds}</legend>{bedRows.map((row) => <div key={row.id} className="grid grid-cols-[1fr_7rem_auto] items-end gap-2"><label className="space-y-1 text-sm"><span>{text.bedType}</span><select className="h-10 w-full rounded-md border bg-background px-2" value={row.kind} onChange={(event) => setBedRows((current) => current.map((entry) => entry.id === row.id ? { ...entry, kind: event.target.value, supported: true } : entry))}><option value="">{text.unknown}</option>{row.kind && !bedKinds.includes(row.kind as BedConfiguration["kind"]) ? <option value={row.kind}>{row.kind} · {text.unknown}</option> : null}{bedKinds.map((kind) => <option key={kind} value={kind}>{kind}</option>)}</select></label><div className="space-y-1"><Label htmlFor={`bed-count-${row.id}`}>{text.count}</Label><Input id={`bed-count-${row.id}`} type="number" min="1" step="1" value={row.count} onChange={(event) => setBedRows((current) => current.map((entry) => entry.id === row.id ? { ...entry, count: event.target.value } : entry))} /></div><Button type="button" variant="outline" onClick={() => setBedRows((current) => current.filter((entry) => entry.id !== row.id))}>×</Button></div>)}{bedRows.some((row) => !row.supported) ? <p role="status" className="text-xs text-amber-800">{text.unsupportedBed}</p> : null}<Button type="button" variant="outline" onClick={() => setBedRows((rows) => [...rows, { id: (rows.at(-1)?.id ?? -1) + 1, kind: "", count: "1", supported: true }])}>{text.addBed}</Button></fieldset>
      <fieldset className="space-y-2 rounded-md border p-3 sm:col-span-2"><legend className="px-1 text-sm font-medium">{text.amenities}</legend>{amenityAvailable ? <div className="grid gap-2 sm:grid-cols-2">{amenities.map((amenity) => <label key={amenity.id} className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={selectedAmenities.includes(amenity.id)} onChange={(event) => setSelectedAmenities((ids) => event.target.checked ? [...ids, amenity.id] : ids.filter((id) => id !== amenity.id))} />{amenity.label}{amenity.isActive ? "" : ` · ${text.inactiveBadge}`}</label>)}</div> : <p className="text-xs text-muted-foreground">{text.amenityUnavailable}</p>}</fieldset>
      {editorId ? <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} />{text.active}</label> : null}
      <p className="text-xs text-muted-foreground sm:col-span-2">{text.inherit}</p>
      {error ? <p role="alert" className="text-sm text-destructive sm:col-span-2">{error}</p> : null}
      <div className="flex gap-2 sm:col-span-2"><Button type="submit" disabled={busy || !name.trim() || !adults || !children || !total || !bedRows.length}>{busy ? text.loading : text.save}</Button><Button type="button" variant="outline" disabled={busy} onClick={() => { setEditorId(null); setEditorOpen(false); }}>{text.cancel}</Button></div>
    </form> : null}
    {!amenityAvailable && editorId !== null ? <p className="text-xs text-muted-foreground">{text.amenityUnavailable}</p> : null}
  </section>;
}
