"use client";

import { useState } from "react";
import { appFetch } from "@/lib/app-base-path";
import { Button } from "@/components/ui/button";

const copy = {
  en: ["Download PDF", "Print document", "Preparing document…", "Document unavailable. Please try again."],
  fa: ["دریافت PDF", "چاپ سند", "در حال آماده‌سازی سند…", "سند در دسترس نیست. دوباره تلاش کنید."],
  ar: ["تنزيل PDF", "طباعة المستند", "جارٍ إعداد المستند…", "المستند غير متاح. حاول مجدداً."],
} as const;

export function HotelDocumentActions({ reservationId, locale }: { reservationId: string; locale: string }) {
  const words = copy[locale === "en" || locale === "ar" ? locale : "fa"];
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function open(format: "pdf" | "html") {
    const popup = format === "html" ? window.open("", "_blank") : null;
    if (format === "html" && !popup) { setMessage(words[3]); return; }
    if (popup) popup.opener = null;
    setBusy(true); setMessage(words[2]);
    try {
      const response = await appFetch("/api/hotel/v1/documents", {
        method: "POST", cache: "no-store", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "owned", reservationId, locale: locale === "en" || locale === "ar" ? locale : "fa", format }),
      });
      if (!response.ok) throw new Error("Document unavailable");
      if (popup) {
        const html = await response.text();
        popup.document.open(); popup.document.write(html); popup.document.close();
        await Promise.race([
          Promise.all([popup.document.fonts.ready, ...Array.from(popup.document.images, image => image.decode().catch(() => undefined))]),
          new Promise(resolve => setTimeout(resolve, 3000)),
        ]);
        popup.focus(); popup.print();
      } else {
        const url = URL.createObjectURL(await response.blob());
        const link = document.createElement("a");
        link.href = url;
        link.download = /filename="([A-Za-z0-9_-]+\.pdf)"/i.exec(response.headers.get("Content-Disposition") || "")?.[1] || "hotel-booking.pdf";
        document.body.append(link); link.click(); link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      }
      setMessage("");
    } catch { if (popup && !popup.closed) popup.close(); setMessage(words[3]); }
    finally { setBusy(false); }
  }
  return <div className="space-y-2"><div className="flex flex-wrap gap-2">
    <Button type="button" variant="outline" disabled={busy} onClick={() => void open("pdf")}>{words[0]}</Button>
    <Button type="button" variant="outline" disabled={busy} onClick={() => void open("html")}>{words[1]}</Button>
  </div><p role="status" aria-live="polite" className="text-sm">{message}</p></div>;
}
