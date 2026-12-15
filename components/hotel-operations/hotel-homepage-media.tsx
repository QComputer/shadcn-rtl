"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  createHomepageMediaApi,
  HOMEPAGE_GALLERY_LIMIT,
  HOMEPAGE_HERO_TOUR_LIMIT,
  HOMEPAGE_INTERVAL_MAX,
  HOMEPAGE_INTERVAL_MIN,
  HomepageMediaRequestError,
  isEligibleMediaUrl,
  isTrustedTourUrl,
  normalizeHomepageItems,
  type HomepageMediaImage,
  type HomepageMediaItem,
  type HomepageMediaSlot,
} from "./homepage-media-api";

type EditorLocale = "fa" | "en" | "ar";
type Props = { organizationId: string; propertyId: string; locale?: string; role?: string };

const localeNames: Record<EditorLocale, string> = { fa: "فارسی", en: "English", ar: "العربية" };
const slotLabels: Record<EditorLocale, Record<HomepageMediaSlot, string>> = {
  fa: { HERO_DESKTOP: "تصویر اصلی (دسکتاپ)", HERO_MOBILE: "تصویر اصلی (موبایل)", GALLERY: "گالری بخش میانی" },
  en: { HERO_DESKTOP: "Hero image (desktop)", HERO_MOBILE: "Hero image (mobile)", GALLERY: "Middle-section gallery" },
  ar: { HERO_DESKTOP: "صورة الواجهة (سطح المكتب)", HERO_MOBILE: "صورة الواجهة (الجوال)", GALLERY: "معرض القسم الأوسط" },
};

