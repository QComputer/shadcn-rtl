"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  createRoomTypeMediaApi,
  normalizeGalleryItems,
  RoomTypeMediaRequestError,
  isEligibleMediaUrl,
  type RoomTypeMediaImage,
  type RoomTypeMediaItem,
  type RoomTypeMediaSlot,
} from "./room-type-media-api";

type EditorLocale = "fa" | "en" | "ar";
type Props = {
  organizationId: string;
  propertyId: string;
  roomTypes: Array<{ id: string; slug: string; name: string }>;
  locale?: string;
  role?: string;
};

const localeNames: Record<EditorLocale, string> = { fa: "فارسی", en: "English", ar: "العربية" };
const slotLabels: Record<EditorLocale, Record<RoomTypeMediaSlot, string>> = {
  fa: { HERO_DESKTOP: "تصویر اصلی (دسکتاپ)", HERO_MOBILE: "تصویر اصلی (موبایل)", GALLERY: "گالری" },
  en: { HERO_DESKTOP: "Main image (desktop)", HERO_MOBILE: "Main image (mobile)", GALLERY: "Gallery" },
  ar: { HERO_DESKTOP: "الصورة الرئيسية (سطح المكتب)", HERO_MOBILE: "الصورة الرئيسية (الجوال)", GALLERY: "المعرض" },
};

/** Same trusted-provider rule the API enforces, so the editor rejects a bad URL before saving. */
function isTrustedTourUrl(value: string) {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.origin === "https://andarama.bazarbaaz.ir" && !url.username && !url.password;
  } catch { return false; }
}

