"use client";

import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from "react";
import { StudioField } from "@/components/website-studio/studio-field";
import { createHotelCmsApi, HotelCmsRequestError, type HotelCmsAvailableMedia, type HotelCmsDraft, type HotelCmsMedia, type HotelCmsRevision } from "@/lib/hotel-cms/hotel-cms-api";
import type { HotelWebsiteContent } from "@/lib/hotel/content/hotel-website-contract";
import { blankDraft, checkDraftMinimum, damoonSelectedAccommodationCatalog, isDamoonWebsiteScope, localized, locales, setLocalized } from "@/lib/hotel-cms/hotel-cms-editor";
import styles from "../hotel-cms/hotel-cms-workspace.module.css";

type EditorLocale = "fa" | "en" | "ar";
type Props = {
  organizationId: string;
  propertyId: string;
  siteScope?: { organizationSlug: string; propertySlug: string };
  locale?: EditorLocale;
  role?: "ADMIN" | "MANAGER" | "SUPER_ADMIN";
  propertyLabel?: string;
};

const localeNames: Record<EditorLocale, string> = { fa: "فارسی", en: "English", ar: "العربية" };
const statusFa: Record<HotelCmsRevision["status"], string> = {
  DRAFT: "پیش‌نویس", IN_REVIEW: "در انتظار بررسی", APPROVED: "تأییدشده", REJECTED: "ردشده",
};

function InlineField({ label, value, onChange, multiline = false, placeholder = "" }: {
  label: string; value: string; onChange: (value: string) => void; multiline?: boolean; placeholder?: string;
}) {
  return <StudioField className={styles.field} label={label} value={value} onChange={onChange} multiline={multiline} placeholder={placeholder} />;
}

