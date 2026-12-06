"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  HOTEL_BED_KINDS,
  type HotelBedKind,
  type HotelBedTypeItem,
} from "./hotel-bed-type-helpers";

type Locale = "fa" | "en" | "ar";
type CatalogResponse = {
  contractVersion: 1;
  scope: { organizationId: string; propertyId: string };
  items: HotelBedTypeItem[];
};

const copy = {
  en: {
    manage: "Manage bed types", add: "Add bed type", name: "Custom name", baseKind: "Standard base type",
    save: "Add", loading: "Loading bed types…", unavailable: "Custom bed types are unavailable. Standard types remain available.",
    saveError: "Could not save this bed type.", invalid: "Check the bed type name and try again.", saved: "Bed type added.",
    empty: "No custom bed types for this property yet.", kinds: { single: "Single", double: "Double", queen: "Queen", king: "King", sofa: "Sofa bed", bunk: "Bunk bed", crib: "Crib" },
    choose: "Choose bed type", bedType: "Bed type", standard: "Standard bed types", custom: "Custom bed types", legacy: "Saved label (legacy)",
  },
  fa: {
    manage: "مدیریت نوع تخت", add: "افزودن نوع تخت", name: "نام دلخواه", baseKind: "نوع پایه استاندارد",
    save: "افزودن", loading: "در حال بارگیری انواع تخت…", unavailable: "انواع تخت دلخواه در دسترس نیستند؛ انواع استاندارد همچنان قابل استفاده‌اند.",
    saveError: "ذخیره نوع تخت انجام نشد.", invalid: "نام و نوع پایه تخت را بررسی کنید.", saved: "نوع تخت افزوده شد.",
    empty: "هنوز نوع تخت دلخواهی برای این ملک ثبت نشده است.", kinds: { single: "یک‌نفره", double: "دونفره", queen: "کوئین", king: "کینگ", sofa: "کاناپه‌تخت‌خواب‌شو", bunk: "دوطبقه", crib: "تخت کودک" },
    choose: "انتخاب نوع تخت", bedType: "نوع تخت", standard: "انواع استاندارد", custom: "انواع دلخواه", legacy: "برچسب ذخیره‌شده قدیمی",
  },
  ar: {
    manage: "إدارة أنواع الأسرّة", add: "إضافة نوع سرير", name: "الاسم المخصص", baseKind: "النوع الأساسي القياسي",
    save: "إضافة", loading: "جارٍ تحميل أنواع الأسرّة…", unavailable: "أنواع الأسرّة المخصصة غير متاحة؛ تظل الأنواع القياسية متاحة.",
    saveError: "تعذرت إضافة نوع السرير.", invalid: "تحقق من الاسم والنوع الأساسي وحاول مجددًا.", saved: "تمت إضافة نوع السرير.",
    empty: "لا توجد أنواع أسرّة مخصصة لهذا العقار بعد.", kinds: { single: "مفرد", double: "مزدوج", queen: "كوين", king: "كينغ", sofa: "سرير أريكة", bunk: "سرير بطابقين", crib: "سرير طفل" },
    choose: "اختر نوع السرير", bedType: "نوع السرير", standard: "الأنواع القياسية", custom: "الأنواع المخصصة", legacy: "التسمية المحفوظة القديمة",
  },
} as const;

function localeOf(value: string): Locale {
  return value === "fa" || value === "ar" ? value : "en";
}

function isBedKind(value: unknown): value is HotelBedKind {
  return typeof value === "string" && HOTEL_BED_KINDS.includes(value as HotelBedKind);
}

function isCatalogResponse(value: unknown, organizationId: string, propertyId: string): value is CatalogResponse {
  if (!value || typeof value !== "object") return false;
  const result = value as Partial<CatalogResponse>;
  return result.contractVersion === 1
    && result.scope?.organizationId === organizationId
    && result.scope?.propertyId === propertyId
    && Array.isArray(result.items)
    && result.items.every((item) => item && typeof item.id === "string" && item.id.length > 0
      && typeof item.name === "string" && item.name.length > 0 && isBedKind(item.kind));
}