const text = {
  fa: {
    heading: "رسانهٔ انواع اتاق",
    intro: "این گالری‌ها مستقل از وب‌سایت مدیریت می‌شوند: ذخیرهٔ گالری نیازی به تأیید تحریریه یا انتشار ندارد و بلافاصله روی صفحات عمومی اتاق‌ها اثر می‌گذارد.",
    roomType: "نوع اتاق", altLocale: "زبان متن جایگزین", addHero: "افزودن تصویر اصلی", addHeroMobile: "افزودن تصویر اصلی موبایل", addGallery: "افزودن به گالری",
    upload: "بارگذاری تصویر", chooseImage: "تصویر", remove: "حذف", up: "بالا", down: "پایین",
    altFor: (locale: string) => `متن جایگزین (${locale})`, save: "ذخیرهٔ گالری", saving: "در حال ذخیره…", clear: "پاک‌کردن کامل گالری",
    cleared: "گالری عمداً خالی شده است؛ تصویر مفهومی هم برداشته می‌شود و عکس واقعی نشان داده نمی‌شود.",
    unmigrated: "این گالری هنوز پیکربندی نشده و تصاویر ثابت فعلی سایت نمایش داده می‌شود.",
    conflict: "گالری هم‌زمان تغییر کرده بود؛ نسخهٔ تازه بارگذاری شد. تغییرات را دوباره اعمال و ذخیره کنید.",
    empty: "هیچ تصویری در این گالری نیست.", unauthorized: "برای مدیریت رسانهٔ اتاق‌ها دسترسی مدیر یا سرپرست لازم است.",
    saved: "گالری ذخیره شد.", uploaded: "تصویر بارگذاری شد؛ برای ماندگاری، گالری را ذخیره کنید.", uploadFailed: "بارگذاری تصویر انجام نشد.",
    selectRoom: "یک نوع اتاق انتخاب کنید.", noRooms: "نوع اتاقی برای این هتل ثبت نشده است.",
    imageRequired: "برای ذخیره باید تصویر اصلی یا حداقل یک تصویر گالری داشته باشید.",
    loadFailed: "خواندن گالری انجام نشد.", loading: "در حال خواندن گالری…",
    ineligible: "این تصویر برای نمایش عمومی واجد شرایط نیست.", previewAlt: "پیش‌نمایش تصویر",
    library: "تصاویر موجود", selected: "تصویر انتخاب شد؛ برای ماندگاری، گالری را ذخیره کنید.",
    tourHeading: "تور مجازی", tourLabel: "نشانی تور مجازی (Andarama)", tourPlaceholder: "https://andarama.bazarbaaz.ir/t/…",
    tourHint: "اختیاری. فقط نشانی عمومی Andarama پذیرفته می‌شود؛ قطعهٔ صحنه (#…) حفظ می‌شود.",
    tourInvalid: "نشانی تور باید از https://andarama.bazarbaaz.ir باشد.", tourPreview: "پیش‌نمایش تور",
    tourRemove: "حذف تور", tourSaved: "تور مجازی ذخیره شد.",
  },
  en: {
    heading: "Room-type media",
    intro: "These galleries are managed independently of the website: saving one needs no editorial approval and no publication step, and it takes effect on the public room pages immediately.",
    roomType: "Room type", altLocale: "Alt-text language", addHero: "Add main image", addHeroMobile: "Add mobile main image", addGallery: "Add to gallery",
    upload: "Upload image", chooseImage: "Image", remove: "Remove", up: "Move up", down: "Move down",
    altFor: (locale: string) => `Alternative text (${locale})`, save: "Save gallery", saving: "Saving…", clear: "Clear the whole gallery",
    cleared: "This gallery was intentionally cleared; the concept image is removed too, and no real photograph is shown.",
    unmigrated: "This gallery is not configured yet, so the site's current static imagery is shown.",
    conflict: "The gallery had changed elsewhere; the fresh version was loaded. Re-apply your changes and save.",
    empty: "This gallery has no images.", unauthorized: "Managing room media needs an administrator or manager role.",
    saved: "Gallery saved.", uploaded: "Image uploaded; save the gallery to keep it.", uploadFailed: "The image upload failed.",
    selectRoom: "Select a room type.", noRooms: "No room type is registered for this property.",
    imageRequired: "Save needs a main image or at least one gallery image.",
    loadFailed: "The gallery could not be loaded.", loading: "Loading the gallery…",
    ineligible: "This image is not eligible for public display.", previewAlt: "Image preview",
    library: "Existing images", selected: "Image selected; save the gallery to keep it.",
    tourHeading: "Virtual tour", tourLabel: "Virtual tour URL (Andarama)", tourPlaceholder: "https://andarama.bazarbaaz.ir/t/…",
    tourHint: "Optional. Only a public Andarama URL is accepted; scene fragments (#…) are kept.",
    tourInvalid: "The tour URL must be on https://andarama.bazarbaaz.ir.", tourPreview: "Tour preview",
    tourRemove: "Remove tour", tourSaved: "Virtual tour saved.",
  },
  ar: {
    heading: "وسائط أنواع الغرف",
    intro: "تُدار هذه المعارض بشكل مستقل عن الموقع: الحفظ لا يحتاج موافقة تحريرية ولا خطوة نشر، ويظهر فوراً في صفحات الغرف العامة.",
    roomType: "نوع الغرفة", altLocale: "لغة النص البديل", addHero: "إضافة الصورة الرئيسية", addHeroMobile: "إضافة الصورة الرئيسية للجوال", addGallery: "إضافة إلى المعرض",
    upload: "رفع صورة", chooseImage: "صورة", remove: "إزالة", up: "أعلى", down: "أسفل",
    altFor: (locale: string) => `النص البديل (${locale})`, save: "حفظ المعرض", saving: "جارٍ الحفظ…", clear: "إفراغ المعرض بالكامل",
    cleared: "تم إفراغ هذا المعرض عمداً؛ تُزال الصورة التصورية أيضاً ولا تُعرض صورة حقيقية.",
    unmigrated: "لم يُهيّأ هذا المعرض بعد، وتظهر صور الموقع الثابتة الحالية.",
    conflict: "تغيّر المعرض في مكان آخر؛ أُعيد تحميل النسخة الجديدة. أعد تطبيق تغييراتك واحفظ.",
    empty: "لا توجد صور في هذا المعرض.", unauthorized: "إدارة وسائط الغرف تتطلب صلاحية مدير أو مشرف.",
    saved: "تم حفظ المعرض.", uploaded: "تم رفع الصورة؛ احفظ المعرض لتثبيتها.", uploadFailed: "فشل رفع الصورة.",
    selectRoom: "اختر نوع غرفة.", noRooms: "لا يوجد نوع غرفة مسجل لهذه المنشأة.",
    imageRequired: "الحفظ يحتاج صورة رئيسية أو صورة واحدة على الأقل في المعرض.",
    loadFailed: "تعذر تحميل المعرض.", loading: "جارٍ تحميل المعرض…",
    ineligible: "هذه الصورة غير مؤهلة للعرض العام.", previewAlt: "معاينة الصورة",
    library: "الصور الموجودة", selected: "تم اختيار الصورة؛ احفظ المعرض لتثبيتها.",
    tourHeading: "جولة افتراضية", tourLabel: "رابط الجولة الافتراضية (Andarama)", tourPlaceholder: "https://andarama.bazarbaaz.ir/t/…",
    tourHint: "اختياري. يُقبل رابط Andarama العام فقط؛ تُحفظ مقاطع المشهد (#…).",
    tourInvalid: "يجب أن يكون رابط الجولة على https://andarama.bazarbaaz.ir.", tourPreview: "معاينة الجولة",
    tourRemove: "إزالة الجولة", tourSaved: "تم حفظ الجولة الافتراضية.",
  },
} as const;

