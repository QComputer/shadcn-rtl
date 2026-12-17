"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  createVirtualTourHeroMediaApi,
  VIRTUAL_TOUR_HERO_TOUR_LIMIT,
  VIRTUAL_TOUR_INTERVAL_MAX,
  VIRTUAL_TOUR_INTERVAL_MIN,
  VirtualTourHeroMediaRequestError,
  isEligibleMediaUrl,
  isTrustedTourUrl,
  type VirtualTourHeroMediaImage,
  type VirtualTourHeroMediaItem,
  type VirtualTourHeroSlot,
} from "./virtual-tour-hero-media-api";

type EditorLocale = "fa" | "en" | "ar";
type Props = { organizationId: string; propertyId: string; locale?: string; role?: string };

const localeNames: Record<EditorLocale, string> = { fa: "فارسی", en: "English", ar: "العربية" };
const slotLabels: Record<EditorLocale, Record<VirtualTourHeroSlot, string>> = {
  fa: { HERO_DESKTOP: "تصویر هیرو تور (دسکتاپ)", HERO_MOBILE: "تصویر هیرو تور (موبایل)" },
  en: { HERO_DESKTOP: "Hero tour image (desktop)", HERO_MOBILE: "Hero tour image (mobile)" },
  ar: { HERO_DESKTOP: "صورة الواجهة للجولة (سطح المكتب)", HERO_MOBILE: "صورة الواجهة للجولة (الجوال)" },
};

