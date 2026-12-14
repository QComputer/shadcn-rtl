"use client";

import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from "react";
import Image from "next/image";
import { StudioField } from "@/components/website-studio/studio-field";
import type { HotelWebsiteContent } from "@/lib/hotel/content/hotel-website-contract";
import { OrganizationBrandingForm, type BrandingValues } from "@/components/organization-branding-form";
import {
  createHotelCmsApi,
  HotelCmsRequestError,
  type HotelCmsDraft,
  type HotelCmsHistory,
  type HotelCmsAvailableMedia,
  type HotelCmsLocale,
  type HotelCmsMedia,
  type HotelCmsRevision,
  type HotelCmsScope,
} from "@/lib/hotel-cms/hotel-cms-api";
import { addFaqItem, addFeatureItem, addSection, blankDraft, checkDraftMinimum, damoonSelectedAccommodationCatalog, isDamoonWebsiteScope, localized, locales, moveSection, setLocalized, withSiteDefaults } from "@/lib/hotel-cms/hotel-cms-editor";
import styles from "./hotel-cms-workspace.module.css";

type CmsRole = "ADMIN" | "MANAGER" | "SUPER_ADMIN";
type Props = {
  /** These IDs must be obtained and authorized by a platform SERVER route. */
  scope: HotelCmsScope;
  siteScope?: { organizationSlug: string; propertySlug: string };
  role: CmsRole;
  propertyLabel: string;
};
const statusFa: Record<HotelCmsRevision["status"], string> = {
  DRAFT: "پیش‌نویس", IN_REVIEW: "در انتظار بررسی", APPROVED: "تأییدشده", REJECTED: "ردشده",
};
const localeNames: Record<HotelCmsLocale, string> = { fa: "فارسی", en: "English", ar: "العربية" };

function InlineField({ label, value, onChange, multiline = false, placeholder = "" }: {
  label: string; value: string; onChange: (value: string) => void; multiline?: boolean; placeholder?: string;
}) {
  return <StudioField className={styles.field} label={label} value={value} onChange={onChange} multiline={multiline} placeholder={placeholder} />;
}

