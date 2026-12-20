"use client";
import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { HotelStayRequests } from "./hotel-stay-requests";

export function HotelRequestReception({ organizationId, propertyId, locale, canConfigure, operationalMode = null, showGuestPortal = true, demoGuestUrl = null }: { organizationId: string; propertyId: string; locale: string; canConfigure: boolean; operationalMode?: "DISABLED" | "REQUEST_ONLY" | "RESERVATION" | null; showGuestPortal?: boolean; demoGuestUrl?: string | null }) {
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [mode, setMode] = useState(operationalMode);
  const [confirmApproval, setConfirmApproval] = useState(false);
  const [confirmDisable, setConfirmDisable] = useState(false);
  const [approved, setApproved] = useState("");
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const approvalText = locale === "en"
    ? { action: "Enable reservations and approve eligible availability", detail: "This enables reservation mode and approves all existing linked room types, rates and cancellation policies usable for the selected dates. It does not change prices or policies.", confirm: "Confirm all eligible approvals", cancel: "Cancel", done: "Reservation mode enabled. Approved room types / rates / policies", start: "Verification check-in", end: "Verification check-out", skipped: "Skipped invalid links / unavailable / invalid prices or policies" }
    : locale === "ar"
      ? { action: "تفعيل الحجوزات واعتماد التوافر المؤهل", detail: "يفعّل وضع الحجز ويعتمد أنواع الغرف والأسعار وسياسات الإلغاء المرتبطة والصالحة للتواريخ المحددة. لا تتغير الأسعار أو السياسات.", confirm: "تأكيد جميع الاعتمادات المؤهلة", cancel: "إلغاء", done: "تم تفعيل الحجز. أنواع الغرف / الأسعار / السياسات المعتمدة", start: "تاريخ الوصول للتحقق", end: "تاريخ المغادرة للتحقق", skipped: "الروابط غير الصالحة / غير المتاحة / الأسعار أو السياسات غير الصالحة" }
      : { action: "فعال‌سازی رزرو و تأیید موارد واجد شرایط", detail: "حالت رزرو فعال می‌شود و همه انواع اتاق، نرخ‌ها و سیاست‌های لغو مرتبط و قابل استفاده در تاریخ‌های انتخابی تأیید می‌شوند. قیمت و سیاست‌ها تغییر نمی‌کنند.", confirm: "تأیید همه موارد واجد شرایط", cancel: "انصراف", done: "حالت رزرو فعال شد. انواع اتاق / نرخ / سیاست تأییدشده", start: "تاریخ ورود برای بررسی", end: "تاریخ خروج برای بررسی", skipped: "پیوند نامعتبر / نبود ظرفیت / قیمت یا سیاست نامعتبر" };
  const t = locale === "en" ? { title: "Guest request settings", open: "Open guest request page", demoTitle: "Damoon booking demonstration", demo: "Open the guest booking demo", enable: "Enable coordination requests", disable: "Disable coordination requests", error: "Configuration failed." }
    : locale === "ar" ? { title: "إعدادات طلبات الإقامة", open: "فتح صفحة طلب الضيف", demoTitle: "عرض حجز دامون", demo: "فتح عرض الحجز للضيف", enable: "تفعيل طلبات التنسيق", disable: "إيقاف طلبات التنسيق", error: "تعذر تحديث الإعدادات." }
    : { title: "تنظیم درخواست اقامت", open: "مشاهده صفحه درخواست مهمان", demoTitle: "نمایش رزرو دامون", demo: "مشاهده رزرو آزمایشی مهمان", enable: "فعال‌سازی درخواست اقامت", disable: "غیرفعال‌سازی درخواست اقامت", error: "به‌روزرسانی تنظیمات ناموفق بود." };
  const disableText = locale === "en"
    ? { title: "Disable requests for this property?", detail: "This switches the whole property out of reservation mode and stops new guest requests. Existing requests and reservations remain.", confirm: "Disable for this property", action: "Disable reservations and requests", cancel: "Cancel" }
    : locale === "ar"
      ? { title: "إيقاف الطلبات لهذه المنشأة؟", detail: "سيؤدي ذلك إلى إيقاف وضع الحجز للمنشأة بالكامل ومنع طلبات الضيوف الجديدة. تبقى الطلبات والحجوزات الحالية.", confirm: "الإيقاف لهذه المنشأة", action: "إيقاف الحجوزات والطلبات", cancel: "إلغاء" }
      : { title: "درخواست‌ها برای این ملک غیرفعال شوند؟", detail: "این کار حالت رزرو را برای کل ملک غیرفعال می‌کند و جلوی درخواست‌های جدید مهمانان را می‌گیرد. درخواست‌ها و رزروهای موجود باقی می‌مانند.", confirm: "غیرفعال‌سازی برای این ملک", action: "غیرفعال‌سازی رزرو و درخواست‌ها", cancel: "انصراف" };
  async function configure(mode: "DISABLED" | "REQUEST_ONLY") {
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/organizations/${encodeURIComponent(organizationId)}/hotels/${encodeURIComponent(propertyId)}/stay-requests`, { method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode }) });
      if (!response.ok) throw new Error(t.error);
      setMode(mode);
      setApproved("");
      setConfirmApproval(false);
      setVersion(value => value + 1);
    } catch { setError(t.error); } finally { setBusy(false); }
  }
  async function approveAvailability() {
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/organizations/${encodeURIComponent(organizationId)}/hotels/${encodeURIComponent(propertyId)}/reservations`, {
        method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "RESERVATION", approveAvailability: true, approveAllEligible: true, checkIn, checkOut }),
      });
      if (!response.ok) throw new Error(t.error);
      setMode("RESERVATION");
      setConfirmApproval(false);
      const result = await response.json() as { approved: { roomTypes: number; ratePlans: number; policies: number }; skipped: { invalidLink: number; unavailable: number; invalidPriceOrPolicy: number } };
      setApproved(`${approvalText.done}: ${result.approved.roomTypes} / ${result.approved.ratePlans} / ${result.approved.policies}. ${approvalText.skipped}: ${result.skipped.invalidLink} / ${result.skipped.unavailable} / ${result.skipped.invalidPriceOrPolicy}.`);
    } catch { setError(t.error); } finally { setBusy(false); }
  }
  return <section className="scroll-mt-24 space-y-3 rounded-xl border p-4" id="hotel-request-reception">
    <h2 className="font-semibold">{demoGuestUrl ? t.demoTitle : t.title}</h2>
    {demoGuestUrl ? <a className="inline-flex min-h-11 items-center rounded-md bg-primary px-4 py-2 font-medium text-primary-foreground hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" href={demoGuestUrl} target="_blank" rel="noopener noreferrer">{t.demo}</a> : <>
      <Link className="underline" href={`/${locale}/hotel/${encodeURIComponent(organizationId)}/${encodeURIComponent(propertyId)}`}>{t.open}</Link>
      {canConfigure && mode !== null ? <div className="flex flex-wrap gap-2">
        {mode === "DISABLED" ? <Button disabled={busy} onClick={() => void configure("REQUEST_ONLY")}>{t.enable}</Button> : null}
        {mode !== "DISABLED" ? <Button disabled={busy} variant="outline" onClick={() => mode === "RESERVATION" ? setConfirmDisable(true) : void configure("DISABLED")}>{mode === "RESERVATION" ? disableText.action : t.disable}</Button> : null}
      </div> : null}
    </>}
    <AlertDialog open={confirmDisable} onOpenChange={setConfirmDisable}>
      <AlertDialogContent>
        <AlertDialogTitle>{disableText.title}</AlertDialogTitle>
        <AlertDialogDescription>{disableText.detail}</AlertDialogDescription>
        <div className="flex flex-wrap gap-2">
          <AlertDialogCancel>{disableText.cancel}</AlertDialogCancel>
          <Button disabled={busy} variant="destructive" onClick={() => { setConfirmDisable(false); void configure("DISABLED"); }}>{disableText.confirm}</Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
    {canConfigure && mode === "REQUEST_ONLY" ? <div className="space-y-2">
      {confirmApproval ? <>
        <p>{approvalText.detail}</p>
        <label className="grid gap-1">{approvalText.start}<input type="date" value={checkIn} onChange={event => setCheckIn(event.target.value)} /></label>
        <label className="grid gap-1">{approvalText.end}<input type="date" value={checkOut} min={checkIn || undefined} onChange={event => setCheckOut(event.target.value)} /></label>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy || !checkIn || !checkOut || checkOut <= checkIn} onClick={() => void approveAvailability()}>{approvalText.confirm}</Button>
          <Button disabled={busy} variant="outline" onClick={() => setConfirmApproval(false)}>{approvalText.cancel}</Button>
        </div>
      </> : <Button disabled={busy} onClick={() => { setError(""); setConfirmApproval(true); }}>{approvalText.action}</Button>}
    </div> : null}
    {approved ? <p role="status">{approved}</p> : null}
    {error ? <p role="alert">{error}</p> : null}
    {showGuestPortal ? <HotelStayRequests key={`${organizationId}:${propertyId}:${version}`} organizationId={organizationId} propertyId={propertyId} locale={locale} initialStay={{ checkIn: "", checkOut: "", adults: 1, childAges: [] }} /> : null}
  </section>;
}
