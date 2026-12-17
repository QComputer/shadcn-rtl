"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createHotelGalleryApi, GALLERY_ITEM_LIMIT, GALLERY_LANDING_PAGE_LIMIT, HotelGalleryRequestError, isEligibleMediaUrl, type GalleryImage, type GalleryItem } from "./hotel-gallery-api";

type EditorLocale = "fa" | "en" | "ar";
type Props = { organizationId: string; propertyId: string; locale?: string; role?: string };

const localeNames: Record<EditorLocale, string> = { fa: "فارسی", en: "English", ar: "العربية" };

const text = {
  fa: {
    heading: "مدیریت گالری هتل",
    intro: "گالری هتل منبع واحد تصاویر است. چهار تصویر اول به‌ترتیب در بخش میانی صفحه اصلی و تمامی تصاویر در صفحه اختصاصی گالری نمایش داده می‌شوند. تغییرات بلافاصله اعمال می‌شوند و نیازی به پیش‌نویس، تأیید یا انتشار در مدیریت وب‌سایت ندارند.",
    galleryHeading: "گالری هتل",
    addImage: "افزودن تصویر به گالری",
    upload: "بارگذاری تصویر", chooseImage: "تصویر", remove: "حذف", up: "بالا", down: "پایین",
    save: "ذخیرهٔ تنظیمات گالری", saving: "در حال ذخیره…", clear: "پاک‌کردن کامل گالری",
    saved: "تنظیمات گالری ذخیره شد.", uploaded: "تصویر بارگذاری شد؛ برای ماندگاری، تنظیمات را ذخیره کنید.",
    selected: "تصویر انتخاب شد؛ برای ماندگاری، تنظیمات را ذخیره کنید.",
    uploadFailed: "بارگذاری تصویر انجام نشد.", loadFailed: "خواندن تنظیمات گالری انجام نشد.", saveFailed: "ذخیرهٔ تنظیمات گالری انجام نشد. دوباره تلاش کنید.", retry: "دوباره تلاش کنید",
    loading: "در حال خواندن تنظیمات گالری…",
    conflict: "تنظیمات هم‌زمان تغییر کرده بود؛ نسخهٔ تازه بارگذاری شد. تغییرات را دوباره اعمال و ذخیره کنید.",
    unauthorized: "برای مدیریت گالری هتل دسترسی مدیر یا سرپرست لازم است.",
    cleared: "گالری هتل عمداً خالی شده است؛ هیچ تصویر نمایش داده نمی‌شود.",
    unconfigured: "این هتل هنوز گالری را پیکربندی نکرده است.",
    empty: "هیچ تصویری در گالری نیست.", library: "تصاویر موجود", previewAlt: "پیش‌نمایش تصویر",
    landingPageNote: "چهار تصویر اولی خودکار در بخش میانی و گالری صفحه اصلی نمایش داده می‌شود.",
    metadata: "متادیتا آیتم", title: "عنوان", description: "توضیحات", linkUrl: "پیوند مرتبط", linkLabel: "متن پیوند", altText: "متن جایگزین",
    metadataLocale: (name: string) => `(${name})`,
    noImage: "برای ذخیره باید حداقل یک تصویر داشته باشید.",
  },
  en: {
    heading: "Hotel gallery",
    intro: "The hotel gallery is a single source of truth: the same images and ordering appear in the landing-page middle carousel, the landing-page four gallery items and the dedicated gallery page. Changes take effect immediately — no draft, no editorial approval and no publication step in website management.",
    galleryHeading: "Hotel gallery",
    addImage: "Add image to gallery",
    upload: "Upload image", chooseImage: "Image", remove: "Remove", up: "Move up", down: "Move down",
    save: "Save gallery settings", saving: "Saving…", clear: "Clear all gallery",
    saved: "Gallery settings saved.", uploaded: "Image uploaded; save the settings to keep it.",
    selected: "Image selected; save the settings to keep it.",
    uploadFailed: "The image upload failed.", loadFailed: "The gallery settings could not be loaded.", saveFailed: "Could not save gallery settings. Try again.", retry: "Try again",
    loading: "Loading gallery settings…",
    conflict: "The gallery had changed elsewhere; the fresh version was loaded. Re-apply your changes and save.",
    unauthorized: "Managing the hotel gallery needs an administrator or manager role.",
    cleared: "The hotel gallery was intentionally cleared; no imagery is shown.",
    unconfigured: "This hotel has not configured a gallery yet.",
    empty: "There is no image in the gallery.", library: "Existing images", previewAlt: "Image preview",
    landingPageNote: "The first four items automatically appear in the landing-page middle carousel and gallery.",
    metadata: "Item metadata", title: "Title", description: "Description", linkUrl: "Related link URL", linkLabel: "Link label", altText: "Alternative text",
    metadataLocale: (name: string) => `(${name})`,
    noImage: "Save needs at least one image.",
  },
  ar: {
    heading: "معرض الفندق",
    intro: "معرض الفندق هو المصدر الوحيد للحقيقة: نفس الصور والترتيب تظهر في القسم الأوسط من الصفحة الرئيسية، وأربع صور المعرض في الصفحة الرئيسية، وصفحة المعرض المخصصة. التغييرات تسري فوراً - بدون مسودة ولا موافقة تحريرية ولا خطوة نشر في إدارة الموقع.",
    galleryHeading: "معرض الفندق",
    addImage: "إضافة صورة إلى المعرض",
    upload: "رفع صورة", chooseImage: "صورة", remove: "إزالة", up: "أعلى", down: "أسفل",
    save: "حفظ إعدادات المعرض", saving: "جارٍ الحفظ…", clear: "إفراغ المعرض بالكامل",
    saved: "تم حفظ إعدادات المعرض.", uploaded: "تم رفع الصورة؛ احفظ الإعدادات لتثبيتها.",
    selected: "تم اختيار الصورة؛ احفظ الإعدادات لتثبيتها.",
    uploadFailed: "فشل رفع الصورة.", loadFailed: "تعذر تحميل إعدادات المعرض.", saveFailed: "تعذر حفظ إعدادات المعرض. حاول مرة أخرى.", retry: "أعد المحاولة",
    loading: "جارٍ تحميل إعدادات المعرض…",
    conflict: "تغيّر المعرض في مكان آخر؛ أُعيد تحميل النسخة الجديدة. أعد تطبيق تغييراتك واحفظ.",
    unauthorized: "إدارة معرض الفندق تتطلب صلاحية مدير أو مشرف.",
    cleared: "تم إفراغ معرض الفندق عمداً؛ لا تُعرض أي صورة.",
    unconfigured: "هذا الفندق لم يهيّأ معرضه بعد.",
    empty: "لا توجد صورة في المعرض.", library: "الصور الموجودة", previewAlt: "معاينة الصورة",
    landingPageNote: "أربع صور أولى تظهر تلقائياً في القسم الأوسط ومعرض الصفحة الرئيسية.",
    metadata: "بيانات عنصر المعرض", title: "العنوان", description: "الوصف", linkUrl: "رابط مرتبط", linkLabel: "نص الرابط", altText: "النص البديل",
    metadataLocale: (name: string) => `((${name}))`,
    noImage: "الحفظ يحتاج صورة واحدة على الأقل.",
  },
} as const;

