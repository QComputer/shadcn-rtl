"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";

export function HotelTrackingCodeSettings({ organizationId, propertyId, locale, initialLength }: {
  organizationId: string; propertyId: string; locale: string; initialLength: number;
}) {
  const [length, setLength] = useState(initialLength);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const text = locale === "en" ? {
    title: "Tracking code length", detail: "Applies to new requests. Private tracking links remain required for access.", save: "Save", done: "Saved.", error: "Could not save settings.",
  } : locale === "ar" ? {
    title: "طول رمز التتبع", detail: "ينطبق على الطلبات الجديدة. يلزم رابط التتبع الخاص للوصول.", save: "حفظ", done: "تم الحفظ.", error: "تعذر حفظ الإعدادات.",
  } : {
    title: "طول کد پیگیری", detail: "برای درخواست‌های جدید اعمال می‌شود. دسترسی همچنان به پیوند خصوصی پیگیری نیاز دارد.", save: "ذخیره", done: "ذخیره شد.", error: "ذخیره تنظیمات ناموفق بود.",
  };
  async function save() {
    setBusy(true); setMessage("");
    try {
      const response = await fetch(`/api/organizations/${encodeURIComponent(organizationId)}/hotels/${encodeURIComponent(propertyId)}/tracking-code-settings`, {
        method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trackingCodeLength: length }),
      });
      if (!response.ok) throw new Error();
      const result = await response.json() as { trackingCodeLength: number };
      setLength(result.trackingCodeLength); setMessage(text.done);
    } catch { setMessage(text.error); } finally { setBusy(false); }
  }
  return <section className="space-y-3 rounded-xl border p-4">
    <h2 className="font-semibold">{text.title}</h2><p>{text.detail}</p>
    <label className="flex items-center gap-3">{text.title}
      <select className="rounded border bg-background p-2" value={length} disabled={busy} onChange={event => { setLength(Number(event.target.value)); setMessage(""); }}>
        {[6, 8, 10, 12].map(value => <option key={value} value={value}>{value}</option>)}
      </select>
    </label>
    <Button disabled={busy} onClick={() => void save()}>{text.save}</Button>
    {message && <p role="status">{message}</p>}
  </section>;
}
