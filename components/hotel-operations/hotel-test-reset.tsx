"use client";

import { useState } from "react";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from "@/components/ui/alert-dialog";

type Preview = { lifecycleCounts: { checkedIn: number; checkedOut: number }; reservations: number; holds: number; requests: number; stayRequests: number; quotes: number; blockers: Record<string, number>; review: string };
const labels = {
  en: { title: "Prelaunch test reset", warning: "Permanently deletes ALL booking, hold, quote and request data for this property. Room types, rates, media and configuration are preserved. Protected financial or unsupported records block the entire operation.", review: "Review reset", confirm: "Type the confirmation shown", execute: "Permanently reset", cancel: "Cancel", blocked: "Reset blocked by protected or unsupported records.", done: "Reset completed.", error: "Operation failed. Review again before retrying.", counts: "Reservations / holds / guest requests / stay requests / quotes", dialog: "Confirm permanent deletion" },
  fa: { title: "بازنشانی آزمایشی پیش از راه‌اندازی", warning: "تمام داده‌های رزرو، نگهداشت، پیشنهاد و درخواست این اقامتگاه برای همیشه حذف می‌شوند. انواع اتاق، نرخ‌ها، رسانه و تنظیمات حفظ می‌شوند. سوابق مالی یا پشتیبانی‌نشده مانع کل عملیات می‌شوند.", review: "بازبینی", confirm: "عبارت تأیید را وارد کنید", execute: "حذف و بازنشانی دائمی", cancel: "انصراف", blocked: "سوابق محافظت‌شده یا پشتیبانی‌نشده مانع بازنشانی هستند.", done: "بازنشانی انجام شد.", error: "عملیات ناموفق بود. دوباره بازبینی کنید.", counts: "رزرو / نگهداشت / درخواست مهمان / درخواست اقامت / پیشنهاد", dialog: "تأیید حذف دائمی" },
  ar: { title: "إعادة ضبط بيانات الاختبار قبل الإطلاق", warning: "تحذف جميع بيانات الحجوزات والحجوزات المؤقتة وعروض الأسعار والطلبات لهذه المنشأة نهائياً. تبقى أنواع الغرف والأسعار والوسائط والإعدادات. تمنع السجلات المالية أو غير المدعومة العملية بأكملها.", review: "مراجعة", confirm: "اكتب عبارة التأكيد", execute: "حذف نهائي", cancel: "إلغاء", blocked: "تمنع السجلات المحمية أو غير المدعومة إعادة الضبط.", done: "اكتملت العملية.", error: "فشلت العملية. راجع مجدداً قبل المحاولة.", counts: "الحجوزات / المؤقتة / طلبات الضيوف / طلبات الإقامة / العروض", dialog: "تأكيد الحذف الدائم" },
};

export function HotelTestReset({ organizationId, propertyId, locale }: { organizationId: string; propertyId: string; locale: string }) {
  const t = labels[locale as keyof typeof labels] ?? labels.en;
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [key, setKey] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const endpoint = `/api/organizations/${encodeURIComponent(organizationId)}/hotels/${encodeURIComponent(propertyId)}/test-reset`;
  const challenge = `RESET ${propertyId}`;
  async function review() {
    setBusy(true); setMessage(""); setPreview(null); setConfirmation("");
    try {
      const response = await fetch(endpoint, { cache: "no-store" });
      if (!response.ok) throw new Error();
      setPreview(await response.json() as Preview); setKey(crypto.randomUUID()); setOpen(true);
    } catch { setMessage(t.error); } finally { setBusy(false); }
  }
  async function reset() {
    if (!preview || confirmation !== challenge || Object.values(preview.blockers).some(Boolean) || busy) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirmation, key, review: preview.review }) });
      if (!response.ok) throw new Error();
      setOpen(false); setPreview(null); setMessage(t.done);
    } catch { setOpen(false); setPreview(null); setMessage(t.error); } finally { setBusy(false); }
  }
  const blocked = preview && Object.values(preview.blockers).some(Boolean);
  return <section className="space-y-3 rounded-lg border p-4" aria-labelledby="hotel-test-reset-title">
    <h1 id="hotel-test-reset-title" className="text-lg font-semibold">{t.title}</h1>
    <p>{t.warning}</p>
    <button type="button" className="rounded border px-3 py-2" disabled={busy} onClick={review}>{t.review}</button>
    <AlertDialog open={open} onOpenChange={setOpen}><AlertDialogContent className="max-w-lg space-y-3">
      <AlertDialogTitle>{t.dialog}</AlertDialogTitle>
      <AlertDialogDescription>{t.warning}</AlertDialogDescription>
      {preview && <><p>{t.counts} — {preview.reservations} / {preview.holds} / {preview.requests} / {preview.stayRequests} / {preview.quotes}</p>
        <p>{locale === "fa" ? "ورود ثبت‌شده / خروج ثبت‌شده" : locale === "ar" ? "تم الوصول / المغادرة" : "Checked in / checked out"} — {preview.lifecycleCounts.checkedIn} / {preview.lifecycleCounts.checkedOut}</p>
        {blocked ? <p role="alert">{t.blocked} {Object.entries(preview.blockers).filter(([, count]) => count > 0).map(([name, count]) => `${name}: ${count}`).join(" · ")}</p> : <label className="block">{t.confirm} <code dir="ltr">{challenge}</code><input className="block w-full rounded border p-2" value={confirmation} onChange={event => setConfirmation(event.target.value)} autoComplete="off" /></label>}
      </>}
      <div className="flex gap-2"><AlertDialogCancel disabled={busy}>{t.cancel}</AlertDialogCancel>
        <button type="button" className="rounded bg-destructive px-3 py-2 text-destructive-foreground disabled:opacity-50" disabled={!!blocked || confirmation !== challenge || busy} onClick={reset}>{t.execute}</button></div>
    </AlertDialogContent></AlertDialog>
    {message && <p role="status">{message}</p>}
  </section>;
}