const text = {
  fa: {
    heading: "مدیریت مدیای هیروی صفحه تور مجازی",
    intro: "تنظیمات هیرو صفحه تور مجازی عملیاتی و مستقل از وب‌سایت مدیریت می‌شوند: ذخیرهٔ آن‌ها نیازی به پیش‌نویس، تأیید تحریریه یا انتشار ندارد و بلافاصله روی صفحهٔ تور مجازی اعمال می‌شود.",
    heroHeading: "تصاویر هیرو صفحه تور مجازی",
    heroHint: "یک تصویر برای دسکتاپ و یک تصویر برای موبایل. اگر هیچ تصویری انتخاب نشود، تصویر پیش‌فرض سایت نمایش داده می‌شود.",
    addHero: "افزودن تصویر هیرو (دسکتاپ)",
    addHeroMobile: "افزودن تصویر هیرو (موبایل)",
    tourHeading: "تورهای مجازی هیرو صفحه تور مجازی",
    tourHint: "چند نشانی عمومی Andarama را به‌ترتیب اضافه کنید؛ هیرو به‌نوبت آن‌ها را پخش می‌کند.",
    tourAdd: "افزودن تور",
    interval: "بازهٔ تعویض (ثانیه)",
    intervalHint: `بین ${VIRTUAL_TOUR_INTERVAL_MIN} و ${VIRTUAL_TOUR_INTERVAL_MAX} ثانیه.`,
    upload: "بارگذاری تصویر", chooseImage: "تصویر", remove: "حذف", up: "بالا", down: "پایین",
    altLocale: "زبان متن جایگزین", altFor: (name: string) => `متن جایگزین (${name})`,
    save: "ذخیرهٔ تنظیمات هیرو صفحه تور مجازی", saving: "در حال ذخیره…", clear: "پاک‌کردن کامل رسانهٔ هیرو صفحه تور مجازی",
    saved: "تنظیمات هیرو صفحه تور مجازی ذخیره شد.", uploaded: "تصویر بارگذاری شد؛ برای ماندگاری، تنظیمات را ذخیره کنید.",
    selected: "تصویر انتخاب شد؛ برای ماندگاری، تنظیمات را ذخیره کنید.",
    uploadFailed: "بارگذاری تصویر انجام نشد.", loadFailed: "خواندن تنظیمات هیرو صفحه تور مجازی انجام نشد.", saveFailed: "ذخیرهٔ تنظیمات هیرو صفحه تور مجازی انجام نشد. دوباره تلاش کنید.", retry: "دوباره تلاش کنید",
    loading: "در حال خواندن تنظیمات هیرو صفحه تور مجازی…",
    conflict: "تنظیمات هم‌زمان تغییر کرده بود؛ نسخهٔ تازه بارگذاری شد. تغییرات را دوباره اعمال و ذخیره کنید.",
    unauthorized: "برای مدیریت تصاویر هیرو صفحه تور مجازی دسترسی مدیر یا سرپرست لازم است.",
    cleared: "رسانهٔ هیرو صفحه تور مجازی عمداً خالی شده است؛ هیچ تصویر پیش‌فرضی نمایش داده نمی‌شود.",
    unconfigured: "این هتل هنوز رسانهٔ هیرو صفحه تور مجازی را پیکربندی نکرده و تصاویر پیش‌فرض فعلی سایت نمایش داده می‌شود.",
    empty: "هیچ تصویری در این بخش نیست.", library: "تصاویر موجود", previewAlt: "پیش‌نمایش تصویر",
    tourInvalid: "نشانی تور باید از https://andarama.bazarbaaz.ir باشد.",
    tourLimit: `حداکثر ${VIRTUAL_TOUR_HERO_TOUR_LIMIT} تور هیرو.`,
    tourPreview: "پیش‌نمایش تور", tourRemove: "حذف تور", intervalInvalid: `بازه باید عددی بین ${VIRTUAL_TOUR_INTERVAL_MIN} و ${VIRTUAL_TOUR_INTERVAL_MAX} باشد.`,
    noImage: "برای ذخیره باید حداقل یک تصویر یا یک تور داشته باشید.",
  },
  en: {
    heading: "Virtual-tour page hero media",
    intro: "These settings are operational and independent of the website: saving them needs no draft, no editorial approval and no publication step, and they take effect on the virtual-tour page immediately.",
    heroHeading: "Hero images",
    heroHint: "One desktop image and one mobile image. When none is selected the site's default image is shown.",
    addHero: "Add hero image (desktop)",
    addHeroMobile: "Add hero image (mobile)",
    tourHeading: "Hero virtual tours",
    tourHint: "Add several public Andarama URLs in order; the hero plays them in turn.",
    tourAdd: "Add a tour",
    interval: "Rotation interval (seconds)",
    intervalHint: `Between ${VIRTUAL_TOUR_INTERVAL_MIN} and ${VIRTUAL_TOUR_INTERVAL_MAX} seconds.`,
    upload: "Upload image", chooseImage: "Image", remove: "Remove", up: "Move up", down: "Move down",
    altLocale: "Alt-text language", altFor: (name: string) => `Alternative text (${name})`,
    save: "Save virtual-tour hero settings", saving: "Saving…", clear: "Clear all virtual-tour hero media",
    saved: "Virtual-tour hero settings saved.", uploaded: "Image uploaded; save the settings to keep it.",
    selected: "Image selected; save the settings to keep it.",
    uploadFailed: "The image upload failed.", loadFailed: "The virtual-tour hero settings could not be loaded.", saveFailed: "Could not save virtual-tour hero settings. Try again.", retry: "Try again",
    loading: "Loading virtual-tour hero settings…",
    conflict: "The settings had changed elsewhere; the fresh version was loaded. Re-apply your changes and save.",
    unauthorized: "Managing virtual-tour hero images needs an administrator or manager role.",
    cleared: "Virtual-tour hero media was intentionally cleared; no default imagery is shown.",
    unconfigured: "This hotel has not configured virtual-tour hero media yet, so the site's current default imagery is shown.",
    empty: "There is no image in this section.", library: "Existing images", previewAlt: "Image preview",
    tourInvalid: "The tour URL must be on https://andarama.bazarbaaz.ir.",
    tourLimit: `At most ${VIRTUAL_TOUR_HERO_TOUR_LIMIT} hero tours.`,
    tourPreview: "Tour preview", tourRemove: "Remove tour", intervalInvalid: `The interval must be a number between ${VIRTUAL_TOUR_INTERVAL_MIN} and ${VIRTUAL_TOUR_INTERVAL_MAX}.`,
    noImage: "Save needs at least one image or one tour.",
  },
  ar: {
    heading: "إدارة صور واجهة صفحة الجولة الافتراضية",
    intro: "هذه الإعدادات تشغيلية ومستقلة عن الموقع: الحفظ لا يحتاج مسودة ولا موافقة تحريرية ولا خطوة نشر، ويظهر فوراً في صفحة الجولة الافتراضية.",
    heroHeading: "صور واجهة الجولة الافتراضية",
    heroHint: "صورة واحدة لسطح المكتب وأخرى للجوال. وعند عدم اختيار أي صورة تُعرض صورة الموقع الافتراضية.",
    addHero: "إضافة صورة الواجهة (سطح المكتب)",
    addHeroMobile: "إضافة صورة الواجهة (الجوال)",
    tourHeading: "جولات الواجهة الافتراضية لصفحة الجولة",
    tourHint: "أضف عدة روابط Andarama عامة بالترتيب؛ تعرضها الواجهة بالتناوب.",
    tourAdd: "إضافة جولة",
    interval: "فترة التبديل (ثانية)",
    intervalHint: `بين ${VIRTUAL_TOUR_INTERVAL_MIN} و${VIRTUAL_TOUR_INTERVAL_MAX} ثانية.`,
    upload: "رفع صورة", chooseImage: "صورة", remove: "إزالة", up: "أعلى", down: "أسفل",
    altLocale: "لغة النص البديل", altFor: (name: string) => `النص البديل (${name})`,
    save: "حفظ إعدادات واجهة صفحة الجولة الافتراضية", saving: "جارٍ الحفظ…", clear: "إفراغ وسائط واجهة صفحة الجولة الافتراضية",
    saved: "تم حفظ إعدادات واجهة صفحة الجولة الافتراضية.", uploaded: "تم رفع الصورة؛ احفظ الإعدادات لتثبيتها.",
    selected: "تم اختيار الصورة؛ احفظ الإعدادات لتثبيتها.",
    uploadFailed: "فشل رفع الصورة.", loadFailed: "تعذر تحميل إعدادات واجهة صفحة الجولة الافتراضية.", saveFailed: "تعذر حفظ إعدادات واجهة صفحة الجولة الافتراضية. حاول مرة أخرى.", retry: "أعد المحاولة",
    loading: "جارٍ تحميل إعدادات واجهة صفحة الجولة الافتراضية…",
    conflict: "تغيّرت الإعدادات في مكان آخر؛ أُعيد تحميل النسخة الجديدة. أعد تطبيق تغييراتك واحفظ.",
    unauthorized: "إدارة صور واجهة صفحة الجولة الافتراضية تتطلب صلاحية مدير أو مشرف.",
    cleared: "تم إفراغ وسائط واجهة صفحة الجولة الافتراضية عمداً؛ لا تُعرض أي صورة افتراضية.",
    unconfigured: "لم تُهيّأ وسائط واجهة صفحة الجولة الافتراضية لهذا الفندق بعد، وتظهر صور الموقع الافتراضية الحالية.",
    empty: "لا توجد صورة في هذا القسم.", library: "الصور الموجودة", previewAlt: "معاينة الصورة",
    tourInvalid: "يجب أن يكون رابط الجولة على https://andarama.bazarbaaz.ir.",
    tourLimit: `بحد أقصى ${VIRTUAL_TOUR_HERO_TOUR_LIMIT} جولات للواجهة.`,
    tourPreview: "معاينة الجولة", tourRemove: "إزالة الجولة", intervalInvalid: `يجب أن تكون الفترة رقماً بين ${VIRTUAL_TOUR_INTERVAL_MIN} و${VIRTUAL_TOUR_INTERVAL_MAX}.`,
    noImage: "الحفظ يحتاج صورة واحدة على الأقل أو جولة واحدة.",
  },
} as const;