const SINGLE_SLOTS: RoomTypeMediaSlot[] = ["HERO_DESKTOP", "HERO_MOBILE"];

export function HotelRoomTypeMedia({ organizationId, propertyId, roomTypes, locale = "fa", role }: Props) {
  const api = useMemo(() => createRoomTypeMediaApi({ organizationId, propertyId }), [organizationId, propertyId]);
  const ui = text[(locale as EditorLocale) in text ? (locale as EditorLocale) : "fa"];
  const [roomTypeId, setRoomTypeId] = useState(roomTypes[0]?.id ?? "");
  // Room types arrive with the workspace payload, so adopt the first one if the picker is empty.
  useEffect(() => {
    setRoomTypeId((current) => current || roomTypes[0]?.id || "");
  }, [roomTypes]);
  const [items, setItems] = useState<RoomTypeMediaItem[]>([]);
  const [version, setVersion] = useState<string | null>(null);
  const [migrated, setMigrated] = useState(false);
  const [images, setImages] = useState<RoomTypeMediaImage[]>([]);
  const [library, setLibrary] = useState<RoomTypeMediaImage[]>([]);
  const [altLocale, setAltLocale] = useState<EditorLocale>((locale as EditorLocale) in localeNames ? (locale as EditorLocale) : "fa");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loadedRoomTypeId, setLoadedRoomTypeId] = useState<string | null>(null);
  // The room type's public Andarama tour. Empty means none is configured.
  const [tourUrl, setTourUrl] = useState("");
  const requestRef = useRef(0);
  const canEdit = role === "ADMIN" || role === "MANAGER" || role === "SUPER_ADMIN";

  /** P08: drop every trace of the previous gallery before the next one arrives. */
  const resetGallery = useCallback(() => {
    setItems([]);
    setVersion(null);
    setMigrated(false);
    setImages([]);
    setLibrary([]);
    setError("");
    setNotice("");
  }, []);

  const load = useCallback(async (id: string, conflictMessage = false) => {
    const request = ++requestRef.current;
    if (!id) { resetGallery(); setLoadedRoomTypeId(null); return; }
    resetGallery();
    setBusy(true);
    try {
      const gallery = await api.read(id);
      // A slower response for a room type the manager already left must not overwrite state.
      if (request !== requestRef.current) return;
      setItems(gallery.items.map(({ imageId, slot, sortOrder, altText }) => ({ imageId, slot, sortOrder, altText })));
      setVersion(gallery.version);
      setTourUrl(gallery.virtualTourUrl ?? "");
      // A01/A02: real, authorised URLs for previews, plus the tenant's existing eligible images.
      setImages((current) => mergeImages(gallery.images ?? [], gallery.library ?? [], current));
      // B01: the library is its own state; without this the picker is empty after a reload.
      setLibrary((current) => mergeImages(gallery.library ?? [], gallery.images ?? [], current));
      // P03: `migrated` comes from the authenticated management read, never from the public API.
      setMigrated(gallery.migrated === true);
      setLoadedRoomTypeId(id);
      if (conflictMessage) setError(ui.conflict);
    } catch (cause) {
      if (request !== requestRef.current) return;
      setError(messageFor(cause, ui));
      setLoadedRoomTypeId(null);
    } finally {
      if (request === requestRef.current) setBusy(false);
    }
  }, [api, resetGallery, ui]);

  useEffect(() => { void load(roomTypeId); }, [load, roomTypeId]);

  function updateItem(index: number, patch: Partial<RoomTypeMediaItem>) {
    setItems((current) => current.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  function addSlot(slot: RoomTypeMediaSlot, imageId?: string) {
    setItems((current) => normalizeGalleryItems([
      ...current,
      { imageId: imageId ?? library[0]?.imageId ?? images[0]?.imageId ?? "", slot, sortOrder: slot === "GALLERY" ? current.filter((item) => item.slot === "GALLERY").length : 0, altText: {} },
    ]));
  }

  /** A02: an existing eligible image is added to the gallery without any upload. */
  function addExisting(slot: RoomTypeMediaSlot, imageId: string) {
    if (!imageId) return;
    addSlot(slot, imageId);
    setNotice(ui.selected);
  }

  function removeItem(index: number) {
    setItems((current) => normalizeGalleryItems(current.filter((_, i) => i !== index)));
  }

  /**
   * P02: reorder by rewriting `sortOrder` in the swapped positions, then normalize. Swapping the
   * array elements alone is undone by normalization, which sorts on the old `sortOrder`.
   */
  function moveGalleryItem(index: number, direction: -1 | 1) {
    setItems((current) => {
      const galleryIndexes = current.map((item, i) => (item.slot === "GALLERY" ? i : -1)).filter((i) => i >= 0);
      const position = galleryIndexes.indexOf(index);
      const targetPosition = position + direction;
      if (position < 0 || targetPosition < 0 || targetPosition >= galleryIndexes.length) return current;
      const targetIndex = galleryIndexes[targetPosition];
      const next = current.map((item) => ({ ...item }));
      const fromOrder = next[index].sortOrder;
      next[index].sortOrder = next[targetIndex].sortOrder;
      next[targetIndex].sortOrder = fromOrder;
      return normalizeGalleryItems(next);
    });
  }

  async function handleUpload(event: ChangeEvent<HTMLInputElement>, index: number | null, slot: RoomTypeMediaSlot) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const uploaded = await api.upload(file);
      const imageId = uploaded.imageId;
      setImages((current) => [{ imageId, src: uploaded.src, filename: uploaded.filename || file.name, mimeType: uploaded.mimeType || file.type || "image/*" }, ...current.filter((image) => image.imageId !== imageId)]);
      if (isEligibleMediaUrl(uploaded.src, organizationId, uploaded.mimeType || file.type)) setLibrary((current) => [uploaded, ...current.filter((image) => image.imageId !== imageId)]);
      if (index === null) addSlot(slot, imageId);
      else updateItem(index, { imageId });
      // P06: an upload is not a save. Say which one happened.
      setNotice(ui.uploaded);
    } catch (cause) {
      setError(cause instanceof RoomTypeMediaRequestError ? ui.uploadFailed : messageFor(cause, ui));
    } finally { setBusy(false); }
  }

  async function save(nextItems: RoomTypeMediaItem[]) {
    if (!roomTypeId || version === null || loadedRoomTypeId !== roomTypeId) return;
    if (nextItems.length === 0 && !migrated) {
      setError(ui.imageRequired);
      return;
    }
    setBusy(true); setError(""); setNotice("");
    try {
      const tour = tourUrl.trim();
      const gallery = await api.replace(roomTypeId, { expectedVersion: version, items: normalizeGalleryItems(nextItems), virtualTourUrl: tour || null });
      setItems(gallery.items.map(({ imageId, slot, sortOrder, altText }) => ({ imageId, slot, sortOrder, altText })));
      setVersion(gallery.version);
      setTourUrl(gallery.virtualTourUrl ?? "");
      setMigrated(true);
      setImages((current) => mergeImages(gallery.images ?? [], current, []));
      setNotice(ui.saved);
    } catch (cause) {
      if (cause instanceof RoomTypeMediaRequestError && cause.status === 409) {
        // P08: reload the fresh version but keep the conflict notice on screen.
        await load(roomTypeId, true);
      } else {
        setError(messageFor(cause, ui));
      }
    } finally { setBusy(false); }
  }

  const galleryItems = items.filter((item) => item.slot === "GALLERY");
  const ready = loadedRoomTypeId === roomTypeId && version !== null;

  return (
    <section className="min-w-0 space-y-4 rounded-xl border bg-card p-4" aria-labelledby="room-type-media-heading" data-room-type-media-editor>
      <header className="space-y-1">
        <h2 id="room-type-media-heading" className="text-lg font-semibold">{ui.heading}</h2>
        <p className="text-sm text-muted-foreground">{ui.intro}</p>
      </header>
      {!canEdit ? <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" role="status">{ui.unauthorized}</p> : null}
      {roomTypes.length === 0 ? <p className="text-sm text-muted-foreground">{ui.noRooms}</p> : null}
      <span hidden data-room-type-media-version={version ?? ""} />
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <label className="block min-w-0 space-y-1 text-sm"><span>{ui.roomType}</span>
          <select className="h-10 w-full min-w-0 rounded-md border bg-background px-3" data-room-type-media-room-type value={roomTypeId} onChange={(event) => setRoomTypeId(event.currentTarget.value)} disabled={busy}>
            {roomTypes.length === 0 ? <option value="">{ui.selectRoom}</option> : null}
            {roomTypes.map((room) => <option key={room.id} value={room.id}>{room.name} · {room.slug}</option>)}
          </select>
        </label>
        <label className="block min-w-0 space-y-1 text-sm"><span>{ui.altLocale}</span>
          <select className="h-10 w-full min-w-0 rounded-md border bg-background px-3" value={altLocale} onChange={(event) => setAltLocale(event.currentTarget.value as EditorLocale)}>
            {(Object.keys(localeNames) as EditorLocale[]).map((key) => <option key={key} value={key}>{localeNames[key]}</option>)}
          </select>
        </label>
      </div>
      {ready ? (
        <fieldset className="space-y-2 rounded-lg border p-3" data-room-type-media-tour>
          <legend className="px-1 text-sm font-medium">{ui.tourHeading}</legend>
          <label className="block space-y-1 text-sm"><span>{ui.tourLabel}</span>
            <input className="h-10 w-full min-w-0 rounded-md border bg-background px-3" dir="ltr" type="url" inputMode="url" data-room-type-media-tour-input value={tourUrl} placeholder={ui.tourPlaceholder} onChange={(event) => setTourUrl(event.currentTarget.value)} disabled={busy} />
          </label>
          <p className="text-xs text-muted-foreground">{ui.tourHint}</p>
          {tourUrl.trim() && !isTrustedTourUrl(tourUrl.trim()) ? <p className="text-sm text-red-700" role="alert">{ui.tourInvalid}</p> : null}
          {isTrustedTourUrl(tourUrl.trim()) ? (
            <div className="flex flex-wrap items-center gap-2">
              <a className="text-sm underline" href={tourUrl.trim()} target="_blank" rel="noopener noreferrer">{ui.tourPreview}</a>
              <button className="rounded-md border px-3 py-1 text-sm" type="button" onClick={() => setTourUrl("")} disabled={busy}>{ui.tourRemove}</button>
            </div>
          ) : null}
          <p className="text-xs text-muted-foreground">{ui.tourSaved}</p>
        </fieldset>
      ) : null}
      {error ? <p className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900" role="alert">{error}</p> : null}
      {notice ? <p className="rounded-md border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900" role="status">{notice}</p> : null}
      {busy && !ready ? <p className="text-sm" role="status">{ui.loading}</p> : null}
      {ready && migrated && items.length === 0 ? <p className="rounded-md bg-muted p-3 text-sm" role="status">{ui.cleared}</p> : null}
      {ready && !migrated && items.length === 0 ? <p className="rounded-md bg-muted p-3 text-sm" role="status">{ui.unmigrated}</p> : null}

      {ready && library.length ? (
        <details className="rounded-lg border p-3" data-room-type-media-library>
          <summary className="cursor-pointer text-sm font-medium">{ui.library} · {library.length}</summary>
          <div className="mt-3 flex flex-wrap gap-2">
            {library.map((image) => (
              <div key={image.imageId} className="space-y-1" data-room-type-media-library-item={image.imageId}>
                <ImagePreview image={image} alt={ui.previewAlt} organizationId={organizationId} />
                <div className="flex gap-1">
                  <Button type="button" variant="outline" size="sm" onClick={() => addExisting("HERO_DESKTOP", image.imageId)} disabled={busy || !canEdit || items.some((item) => item.slot === "HERO_DESKTOP")}>H</Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => addExisting("HERO_MOBILE", image.imageId)} disabled={busy || !canEdit || items.some((item) => item.slot === "HERO_MOBILE")}>M</Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => addExisting("GALLERY", image.imageId)} disabled={busy || !canEdit} data-room-type-media-library-add="GALLERY">G</Button>
                </div>
              </div>
            ))}
          </div>
        </details>
      ) : null}

      <ul className="min-w-0 space-y-3">
        {items.map((item, index) => (
          <li key={`${item.slot}:${index}`} className="min-w-0 space-y-2 rounded-lg border p-3" data-room-type-media-item={`${item.slot}:${item.sortOrder}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium">{slotLabels[altLocale][item.slot]}{item.slot === "GALLERY" ? ` · ${item.sortOrder + 1}` : ""}</span>
              <div className="flex flex-wrap items-center gap-2">
                {item.slot === "GALLERY" ? <>
                  <Button type="button" variant="outline" size="sm" onClick={() => moveGalleryItem(index, -1)} disabled={busy || !canEdit || galleryItems[0] === item}>{ui.up}</Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => moveGalleryItem(index, 1)} disabled={busy || !canEdit || galleryItems[galleryItems.length - 1] === item}>{ui.down}</Button>
                </> : null}
                <Button type="button" variant="ghost" size="sm" className="text-red-700" onClick={() => removeItem(index)} disabled={busy || !canEdit}>{ui.remove}</Button>
              </div>
            </div>
            <div className="flex min-w-0 flex-wrap items-end gap-3">
              <ImagePreview image={images.find((image) => image.imageId === item.imageId)} alt={ui.previewAlt} organizationId={organizationId} />
              <label className="block min-w-0 w-full space-y-1 text-sm sm:w-auto"><span>{ui.upload}</span>
                <Input className="w-full min-w-0" type="file" accept="image/*" data-room-type-media-item-upload onChange={(event) => void handleUpload(event, index, item.slot)} disabled={busy || !canEdit} />
              </label>
              {library.length ? (
                <label className="block min-w-0 w-full space-y-1 text-sm sm:w-auto"><span>{ui.chooseImage}</span>
                  <select className="h-10 w-full max-w-full min-w-0 rounded-md border bg-background px-3" value={item.imageId} data-room-type-media-select onChange={(event) => updateItem(index, { imageId: event.currentTarget.value })} disabled={busy || !canEdit}>
                    {item.imageId && !library.some((image) => image.imageId === item.imageId) ? <option value={item.imageId}>{images.find((image) => image.imageId === item.imageId)?.filename ?? ui.previewAlt}</option> : null}
                    {library.map((image) => <option key={image.imageId} value={image.imageId}>{image.filename}</option>)}
                  </select>
                </label>
              ) : null}
            </div>
            <label className="block space-y-1 text-sm"><span>{ui.altFor(localeNames[altLocale])}</span>
              <Input value={item.altText[altLocale] ?? ""} onChange={(event) => updateItem(index, { altText: { ...item.altText, [altLocale]: event.currentTarget.value } })} disabled={busy || !canEdit} maxLength={4000} />
            </label>
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap items-center gap-2">
        {SINGLE_SLOTS.map((slot) => (
          <Button key={slot} type="button" variant="outline" size="sm" data-room-type-media-add-hero={slot} onClick={() => addSlot(slot)} disabled={busy || !canEdit || items.some((item) => item.slot === slot)}>
            {slot === "HERO_DESKTOP" ? ui.addHero : ui.addHeroMobile}
          </Button>
        ))}
        <Button type="button" variant="outline" size="sm" data-room-type-media-add-gallery onClick={() => addSlot("GALLERY")} disabled={busy || !canEdit || !library.length}>{ui.addGallery}</Button>
        {/* P06: a direct upload that needs no pre-existing image list. */}
        <label className="inline-flex items-center gap-2 text-sm">
          <span>{ui.upload}</span>
          <Input type="file" accept="image/*" data-room-type-media-upload disabled={busy || !canEdit} onChange={(event) => void handleUpload(event, null, "GALLERY")} />
        </label>
        <Button type="button" onClick={() => void save(items)} disabled={busy || !canEdit || !ready}>{busy ? ui.saving : ui.save}</Button>
        <Button type="button" variant="outline" className="border-red-300 text-red-800" onClick={() => void save([])} disabled={busy || !canEdit || !ready || !migrated}>{ui.clear}</Button>
      </div>
    </section>
  );
}

function ImagePreview({ image, alt, organizationId }: { image?: RoomTypeMediaImage; alt: string; organizationId: string }) {
  const src = image?.src && isEligibleMediaUrl(image.src, organizationId, image.mimeType) ? image.src : null;
  return (
    <div className="flex h-16 w-24 items-center justify-center overflow-hidden rounded-md border bg-muted">
      {src ? <img src={src} alt={alt} className="h-full w-full object-cover" data-room-type-media-preview /> : <span className="px-2 text-center text-[10px] text-muted-foreground">{image?.filename ?? ""}</span>}
    </div>
  );
}

/** Merge freshly loaded images ahead of what the editor already knows, newest URL winning. */
function mergeImages(...sources: RoomTypeMediaImage[][]): RoomTypeMediaImage[] {
  const byId = new Map<string, RoomTypeMediaImage>();
  for (const source of sources) for (const image of source) if (image?.imageId && image.src) byId.set(image.imageId, image);
  return [...byId.values()];
}

function messageFor(cause: unknown, ui: { unauthorized: string; loadFailed: string }) {
  if (cause instanceof RoomTypeMediaRequestError) {
    if (cause.status === 401 || cause.status === 403) return ui.unauthorized;
    return cause.message || ui.loadFailed;
  }
  return cause instanceof Error ? cause.message : ui.loadFailed;
}