export function HotelOperationsMedia({ organizationId, propertyId, siteScope, locale = "fa", role, propertyLabel }: Props) {
  const api = useMemo(() => createHotelCmsApi({ organizationId, propertyId }), [organizationId, propertyId]);
  const [availableMedia, setAvailableMedia] = useState<HotelCmsAvailableMedia[]>([]);
  const [revisions, setRevisions] = useState<HotelCmsRevision[]>([]);
  const [draft, setDraft] = useState<HotelCmsDraft | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [editLocale, setEditLocale] = useState<EditorLocale>(locale);
  const [note, setNote] = useState("");
  const isAdmin = role === "ADMIN" || role === "SUPER_ADMIN";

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
    setBusy(true); setError("");
    try {
      const imageId = await uploadHotelImage(file);
      await reload();
      updateMedia((media) => media.map((item, i) => (i === index ? { ...item, imageId } : item)));
      setNotice("تصویر آپلود شد و به این ردیف متصل شد. برای نمایش عمومی، نسخه را ثبت و منتشر کنید.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "آپلود تصویر انجام نشد.");
    } finally { setBusy(false); }
  }

  const reload = useCallback(async () => {
    const [items, media] = await Promise.all([api.listRevisions(), api.listAvailableMedia()]);
    setRevisions(items);
    setAvailableMedia(media);
    const latest = items.slice().sort((left, right) => right.revisionNumber - left.revisionNumber)[0];
    if (!latest) { setDraft(blankDraft(siteScope)); setSelectedId(null); return; }
    const preview = await api.preview(latest.revisionId, editLocale);
    setDraft({ content: preview.content, media: preview.media.map((item) => ({ imageId: item.imageId, scope: item.scope, roomTypeId: item.roomTypeId, categorySlug: item.categorySlug, slot: item.slot as HotelCmsMedia["slot"], sortOrder: item.sortOrder, altText: item.altText })) });
    setSelectedId(latest.revisionId);
  }, [api, editLocale, siteScope]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try { await reload(); } catch (cause) { if (!cancelled) setError(cause instanceof Error ? cause.message : "بارگذاری محتوا ممکن نشد."); }
    };
    void load();
    return () => { cancelled = true; };
  }, [reload]);

  const content = draft?.content;
  const catalog = content?.accommodationCatalog;
  const categories = catalog?.categories ?? (siteScope && isDamoonWebsiteScope(siteScope) ? damoonSelectedAccommodationCatalog().categories : []);
  const selected = revisions.find((rev) => rev.revisionId === selectedId) ?? null;
  const activePublication = revisions.flatMap((rev) => rev.publications.map((pub) => ({ ...pub, revisionNumber: rev.revisionNumber }))).find((pub) => !pub.revokedAt) ?? null;

  const update = (transform: (draft: HotelCmsDraft) => HotelCmsDraft) => {
    setDraft((current) => (current ? transform(current) : current));
    setHasUnsavedChanges(true);
  };
  const updateMedia = (transform: (media: HotelCmsMedia[]) => HotelCmsMedia[]) => {
    update((draft) => ({ ...draft, media: transform(draft.media) }));
  };

  const addPropertyMedia = () => {
    if (!draft) return;
    updateMedia((media) => [...media, { imageId: "", scope: "PROPERTY", roomTypeId: null, categorySlug: null, slot: "GALLERY", sortOrder: Math.max(-1, ...media.filter((m) => m.scope === "PROPERTY" && m.slot === "GALLERY").map((m) => m.sortOrder)) + 1, altText: {} }]);
  };
  const addCategoryMedia = (categorySlug: string) => {
    if (!draft) return;
    updateMedia((media) => [...media, { imageId: "", scope: "ROOM_CATEGORY", roomTypeId: null, categorySlug, slot: "GALLERY", sortOrder: Math.max(-1, ...media.filter((m) => m.scope === "ROOM_CATEGORY" && m.categorySlug === categorySlug).map((m) => m.sortOrder)) + 1, altText: {} }]);
  };

  const saveDraft = async () => {
    if (!draft) return;
    const invalid = checkDraftMinimum(draft, siteScope);
    if (invalid) { setError(invalid); return; }
    setBusy(true); setError("");
    try {
      const response = await api.createDraft(draft);
      setNotice("نسخه جدید ذخیره شد. اکنون می‌توانید آن را برای بررسی ارسال کنید.");
      setHasUnsavedChanges(false);
      await reload();
      setSelectedId(response.result.id);
    } catch (cause) {
      setError(cause instanceof HotelCmsRequestError ? cause.message : cause instanceof Error ? cause.message : "عملیات انجام نشد.");
    } finally { setBusy(false); }
  };

  const perform = async (action: () => Promise<unknown>, success: string, post?: () => void) => {
    setError(""); setNotice(""); setBusy(true);
    try { await action(); await reload(); post?.(); setNotice(success); }
    catch (cause) { setError(cause instanceof HotelCmsRequestError ? cause.message : cause instanceof Error ? cause.message : "عملیات انجام نشد."); }
    finally { setBusy(false); }
  };

  const submitRevision = () => {
    if (!selected || selected.status !== "DRAFT" || hasUnsavedChanges) return;
    void perform(() => api.submit(selected.revisionId, note.trim() || undefined), "نسخه برای بررسی ارسال شد.", () => setNote(""));
  };
  const decideRevision = (decision: "APPROVED" | "REJECTED") => {
    if (!selected || selected.status !== "IN_REVIEW" || !isAdmin) return;
    setError(""); setNotice(""); setBusy(true);
    void (async () => {
      try {
        await api.decide(selected.revisionId, decision, note.trim() || undefined, true);
        await reload();
        setNotice(decision === "APPROVED" ? "نسخه تأیید شد." : "نسخه رد شد.");
        setNote("");
      } catch (cause) {
        setError(cause instanceof HotelCmsRequestError ? cause.message : cause instanceof Error ? cause.message : "عملیات انجام نشد.");
      } finally { setBusy(false); }
    })();
  };
  const saveAndPublish = () => {
    if (!draft) return;
    const invalid = checkDraftMinimum(draft, siteScope);
    if (invalid) { setError(invalid); return; }
    setError(""); setNotice(""); setBusy(true);
    void (async () => {
      try {
        const created = await api.createDraft(draft);
        const revisionId = created.result.id;
        await api.submit(revisionId, note.trim() || undefined);
        await api.decide(revisionId, "APPROVED", note.trim() || undefined, true);
        await api.publish(revisionId);
        await reload();
        setSelectedId(revisionId);
        setHasUnsavedChanges(false);
        setNotice("نسخه ذخیره و منتشر شد.");
        setNote("");
      } catch (cause) {
        setError(cause instanceof HotelCmsRequestError ? cause.message : cause instanceof Error ? cause.message : "عملیات انجام نشد.");
      } finally { setBusy(false); }
    })();
  };
  const publishRevision = () => {
    if (!selected || selected.status !== "APPROVED" || activePublication || !isAdmin) return;
    void perform(() => api.publish(selected.revisionId), "نسخه تأییدشده منتشر شد.");
  };
  const revokePublication = () => {
    if (!activePublication || !isAdmin || !window.confirm("با لغو انتشار، ممکن است صفحه هتل تا انتشار نسخه بعدی بدون محتوا بماند. ادامه می‌دهید?")) return;
    void perform(() => api.revoke(activePublication.id, note.trim() || undefined), "انتشار لغو شد و تاریخچه حفظ شده است.", () => setNote(""));
  };

  return (
    <section className={styles.shell} lang="fa" dir="rtl" aria-label="مدیریت رسانه هتل">
      <header className={styles.header}>
        <div><p className={styles.kicker}>بازارباز / داشبورد عمومی هتل</p><h1>{propertyLabel ?? `${organizationId} · ${propertyId}`}</h1><p className={styles.subhead}>تصاویر عمومی هتل و تصاویر گروه‌های اقامتی را در یک ویرایش مشترک مدیریت می‌کند. تغییرات در یک نسخهٔ جدید ثبت می‌شوند و برای نمایش عمومی باید نسخه ثبت، بررسی، تأیید و منتشر شود.</p></div>
        <div className={styles.headerActions}>
          <span className={styles.scopeChip}>سایت هتل · بدون عملیات رزرو</span>
          <button type="button" onClick={() => void reload()} disabled={busy}>تازه‌سازی</button>
        </div>
      </header>
      {error && <p role="alert" className={styles.error}>{error}</p>}
      {notice && <p role="status" className={styles.notice}>{notice}</p>}
      <div className={styles.editor}>
        <div className={styles.toolbar}><h2>تصاویر پیوست</h2><label>زبان ویرایش <select value={editLocale} onChange={(event) => setEditLocale(event.target.value as EditorLocale)}>{locales.map((id) => <option key={id} value={id}>{localeNames[id]}</option>)}</select></label></div>
        <p className={styles.muted}>فقط تصاویر تأییدشده و متعلق به همین سازمان در فهرست هستند. این صفحه تصویری آپلود نمی‌کند.</p>
        {draft && categories.length > 0 && (
          <>
            <div className={styles.sectionHeading}><h3>تصاویر عمومی (هتل)</h3><button disabled={busy || draft.media.length >= 80} onClick={addPropertyMedia}>+ افزودن تصویر</button></div>
            {draft.media.map((item, index) => item.scope === "PROPERTY" ? (
              <div className={styles.mediaRow} key={index}>
                <label className={styles.field}><span>تصویر تأییدشده</span><select value={item.imageId} onChange={(event) => updateMedia((media) => media.map((m, i) => i === index ? { ...m, imageId: event.target.value } : m))} disabled={busy || availableMedia.length === 0}>
                  <option value="">انتخاب تصویر سازمان</option>
                  {availableMedia.map((image) => <option key={image.imageId} value={image.imageId}>{image.filename}</option>)}
                </select></label>
                {item.imageId && availableMedia.find((image) => image.imageId === item.imageId) && <img className={styles.mediaThumb} src={availableMedia.find((image) => image.imageId === item.imageId)!.src} alt="پیش‌نمایش تصویر" />}
                <label className={styles.field}><span>آپلود تصویر جدید</span><input type="file" accept="image/*" disabled={busy} onChange={(event) => void handleMediaUpload(event, index)} /></label>
                <label className={styles.field}><span>جایگاه</span><select value={item.slot} onChange={(event) => updateMedia((media) => media.map((m, i) => i === index ? { ...m, slot: event.target.value as HotelCmsMedia["slot"] } : m))}><option value="GALLERY">گالری</option><option value="HERO_DESKTOP">تصویر اصلی دسکتاپ</option><option value="HERO_MOBILE">تصویر اصلی موبایل</option></select></label>
                <label className={styles.field}><span>ترتیب</span><input type="number" min={0} max={1000} value={item.sortOrder} onChange={(event) => updateMedia((media) => media.map((m, i) => i === index ? { ...m, sortOrder: Number(event.target.value) } : m))} /></label>
                <InlineField label={`متن جایگزین (${localeNames[editLocale]})`} value={localized(item.altText, editLocale)} onChange={(value) => updateMedia((media) => media.map((m, i) => i === index ? { ...m, altText: setLocalized(m.altText, editLocale, value) } : m))} />
                <button type="button" className={styles.remove} onClick={() => updateMedia((media) => media.filter((_, i) => i !== index))}>حذف تصویر</button>
              </div>
            ) : null)}
            {categories.map((category) => (
              <article key={category.slug} className={styles.sectionCard}>
                <div className={styles.sectionHeading}><strong>{category.slug}</strong></div>
                {draft.media.map((item, index) => item.scope === "ROOM_CATEGORY" && item.categorySlug === category.slug ? (
                  <div className={styles.mediaRow} key={index}>
                    <label className={styles.field}><span>تصویر تأییدشده</span><select value={item.imageId} onChange={(event) => updateMedia((media) => media.map((m, i) => i === index ? { ...m, imageId: event.target.value } : m))} disabled={busy || availableMedia.length === 0}>
                      <option value="">انتخاب تصویر سازمان</option>
                      {availableMedia.map((image) => <option key={image.imageId} value={image.imageId}>{image.filename}</option>)}
                    </select></label>
                    {item.imageId && availableMedia.find((image) => image.imageId === item.imageId) && <img className={styles.mediaThumb} src={availableMedia.find((image) => image.imageId === item.imageId)!.src} alt="پیش‌نمایش تصویر" />}
                <label className={styles.field}><span>آپلود تصویر جدید</span><input type="file" accept="image/*" disabled={busy} onChange={(event) => void handleMediaUpload(event, index)} /></label>
                    <label className={styles.field}><span>جایگاه</span><select value={item.slot} onChange={(event) => updateMedia((media) => media.map((m, i) => i === index ? { ...m, slot: event.target.value as HotelCmsMedia["slot"] } : m))}><option value="GALLERY">گالری</option><option value="HERO_DESKTOP">تصویر اصلی دسکتاپ</option><option value="HERO_MOBILE">تصویر اصلی موبایل</option></select></label>
                    <label className={styles.field}><span>ترتیب</span><input type="number" min={0} max={1000} value={item.sortOrder} onChange={(event) => updateMedia((media) => media.map((m, i) => i === index ? { ...m, sortOrder: Number(event.target.value) } : m))} /></label>
                    <InlineField label={`متن جایگزین (${localeNames[editLocale]})`} value={localized(item.altText, editLocale)} onChange={(value) => updateMedia((media) => media.map((m, i) => i === index ? { ...m, altText: setLocalized(m.altText, editLocale, value) } : m))} />
                    <button type="button" className={styles.remove} onClick={() => updateMedia((media) => media.filter((_, i) => i !== index))}>حذف تصویر</button>
                  </div>
                ) : null)}
                <button disabled={busy || draft.media.filter((m) => m.scope === "ROOM_CATEGORY" && m.categorySlug === category.slug).length >= 30} onClick={() => addCategoryMedia(category.slug)}>+ افزودن تصویر برای {category.slug}</button>
              </article>
            ))}
          </>
        )}
        <div className={styles.footerBar}><span>پس از ذخیره، برای ارسال نسخه ثبت‌شده از بخش گردش کار استفاده کنید.</span><button className={styles.primary} disabled={busy || !draft} onClick={() => void saveAndPublish()}>{busy ? "در حال انجام…" : "ذخیره و انتشار"}</button></div>
      </div>
      <div className={styles.workflow}>
        <h2>گردش کار</h2>
        <p className={styles.muted}>نسخه انتخاب‌شده: {selected ? `شماره ${selected.revisionNumber}` : "هیچ‌کدام"}</p>
        {selected && <span className={styles.workflowStatus}>{statusFa[selected.status]}</span>}
        <label className={styles.field}><span>یادداشت بررسی یا دلیل لغو</span><textarea value={note} maxLength={1000} onChange={(event) => setNote(event.target.value)} rows={3} placeholder="اختیاری" /></label>
        <button disabled={busy || !selected || selected.status !== "DRAFT" || hasUnsavedChanges} onClick={submitRevision}>ارسال برای بررسی</button>
        {isAdmin && <>
          <button disabled={busy || !selected || selected.status !== "IN_REVIEW"} onClick={() => decideRevision("APPROVED")}>تأیید نسخه</button>
          <button disabled={busy || !selected || selected.status !== "IN_REVIEW"} onClick={() => decideRevision("REJECTED")}>رد نسخه</button>
          <button className={styles.primary} disabled={busy || !selected || selected.status !== "APPROVED" || Boolean(activePublication)} onClick={publishRevision}>انتشار نسخه تأییدشده</button>
          {activePublication && <button className={styles.danger} disabled={busy} onClick={revokePublication}>لغو انتشار فعلی</button>}
        </>}
      </div>
    </section>
  );
}