const HERO_SLOTS: VirtualTourHeroSlot[] = ["HERO_DESKTOP", "HERO_MOBILE"];

export function HotelVirtualTourHeroMedia({ organizationId, propertyId, locale = "fa", role }: Props) {
  const api = useMemo(() => createVirtualTourHeroMediaApi({ organizationId, propertyId }), [organizationId, propertyId]);
  const ui = text[(locale as EditorLocale) in text ? (locale as EditorLocale) : "fa"];
  const [items, setItems] = useState<VirtualTourHeroMediaItem[]>([]);
  const [version, setVersion] = useState<string | null>(null);
  const [configured, setConfigured] = useState(false);
  const [virtualTourUrls, setVirtualTourUrls] = useState<string[]>([]);
  const [intervalSeconds, setIntervalSeconds] = useState<number>(10);
  const [images, setImages] = useState<VirtualTourHeroMediaImage[]>([]);
  const [library, setLibrary] = useState<VirtualTourHeroMediaImage[]>([]);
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
      setItems(state.items.map(({ imageId, slot, sortOrder, altText }) => ({ imageId, slot, sortOrder, altText })));
      setVersion(state.version);
      setConfigured(state.configured === true);
      setVirtualTourUrls(Array.isArray(state.virtualTourUrls) ? state.virtualTourUrls : []);
      setIntervalSeconds(state.intervalSeconds || 10);
      setImages(mergeImages(state.images ?? [], state.library ?? []));
      setLibrary(mergeImages(state.library ?? [], state.images ?? []));
      setHasLoaded(true);
      setLoadFailed(false);
      if (conflictMessage) setError(ui.conflict);
    } catch (cause) {
      if (request !== requestRef.current) return;
      setLoadFailed(true);
      setError(cause instanceof VirtualTourHeroMediaRequestError && (cause.status === 401 || cause.status === 403) ? ui.unauthorized : ui.loadFailed);
    } finally {
      if (request === requestRef.current) setBusy(false);
    }
  }, [api, ui]);

  useEffect(() => { void load(); }, [load]);

  function updateItem(index: number, patch: Partial<VirtualTourHeroMediaItem>) {
    setItems((current) => current.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  function addSlot(slot: VirtualTourHeroSlot, imageId?: string) {
    setItems((current) => [
      ...current,
      { imageId: imageId ?? library[0]?.imageId ?? "", slot, sortOrder: 0, altText: {} },
    ]);
  }

  function addExisting(slot: VirtualTourHeroSlot, imageId: string) {
    if (!imageId) return;
    addSlot(slot, imageId);
    setNotice(ui.selected);
  }

  function removeItem(index: number) {
    setItems((current) => current.filter((_, i) => i !== index));
  }

  async function handleUpload(event: ChangeEvent<HTMLInputElement>, index: number | null, slot: VirtualTourHeroSlot) {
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
      setNotice(ui.uploaded);
    } catch (cause) {
      setError(cause instanceof VirtualTourHeroMediaRequestError && (cause.status === 401 || cause.status === 403) ? ui.unauthorized : ui.uploadFailed);
    } finally { setBusy(false); }
  }

  async function save(nextItems: VirtualTourHeroMediaItem[], nextTours: string[] = virtualTourUrls) {
    if (version === null || !hasLoaded || loadFailed) return;
    const tours = nextTours.map((url) => url.trim()).filter(Boolean);
    const interval = Number(intervalSeconds);
    if (tours.some((url) => !isTrustedTourUrl(url))) { setError(ui.tourInvalid); return; }
    if (!Number.isInteger(interval) || interval < VIRTUAL_TOUR_INTERVAL_MIN || interval > VIRTUAL_TOUR_INTERVAL_MAX) { setError(ui.intervalInvalid); return; }
    if (nextItems.length === 0 && tours.length === 0 && !configured) { setError(ui.noImage); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      const state = await api.replace({
        expectedVersion: version,
        items: nextItems,
        virtualTourUrls: tours,
        intervalSeconds: interval,
      });
      setItems(state.items.map(({ imageId, slot, sortOrder, altText }) => ({ imageId, slot, sortOrder, altText })));
      setVersion(state.version);
      setConfigured(state.configured === true);
      setVirtualTourUrls(Array.isArray(state.virtualTourUrls) ? state.virtualTourUrls : []);
      setIntervalSeconds(state.intervalSeconds || 10);
      setImages((current) => mergeImages(state.images ?? [], current));
      setNotice(ui.saved);
    } catch (cause) {
      if (cause instanceof VirtualTourHeroMediaRequestError && cause.status === 409) {
        await load(true);
      } else {
        setError(ui.saveFailed);
      }
    } finally { setBusy(false); }
  }

  async function clearAll() {
    setVirtualTourUrls([]);
    await save([], []);
  }

  const ready = hasLoaded && version !== null;
  const canSave = ready && !loadFailed;

  return (
    <section className="min-w-0 space-y-4 rounded-xl border bg-card p-4" aria-labelledby="virtual-tour-hero-heading" data-virtual-tour-hero-editor>
      <header className="space-y-1">
        <h2 id="virtual-tour-hero-heading" className="text-lg font-semibold">{ui.heading}</h2>
        <p className="text-sm text-muted-foreground">{ui.intro}</p>
      </header>
      {!canEdit ? <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" role="status">{ui.unauthorized}</p> : null}
      <span hidden data-virtual-tour-hero-version={version ?? ""} data-virtual-tour-hero-configured={configured ? "true" : "false"} />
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
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <label className="block min-w-0 space-y-1 text-sm"><span>{ui.altLocale}</span>
              <select className="h-10 w-full min-w-0 rounded-md border bg-background px-3" value={altLocale} onChange={(event) => setAltLocale(event.currentTarget.value as EditorLocale)}>
                {(Object.keys(localeNames) as EditorLocale[]).map((key) => <option key={key} value={key}>{localeNames[key]}</option>)}
              </select>
            </label>
            <label className="block min-w-0 space-y-1 text-sm"><span>{ui.interval}</span>
              <Input type="number" min={VIRTUAL_TOUR_INTERVAL_MIN} max={VIRTUAL_TOUR_INTERVAL_MAX} step={1} data-virtual-tour-hero-interval value={String(intervalSeconds)} onChange={(event) => setIntervalSeconds(Number(event.currentTarget.value))} disabled={busy || !canEdit} />
              <span className="text-xs text-muted-foreground">{ui.intervalHint}</span>
            </label>
          </div>

          <fieldset className="space-y-2 rounded-lg border p-3" data-virtual-tour-hero-tours>
            <legend className="px-1 text-sm font-medium">{ui.tourHeading}</legend>
            <p className="text-xs text-muted-foreground">{ui.tourHint}</p>
            <ol className="space-y-2">
              {virtualTourUrls.map((url, index) => (
                <li key={`tour:${index}`} className="flex min-w-0 flex-wrap items-center gap-2" data-virtual-tour-hero-tour={index}>
                  <span className="w-6 text-sm text-muted-foreground">{index + 1}</span>
                  <Input className="min-w-0 flex-1" dir="ltr" type="url" inputMode="url" value={url} placeholder="https://andarama.bazarbaaz.ir/t/…" onChange={(event) => { const value = event.currentTarget.value; setVirtualTourUrls((current) => current.map((v, i) => (i === index ? value : v))); }} disabled={busy || !canEdit} />
                  <Button type="button" variant="outline" size="sm" onClick={() => { const next = [...virtualTourUrls]; [next[index], next[index > 0 ? index - 1 : index]] = [next[index > 0 ? index - 1 : index], next[index]]; setVirtualTourUrls(next); }} disabled={busy || !canEdit || index === 0}>{ui.up}</Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => { const next = [...virtualTourUrls]; [next[index], next[index < virtualTourUrls.length - 1 ? index + 1 : index]] = [next[index < virtualTourUrls.length - 1 ? index + 1 : index], next[index]]; setVirtualTourUrls(next); }} disabled={busy || !canEdit || index === virtualTourUrls.length - 1}>{ui.down}</Button>
                  <Button type="button" variant="ghost" size="sm" className="text-red-700" onClick={() => setVirtualTourUrls((current) => current.filter((_, i) => i !== index))} disabled={busy || !canEdit}>{ui.remove}</Button>
                  {isTrustedTourUrl(url.trim()) ? <a className="text-sm underline" href={url.trim()} target="_blank" rel="noopener noreferrer">{ui.tourPreview}</a> : null}
                </li>
              ))}
            </ol>
            <Button type="button" variant="outline" size="sm" data-virtual-tour-hero-add-tour onClick={() => setVirtualTourUrls((current) => [...current, ""])} disabled={busy || !canEdit || virtualTourUrls.length >= VIRTUAL_TOUR_HERO_TOUR_LIMIT}>{ui.tourAdd}</Button>
            {virtualTourUrls.length >= VIRTUAL_TOUR_HERO_TOUR_LIMIT ? <p className="text-xs text-muted-foreground">{ui.tourLimit}</p> : null}
          </fieldset>

          {library.length ? (
            <details className="rounded-lg border p-3" data-virtual-tour-hero-library>
              <summary className="cursor-pointer text-sm font-medium">{ui.library} · {library.length}</summary>
              <div className="mt-3 flex flex-wrap gap-2">
                {library.map((image) => (
                  <div key={image.imageId} className="space-y-1" data-virtual-tour-hero-library-item={image.imageId}>
                    <ImagePreview image={image} alt={ui.previewAlt} organizationId={organizationId} />
                    <div className="flex gap-1">
                      <Button type="button" variant="outline" size="sm" onClick={() => addExisting("HERO_DESKTOP", image.imageId)} disabled={busy || !canEdit || items.some((item) => item.slot === "HERO_DESKTOP")}>H</Button>
                      <Button type="button" variant="outline" size="sm" onClick={() => addExisting("HERO_MOBILE", image.imageId)} disabled={busy || !canEdit || items.some((item) => item.slot === "HERO_MOBILE")}>M</Button>
                    </div>
                  </div>
                ))}
              </div>
            </details>
          ) : null}

          <ul className="min-w-0 space-y-3">
            {items.map((item, index) => (
              <li key={`${item.slot}:${item.sortOrder}`} className="min-w-0 space-y-2 rounded-lg border p-3" data-virtual-tour-hero-item={`${item.slot}:${item.sortOrder}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-medium">{slotLabels[altLocale][item.slot]}</span>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" variant="ghost" size="sm" className="text-red-700" onClick={() => removeItem(index)} disabled={busy || !canEdit}>{ui.remove}</Button>
                  </div>
                </div>
                <div className="flex min-w-0 flex-wrap items-end gap-3">
                  <ImagePreview image={images.find((image) => image.imageId === item.imageId)} alt={ui.previewAlt} organizationId={organizationId} />
                  <label className="block min-w-0 w-full space-y-1 text-sm sm:w-auto"><span>{ui.upload}</span>
                    <Input className="w-full min-w-0" type="file" accept="image/*" data-virtual-tour-hero-item-upload onChange={(event) => void handleUpload(event, index, item.slot)} disabled={busy || !canEdit} />
                  </label>
                  {library.length ? (
                    <label className="block min-w-0 w-full space-y-1 text-sm sm:w-auto"><span>{ui.chooseImage}</span>
                      <select className="h-10 w-full max-w-full min-w-0 rounded-md border bg-background px-3" value={item.imageId} data-virtual-tour-hero-select onChange={(event) => updateItem(index, { imageId: event.currentTarget.value })} disabled={busy || !canEdit}>
                        {item.imageId && !library.some((image) => image.imageId === item.imageId) ? <option value={item.imageId}>{images.find((image) => image.imageId === item.imageId)?.filename ?? ui.previewAlt}</option> : null}
                        {library.map((image) => <option key={image.imageId} value={image.imageId}>{image.filename}</option>)}
                      </select>
                    </label>
                  ) : null}
                  <label className="block space-y-1 text-sm"><span>{ui.altFor(localeNames[altLocale])}</span>
                    <Input value={item.altText[altLocale] ?? ""} onChange={(event) => updateItem(index, { altText: { ...item.altText, [altLocale]: event.currentTarget.value } })} disabled={busy || !canEdit} maxLength={4000} />
                  </label>
                </div>
              </li>
            ))}
          </ul>
          {items.length === 0 ? <p className="text-sm text-muted-foreground">{ui.empty}</p> : null}

          <div className="flex flex-wrap items-center gap-2">
            {HERO_SLOTS.map((slot) => (
              <Button key={slot} type="button" variant="outline" size="sm" data-virtual-tour-hero-add-hero={slot} onClick={() => addSlot(slot)} disabled={busy || !canEdit || items.some((item) => item.slot === slot)}>
                {slot === "HERO_DESKTOP" ? ui.addHero : ui.addHeroMobile}
              </Button>
            ))}
            <label className="inline-flex items-center gap-2 text-sm">
              <span>{ui.upload}</span>
              <Input type="file" accept="image/*" data-virtual-tour-hero-upload disabled={busy || !canEdit} onChange={(event) => void handleUpload(event, null, "HERO_DESKTOP")} />
            </label>
            <Button type="button" data-virtual-tour-hero-save onClick={() => void save(items)} disabled={busy || !canEdit || !canSave}>{busy ? ui.saving : ui.save}</Button>
            <Button type="button" variant="outline" className="border-red-300 text-red-800" data-virtual-tour-hero-clear onClick={() => void clearAll()} disabled={busy || !canEdit || !canSave || !configured}>{ui.clear}</Button>
          </div>
        </>
      ) : null}
    </section>
  );
}

function ImagePreview({ image, alt, organizationId }: { image?: VirtualTourHeroMediaImage; alt: string; organizationId: string }) {
  const src = image?.src && isEligibleMediaUrl(image.src, organizationId, image.mimeType) ? image.src : null;
  return (
    <div className="flex h-16 w-24 items-center justify-center overflow-hidden rounded-md border bg-muted">
      {src ? <img src={src} alt={alt} className="h-full w-full object-cover" data-virtual-tour-hero-preview /> : <span className="px-2 text-center text-[10px] text-muted-foreground">{image?.filename ?? ""}</span>}
    </div>
  );
}

function mergeImages(...sources: VirtualTourHeroMediaImage[][]): VirtualTourHeroMediaImage[] {
  const byId = new Map<string, VirtualTourHeroMediaImage>();
  for (const source of sources) for (const image of source) if (image?.imageId && image.src) byId.set(image.imageId, image);
  return [...byId.values()];
}