export function HotelCmsWorkspace({ scope, siteScope, role, propertyLabel }: Props) {
  const organizationId = scope.organizationId;
  const propertyId = scope.propertyId;
  const api = useMemo(() => createHotelCmsApi({ organizationId, propertyId }), [organizationId, propertyId]);
  const [locale, setLocale] = useState<HotelCmsLocale>("fa");
  const [draft, setDraft] = useState<HotelCmsDraft>(() => blankDraft(siteScope));
  const [revisions, setRevisions] = useState<HotelCmsRevision[]>([]);
  const [history, setHistory] = useState<HotelCmsHistory>({ reviews: [], publications: [] });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [tab, setTab] = useState<"editor" | "accommodation" | "preview" | "brand" | "history">("editor");
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof api.preview>> | null>(null);
  const [availableMedia, setAvailableMedia] = useState<HotelCmsAvailableMedia[]>([]);
  const [unitTypes, setUnitTypes] = useState<Array<{ id: string; name: string }>>([]);
  const [unitTypesError, setUnitTypesError] = useState(false);
  const [mediaLoading, setMediaLoading] = useState(true);
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "mobile">("desktop");
  const [previewRefresh, setPreviewRefresh] = useState(0);
  const [branding, setBranding] = useState<BrandingValues | undefined>();
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadedScope, setLoadedScope] = useState<string | null>(null);
  const scopeKey = JSON.stringify([organizationId, propertyId]);
  const loading = loadedScope !== scopeKey;
  const isAdmin = role === "ADMIN" || role === "SUPER_ADMIN";
  const selected = revisions.find((revision) => revision.revisionId === selectedId) ?? null;
  const orderedSections = [...draft.content.sections].sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));
  const activePublication = revisions.flatMap((rev) => rev.publications.map((pub) => ({ ...pub, revisionNumber: rev.revisionNumber }))).find((pub) => !pub.revokedAt) ?? null;

  const [publicStatus, setPublicStatus] = useState<"applied" | "unpublished" | "unavailable" | null>(null);
  useEffect(() => {
    let cancelled = false;
    const propertySlug = siteScope?.propertySlug;
    if (!propertySlug || !siteScope) return;
    const loadPublicStatus = async () => {
      try {
        const response = await fetch(`/api/hotel/v1/website/properties/${encodeURIComponent(propertySlug)}?locale=${encodeURIComponent(locale)}`, { credentials: "same-origin", headers: { Accept: "application/json" } });
        if (!response.ok) { if (!cancelled) setPublicStatus("unavailable"); return; }
        const payload = await response.json();
        if (payload?.mode === "PUBLISHED" && Boolean(payload?.content)) { if (!cancelled) setPublicStatus("applied"); } else { if (!cancelled) setPublicStatus("unpublished"); }
      } catch {
        if (!cancelled) setPublicStatus("unavailable");
      }
    };
    void loadPublicStatus();
    return () => { cancelled = true; };
  }, [locale, siteScope]);

  const reload = useCallback(async (signal?: AbortSignal) => {
    const [items, activity, media] = await Promise.all([api.listRevisions(signal), api.history(signal), api.listAvailableMedia(signal)]);
    if (!signal?.aborted) { setRevisions(items); setHistory(activity); setAvailableMedia(media); setMediaLoading(false); }
  }, [api]);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([api.listRevisions(controller.signal), api.history(controller.signal), api.listAvailableMedia(controller.signal)]).then(async ([items, activity, media]) => {
      if (!controller.signal.aborted) {
        setRevisions(items);
        setHistory(activity);
        setAvailableMedia(media);
        setMediaLoading(false);
        setLoadedScope(scopeKey);
        const savedDraft = items.find((item) => item.status === "DRAFT");
        if (savedDraft) {
          const savedPreview = await api.preview(savedDraft.revisionId, "fa", controller.signal);
          if (!controller.signal.aborted) {
            setDraft({
              content: withSiteDefaults(savedPreview.content, siteScope),
              media: savedPreview.media.map((item) => ({ imageId: item.imageId, scope: item.scope, roomTypeId: item.roomTypeId, categorySlug: item.categorySlug, slot: item.slot as HotelCmsMedia["slot"], sortOrder: item.sortOrder, altText: item.altText })),
            });
            setSelectedId(savedDraft.revisionId);
            setPreview(savedPreview);
          }
        }
      }
    }).catch((cause) => {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : "بارگذاری محتوا ممکن نشد.");
        setLoadedScope(scopeKey);
        setMediaLoading(false);
      }
    });
    return () => controller.abort();
  }, [api, scopeKey, siteScope]);

  useEffect(() => {
    const controller = new AbortController();
    setUnitTypes([]); setUnitTypesError(false);
    void fetch(`/api/organizations/${encodeURIComponent(organizationId)}/hotels/${encodeURIComponent(propertyId)}/unit-types?active=ACTIVE`, { credentials: "same-origin", cache: "no-store", signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error("Unit types unavailable");
      const data: unknown = await response.json();
      if (!data || typeof data !== "object" || !("items" in data) || !Array.isArray(data.items)) throw new Error("Invalid unit types");
      if (!controller.signal.aborted) setUnitTypes(data.items.filter((item): item is { id: string; name: string } => typeof item?.id === "string" && typeof item?.name === "string"));
    }).catch(() => { if (!controller.signal.aborted) setUnitTypesError(true); });
    return () => controller.abort();
  }, [organizationId, propertyId]);

  const update = (transform: (content: HotelWebsiteContent) => HotelWebsiteContent) => {
    setDraft((current) => ({ ...current, content: transform(current.content) }));
    setHasUnsavedChanges(true);
  };
  const updateMedia = (transform: (media: HotelCmsMedia[]) => HotelCmsMedia[]) => {
    setDraft((current) => ({ ...current, media: transform(current.media) }));
    setHasUnsavedChanges(true);
  };
  async function uploadCategoryImage(file: File, category: NonNullable<HotelWebsiteContent["accommodationCatalog"]>["categories"][number]) {
    setBusy(true); setError("");
    try {
      const form = new FormData(); form.set("file", file);
      const response = await fetch(`/api/organizations/${encodeURIComponent(organizationId)}/hotels/${encodeURIComponent(propertyId)}/website/media`, { method: "POST", credentials: "same-origin", body: form });
      if (!response.ok) throw new Error("بارگذاری تصویر انجام نشد.");
      const image = await response.json() as HotelCmsAvailableMedia;
      if (!image.imageId || !image.src || !image.filename || !image.mimeType || !image.createdAt) throw new Error("پاسخ بارگذاری معتبر نیست.");
      setAvailableMedia((current) => [image, ...current]);
      updateMedia((media) => [...media.filter((item) => !(item.categorySlug === category.slug && item.scope === "ROOM_CATEGORY" && item.slot === "HERO_DESKTOP")), { imageId: image.imageId, scope: "ROOM_CATEGORY", roomTypeId: null, categorySlug: category.slug, slot: "HERO_DESKTOP", sortOrder: 0, altText: category.title }]);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "بارگذاری تصویر انجام نشد."); }
    finally { setBusy(false); }
  }
  const onBrandingChange = useCallback((values: BrandingValues) => {
    setBranding(values);
  }, []);
  const onBrandingSaved = useCallback(() => setPreviewRefresh((value) => value + 1), []);
  function resetMessages() { setError(""); setNotice(""); }
  async function uploadHotelImage(file: File): Promise<string> {
    const form = new FormData();
    form.set("file", file);
    form.set("access", "PUBLIC");
    form.set("purpose", "hotel-website");
    form.set("organizationId", organizationId);
    const response = await fetch("/api/upload", { method: "POST", credentials: "same-origin", body: form });
    if (!response.ok) throw new Error("آپلود تصویر انجام نشد. نوع و اندازه فایل را بررسی کنید.");
    const image = (await response.json()) as { id?: string };
    if (!image?.id) throw new Error("پاسخ آپلود تصویر معتبر نیست.");
    return image.id;
  }
  async function handleMediaUpload(event: ChangeEvent<HTMLInputElement>, index: number) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    resetMessages(); setBusy(true);
    try {
      const imageId = await uploadHotelImage(file);
      await reload();
      updateMedia((media) => media.map((item, i) => (i === index ? { ...item, imageId } : item)));
      setNotice("تصویر آپلود شد و به این ردیف متصل شد. برای نمایش عمومی، نسخه را ثبت و منتشر کنید.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "آپلود تصویر انجام نشد.");
    } finally { setBusy(false); }
  }
  async function perform(action: () => Promise<unknown>, success: string, post?: () => void) {
    resetMessages(); setBusy(true);
    try {
      await action();
      await reload();
      post?.();
      setNotice(success);
    } catch (cause) {
      setError(cause instanceof HotelCmsRequestError ? cause.message : cause instanceof Error ? cause.message : "عملیات انجام نشد.");
    } finally { setBusy(false); }
  }
  async function selectRevision(id: string) {
    if (hasUnsavedChanges && !window.confirm("تغییرات ذخیره‌نشده کنار گذاشته شود؟")) return;
    resetMessages(); setBusy(true); setPreview(null);
    try {
      const version = await api.preview(id, locale);
      // Current eligible media is returned by C1B1; never silently discard
      // existing associations when preparing a new immutable revision.
      const media: HotelCmsMedia[] = version.media.map((item) => ({
        imageId: item.imageId, scope: item.scope, roomTypeId: item.roomTypeId, categorySlug: item.categorySlug,
        slot: item.slot as HotelCmsMedia["slot"], sortOrder: item.sortOrder,
        altText: item.altText,
      }));
      setDraft({ content: withSiteDefaults(version.content, siteScope), media });
      setSelectedId(id);
      setPreview(version);
      setHasUnsavedChanges(false);
      setTab("preview");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "پیش‌نمایش این نسخه در دسترس نیست.");
    } finally { setBusy(false); }
  }
  async function openPreview() {
    if (!selectedId) { setError("ابتدا یک نسخه ذخیره‌شده را انتخاب کنید."); return; }
    resetMessages(); setBusy(true); setPreview(null);
    try {
      setPreview(await api.preview(selectedId, locale)); setTab("preview"); setPreviewRefresh((value) => value + 1);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "پیش‌نمایش در دسترس نیست."); }
    finally { setBusy(false); }
  }
  const submitDraft = async () => {
    const invalid = checkDraftMinimum(draft, siteScope);
    if (invalid) { setError(invalid); return; }
    await perform(async () => {
      const response = await api.createDraft(draft);
      setSelectedId(response.result.id);
    }, "نسخه جدید ذخیره شد. اکنون می‌توانید آن را برای بررسی ارسال کنید.", () => setHasUnsavedChanges(false));
  };
  const submitReview = () => {
    if (!selected || selected.status !== "DRAFT" || hasUnsavedChanges) return;
    void perform(() => api.submit(selected.revisionId, note.trim() || undefined), "نسخه برای بررسی ارسال شد.", () => setNote(""));
  };
  const decide = (decision: "APPROVED" | "REJECTED") => {
    if (!selected || selected.status !== "IN_REVIEW" || !isAdmin) return;
    void perform(() => api.decide(selected.revisionId, decision, note.trim() || undefined), decision === "APPROVED" ? "نسخه تأیید شد." : "نسخه رد شد.", () => setNote(""));
  };
  const publish = () => {
    if (!selected || selected.status !== "APPROVED" || activePublication || !isAdmin) return;
    void perform(() => api.publish(selected.revisionId), "نسخه تأییدشده منتشر شد.");
  };
  const revoke = () => {
    if (!activePublication || !isAdmin || !window.confirm("با لغو انتشار، ممکن است صفحه هتل تا انتشار نسخه بعدی بدون محتوا بماند. ادامه می‌دهید؟")) return;
    void perform(() => api.revoke(activePublication.id, note.trim() || undefined), "انتشار لغو شد و تاریخچه حفظ شده است.", () => setNote(""));
  };

  const isDamoon = isDamoonWebsiteScope(siteScope);
  const accommodationCatalog = draft.content.accommodationCatalog ?? (isDamoon ? damoonSelectedAccommodationCatalog() : undefined);

  return <section className={styles.shell} lang="fa" dir="rtl" aria-label="مدیریت محتوای وب‌سایت هتل">
    <header className={styles.header}>
      <div><p className={styles.kicker}>بازارباز / مدیریت وب‌سایت هتل</p><h1>{propertyLabel}</h1><p className={styles.subhead}>محتوا را آماده کنید، نسخه جدید بسازید و آن را برای تأیید بفرستید.</p></div>
      <div className={styles.headerActions}>
        <span className={styles.scopeChip}>سایت هتل · بدون عملیات رزرو</span>
        <button type="button" onClick={() => void perform(async () => { await reload(); }, "فهرست به‌روز شد.")} disabled={busy}>تازه‌سازی</button>
      </div>
    </header>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {notice && <p role="status" className={styles.notice}>{notice}</p>}
    {publicStatus !== null && <div role="status" className={styles.muted} aria-label="وضعیت انتشار عمومی">
      <strong>انتشار عمومی:</strong>{" "}
      {publicStatus === "applied" ? "فعال - آخرین نسخهٔ منتشرشده نمایش داده می‌شود." : publicStatus === "unpublished" ? "نسخه‌ای منتشرشده برای نمایش عمومی نیست." : "دسترسی عمومی در دسترس نیست (دریافت محتوا مسدود است)."}
      {publicStatus === "unavailable" && <span className={styles.warning}>هشدار: تغییرات منتشرشده تا زمان فعال‌شدن مسیر عمومی نمایش داده نمی‌شوند.</span>}
    </div>}
    <div className={styles.columns}>
      <aside className={styles.sidebar} aria-label="نسخه‌های محتوا">
        <div className={styles.sideHeading}><h2>نسخه‌ها</h2><button disabled={busy} onClick={() => { if (hasUnsavedChanges && !window.confirm("تغییرات ذخیره‌نشده کنار گذاشته شود؟")) return; setDraft(blankDraft(siteScope)); setSelectedId(null); setPreview(null); setHasUnsavedChanges(false); setTab("editor"); resetMessages(); }}>+ نسخه تازه</button></div>
        {loading ? <p>در حال بارگذاری…</p> : revisions.length === 0 ? <p className={styles.muted}>هنوز نسخه‌ای ساخته نشده است.</p> : <ul className={styles.versionList}>{revisions.map((revision) => {
          const published = revision.publications.some((p) => !p.revokedAt);
          return <li key={revision.revisionId}><button className={`${styles.version} ${selectedId === revision.revisionId ? styles.selected : ""}`} disabled={busy} onClick={() => void selectRevision(revision.revisionId)}>
            <span>نسخه {revision.revisionNumber}</span><small>{statusFa[revision.status]}{published ? " · منتشرشده" : ""}</small>
          </button></li>;
        })}</ul>}
        <div className={styles.sideFooter}><strong>انتشار فعلی</strong><p>{activePublication ? `نسخه ${activePublication.revisionNumber}` : "محتوای فعالی منتشر نشده است."}</p></div>
      </aside>
      <div className={styles.main}>
        <nav className={styles.tabs} aria-label="بخش‌های مدیریت">
          <button aria-current={tab === "editor" ? "page" : undefined} onClick={() => setTab("editor")}>ویرایش محتوا</button>
          {isDamoon && <button aria-current={tab === "accommodation" ? "page" : undefined} onClick={() => setTab("accommodation")}>گروه‌های اقامتی</button>}
          <button aria-current={tab === "preview" ? "page" : undefined} onClick={() => void openPreview()}>پیش‌نمایش ذخیره‌شده</button>
          {isAdmin && <button aria-current={tab === "brand" ? "page" : undefined} onClick={() => setTab("brand")}>هویت بصری</button>}
          <button aria-current={tab === "history" ? "page" : undefined} onClick={() => setTab("history")}>تاریخچه</button>
        </nav>
        {tab === "editor" && <div className={styles.editor}>
          <div className={styles.explain}>هر ذخیره، <strong>نسخه‌ای جدید و تغییرناپذیر</strong> می‌سازد. ویرایش این فرم نسخه منتشرشده را تغییر نمی‌دهد.</div>
          <div className={styles.toolbar}><h2>محتوای صفحه اصلی</h2><label>زبان ویرایش <select value={locale} onChange={(event) => setLocale(event.target.value as HotelCmsLocale)}>{locales.map((id) => <option key={id} value={id}>{localeNames[id]}</option>)}</select></label></div>
          <div className={styles.formGrid}>
            <InlineField label="عنوان صفحه" value={localized(draft.content.title, locale)} onChange={(value) => update((c) => ({ ...c, title: setLocalized(c.title, locale, value) }))} />
            <InlineField label="عنوان اصلی صفحه" value={localized(draft.content.hero.heading, locale)} onChange={(value) => update((c) => ({ ...c, hero: { ...c.hero, heading: setLocalized(c.hero.heading, locale, value) } }))} />
            <InlineField label="متن کوتاه بالای عنوان" value={localized(draft.content.hero.eyebrow, locale)} onChange={(value) => update((c) => ({ ...c, hero: { ...c.hero, eyebrow: setLocalized(c.hero.eyebrow, locale, value) } }))} />
            <InlineField label="زیرعنوان صفحه" value={localized(draft.content.hero.subheading, locale)} onChange={(value) => update((c) => ({ ...c, hero: { ...c.hero, subheading: setLocalized(c.hero.subheading, locale, value) } }))} />
            <InlineField label="عنوان بخش معرفی" value={localized(draft.content.introduction.heading, locale)} onChange={(value) => update((c) => ({ ...c, introduction: { ...c.introduction, heading: setLocalized(c.introduction.heading, locale, value) } }))} />
            <InlineField label="تلفن تماس" value={draft.content.contact.phone ?? ""} onChange={(value) => update((c) => ({ ...c, contact: { ...c.contact, phone: value || undefined } }))} />
            <InlineField label="ایمیل" value={draft.content.contact.email ?? ""} onChange={(value) => update((c) => ({ ...c, contact: { ...c.contact, email: value || undefined } }))} />
            <InlineField label="نشانی هتل (داخلی؛ فعلاً در سایت عمومی نمایش داده نمی‌شود)" value={localized(draft.content.contact.address, locale)} onChange={(value) => update((c) => ({ ...c, contact: { ...c.contact, address: setLocalized(c.contact.address, locale, value) } }))} />
          </div>
          <InlineField label="متن معرفی هتل" multiline value={localized(draft.content.introduction.body, locale)} onChange={(value) => update((c) => ({ ...c, introduction: { ...c.introduction, body: setLocalized(c.introduction.body, locale, value) } }))} />
          {isDamoon && <section className={styles.sectionCard} aria-label="مدیریت رسانه‌های لندینگ دامون"><h3>مدیریت تصاویر و تورهای صفحهٔ اصلی دامون</h3><p className={styles.muted}>برای تصویر هیرو، در بخش «تصاویر پیوست» جایگاه «تصویر اصلی دسکتاپ» یا «تصویر اصلی موبایل» را انتخاب کنید؛ چند تصویر با ترتیب متفاوت به‌نوبت نمایش داده می‌شوند. تصاویر بخش میانی از چهار تصویر اولِ «گالری» می‌آیند. این تنظیمات همراه همین پیش‌نویس منتشر می‌شوند.</p>
            <InlineField label="لینک‌های تور چرخشی هیرو (هر لینک در یک خط)" multiline value={(draft.content.landingMedia?.heroTourUrls ?? []).join("\n")} onChange={(value) => update((c) => ({ ...c, landingMedia: { ...c.landingMedia, heroTourUrls: value.split(/\r?\n/).map((url) => url.trim()).filter(Boolean) } }))} />
            <InlineField label="لینک تور بخش میانی لندینگ" value={draft.content.landingMedia?.middleTourUrl ?? ""} placeholder="https://andarama.bazarbaaz.ir/t/..." onChange={(value) => update((c) => ({ ...c, landingMedia: { ...c.landingMedia, middleTourUrl: value.trim() || undefined } }))} />
            <label className={styles.field}><span>بازهٔ تعویض مدیای هیرو (ثانیه؛ ۲ تا ۶۰)</span><input type="number" min={2} max={60} value={draft.content.landingMedia?.heroIntervalSeconds ?? 10} onChange={(event) => update((c) => ({ ...c, landingMedia: { ...c.landingMedia, heroIntervalSeconds: Number(event.target.value) } }))} /></label>
          </section>}
          <div className={styles.sectionHeading}><h3>بخش‌های صفحه</h3><div className={styles.headerActions}>
            <button type="button" disabled={busy || draft.content.sections.length >= 40} onClick={() => update((c) => addSection(c, "TEXT"))}>+ بخش متنی</button>
            <button type="button" disabled={busy || draft.content.sections.length >= 40} onClick={() => update((c) => addSection(c, "FEATURE_LIST"))}>+ فهرست امکانات</button>
            <button type="button" disabled={busy || draft.content.sections.length >= 40} onClick={() => update((c) => addSection(c, "FAQ"))}>+ پرسش‌های متداول</button>
          </div></div>
          {draft.content.sections.length === 0 && <p className={styles.muted}>هنوز بخشی اضافه نشده است.</p>}
          {orderedSections.map((section, index) => <div key={section.key} className={styles.sectionCard}>
            <div className={styles.sectionHeading}><strong>بخش {index + 1} · {section.kind}</strong><div className={styles.headerActions}>
              <button type="button" aria-label={`انتقال بخش ${index + 1} به بالا`} disabled={busy || index === 0} onClick={() => update((c) => moveSection(c, section.key, -1))}>بالا ↑</button>
              <button type="button" aria-label={`انتقال بخش ${index + 1} به پایین`} disabled={busy || index === orderedSections.length - 1} onClick={() => update((c) => moveSection(c, section.key, 1))}>پایین ↓</button>
              <button type="button" disabled={busy} onClick={() => update((c) => ({ ...c, sections: c.sections.filter((s) => s.key !== section.key) }))}>حذف</button>
            </div></div>
            {section.kind === "TEXT" ? <>
              <InlineField label="عنوان بخش" value={localized(section.heading, locale)} onChange={(value) => update((c) => ({ ...c, sections: c.sections.map((s) => s.key === section.key && s.kind === "TEXT" ? { ...s, heading: setLocalized(s.heading, locale, value) } : s) }))} />
              <InlineField label="متن بخش" multiline value={localized(section.body, locale)} onChange={(value) => update((c) => ({ ...c, sections: c.sections.map((s) => s.key === section.key && s.kind === "TEXT" ? { ...s, body: setLocalized(s.body, locale, value) } : s) }))} />
            </> : section.kind === "FEATURE_LIST" ? <>
              <InlineField label="عنوان فهرست امکانات" value={localized(section.heading, locale)} onChange={(value) => update((c) => ({ ...c, sections: c.sections.map((s) => s.key === section.key && s.kind === "FEATURE_LIST" ? { ...s, heading: setLocalized(s.heading, locale, value) } : s) }))} />
              {section.items.map((item, itemIndex) => <div className={styles.nestedRow} key={item.key}>
                <InlineField label={`عنوان مورد ${itemIndex + 1}`} value={localized(item.label, locale)} onChange={(value) => update((c) => ({ ...c, sections: c.sections.map((s) => s.key === section.key && s.kind === "FEATURE_LIST" ? { ...s, items: s.items.map((i) => i.key === item.key ? { ...i, label: setLocalized(i.label, locale, value) } : i) } : s) }))} />
                <InlineField label="توضیح اختیاری" multiline value={localized(item.description, locale)} onChange={(value) => update((c) => ({ ...c, sections: c.sections.map((s) => s.key === section.key && s.kind === "FEATURE_LIST" ? { ...s, items: s.items.map((i) => i.key === item.key ? { ...i, description: setLocalized(i.description, locale, value) } : i) } : s) }))} />
                <button type="button" className={styles.remove} disabled={busy} onClick={() => update((c) => ({ ...c, sections: c.sections.map((s) => s.key === section.key && s.kind === "FEATURE_LIST" ? { ...s, items: s.items.filter((i) => i.key !== item.key) } : s) }))}>حذف مورد</button>
              </div>)}
              <button type="button" disabled={busy || section.items.length >= 30} onClick={() => update((c) => ({ ...c, sections: c.sections.map((s) => s.key === section.key && s.kind === "FEATURE_LIST" ? addFeatureItem(s) : s) }))}>+ افزودن مورد</button>
            </> : <>
              <InlineField label="عنوان پرسش‌های متداول" value={localized(section.heading, locale)} onChange={(value) => update((c) => ({ ...c, sections: c.sections.map((s) => s.key === section.key && s.kind === "FAQ" ? { ...s, heading: setLocalized(s.heading, locale, value) } : s) }))} />
              {section.items.map((item, itemIndex) => <div className={styles.nestedRow} key={`${section.key}-faq-${itemIndex}`}>
                <InlineField label={`پرسش ${itemIndex + 1}`} value={localized(item.question, locale)} onChange={(value) => update((c) => ({ ...c, sections: c.sections.map((s) => s.key === section.key && s.kind === "FAQ" ? { ...s, items: s.items.map((i, n) => n === itemIndex ? { ...i, question: setLocalized(i.question, locale, value) } : i) } : s) }))} />
                <InlineField label="پاسخ" multiline value={localized(item.answer, locale)} onChange={(value) => update((c) => ({ ...c, sections: c.sections.map((s) => s.key === section.key && s.kind === "FAQ" ? { ...s, items: s.items.map((i, n) => n === itemIndex ? { ...i, answer: setLocalized(i.answer, locale, value) } : i) } : s) }))} />
                <button type="button" className={styles.remove} disabled={busy} onClick={() => update((c) => ({ ...c, sections: c.sections.map((s) => s.key === section.key && s.kind === "FAQ" ? { ...s, items: s.items.filter((_, n) => n !== itemIndex) } : s) }))}>حذف پرسش</button>
              </div>)}
              <button type="button" disabled={busy || section.items.length >= 30} onClick={() => update((c) => ({ ...c, sections: c.sections.map((s) => s.key === section.key && s.kind === "FAQ" ? addFaqItem(s) : s) }))}>+ افزودن پرسش</button>
            </>}
            <label className={styles.checkbox}><input type="checkbox" checked={section.visible} onChange={(event) => update((c) => ({ ...c, sections: c.sections.map((s) => s.key === section.key ? { ...s, visible: event.target.checked } : s) }))} />نمایش بخش</label>
          </div>)}
          <div className={styles.sectionHeading}><h3>تصاویر پیوست</h3><button disabled={busy || draft.media.length >= 80} onClick={() => updateMedia((media) => [...media, { imageId: "", scope: "PROPERTY", roomTypeId: null, categorySlug: null, slot: "GALLERY", sortOrder: Math.max(-1, ...media.filter((m) => m.scope === "PROPERTY" && m.slot === "GALLERY").map((m) => m.sortOrder)) + 1, altText: {} }])}>+ افزودن تصویر</button></div>
          <p className={styles.muted}>فقط تصاویر عمومیِ تأییدشده و متعلق به همین سازمان در فهرست هستند. این صفحه تصویری آپلود نمی‌کند. </p>
          {draft.media.map((item, index) => <div className={styles.mediaRow} key={index}>
            <label className={styles.field}><span>تصویر تأییدشده</span><select value={item.imageId} onChange={(event) => updateMedia((media) => media.map((m, i) => i === index ? { ...m, imageId: event.target.value } : m))} disabled={busy || mediaLoading}>
              <option value="">انتخاب تصویر سازمان</option>
              {availableMedia.map((image) => <option key={image.imageId} value={image.imageId}>{image.filename}</option>)}
            </select></label>
            {item.imageId && availableMedia.find((image) => image.imageId === item.imageId) && <Image className={styles.mediaThumb} src={availableMedia.find((image) => image.imageId === item.imageId)!.src} width={260} height={170} unoptimized alt="پیش‌نمایش تصویر تأییدشده" />}
            <label className={styles.field}><span>آپلود تصویر جدید</span><input type="file" accept="image/*" disabled={busy} onChange={(event) => void handleMediaUpload(event, index)} /></label>
            <label className={styles.field}><span>محل نمایش</span><select value={item.scope} onChange={(event) => updateMedia((media) => media.map((m, i) => i === index ? { ...m, scope: event.target.value as HotelCmsMedia["scope"], roomTypeId: event.target.value === "PROPERTY" || isDamoon ? null : "", categorySlug: event.target.value === "ROOM_CATEGORY" && isDamoon ? "" : null } : m))}><option value="PROPERTY">هتل</option><option value="ROOM_CATEGORY">نوع اتاق</option></select></label>
            {item.scope === "ROOM_CATEGORY" && isDamoon && <label className={styles.field}><span>گروه منبع</span><select value={item.categorySlug ?? ""} onChange={(event) => updateMedia((media) => media.map((m, i) => i === index ? { ...m, categorySlug: event.target.value || null } : m))}><option value="">انتخاب گروه اقامتی</option>{(accommodationCatalog?.categories ?? damoonSelectedAccommodationCatalog().categories).map((category) => <option key={category.slug} value={category.slug}>{category.slug} · {category.title.fa}</option>)}</select></label>}
            {item.scope === "ROOM_CATEGORY" && !isDamoon && <InlineField label="شناسه نوع اتاق" value={item.roomTypeId ?? ""} onChange={(value) => updateMedia((media) => media.map((m, i) => i === index ? { ...m, roomTypeId: value } : m))} />}
            <label className={styles.field}><span>جایگاه</span><select value={item.slot} onChange={(event) => updateMedia((media) => media.map((m, i) => i === index ? { ...m, slot: event.target.value as HotelCmsMedia["slot"] } : m))}><option value="GALLERY">گالری</option><option value="HERO_DESKTOP">تصویر اصلی دسکتاپ</option><option value="HERO_MOBILE">تصویر اصلی موبایل</option></select></label>
            <label className={styles.field}><span>ترتیب</span><input type="number" min={0} max={1000} value={item.sortOrder} onChange={(event) => updateMedia((media) => media.map((m, i) => i === index ? { ...m, sortOrder: Number(event.target.value) } : m))} /></label>
            <InlineField label={`متن جایگزین (${localeNames[locale]})`} value={localized(item.altText, locale)} onChange={(value) => updateMedia((media) => media.map((m, i) => i === index ? { ...m, altText: setLocalized(m.altText, locale, value) } : m))} />
            <button type="button" className={styles.remove} onClick={() => updateMedia((media) => media.filter((_, i) => i !== index))}>حذف تصویر</button>
          </div>)}
          <div className={styles.footerBar}><span>پس از ذخیره، برای ارسال نسخه ثبت‌شده از بخش گردش کار استفاده کنید.</span><button className={styles.primary} disabled={busy} onClick={() => void submitDraft()}>{busy ? "در حال انجام…" : "ثبت نسخه جدید"}</button></div>
        </div>}
        {tab === "accommodation" && isDamoon && accommodationCatalog && <div className={styles.editor}>
          <div className={styles.explain}>شناسه، نوع و تعداد هشت گروه از دادهٔ منبع بررسی‌شده می‌آید و فقط‌خواندنی است. عنوان، توضیح، ترتیب نمایش و انتشار، محتوای ویراستاری این نسخه‌اند. نرخ چاپیِ اطلاع‌رسانی و هر نرخ قابل معامله در بخش نرخ‌گذاری PMS مدیریت می‌شوند؛ این فرم نرخ، ظرفیت عملیاتی یا قابلیت رزرو را تغییر نمی‌دهد. تغییرات وب فقط پس از ثبت نسخه، بررسی، تأیید و انتشار نمایش داده می‌شوند.</div>
          <div className={styles.toolbar}><h2>گروه‌های اقامتی دامون</h2><label>زبان ویرایش <select value={locale} onChange={(event) => setLocale(event.target.value as HotelCmsLocale)}>{locales.map((id) => <option key={id} value={id}>{localeNames[id]}</option>)}</select></label></div>
          <p className={styles.muted}>دادهٔ منبع: {accommodationCatalog.totalRooms} اتاق + {accommodationCatalog.totalSuites} سوئیت · جمع ۳۱ شناسهٔ فیزیکی</p>
          {accommodationCatalog.categories.slice().sort((left, right) => left.order - right.order).map((category) => <article key={category.slug} className={styles.sectionCard}>
            <div className={styles.sectionHeading}><strong>{category.slug}</strong><label className={styles.checkbox}><input type="checkbox" checked={category.visible} onChange={(event) => update((content) => ({ ...content, accommodationCatalog: { ...accommodationCatalog, categories: accommodationCatalog.categories.map((item) => item.slug === category.slug ? { ...item, visible: event.target.checked } : item) } }))} /> نمایش پس از انتشار</label></div>
            <div className={styles.formGrid}>
              <p className={styles.muted}>دادهٔ منبع فقط‌خواندنی · {category.kind === "ROOM" ? "اتاق" : "سوئیت"} · {category.count} واحد شناسه‌شده</p>
              <label className={styles.field}><span>ترتیب نمایش</span><input type="number" min={0} max={1000} value={category.order} onChange={(event) => update((content) => ({ ...content, accommodationCatalog: { ...accommodationCatalog, categories: accommodationCatalog.categories.map((item) => item.slug === category.slug ? { ...item, order: Number(event.target.value) } : item) } }))} /></label>
              <label className={styles.field}><span>نوع واحد در مدیریت هتل</span><select disabled={busy || unitTypesError} value={category.operationalRoomTypeId ?? ""} onChange={(event) => update((content) => ({ ...content, accommodationCatalog: { ...accommodationCatalog, categories: accommodationCatalog.categories.map((item) => item.slug === category.slug ? { ...item, operationalRoomTypeId: event.target.value || undefined } : item) } }))}><option value="">انتخاب نوع واحد</option>{category.operationalRoomTypeId && !unitTypes.some((item) => item.id === category.operationalRoomTypeId) && <option value={category.operationalRoomTypeId}>نوع انتخاب‌شده در دسترس نیست</option>}{unitTypes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
              {unitTypesError && <p role="alert">دریافت نوع‌های واحد ممکن نشد؛ اتصال موجود حفظ شده است.</p>}
              <label className={styles.field}><span>تصویر اصلی این نوع اقامت</span><select disabled={busy || mediaLoading} value={draft.media.find((item) => item.categorySlug === category.slug && item.scope === "ROOM_CATEGORY" && item.slot === "HERO_DESKTOP")?.imageId ?? ""} onChange={(event) => {
                const imageId = event.target.value;
                updateMedia((media) => [...media.filter((item) => !(item.categorySlug === category.slug && item.scope === "ROOM_CATEGORY" && item.slot === "HERO_DESKTOP")), ...(imageId ? [{ imageId, scope: "ROOM_CATEGORY" as const, roomTypeId: null, categorySlug: category.slug, slot: "HERO_DESKTOP" as const, sortOrder: 0, altText: category.title }] : [])]);
              }}><option value="">بدون تصویر انتخاب‌شده</option>{availableMedia.map((image) => <option key={image.imageId} value={image.imageId}>{image.filename}</option>)}</select></label>
              <label className={styles.field}><span>بارگذاری تصویر جدید</span><input type="file" accept="image/jpeg,image/png,image/webp,image/gif" disabled={busy} onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) void uploadCategoryImage(file, category); }} /></label>
              <InlineField label="لینک تور مجازی Andarama" value={category.virtualTourUrl ?? ""} placeholder="https://andarama.bazarbaaz.ir/t/..." onChange={(value) => update((content) => ({ ...content, accommodationCatalog: { ...accommodationCatalog, categories: accommodationCatalog.categories.map((item) => item.slug === category.slug ? { ...item, virtualTourUrl: value } : item) } }))} />
              <InlineField label={`عنوان (${localeNames[locale]})`} value={localized(category.title, locale)} onChange={(value) => update((content) => ({ ...content, accommodationCatalog: { ...accommodationCatalog, categories: accommodationCatalog.categories.map((item) => item.slug === category.slug ? { ...item, title: setLocalized(item.title, locale, value) } : item) } }))} />
              <InlineField label={`توضیح (${localeNames[locale]})`} multiline value={localized(category.description, locale)} onChange={(value) => update((content) => ({ ...content, accommodationCatalog: { ...accommodationCatalog, categories: accommodationCatalog.categories.map((item) => item.slug === category.slug ? { ...item, description: setLocalized(item.description, locale, value) } : item) } }))} />
            </div>
          </article>)}
          <p className={styles.warning}>تخت، ظرفیت، امکانات عملیاتی، تعرفه و قابلیت فروش در PMS مدیریت می‌شود. رسانهٔ دسته در همان نسخهٔ CMS به شناسهٔ ثابت منبع پیوند می‌خورد و موجودی فیزیکی نمی‌سازد.</p>
          <div className={styles.footerBar}><span>ذخیره، نسخهٔ منتشرشده را تغییر نمی‌دهد؛ تکمیل گردش‌کار لازم است.</span><button className={styles.primary} disabled={busy} onClick={() => void submitDraft()}>{busy ? "در حال انجام…" : "ثبت نسخه جدید"}</button></div>
        </div>}
        {tab === "preview" && <div className={styles.editor}>
          <div className={styles.previewFlag}>پیش‌نمایش خصوصی · غیرقابل نمایش عمومی</div>
          <div className={styles.toolbar}><h2>{selected ? `پیش‌نمایش نسخه ${selected.revisionNumber}` : "پیش‌نمایش نسخه ذخیره‌شده"}</h2><div className={styles.headerActions}>
            <button type="button" aria-pressed={previewDevice === "desktop"} onClick={() => setPreviewDevice("desktop")}>رومیزی</button>
            <button type="button" aria-pressed={previewDevice === "mobile"} onClick={() => setPreviewDevice("mobile")}>موبایل</button>
          </div></div>
          {preview && selectedId ? <div className={`${styles.previewViewport} ${previewDevice === "mobile" ? styles.previewMobile : styles.previewDesktop}`}>
            <iframe key={`${scopeKey}:${selectedId}:${locale}:${previewDevice}:${previewRefresh}`} title="پیش‌نمایش خصوصی وب‌سایت" src={`/${locale}/dashboard/hotel-website/${encodeURIComponent(organizationId)}/${encodeURIComponent(propertyId)}/preview/${encodeURIComponent(selectedId)}?locale=${locale}`} />
          </div> : <p className={styles.muted}>برای پیش‌نمایش، یک نسخه ذخیره‌شده را از فهرست انتخاب کنید.</p>}
        </div>}
        {tab === "brand" && isAdmin && <div className={styles.editor}>
          <div className={styles.explain}>هویت بصری از تنظیمات رسمی سازمان ذخیره می‌شود و جدا از پیش‌نویس محتوایی است. پیش‌نمایش خصوصی پس از ذخیره، نام، لوگو و رنگ‌های ثبت‌شده را نمایش می‌دهد.</div>
          {branding?.displayName && <p className={styles.muted}>نام نمایشی فعلی: {branding.displayName}</p>}
          <OrganizationBrandingForm key={organizationId} organizationId={organizationId} onValuesChange={onBrandingChange} onSaved={onBrandingSaved} />
        </div>}
        {tab === "history" && <div className={styles.editor}><h2>تاریخچه بررسی و انتشار</h2>
          <h3>انتشارها</h3>{history.publications.length === 0 ? <p className={styles.muted}>انتشاری ثبت نشده است.</p> : <ul className={styles.activity}>{history.publications.map((record) => <li key={record.id}><strong>{record.revokedAt ? "لغوشده" : "منتشرشده"}</strong><span>شناسه نسخه: {record.revisionId}</span><time>{new Date(record.publishedAt).toLocaleString("fa-IR")}</time></li>)}</ul>}
          <h3>بازبینی‌ها</h3>{history.reviews.length === 0 ? <p className={styles.muted}>تاریخچه‌ای ثبت نشده است.</p> : <ul className={styles.activity}>{history.reviews.map((record) => <li key={record.id}><strong>{record.action}</strong><span>{record.note || "بدون یادداشت"}</span><time>{new Date(record.createdAt).toLocaleString("fa-IR")}</time></li>)}</ul>}
        </div>}
      </div>
      <aside className={styles.workflow} aria-label="گردش کار انتشار">
        <h2>گردش کار</h2>
        <p className={styles.muted}>نسخه انتخاب‌شده: {selected ? `شماره ${selected.revisionNumber}` : "هیچ‌کدام"}</p>
        {selected && <span className={styles.workflowStatus}>{statusFa[selected.status]}</span>}
        <label className={styles.field}><span>یادداشت بررسی یا دلیل لغو</span><textarea value={note} maxLength={1000} onChange={(event) => setNote(event.target.value)} rows={3} placeholder="اختیاری" /></label>
        {hasUnsavedChanges && selected && <p className={styles.warning}>تغییرات فرم هنوز نسخه جدیدی نشده‌اند. ابتدا «ثبت نسخه جدید» را بزنید.</p>}
        <button disabled={busy || !selected || selected.status !== "DRAFT" || hasUnsavedChanges} onClick={submitReview}>ارسال برای بررسی</button>
        {isAdmin && <>
          <button disabled={busy || !selected || selected.status !== "IN_REVIEW"} onClick={() => decide("APPROVED")}>تأیید نسخه</button>
          <button disabled={busy || !selected || selected.status !== "IN_REVIEW"} onClick={() => decide("REJECTED")}>رد نسخه</button>
          <button className={styles.primary} disabled={busy || !selected || selected.status !== "APPROVED" || Boolean(activePublication)} onClick={publish}>انتشار نسخه تأییدشده</button>
          {activePublication && <button className={styles.danger} disabled={busy} onClick={revoke}>لغو انتشار فعلی</button>}
        </>}
        <p className={styles.footnote}>تأییدکننده باید شخصی غیر از سازنده نسخه باشد. سرور این محدودیت و تمام مجوزها را مستقلاً بررسی می‌کند.</p>
        <p className={styles.warning}>انتشار نسخه به‌تنهایی سایت را عمومی نمی‌کند؛ نمایش عمومی وابسته به مجوزهای هتل و فعال‌بودن جداگانه درگاه وب‌سایت است.</p>
        {activePublication && <p className={styles.warning}>برای انتشار جایگزین، ابتدا باید انتشار قبلی را لغو کرد؛ ممکن است در این فاصله سایت بدون محتوای منتشرشده بماند.</p>}
      </aside>
    </div>
  </section>;
}
