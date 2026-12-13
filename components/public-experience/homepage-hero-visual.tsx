"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { getBusinessShowcaseSamples } from "@/lib/public-experience/business-showcase";

const DESKTOP_PREVIEW_WIDTH = 1280;
const DESKTOP_PREVIEW_HEIGHT = 884;

export function HomepageHeroVisual({ locale }: { locale: string }) {
  const samples = useMemo(
    () => getBusinessShowcaseSamples(locale === "en" || locale === "ar" ? locale : "fa").filter(sample => sample.id !== "cafe-leo"),
    [locale],
  );
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [reduced, setReduced] = useState(true);
  const labels = locale === "en" ? { title: "Real businesses on Bazarbaaz", pause: "Pause slideshow", play: "Play slideshow", preview: "Desktop preview", slide: "Choose example" } : locale === "ar" ? { title: "أعمال حقيقية على بازارباز", pause: "إيقاف العرض", play: "تشغيل العرض", preview: "معاينة سطح المكتب", slide: "اختيار المثال" } : { title: "کسب‌وکارهای واقعی در بازارباز", pause: "توقف نمایش خودکار", play: "پخش خودکار", preview: "پیش‌نمایش دسکتاپ", slide: "انتخاب نمونه" };
  const previewContainer = useRef<HTMLDivElement>(null);
  const [previewScale, setPreviewScale] = useState(0.4);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    const container = previewContainer.current;
    if (!container) return;
    const updateScale = () => setPreviewScale(container.clientWidth / DESKTOP_PREVIEW_WIDTH);
    const observer = new ResizeObserver(updateScale);
    observer.observe(container);
    updateScale();
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (paused || hovered || focused || reduced) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setActive(value => (value + 1) % samples.length);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [paused, hovered, focused, reduced, samples]);
  const sample = samples[active];
  return (
    <section aria-label={labels.title} aria-roledescription="carousel" className="mx-auto w-full max-w-2xl overflow-hidden rounded-2xl border bg-card shadow-2xl" onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)} onFocusCapture={() => setFocused(true)} onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}>
      <div className="flex items-center justify-between border-b bg-muted/50 px-4 py-3"><span className="text-sm font-semibold">{labels.title}</span><span aria-hidden="true" className="flex gap-1.5"><i className="h-2 w-2 rounded-full bg-primary/30" /><i className="h-2 w-2 rounded-full bg-primary/50" /><i className="h-2 w-2 rounded-full bg-primary" /></span></div>
      <div ref={previewContainer} className="relative aspect-[1100/760] overflow-hidden bg-muted">
        <iframe
          key={sample.id}
          src={sample.previewPath.startsWith("/") ? `/${locale}${sample.previewPath}` : sample.previewPath}
          title={`${sample.name} — ${labels.preview}`}
          width={DESKTOP_PREVIEW_WIDTH}
          height={DESKTOP_PREVIEW_HEIGHT}
          loading="lazy"
          sandbox={sample.previewPath.startsWith("https://") ? "allow-scripts allow-same-origin" : "allow-scripts"}
          referrerPolicy="strict-origin-when-cross-origin"
          tabIndex={-1}
          aria-hidden="true"
          className="pointer-events-none absolute left-0 top-0 origin-top-left border-0 bg-background"
          style={{ transform: `scale(${previewScale})` }}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t p-4"><span className="text-sm font-bold">{sample.name}</span><button type="button" onClick={() => setPaused(value => !value)} aria-pressed={paused} className="rounded-lg border px-3 py-2 text-xs hover:bg-accent">{paused ? labels.play : labels.pause}</button></div>
      <div className="flex flex-wrap gap-2 px-4 pb-4" aria-label={labels.slide}>{samples.map((item, index) => <button type="button" key={item.id} onClick={() => { setActive(index); setPaused(true); }} aria-pressed={index === active} className={`rounded-full border px-3 py-2 text-xs transition ${index === active ? "bg-primary text-primary-foreground" : "hover:bg-accent"}`}>{item.name}</button>)}</div>
    </section>
  );
}