const text = {
  fa: {
    heading: "مدیریت تصاویر و تورهای صفحه اصلی",
    intro: "این تنظیمات عملیاتی و مستقل از وب‌سایت مدیریت می‌شوند: ذخیرهٔ آن‌ها نیازی به پیش‌نویس، تأیید تحریریه یا انتشار ندارد و بلافاصله روی صفحهٔ اصلی اعمال می‌شود.",
    heroHeading: "تصویر اصلی صفحه (هیرو)",
    heroHint: "یک تصویر برای دسکتاپ و یک تصویر برای موبایل. اگر هیچ تصویری انتخاب نشود، تصویر پیش‌فرض سایت نمایش داده می‌شود.",
    addHero: "افزودن تصویر اصلی (دسکتاپ)",
    addHeroMobile: "افزودن تصویر اصلی (موبایل)",
    galleryHeading: "گالری بخش میانی",
    galleryHint: `بخش میانی صفحه تا ${HOMEPAGE_GALLERY_LIMIT} تصویر را به همین ترتیب نمایش می‌دهد.`,
    addGallery: "افزودن تصویر به گالری",
    tourHeading: "تورهای مجازی هیرو",
    tourHint: "چند نشانی عمومی Andarama را به‌ترتیب اضافه کنید؛ هیرو به‌نوبت آن‌ها را پخش می‌کند.",
    tourAdd: "افزودن تور",
    middleTourHeading: "تور بخش میانی",
    middleTourHint: "اختیاری و مستقل از تورهای هیرو. فقط نشانی عمومی Andarama پذیرفته می‌شود.",
    interval: "بازهٔ تعویض (ثانیه)",
    intervalHint: `بین ${HOMEPAGE_INTERVAL_MIN} و ${HOMEPAGE_INTERVAL_MAX} ثانیه.`,
    upload: "بارگذاری تصویر", chooseImage: "تصویر", remove: "حذف", up: "بالا", down: "پایین",
    altLocale: "زبان متن جایگزین", altFor: (name: string) => `متن جایگزین (${name})`,
    save: "ذخیرهٔ تنظیمات صفحه اصلی", saving: "در حال ذخیره…", clear: "پاک‌کردن کامل رسانهٔ صفحه اصلی",
    saved: "تنظیمات صفحه اصلی ذخیره شد.", uploaded: "تصویر بارگذاری شد؛ برای ماندگاری، تنظیمات را ذخیره کنید.",
    selected: "تصویر انتخاب شد؛ برای ماندگاری، تنظیمات را ذخیره کنید.",
    uploadFailed: "بارگذاری تصویر انجام نشد.", loadFailed: "خواندن تنظیمات صفحه اصلی انجام نشد.",
    loading: "در حال خواندن تنظیمات صفحه اصلی…",
    conflict: "تنظیمات هم‌زمان تغییر کرده بود؛ نسخهٔ تازه بارگذاری شد. تغییرات را دوباره اعمال و ذخیره کنید.",
    unauthorized: "برای مدیریت تصاویر صفحه اصلی دسترسی مدیر یا سرپرست لازم است.",
    cleared: "رسانهٔ صفحه اصلی عمداً خالی شده است؛ هیچ تصویر پیش‌فرضی نمایش داده نمی‌شود.",
    unconfigured: "این هتل هنوز رسانهٔ صفحه اصلی را پیکربندی نکرده و تصاویر پیش‌فرض فعلی سایت نمایش داده می‌شود.",
    empty: "هیچ تصویری در این بخش نیست.", library: "تصاویر موجود", previewAlt: "پیش‌نمایش تصویر",
    tourInvalid: "نشانی تور باید از https://andarama.bazarbaaz.ir باشد.",
    tourLimit: `حداکثر ${HOMEPAGE_HERO_TOUR_LIMIT} تور هیرو.`,
    tourPreview: "پیش‌نمایش تور", tourRemove: "حذف تور", intervalInvalid: `بازه باید عددی بین ${HOMEPAGE_INTERVAL_MIN} و ${HOMEPAGE_INTERVAL_MAX} باشد.`,
    noImage: "برای ذخیره باید حداقل یک تصویر یا یک تور داشته باشید.",
  },
  en: {
    heading: "Homepage images and tours",
    intro: "These settings are operational and independent of the website: saving them needs no draft, no editorial approval and no publication step, and they take effect on the homepage immediately.",
    heroHeading: "Hero images",
    heroHint: "One desktop image and one mobile image. When none is selected the site's default image is shown.",
    addHero: "Add hero image (desktop)",
    addHeroMobile: "Add hero image (mobile)",
    galleryHeading: "Middle-section gallery",
    galleryHint: `The middle section shows up to ${HOMEPAGE_GALLERY_LIMIT} images in this order.`,
    addGallery: "Add a gallery image",
    tourHeading: "Hero virtual tours",
    tourHint: "Add several public Andarama URLs in order; the hero plays them in turn.",
    tourAdd: "Add a tour",
    middleTourHeading: "Middle-section tour",
    middleTourHint: "Optional and independent of the hero tours. Only a public Andarama URL is accepted.",
    interval: "Rotation interval (seconds)",
    intervalHint: `Between ${HOMEPAGE_INTERVAL_MIN} and ${HOMEPAGE_INTERVAL_MAX} seconds.`,
    upload: "Upload image", chooseImage: "Image", remove: "Remove", up: "Move up", down: "Move down",
    altLocale: "Alt-text language", altFor: (name: string) => `Alternative text (${name})`,
    save: "Save homepage settings", saving: "Saving…", clear: "Clear all homepage media",
    saved: "Homepage settings saved.", uploaded: "Image uploaded; save the settings to keep it.",
    selected: "Image selected; save the settings to keep it.",
    uploadFailed: "The image upload failed.", loadFailed: "The homepage settings could not be loaded.",
    loading: "Loading homepage settings…",
    conflict: "The settings had changed elsewhere; the fresh version was loaded. Re-apply your changes and save.",
    unauthorized: "Managing homepage images needs an administrator or manager role.",
    cleared: "Homepage media was intentionally cleared; no default imagery is shown.",
    unconfigured: "This hotel has not configured homepage media yet, so the site's current default imagery is shown.",
    empty: "There is no image in this section.", library: "Existing images", previewAlt: "Image preview",
    tourInvalid: "The tour URL must be on https://andarama.bazarbaaz.ir.",
    tourLimit: `At most ${HOMEPAGE_HERO_TOUR_LIMIT} hero tours.`,
    tourPreview: "Tour preview", tourRemove: "Remove tour", intervalInvalid: `The interval must be a number between ${HOMEPAGE_INTERVAL_MIN} and ${HOMEPAGE_INTERVAL_MAX}.`,
    noImage: "Save needs at least one image or one tour.",
  },
  ar: {
    heading: "صور وجولات الصفحة الرئيسية",
    intro: "هذه الإعدادات تشغيلية ومستقلة عن الموقع: الحفظ لا يحتاج مسودة ولا موافقة تحريرية ولا خطوة نشر، ويظهر فوراً في الصفحة الرئيسية.",
    heroHeading: "صور الواجهة",
    heroHint: "صورة واحدة لسطح المكتب وأخرى للجوال. وعند عدم اختيار أي صورة تُعرض صورة الموقع الافتراضية.",
    addHero: "إضافة صورة الواجهة (سطح المكتب)",
    addHeroMobile: "إضافة صورة الواجهة (الجوال)",
    galleryHeading: "معرض القسم الأوسط",
    galleryHint: `يعرض القسم الأوسط حتى ${HOMEPAGE_GALLERY_LIMIT} صور بهذا الترتيب.`,
    addGallery: "إضافة صورة إلى المعرض",
    tourHeading: "جولات الواجهة الافتراضية",
    tourHint: "أضف عدة روابط Andarama عامة بالترتيب؛ تعرضها الواجهة بالتناوب.",
    tourAdd: "إضافة جولة",
    middleTourHeading: "جولة القسم الأوسط",
    middleTourHint: "اختيارية ومستقلة عن جولات الواجهة. يُقبل رابط Andarama العام فقط.",
    interval: "فترة التبديل (ثانية)",
    intervalHint: `بين ${HOMEPAGE_INTERVAL_MIN} و${HOMEPAGE_INTERVAL_MAX} ثانية.`,
    upload: "رفع صورة", chooseImage: "صورة", remove: "إزالة", up: "أعلى", down: "أسفل",
    altLocale: "لغة النص البديل", altFor: (name: string) => `النص البديل (${name})`,
    save: "حفظ إعدادات الصفحة الرئيسية", saving: "جارٍ الحفظ…", clear: "إفراغ وسائط الصفحة الرئيسية",
    saved: "تم حفظ إعدادات الصفحة الرئيسية.", uploaded: "تم رفع الصورة؛ احفظ الإعدادات لتثبيتها.",
    selected: "تم اختيار الصورة؛ احفظ الإعدادات لتثبيتها.",
    uploadFailed: "فشل رفع الصورة.", loadFailed: "تعذر تحميل إعدادات الصفحة الرئيسية.",
    loading: "جارٍ تحميل إعدادات الصفحة الرئيسية…",
    conflict: "تغيّرت الإعدادات في مكان آخر؛ أُعيد تحميل النسخة الجديدة. أعد تطبيق تغييراتك واحفظ.",
    unauthorized: "إدارة صور الصفحة الرئيسية تتطلب صلاحية مدير أو مشرف.",
    cleared: "تم إفراغ وسائط الصفحة الرئيسية عمداً؛ لا تُعرض أي صورة افتراضية.",
    unconfigured: "لم تُهيّأ وسائط الصفحة الرئيسية لهذا الفندق بعد، وتظهر صور الموقع الافتراضية الحالية.",
    empty: "لا توجد صورة في هذا القسم.", library: "الصور الموجودة", previewAlt: "معاينة الصورة",
    tourInvalid: "يجب أن يكون رابط الجولة على https://andarama.bazarbaaz.ir.",
    tourLimit: `بحد أقصى ${HOMEPAGE_HERO_TOUR_LIMIT} جولات للواجهة.`,
    tourPreview: "معاينة الجولة", tourRemove: "إزالة الجولة", intervalInvalid: `يجب أن تكون الفترة رقماً بين ${HOMEPAGE_INTERVAL_MIN} و${HOMEPAGE_INTERVAL_MAX}.`,
    noImage: "الحفظ يحتاج صورة واحدة على الأقل أو جولة واحدة.",
  },
} as const;