export function useHotelBedTypeCatalog(baseUrl: string, organizationId: string, propertyId: string) {
  const endpoint = `${baseUrl.replace(/\/$/, "")}/bed-types`;
  const [catalog, setCatalog] = useState<{ organizationId: string; propertyId: string; items: HotelBedTypeItem[] } | null>(null);
  const [available, setAvailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetch(endpoint, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Bed type catalog unavailable");
        const value: unknown = await response.json();
        if (!isCatalogResponse(value, organizationId, propertyId)) throw new Error("Bed type scope mismatch");
        if (!controller.signal.aborted) {
          setCatalog({ organizationId, propertyId, items: value.items });
          setAvailable(true);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setCatalog({ organizationId, propertyId, items: [] });
          setAvailable(false);
        }
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [endpoint, organizationId, propertyId, reload]);

  const refresh = useCallback(() => { setLoading(true); setAvailable(false); setReload((value) => value + 1); }, []);
  const scopeMatches = catalog?.organizationId === organizationId && catalog?.propertyId === propertyId;
  return { items: scopeMatches ? catalog.items : [], available: scopeMatches && available, loading, refresh };
}

export function HotelAccommodationUnitTypes({
  baseUrl,
  locale,
  items,
  available,
  loading,
  refresh,
}: {
  baseUrl: string;
  locale: string;
  items: readonly HotelBedTypeItem[];
  available: boolean;
  loading: boolean;
  refresh: () => void;
}) {
  const text = copy[localeOf(locale)];
  const [name, setName] = useState("");
  const [kind, setKind] = useState<HotelBedKind>("single");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const endpoint = `${baseUrl.replace(/\/$/, "")}/bed-types`;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedName = name.trim();
    if (!normalizedName || !available) return;
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: normalizedName, kind }),
      });
      if (!response.ok) throw new Error("Save failed");
      setName("");
      setNotice(text.saved);
      refresh();
    } catch {
      setNotice(text.saveError);
    } finally {
      setBusy(false);
    }
  }

  return <section className="space-y-3 rounded-lg border p-3" aria-labelledby="hotel-bed-type-management-title">
    <h3 id="hotel-bed-type-management-title" className="font-semibold">{text.manage}</h3>
    {!available && <p className="text-sm text-muted-foreground" role="status">{loading ? text.loading : text.unavailable}</p>}
    <form className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]" onSubmit={submit}>
      <label className="space-y-1 text-sm"><span>{text.name}</span>
        <Input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} required disabled={!available || busy} />
      </label>
      <label className="space-y-1 text-sm"><span>{text.baseKind}</span>
        <select className="h-9 w-full rounded-md border bg-background px-3 text-sm" value={kind} onChange={(event) => setKind(event.target.value as HotelBedKind)} disabled={!available || busy}>
          {HOTEL_BED_KINDS.map((item) => <option key={item} value={item}>{text.kinds[item]}</option>)}
        </select>
      </label>
      <div className="flex items-end"><Button type="submit" disabled={!available || busy || !name.trim()}>{text.add}</Button></div>
    </form>
    {notice && <p role="status" className="text-sm">{notice}</p>}
    <ul className="space-y-1 text-sm">
      {items.length === 0 ? <li className="text-muted-foreground">{text.empty}</li> : items.map((item) => (
        <li key={item.id}>{item.name} <span className="text-muted-foreground">({text.kinds[item.kind]})</span></li>
      ))}
    </ul>
  </section>;
}

export function HotelAccommodationUnitBedTypeSelect({
  locale,
  items,
  available,
  value,
  onChange,
  legacyType,
}: {
  locale: string;
  items: readonly HotelBedTypeItem[];
  available: boolean;
  value: string;
  onChange: (selection: { kind: HotelBedKind; bedTypeId?: string; bedTypeName?: string }) => void;
  legacyType?: string;
}) {
  const text = copy[localeOf(locale)];
  const selectedType = items.find((item) => item.id === value);
  const selectedValue = value;

  return <label className="min-w-32 flex-1 space-y-1 text-sm">
    <span>{text.bedType}</span>
    <select className="h-9 w-full rounded-md border bg-background px-3 text-sm" value={selectedValue}
      onChange={(event) => {
        const next = event.target.value;
        if (!next) return;
        if (isBedKind(next)) onChange({ kind: next });
        else {
          const item = items.find((candidate) => candidate.id === next);
          if (item && available) onChange({ kind: item.kind, bedTypeId: item.id, bedTypeName: item.name });
        }
      }}>
      <option value="">{text.choose}</option>
      {legacyType && !selectedType && <option value={value}>{text.legacy}: {legacyType}</option>}
      <optgroup label={text.standard}>{HOTEL_BED_KINDS.map((kind) => <option key={kind} value={kind}>{text.kinds[kind]}</option>)}</optgroup>
      {available && items.length > 0 && <optgroup label={text.custom}>{items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</optgroup>}
    </select>
  </label>;
}