export function HotelPropertyGallery({ organizationId, propertyId, locale = "fa", role }: Props) {
  const api = useMemo(() => createHotelGalleryApi({ organizationId, propertyId }), [organizationId, propertyId]);
  const ui = text[(locale as EditorLocale) in text ? (locale as EditorLocale) : "fa"];
  const [items, setItems] = useState<GalleryItem[]>([]);
  const [version, setVersion] = useState<string | null>(null);
  const [configured, setConfigured] = useState(false);
  const [images, setImages] = useState<GalleryImage[]>([]);
  const [library, setLibrary] = useState<GalleryImage[]>([]);
  const [altLocale, setAltLocale] = useState<EditorLocale>((locale as EditorLocale) in localeNames ? (locale as EditorLocale) : "fa");
  const [busy, setBusy] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const requestRef = useRef(0);
  const canEdit = role === "ADMIN" || role === "MANAGER" || role === "SUPER_ADMIN";

  const load = useCallback(async (conflictMessage = false) => {
    const request = ++requestRef.current;
    setBusy(true);
    try {
      const state = await api.read();
      if (request !== requestRef.current) return;
      setItems(state.items.map(({ imageId, sortOrder, metadata }) => ({ imageId, sortOrder, metadata })));
      setVersion(state.version);
      setConfigured(state.configured === true);
      setImages(mergeImages(state.images ?? [], state.library ?? []));
      setLibrary(mergeImages(state.library ?? [], state.images ?? []));
      setHasLoaded(true);
      setLoadFailed(false);
      if (conflictMessage) setError(ui.conflict);
    } catch (cause) {
      if (request !== requestRef.current) return;
      setLoadFailed(true);
      setError(cause instanceof HotelGalleryRequestError && (cause.status === 401 || cause.status === 403) ? ui.unauthorized : ui.loadFailed);
    } finally {
      if (request === requestRef.current) setBusy(false);
    }
  }, [api, ui]);

  useEffect(() => { void load(); }, [load]);

  function updateItem(index: number, patch: Partial<GalleryItem>) {
    setItems((current) => current.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  function addSlot(imageId?: string) {
    setItems((current) => [
      ...current,
      { imageId: imageId ?? library[0]?.imageId ?? "", sortOrder: current.length, metadata: {} },
    ]);
  }

  function addExisting(imageId: string) {
    if (!imageId) return;
    addSlot(imageId);
    setNotice(ui.selected);
  }

  function removeItem(index: number) {
    setItems((current) => current.filter((_, i) => i !== index));
    // Renumber after removal
    setItems((current) => current.map((item, i) => ({ ...item, sortOrder: i })));
  }

  function moveItem(index: number, direction: -1 | 1) {
    setItems((current) => {
      const target = index + direction;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next.map((item, i) => ({ ...item, sortOrder: i }));
    });
  }

  async function handleUpload(event: ChangeEvent<HTMLInputElement>, index: number | null) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const uploaded = await api.upload(file);
      const imageId = uploaded.imageId;
      setImages((current) => [{ imageId, src: uploaded.src, filename: uploaded.filename || file.name, mimeType: uploaded.mimeType || file.type || "image/*" }, ...current.filter((image) => image.imageId !== imageId)]);
      if (isEligibleMediaUrl(uploaded.src, organizationId, uploaded.mimeType || file.type)) setLibrary((current) => [uploaded, ...current.filter((image) => image.imageId !== imageId)]);
      if (index === null) addSlot(imageId);
      else updateItem(index, { imageId });
      setNotice(ui.uploaded);
    } catch (cause) {
      setError(cause instanceof HotelGalleryRequestError && (cause.status === 401 || cause.status === 403) ? ui.unauthorized : ui.uploadFailed);
    } finally { setBusy(false); }
  }

  async function save(nextItems: GalleryItem[]) {
    if (version === null || !hasLoaded || loadFailed) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const state = await api.replace({
        expectedVersion: version,
        items: nextItems.map((item, i) => ({ ...item, sortOrder: i })),
      });
      setItems(state.items.map(({ imageId, sortOrder, metadata }) => ({ imageId, sortOrder, metadata })));
      setVersion(state.version);
      setConfigured(state.configured === true);
      setImages((current) => mergeImages(state.images ?? [], current));
      setNotice(ui.saved);
    } catch (cause) {
      if (cause instanceof HotelGalleryRequestError && cause.status === 409) {
        await load(true);
      } else {
        setError(ui.saveFailed);
      }
    } finally { setBusy(false); }
  }

  async function clearAll() {
    await save([]);
  }

  const ready = hasLoaded && version !== null;
  const canSave = ready && !loadFailed;
  const landingPageItems = items.slice(0, GALLERY_LANDING_PAGE_LIMIT);

  return (
    <section className="min-w-0 space-y-4 rounded-xl border bg-card p-4" aria-labelledby="hotel-gallery-heading" data-hotel-gallery-editor>
      <header className="space-y-1">
        <h2 id="hotel-gallery-heading" className="text-lg font-semibold">{ui.heading}</h2>
        <p className="text-sm text-muted-foreground">{ui.intro}</p>
      </header>
      {!canEdit ? <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" role="status">{ui.unauthorized}</p> : null}
      <span hidden data-hotel-gallery-version={version ?? ""} data-hotel-gallery-configured={configured ? "true" : "false"} />
      {error ? (
        <div className="space-y-2">
          <p className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900" role="alert">{error}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void load()}>{ui.retry}</Button>
        </div>
      ) : null}
      {notice ? <p className="rounded-md border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900" role="status">{notice}</p> : null}
      {!hasLoaded && !loadFailed ? <p className="text-sm" role="status">{ui.loading}</p> : null}
      {ready && configured && items.length === 0 ? <p className="rounded-md bg-muted p-3 text-sm" role="status">{ui.cleared}</p> : null}
      {ready && !configured ? <p className="rounded-md bg-muted p-3 text-sm" role="status">{ui.unconfigured}</p> : null}

      {ready ? (
        <>
          <p className="text-sm text-muted-foreground" data-hotel-gallery-landing-note>{ui.landingPageNote}</p>

          {library.length ? (
            <details className="rounded-lg border p-3" data-hotel-gallery-library>
              <summary className="cursor-pointer text-sm font-medium">{ui.library} · {library.length}</summary>
              <div className="mt-3 flex flex-wrap gap-2">
                {library.map((image) => (
                  <div key={image.imageId} className="space-y-1" data-hotel-gallery-library-item={image.imageId}>
                    <ImagePreview image={image} alt={ui.previewAlt} organizationId={organizationId} />
                    <Button type="button" variant="outline" size="sm" onClick={() => addExisting(image.imageId)} disabled={busy || !canEdit}>{ui.chooseImage}</Button>
                  </div>
                ))}
              </div>
            </details>
          ) : null}

          <ul className="min-w-0 space-y-3">
            {items.map((item, index) => (
              <li key={item.imageId} className="min-w-0 space-y-2 rounded-lg border p-3" data-hotel-gallery-item={item.imageId}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-medium">{index + 1}. {item.metadata?.title?.[altLocale] || item.metadata?.altText?.[altLocale] || ""}</span>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => moveItem(index, -1)} disabled={busy || !canEdit || index === 0}>{ui.up}</Button>
                    <Button type="button" variant="outline" size="sm" onClick={() => moveItem(index, 1)} disabled={busy || !canEdit || index === items.length - 1}>{ui.down}</Button>
                    <Button type="button" variant="ghost" size="sm" className="text-red-700" onClick={() => removeItem(index)} disabled={busy || !canEdit}>{ui.remove}</Button>
                    {index < GALLERY_LANDING_PAGE_LIMIT ? <span className="text-xs text-muted-foreground" title={ui.landingPageNote}>Landing</span> : null}
                  </div>
                </div>
                <div className="flex min-w-0 flex-wrap items-end gap-3">
                  <ImagePreview image={images.find((image) => image.imageId === item.imageId)} alt={ui.previewAlt} organizationId={organizationId} />
                  <label className="block min-w-0 w-full space-y-1 text-sm sm:w-auto"><span>{ui.upload}</span>
                    <Input className="w-full min-w-0" type="file" accept="image/*" data-hotel-gallery-item-upload onChange={(event) => void handleUpload(event, index)} disabled={busy || !canEdit} />
                  </label>
                  {library.length ? (
                    <label className="block min-w-0 w-full space-y-1 text-sm sm:w-auto"><span>{ui.chooseImage}</span>
                      <select className="h-10 w-full max-w-full min-w-0 rounded-md border bg-background px-3" value={item.imageId} data-hotel-gallery-select onChange={(event) => updateItem(index, { imageId: event.currentTarget.value })} disabled={busy || !canEdit}>
                        {item.imageId && !library.some((image) => image.imageId === item.imageId) ? <option value={item.imageId}>{images.find((image) => image.imageId === item.imageId)?.filename ?? ui.previewAlt}</option> : null}
                        {library.map((image) => <option key={image.imageId} value={image.imageId}>{image.filename}</option>)}
                      </select>
                    </label>
                  ) : null}
                  <details className="space-y-1 text-sm" data-hotel-gallery-item-metadata>
                    <summary className="cursor-pointer font-medium">{ui.metadata}</summary>
                    <div className="space-y-2">
                      <label className="block space-y-1"><span>{ui.title} {ui.metadataLocale(altLocale)}</span>
                        <Input value={item.metadata?.title?.[altLocale] ?? ""} onChange={(event) => updateItem(index, { metadata: { ...item.metadata, title: { ...item.metadata?.title, [altLocale]: event.currentTarget.value } } })} disabled={busy || !canEdit} maxLength={200} />
                      </label>
                      <label className="block space-y-1"><span>{ui.description} {ui.metadataLocale(altLocale)}</span>
                        <Input value={item.metadata?.description?.[altLocale] ?? ""} onChange={(event) => updateItem(index, { metadata: { ...item.metadata, description: { ...item.metadata?.description, [altLocale]: event.currentTarget.value } } })} disabled={busy || !canEdit} maxLength={1000} />
                      </label>
                      <label className="block space-y-1"><span>{ui.linkUrl}</span>
                        <Input dir="ltr" type="url" inputMode="url" value={item.metadata?.linkUrl ?? ""} onChange={(event) => updateItem(index, { metadata: { ...item.metadata, linkUrl: event.currentTarget.value || undefined } })} disabled={busy || !canEdit} placeholder="https://example.com/page" />
                      </label>
                      <label className="block space-y-1"><span>{ui.linkLabel} {ui.metadataLocale(altLocale)}</span>
                        <Input value={item.metadata?.linkLabel?.[altLocale] ?? ""} onChange={(event) => updateItem(index, { metadata: { ...item.metadata, linkLabel: { ...item.metadata?.linkLabel, [altLocale]: event.currentTarget.value } } })} disabled={busy || !canEdit} maxLength={100} />
                      </label>
                      <label className="block space-y-1"><span>{ui.altText} {ui.metadataLocale(altLocale)}</span>
                        <Input value={item.metadata?.altText?.[altLocale] ?? ""} onChange={(event) => updateItem(index, { metadata: { ...item.metadata, altText: { ...item.metadata?.altText, [altLocale]: event.currentTarget.value } } })} disabled={busy || !canEdit} maxLength={400} />
                      </label>
                    </div>
                  </details>
                </div>
              </li>
            ))}
          </ul>
          {items.length === 0 ? <p className="text-sm text-muted-foreground">{ui.empty}</p> : null}

          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="sm" data-hotel-gallery-add-image onClick={() => addSlot()} disabled={busy || !canEdit || items.length >= GALLERY_ITEM_LIMIT}>{ui.addImage}</Button>
            <label className="inline-flex items-center gap-2 text-sm">
              <span>{ui.upload}</span>
              <Input type="file" accept="image/*" data-hotel-gallery-upload disabled={busy || !canEdit} onChange={(event) => void handleUpload(event, null)} />
            </label>
            <Button type="button" data-hotel-gallery-save onClick={() => void save(items)} disabled={busy || !canEdit || !canSave}>{busy ? ui.saving : ui.save}</Button>
            <Button type="button" variant="outline" className="border-red-300 text-red-800" data-hotel-gallery-clear onClick={() => void clearAll()} disabled={busy || !canEdit || !canSave || !configured}>{ui.clear}</Button>
          </div>
        </>
      ) : null}
    </section>
  );
}

function ImagePreview({ image, alt, organizationId }: { image?: GalleryImage; alt: string; organizationId: string }) {
  const src = image?.src && isEligibleMediaUrl(image.src, organizationId, image.mimeType) ? image.src : null;
  return (
    <div className="flex h-16 w-24 items-center justify-center overflow-hidden rounded-md border bg-muted">
      {src ? <img src={src} alt={alt} className="h-full w-full object-cover" data-hotel-gallery-preview /> : <span className="px-2 text-center text-[10px] text-muted-foreground">{image?.filename ?? ""}</span>}
    </div>
  );
}

function mergeImages(...sources: GalleryImage[][]): GalleryImage[] {
  const byId = new Map<string, GalleryImage>();
  for (const source of sources) for (const image of source) if (image?.imageId && image.src) byId.set(image.imageId, image);
  return [...byId.values()];
}