const HERO_SLOTS: HomepageMediaSlot[] = ["HERO_DESKTOP", "HERO_MOBILE"];

export function HotelHomepageMedia({ organizationId, propertyId, locale = "fa", role }: Props) {
  const api = useMemo(() => createHomepageMediaApi({ organizationId, propertyId }), [organizationId, propertyId]);
  const ui = text[(locale as EditorLocale) in text ? (locale as EditorLocale) : "fa"];
  const [items, setItems] = useState<HomepageMediaItem[]>([]);
  const [version, setVersion] = useState<string | null>(null);
  const [configured, setConfigured] = useState(false);
  const [heroTourUrls, setHeroTourUrls] = useState<string[]>([]);
  const [middleTourUrl, setMiddleTourUrl] = useState("");
  const [intervalSeconds, setIntervalSeconds] = useState<number>(10);
  const [images, setImages] = useState<HomepageMediaImage[]>([]);
  const [library, setLibrary] = useState<HomepageMediaImage[]>([]);
  const [altLocale, setAltLocale] = useState<EditorLocale>((locale as EditorLocale) in localeNames ? (locale as EditorLocale) : "fa");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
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
      setHeroTourUrls(Array.isArray(state.heroTourUrls) ? state.heroTourUrls : []);
      setMiddleTourUrl(state.middleTourUrl ?? "");
      setIntervalSeconds(state.heroIntervalSeconds || 10);
      setImages(mergeImages(state.images ?? [], state.library ?? []));
      setLibrary(mergeImages(state.library ?? [], state.images ?? []));
      setLoaded(true);
      if (conflictMessage) setError(ui.conflict);
    } catch (cause) {
      if (request !== requestRef.current) return;
      setError(messageFor(cause, ui));
      setLoaded(false);
    } finally {
      if (request === requestRef.current) setBusy(false);
    }
  }, [api, ui]);

  useEffect(() => { void load(); }, [load]);

  function updateItem(index: number, patch: Partial<HomepageMediaItem>) {
    setItems((current) => current.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  function addSlot(slot: HomepageMediaSlot, imageId?: string) {
    setItems((current) => normalizeHomepageItems([
      ...current,
      { imageId: imageId ?? library[0]?.imageId ?? "", slot, sortOrder: slot === "GALLERY" ? current.filter((item) => item.slot === "GALLERY").length : 0, altText: {} },
    ]));
  }

  function addExisting(slot: HomepageMediaSlot, imageId: string) {
    if (!imageId) return;
    addSlot(slot, imageId);
    setNotice(ui.selected);
  }

  function removeItem(index: number) {
    setItems((current) => normalizeHomepageItems(current.filter((_, i) => i !== index)));
  }

  /** Reorder by swapping `sortOrder` in the two positions, then normalize. */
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
      return normalizeHomepageItems(next);
    });
  }

  function moveTour(index: number, direction: -1 | 1) {
    setHeroTourUrls((current) => {
      const target = index + direction;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  async function handleUpload(event: ChangeEvent<HTMLInputElement>, index: number | null, slot: HomepageMediaSlot) {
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
      // An upload is not a save. Say which one happened.
      setNotice(ui.uploaded);
    } catch (cause) {
      setError(cause instanceof HomepageMediaRequestError ? ui.uploadFailed : messageFor(cause, ui));
    } finally { setBusy(false); }
  }

  async function save(nextItems: HomepageMediaItem[], nextTours: string[] = heroTourUrls) {
    if (version === null || !loaded) return;
    const tours = nextTours.map((url) => url.trim()).filter(Boolean);
    const middle = middleTourUrl.trim();
    const interval = Number(intervalSeconds);
    if (tours.some((url) => !isTrustedTourUrl(url)) || (middle && !isTrustedTourUrl(middle))) { setError(ui.tourInvalid); return; }
    if (!Number.isInteger(interval) || interval < HOMEPAGE_INTERVAL_MIN || interval > HOMEPAGE_INTERVAL_MAX) { setError(ui.intervalInvalid); return; }
    if (nextItems.length === 0 && tours.length === 0 && !middle && !configured) { setError(ui.noImage); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      const state = await api.replace({
        expectedVersion: version,
        items: normalizeHomepageItems(nextItems),
        heroTourUrls: tours,
        middleTourUrl: middle || null,
        heroIntervalSeconds: interval,
      });
      setItems(state.items.map(({ imageId, slot, sortOrder, altText }) => ({ imageId, slot, sortOrder, altText })));
      setVersion(state.version);
      setConfigured(state.configured === true);
      setHeroTourUrls(Array.isArray(state.heroTourUrls) ? state.heroTourUrls : []);
      setMiddleTourUrl(state.middleTourUrl ?? "");
      setIntervalSeconds(state.heroIntervalSeconds || 10);
      setImages((current) => mergeImages(state.images ?? [], current));
      setNotice(ui.saved);
    } catch (cause) {
      if (cause instanceof HomepageMediaRequestError && cause.status === 409) {
        await load(true);
      } else {
        setError(messageFor(cause, ui));
      }
    } finally { setBusy(false); }
  }

  /** Explicit clear: no images, no tours, and `configured` stays true so nothing falls back. */
  async function clearAll() {
    setHeroTourUrls([]);
    setMiddleTourUrl("");
    await save([], []);
  }

  const galleryItems = items.filter((item) => item.slot === "GALLERY");
  const ready = loaded && version !== null;

  return (
    <section className="min-w-0 space-y-4 rounded-xl border bg-card p-4" aria-labelledby="homepage-media-heading" data-homepage-media-editor>
      <header className="space-y-1">
        <h2 id="homepage-media-heading" className="text-lg font-semibold">{ui.heading}</h2>
        <p className="text-sm text-muted-foreground">{ui.intro}</p>
      </header>
      {!canEdit ? <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" role="status">{ui.unauthorized}</p> : null}
      <span hidden data-homepage-media-version={version ?? ""} data-homepage-media-configured={configured ? "true" : "false"} />
      {error ? <p className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900" role="alert">{error}</p> : null}
      {notice ? <p className="rounded-md border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900" role="status">{notice}</p> : null}
      {!ready ? <p className="text-sm" role="status">{ui.loading}</p> : null}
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
              <Input type="number" min={HOMEPAGE_INTERVAL_MIN} max={HOMEPAGE_INTERVAL_MAX} step={1} data-homepage-media-interval value={String(intervalSeconds)} onChange={(event) => setIntervalSeconds(Number(event.currentTarget.value))} disabled={busy || !canEdit} />
              <span className="text-xs text-muted-foreground">{ui.intervalHint}</span>
            </label>
          </div>

          <fieldset className="space-y-2 rounded-lg border p-3" data-homepage-media-tours>
            <legend className="px-1 text-sm font-medium">{ui.tourHeading}</legend>
            <p className="text-xs text-muted-foreground">{ui.tourHint}</p>
            <ol className="space-y-2">
              {heroTourUrls.map((url, index) => (
                <li key={`tour:${index}`} className="flex min-w-0 flex-wrap items-center gap-2" data-homepage-media-tour={index}>
                  <span className="w-6 text-sm text-muted-foreground">{index + 1}</span>
                  <Input className="min-w-0 flex-1" dir="ltr" type="url" inputMode="url" value={url} placeholder="https://andarama.bazarbaaz.ir/t/…" onChange={(event) => { const value = event.currentTarget.value; setHeroTourUrls((current) => current.map((v, i) => (i === index ? value : v))); }} disabled={busy || !canEdit} />
                  <Button type="button" variant="outline" size="sm" onClick={() => moveTour(index, -1)} disabled={busy || !canEdit || index === 0}>{ui.up}</Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => moveTour(index, 1)} disabled={busy || !canEdit || index === heroTourUrls.length - 1}>{ui.down}</Button>
                  <Button type="button" variant="ghost" size="sm" className="text-red-700" onClick={() => setHeroTourUrls((current) => current.filter((_, i) => i !== index))} disabled={busy || !canEdit}>{ui.remove}</Button>
                  {isTrustedTourUrl(url.trim()) ? <a className="text-sm underline" href={url.trim()} target="_blank" rel="noopener noreferrer">{ui.tourPreview}</a> : null}
                </li>
              ))}
            </ol>
            <Button type="button" variant="outline" size="sm" data-homepage-media-add-tour onClick={() => setHeroTourUrls((current) => [...current, ""])} disabled={busy || !canEdit || heroTourUrls.length >= HOMEPAGE_HERO_TOUR_LIMIT}>{ui.tourAdd}</Button>
            {heroTourUrls.length >= HOMEPAGE_HERO_TOUR_LIMIT ? <p className="text-xs text-muted-foreground">{ui.tourLimit}</p> : null}
          </fieldset>

          <fieldset className="space-y-2 rounded-lg border p-3" data-homepage-media-middle-tour>
            <legend className="px-1 text-sm font-medium">{ui.middleTourHeading}</legend>
            <label className="block space-y-1 text-sm"><span>{ui.middleTourHeading}</span>
              <Input className="w-full min-w-0" dir="ltr" type="url" inputMode="url" data-homepage-media-middle-tour-input value={middleTourUrl} placeholder="https://andarama.bazarbaaz.ir/t/…" onChange={(event) => setMiddleTourUrl(event.currentTarget.value)} disabled={busy || !canEdit} />
            </label>
            <p className="text-xs text-muted-foreground">{ui.middleTourHint}</p>
            {middleTourUrl.trim() && !isTrustedTourUrl(middleTourUrl.trim()) ? <p className="text-sm text-red-700" role="alert">{ui.tourInvalid}</p> : null}
            {isTrustedTourUrl(middleTourUrl.trim()) ? (
              <div className="flex flex-wrap items-center gap-2">
                <a className="text-sm underline" href={middleTourUrl.trim()} target="_blank" rel="noopener noreferrer">{ui.tourPreview}</a>
                <button className="rounded-md border px-3 py-1 text-sm" type="button" onClick={() => setMiddleTourUrl("")} disabled={busy || !canEdit}>{ui.tourRemove}</button>
              </div>
            ) : null}
          </fieldset>

          {library.length ? (
            <details className="rounded-lg border p-3" data-homepage-media-library>
              <summary className="cursor-pointer text-sm font-medium">{ui.library} · {library.length}</summary>
              <div className="mt-3 flex flex-wrap gap-2">
                {library.map((image) => (
                  <div key={image.imageId} className="space-y-1" data-homepage-media-library-item={image.imageId}>
                    <ImagePreview image={image} alt={ui.previewAlt} organizationId={organizationId} />
                    <div className="flex gap-1">
                      <Button type="button" variant="outline" size="sm" onClick={() => addExisting("HERO_DESKTOP", image.imageId)} disabled={busy || !canEdit || items.some((item) => item.slot === "HERO_DESKTOP")}>H</Button>
                      <Button type="button" variant="outline" size="sm" onClick={() => addExisting("HERO_MOBILE", image.imageId)} disabled={busy || !canEdit || items.some((item) => item.slot === "HERO_MOBILE")}>M</Button>
                      <Button type="button" variant="outline" size="sm" onClick={() => addExisting("GALLERY", image.imageId)} disabled={busy || !canEdit || galleryItems.length >= HOMEPAGE_GALLERY_LIMIT} data-homepage-media-library-add="GALLERY">G</Button>
                    </div>
                  </div>
                ))}
              </div>
            </details>
          ) : null}

          <ul className="min-w-0 space-y-3">
            {items.map((item, index) => (
              <li key={`${item.slot}:${index}`} className="min-w-0 space-y-2 rounded-lg border p-3" data-homepage-media-item={`${item.slot}:${item.sortOrder}`}>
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
                    <Input className="w-full min-w-0" type="file" accept="image/*" data-homepage-media-item-upload onChange={(event) => void handleUpload(event, index, item.slot)} disabled={busy || !canEdit} />
                  </label>
                  {library.length ? (
                    <label className="block min-w-0 w-full space-y-1 text-sm sm:w-auto"><span>{ui.chooseImage}</span>
                      <select className="h-10 w-full max-w-full min-w-0 rounded-md border bg-background px-3" value={item.imageId} data-homepage-media-select onChange={(event) => updateItem(index, { imageId: event.currentTarget.value })} disabled={busy || !canEdit}>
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
          {items.length === 0 ? <p className="text-sm text-muted-foreground">{ui.empty}</p> : null}

          <div className="flex flex-wrap items-center gap-2">
            {HERO_SLOTS.map((slot) => (
              <Button key={slot} type="button" variant="outline" size="sm" data-homepage-media-add-hero={slot} onClick={() => addSlot(slot)} disabled={busy || !canEdit || items.some((item) => item.slot === slot)}>
                {slot === "HERO_DESKTOP" ? ui.addHero : ui.addHeroMobile}
              </Button>
            ))}
            <Button type="button" variant="outline" size="sm" data-homepage-media-add-gallery onClick={() => addSlot("GALLERY")} disabled={busy || !canEdit || galleryItems.length >= HOMEPAGE_GALLERY_LIMIT}>{ui.addGallery}</Button>
            <label className="inline-flex items-center gap-2 text-sm">
              <span>{ui.upload}</span>
              <Input type="file" accept="image/*" data-homepage-media-upload disabled={busy || !canEdit} onChange={(event) => void handleUpload(event, null, "GALLERY")} />
            </label>
            <Button type="button" data-homepage-media-save onClick={() => void save(items)} disabled={busy || !canEdit || !ready}>{busy ? ui.saving : ui.save}</Button>
            <Button type="button" variant="outline" className="border-red-300 text-red-800" data-homepage-media-clear onClick={() => void clearAll()} disabled={busy || !canEdit || !ready || !configured}>{ui.clear}</Button>
          </div>
        </>
      ) : null}
    </section>
  );
}

function ImagePreview({ image, alt, organizationId }: { image?: HomepageMediaImage; alt: string; organizationId: string }) {
  const src = image?.src && isEligibleMediaUrl(image.src, organizationId, image.mimeType) ? image.src : null;
  return (
    <div className="flex h-16 w-24 items-center justify-center overflow-hidden rounded-md border bg-muted">
      {src ? <img src={src} alt={alt} className="h-full w-full object-cover" data-homepage-media-preview /> : <span className="px-2 text-center text-[10px] text-muted-foreground">{image?.filename ?? ""}</span>}
    </div>
  );
}

/** Merge freshly loaded images ahead of what the editor already knows, newest URL winning. */
function mergeImages(...sources: HomepageMediaImage[][]): HomepageMediaImage[] {
  const byId = new Map<string, HomepageMediaImage>();
  for (const source of sources) for (const image of source) if (image?.imageId && image.src) byId.set(image.imageId, image);
  return [...byId.values()];
}

function messageFor(cause: unknown, ui: { unauthorized: string; loadFailed: string }) {
  if (cause instanceof HomepageMediaRequestError) {
    if (cause.status === 401 || cause.status === 403) return ui.unauthorized;
    return cause.message || ui.loadFailed;
  }
  return cause instanceof Error ? cause.message : ui.loadFailed;
}
