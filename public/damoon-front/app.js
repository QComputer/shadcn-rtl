import { galleryForLocale, localeForPath, normalizePath, pageForPath, siteForLocale, roomForLocale, roomForPath } from "./content.js";
import { damoonPhysicalCategorySummary } from "./real-accommodation-data.js";
import { applyPublishedAccommodationCatalog, applyPublishedResponsiveImage, applyRoomTypeMedia, renderAccommodation, resolveMediaAlt, wireAccommodation } from "./accommodation.js";
import { renderHospitality } from "./hospitality.js";
import { renderDamoonAttractionsPage, mountDamoonAttractionsPage } from "./damoon-attractions-view.js";
import { renderDamoonAttractionDetailPage } from "./damoon-attractions-detail-view.js";
import { renderDamoonMap, mountDamoonMaps, hotelMapUrl } from "./damoon-leaflet-maps.js";
import { validateStayRange, todayLocalISO, jalaliAccessibleDay } from "./calendar.js";
import translations from "./translations.js";
import { readDamoonAppearance, applyDamoonAppearance, damoonBrandAssetUrl } from "./themes.js";
import { mountBooking, readStaySelection } from "./booking.js";
import { getDamoonReservationPageCopy } from "./booking-activation.js";
import { parseChildAges, withStaySelection, createIdempotencyKey } from "./booking-flow.js";
import { allowedVirtualTourUrl, DAMOON_VTOUR_COPY, publishedDamoonTours, tourViewerMarkup } from "./virtual-tour.js";

const root = document.querySelector("#app");
if (!root) throw new Error("Damoon app mount #app was not found");

const safeText = (value = "") => String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

/** Accepts every public image URL shape the homepage-media API can return:
 *  canonical tenant disk (/api/media/{org}/tenants/{org}/uploads/{file}),
 *  legacy (/uploads/{file}), and Vercel public Blob (https://*.public.blob.vercel-storage.com/...).
 *  The backend already enforces tenant/org eligibility; this keeps the frontend from
 *  rejecting eligible images it receives. */
function isEligibleHomepageMediaSrc(src) {
  if (typeof src !== "string" || !src) return false;
  const parts = src.split("/");
  if (parts.length === 8 && parts[0] === "" && parts[1] === "api" && parts[2] === "media") {
    const [, , , routeOrg, tenants, keyOrg, uploads, filename] = parts;
    if (!routeOrg || !keyOrg || !filename) return false;
    if (encodeURIComponent(routeOrg) !== routeOrg || encodeURIComponent(keyOrg) !== keyOrg || encodeURIComponent(filename) !== filename) return false;
    return routeOrg === keyOrg && tenants === "tenants" && uploads === "uploads";
  }
  if (src.startsWith("/uploads/") && src.length > 9) return true;
  try {
    const url = new URL(src);
    return url.protocol === "https:" && url.hostname.endsWith(".public.blob.vercel-storage.com");
  } catch {
    return false;
  }
}
let locale = "fa";
let site;
let gallery;
let ui;
let publishedPropertyGallery = null;
// Operational homepage media, read from /api/hotel/v1/homepage-media. It is owned by the
// hotel property and never depends on Website Studio revisions or publication.
let publishedHomepageMedia = null;
let homepageHeroMedia = { desktop: [], mobile: [] };
let homepageGalleryMedia = [];
let homepageHeroTours = [];
let homepageMiddleTourUrl = null;
let homepageIntervalSeconds = 10;
let bundledHeroPicture = null;
let bundledHeroCaptionHidden = true;
let homeSlideIndex = 0;
let homepageToursCleanup = null;
// Operational unified hotel gallery, read from /api/hotel/v1/gallery. Single authoritative
// source for the landing-page middle carousel, landing-page gallery and dedicated gallery page.
let publishedHotelGallery = null;
// Operational virtual-tour page hero media, read from /api/hotel/v1/virtual-tour-hero-media.
let publishedVirtualTourHeroMedia = null;
let virtualTourHeroMedia = { desktop: [], mobile: [] };
let virtualTourAltController = new AbortController();
let virtualTourHeroTourUrls = [];
let virtualTourHeroIntervalSeconds = 10;
const faUI = {
  skipToMain: "رفتن به محتوای اصلی", mainMenu: "منوی اصلی", mobileMenu: "منوی موبایل", appearanceSettings: "تنظیم ظاهر سایت", choosePalette: "انتخاب رنگ‌بندی", contactHotel: "تماس با هتل", openMenu: "بازکردن منو", closeMenu: "بستن منو", footerLinks: "پیوندهای پایانی", breadcrumb: "مسیر صفحه", detailsMore: "جزئیات بیشتر", generalHotel: "هتل دامون", additionalInformation: "اطلاعات بیشتر", coordinateWithHotel: "هماهنگی با هتل", pageNotFound: "این صفحه پیدا نشد", pageNotFoundText: "ممکن است نشانی صفحه تغییر کرده باشد.", backHome: "بازگشت به خانه", reception: "پذیرش", callReception: "تماس با پذیرش", directions: "مسیریابی روی نقشه", checkIn: "ورود", checkOut: "خروج", guests: "مهمانان", room: "اتاق", rooms: "اتاق‌ها", restaurant: "اطلاعات پذیرایی", cafe: "پذیرایی در اتاق", facilities: "خدمات مهمانان", gallery: "گالری", aboutDamoon: "دربارهٔ دامون", contact: "تماس", policies: "قوانین و حریم خصوصی", virtualTour: "تور مجازی", conceptImage: "تصویر مفهومی", conceptGallery: "گالری مفهومی", referenceImages: "تصاویر مرجع", zoomConceptImage: "بزرگ‌نمایی تصویر مفهومی", closeImageViewer: "بستن نمایش تصویر", previousImage: "تصویر قبلی", nextImage: "تصویر بعدی", imageNotActual: "تصویر مفهومی؛ عکس واقعی هتل نیست.", imageCount: "{current} از {total}", viewLink: "پیوند را ببینید", colorPalette: "رنگ‌بندی", switchToDark: "رفتن به تم تیره", switchToLight: "رفتن به تم روشن", footerReception: "پذیرش", noscript: "برای نمایش این نسخهٔ در حال تکمیل، جاوااسکریپت مرورگر را فعال کنید.", homeSubtitle: "اقامت در دامون", homeLead: "هتل دامون در شهرکرد ۳۱ واحد اقامتی دارد. برای برنامه‌ریزی اقامت با پذیرش هماهنگ کنید.", homeShortcuts: "دسترسی سریع", roomSpaces: "فضاهای اقامت", restaurantShort: "اطلاعات پذیرایی", tourShort: "گشت‌وگذار در فضاها", calmStay: "برای اقامتی آرام و لحظه‌هایی خوش", homeIntro: "هتل دامون در شهرکرد میزبان مهمانان و برنامه‌های اقامت شماست. برای هماهنگی با پذیرش در تماس باشید.", aboutMore: "بیشتر دربارهٔ هتل", accommodationSpaces: "فضاهای اقامت", aPlaceToRest: "جایی برای آسودن", browseRooms: "گروه‌های اقامتی هتل دامون را ببینید و برای انتخاب متناسب با برنامه‌تان هماهنگ کنید.", conceptCaption: "تصویر مفهومی", viewSpaces: "مشاهدهٔ فضاها", forYourStay: "برای اقامت شما", hotelSpaces: "فضاهای هتل", planYourStay: "برای برنامه‌ریزی اقامت", contactCoordination: "برای هماهنگی با هتل در تماس باشید", homeEyebrow: "اقامتی آرام در شهرکرد", guestComfort: "آسایش مهمانان", unitCount: "۳۱ واحد اقامتی", checkInLabel: "ورود", checkOutLabel: "خروج", notFound: "این صفحه پیدا نشد", notFoundText: "ممکن است نشانی صفحه تغییر کرده باشد.", paletteNames: { hermes: "کرم و نارنجی", forest: "سبز روشن و طبیعی", wood: "قهوه‌ای چوبی" },
};

function prefixFor(localeCode = locale) {
  if (localeCode !== "fa") return `/${localeCode}`;
  return /^\/fa(?:\/|$)/.test(window.location.pathname) ? "/fa" : "";
}
const routeHref = (href) => `${prefixFor()}${href === "/" ? "/" : href}`;
function guestDashboardHref() {
  const href = routeHref("/hotel-reservations/guest");
  const brand = document.documentElement.dataset.brand;
  if (brand !== "A" && brand !== "D") return href;
  return `${href}?brand=${encodeURIComponent(brand)}`;
}
function stayHref(href) {
  const target = withStaySelection(new URL(routeHref(href), window.location.origin), readStaySelection());
  const room = roomForPath(normalizePath(window.location.pathname), locale)?.slug;
  if (room && normalizePath(target.pathname) === '/contact' && !target.searchParams.has('room')) target.searchParams.set('room', room);
  return target.pathname + target.search + target.hash;
}
const link = (href, label, className = "") => `<a class="${className}" href="${stayHref(href)}">${safeText(label)}</a>`;
const homeTextLink = (href, label) => `<a class="text-link" href="${safeText(stayHref(href))}">${safeText(label)}<span class="home-inline-arrow" aria-hidden="true"></span></a>`;
function languageHref(code) {
  const path = normalizePath(window.location.pathname);
  const prefix = code === "fa" ? "" : `/${code}`;
  const url = withStaySelection(new URL(`${prefix}${path === "/" ? "/" : path}${window.location.search}${window.location.hash}`, window.location.origin), readStaySelection());
  return url.pathname + url.search + url.hash;
}

function appearanceStorage() {
  try { return window.localStorage; } catch { return undefined; }
}
function setTheme(theme) {
  return applyDamoonAppearance(document.documentElement.dataset.brand, theme, document, appearanceStorage());
}
function updateThemeButton(theme) {
  const button = document.querySelector("[data-theme-toggle]");
  if (button) {
    button.setAttribute("aria-label", theme === "dark" ? ui.switchToLight : ui.switchToDark);
    button.setAttribute("aria-pressed", String(theme === "dark"));
    button.innerHTML = theme === "dark"
      ? '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M20.2 15.3A8.6 8.6 0 0 1 8.7 3.8 8.7 8.7 0 1 0 20.2 15.3Z"/></svg>';
  }
}

function languageSwitcher() {
  const choices = [["fa", "فارسی"], ["en", "English"], ["ar", "العربية"]];
  const current = choices.find(([code]) => code === locale) || choices[0];
  const label = locale === "en" ? `Site language: ${current[1]}` : locale === "ar" ? `لغة الموقع: ${current[1]}` : `زبان سایت: ${current[1]}`;
  return `<details class="language-switcher"><summary aria-label="${safeText(label)}"><span lang="${current[0]}">${current[1]}</span><span aria-hidden="true">⌄</span></summary><div class="language-switcher__options">${choices.map(([code, name]) => `<a href="${safeText(languageHref(code))}" lang="${code}" hreflang="${code}"${locale === code ? ' aria-current="page"' : ""}>${name}</a>`).join("")}</div></details>`;
}

function header(path) {
  const myStayLabel = locale === "fa" ? "اقامت من" : locale === "ar" ? "إقامتي" : "My stay";
  const navItems = [...site.nav.filter(([href]) => href !== "/hotel-reservations/guest"), ["/hotel-reservations/guest", myStayLabel]];
  const nav = navItems.map(([href, label]) => {
    const active = href === path || (href === "/rooms" && path.startsWith("/rooms/")) || (href === "/attractions" && path.startsWith("/attractions/"));
    const target = href === "/hotel-reservations/guest" ? guestDashboardHref() : stayHref(href);
    return `<a class="site-nav__link${active ? " is-active" : ""}" href="${safeText(target)}"${active ? ' aria-current="page"' : ""}>${safeText(label)}</a>`;
  }).join("");
  const brandLabel = locale === "fa" ? `${site.name}، صفحهٔ اصلی` : `${site.name}, home`;
  const brandLabels = locale === "fa" ? { group: "انتخاب هویت بصری", A: "A — میراث", D: "D — مینیمال ممتاز" } : locale === "ar" ? { group: "اختيار الهوية البصرية", A: "A — تراثي", D: "D — بسيط فاخر" } : { group: "Choose a brand direction", A: "A — Heritage", D: "D — Premium Minimal" };
  return `<a class="skip-link" href="#main">${safeText(ui.skipToMain)}</a>
    <header class="site-header">
      <div class="site-header__inner">
        <a class="brand" href="${stayHref("/")}" aria-label="${safeText(brandLabel)}">
          <img class="brand__logo" data-damoon-logo src="${damoonBrandAssetUrl(document.documentElement.dataset.brand || "A", document.documentElement.dataset.mode || "light", "logo.svg")}" alt="" width="168" height="56"><span class="brand__text"><strong>${safeText(site.name)}</strong><small>${locale === "fa" ? "هتل و اقامت" : locale === "ar" ? "فندق وإقامة" : "Hotel and accommodation"} · ${safeText(site.city)}</small></span>
        </a>
        <nav class="site-nav" aria-label="${safeText(ui.mainMenu)}">${nav}</nav>
        <div class="site-header__actions">
          ${languageSwitcher()}
          <div class="theme-controls" id="theme-controls" role="group" aria-label="${safeText(ui.appearanceSettings)}">
            <div class="brand-switcher" role="group" aria-label="${safeText(brandLabels.group)}">
              <button class="brand-choice" type="button" data-brand-choice="A" aria-label="${safeText(brandLabels.A)}" aria-pressed="false">A</button>
              <button class="brand-choice" type="button" data-brand-choice="D" aria-label="${safeText(brandLabels.D)}" aria-pressed="false">D</button>
            </div>
            <button class="theme-toggle" type="button" data-theme-toggle aria-label="${safeText(ui.switchToDark)}" aria-pressed="false"><span aria-hidden="true">◐</span></button>
          </div>
          <button class="menu-toggle" type="button" aria-label="${safeText(ui.openMenu)}" aria-expanded="false" aria-controls="mobile-menu" data-menu-toggle><span></span><span></span></button>
        </div>
      </div>
      <nav id="mobile-menu" class="mobile-menu" aria-label="${safeText(ui.mobileMenu)}" hidden>${nav}</nav>
    </header>`;
}

function footer() {
  const attractionsLabel = locale === "fa" ? "دیدنی‌های نزدیک" : locale === "ar" ? "معالم قريبة" : "Nearby attractions";
  const myStayLabel = locale === "fa" ? "اقامت من" : locale === "ar" ? "إقامتي" : "My stay";
  const footerLinks = [["/rooms", ui.rooms], ["/attractions", attractionsLabel], ["/facilities", ui.facilities], ["/gallery", ui.gallery], ["/about", ui.aboutDamoon], ["/contact", ui.contact], ["/hotel-reservations/guest", myStayLabel], ["/policies", ui.policies], ["/virtual-tour", ui.virtualTour]];
  const alwaysOpen = locale === "fa" ? "هماهنگی با پذیرش" : locale === "ar" ? "التنسيق مع الاستقبال" : "Coordinate with reception";
  return `<footer class="site-footer"><div class="site-footer__main"><div class="site-footer__brand"><img class="site-footer__logo" data-damoon-logo src="${damoonBrandAssetUrl(document.documentElement.dataset.brand || "A", document.documentElement.dataset.mode || "light", "logo.svg")}" alt="" width="144" height="48"><div><strong>${safeText(site.name)}</strong><p>${safeText(site.city)}</p></div></div><p class="site-footer__note">${safeText(site.address)} · ${alwaysOpen}</p><nav class="footer-links" aria-label="${safeText(ui.footerLinks)}">${footerLinks.map(([href, label]) => href === "/hotel-reservations/guest" ? `<a href="${safeText(guestDashboardHref())}">${safeText(label)}</a>` : link(href, label)).join("")}</nav></div><div class="site-footer__bottom"><span>© ${new Date().getFullYear()} ${safeText(site.name)}</span><a href="tel:${site.phone}">${safeText(ui.reception)}: <bdi>${safeText(site.phoneDisplay)}</bdi></a></div></footer>`;
}

function breadcrumb(path, title) {
  if (path === "/") return "";
  return `<nav class="breadcrumb" aria-label="${safeText(ui.breadcrumb)}"><a href="${routeHref("/")}">${safeText(ui.rooms === "Rooms" ? "Home" : locale === "ar" ? "الرئيسية" : locale === "en" ? "Home" : "خانه")}</a><span aria-hidden="true">/</span><span aria-current="page">${safeText(title)}</span></nav>`;
}

function hero(page, path, { skipVisual = false } = {}) {
  const isHome = path === "/";
  const src = isHome ? "/damoon-front/assets/hero-reference-v2.png" : page.image || (path.startsWith("/rooms/") ? "/damoon-front/assets/room-concept-1.webp" : "/damoon-front/assets/gallery-concept-1.webp");
  const note = page.imageNote || (path === "/" ? site.imageNote : ui.imageNotActual);
  const visual = isHome
    ? `<picture><source type="image/webp" srcset="/damoon-front/assets/hero-reference-v2-640.webp 640w, /damoon-front/assets/hero-reference-v2-1280.webp 1280w, /damoon-front/assets/hero-reference-v2-1920.webp 1920w" sizes="(max-width: 760px) 100vw, (max-width: 1400px) 64vw, 896px"><img src="${safeText(src)}" width="2243" height="701" alt="${safeText(note)}" fetchpriority="high" decoding="async"></picture>`
    : `<img src="${safeText(src)}" alt="${safeText(note)}" fetchpriority="high" decoding="async">`;
  const actions = (page.actions || []).map(([href, label], index) => link(href, label, `button ${index ? "button--outline" : "button--primary"}`)).join("");
  const homeActionLabel = locale === "fa" ? "برنامه‌ریزی اقامت" : locale === "ar" ? "خطط لإقامتك" : "Plan your stay";
  const homeAction = `<a class="button button--primary" href="#booking-title">${safeText(homeActionLabel)}<span class="page-hero__arrow" aria-hidden="true"></span></a>`;
  const homeEyebrow = locale === "fa" ? "اقامتی آرام در قلب شهرکرد" : safeText(ui.homeEyebrow);
  return `<section class="page-hero${isHome ? " page-hero--home" : ""}" aria-labelledby="page-title">
    <div class="page-hero__copy">${breadcrumb(path, page.title)}<p class="eyebrow">${isHome ? homeEyebrow : safeText(site.eyebrow)}</p>${page.badge ? `<p class="status-badge">${safeText(page.badge)}</p>` : ""}<h1 id="page-title">${safeText(isHome ? site.name : page.intro || page.title)}</h1>${isHome ? "" : `<p class="page-hero__lead">${safeText(page.text || "")}</p>`}<div class="page-hero__actions">${isHome ? homeAction : actions || link("/contact", ui.coordinateWithHotel, "button button--primary")}</div></div>${skipVisual ? "" : `<figure class="page-hero__visual">${visual}<figcaption>${safeText(note)}</figcaption></figure>`}
  </section>`;
}

function cards(sections = []) {
  if (!sections.length) return "";
  return `<section class="content-section" aria-label="${safeText(ui.additionalInformation)}"><div class="section-heading"><p class="eyebrow">${safeText(ui.generalHotel)}</p><h2>${safeText(ui.detailsMore)}</h2></div><div class="info-grid">${sections.map((item) => `<article class="info-card">${item.image ? `<a class="info-card__image" href="${routeHref(item.link || "/gallery")}" aria-label="${safeText(item.heading)}"><img src="${safeText(item.image)}" alt="${safeText(item.note || ui.imageNotActual)}" loading="lazy"><span class="image-caption">${safeText(item.note || ui.imageNotActual)}</span></a>` : ""}<div class="info-card__body">${item.badge ? `<span class="status-badge">${safeText(item.badge)}</span>` : ""}<h3>${safeText(item.heading)}</h3><p>${safeText(item.text)}</p>${item.link ? link(item.link, item.label || ui.additionalInformation, "text-link") : ""}</div></article>`).join("")}</div></section>`;
}

function homeContent() {
  const roomTiles = damoonPhysicalCategorySummary.map((category) => ({
    ...roomForLocale(category.detailSlug, locale),
    sourceCode: category.code,
    sourceCount: category.count,
    sourceTitle: locale === "fa" ? category.label : locale === "ar" ? category.titleAr : category.titleEn,
    detailSlug: category.detailSlug,
  }));
  const sourceCountLabel = (count) => locale === "fa"
    ? `${new Intl.NumberFormat("fa-IR").format(count)} واحد ثبت‌شده؛ برای موجودی با پذیرش هماهنگ کنید`
    : locale === "ar"
      ? `${new Intl.NumberFormat("ar").format(count)} وحدات مسجلة؛ للاستفسار عن التوفر يرجى التنسيق مع الاستقبال`
      : `${count} listed units · ask reception about availability`;
const isRtl = document.documentElement.dir === "rtl";
  const prevArrow = isRtl ? "›" : "‹";
  const nextArrow = isRtl ? "‹" : "›";
  const slides = gallery.slice(0, 4);
  return `<section class="home-intro" aria-label="${safeText(ui.homeIntro)}"><div class="home-intro__copy"><p class="eyebrow">${safeText(locale === "fa" ? "درباره هتل دامون" : ui.aboutMore)}</p><h2 id="home-intro-title">${safeText(locale === "fa" ? "جایی متعادل برای سفر و آرامش" : ui.calmStay)}</h2><p>${safeText(ui.homeIntro)}</p>${homeTextLink("/about", ui.aboutMore)}</div><div class="home-lobby" aria-label="${safeText(ui.gallery)}"><img data-home-slide src="/damoon-front/assets/lobby-concept.webp" alt="${safeText(ui.imageNotActual)}" loading="lazy"><button type="button" data-home-prev aria-label="${safeText(ui.previousImage)}">${prevArrow}</button><button type="button" data-home-next aria-label="${safeText(ui.nextImage)}">${nextArrow}</button><div class="home-lobby__dots">${slides.map((_, i) => `<button type="button" data-home-dot="${i}" aria-label="${safeText(ui.gallery)} ${i + 1}"${i === 0 ? ' aria-current="true"' : ""}></button>`).join("")}</div></div><div class="home-side"><div class="home-room-list"><h2>${safeText(locale === "fa" ? "اتاق‌ها و سوئیت‌ها" : ui.rooms)}</h2><div class="home-room-list__grid">${roomTiles.map((room) => `<a class="home-source-room" href="${stayHref(`/rooms/${room.detailSlug}`)}" data-home-category="${safeText(room.sourceCode)}" data-accommodation-category="${safeText(room.sourceCode)}" data-damoon-source-category><img src="${room.image}" alt="${safeText(ui.imageNotActual)}" loading="lazy"><span class="home-source-room__concept">${safeText(ui.conceptImage)}</span><strong>${safeText(room.sourceTitle)}<small>${safeText(sourceCountLabel(room.sourceCount))}</small></strong><span class="home-room-tile__link">${safeText(ui.viewSpaces)}<span class="home-inline-arrow" aria-hidden="true"></span></span></a>`).join("")}</div></div><div class="home-features"><span><svg viewBox="0 0 32 40" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M16 38C11 30 2 20 2 14a14 14 0 1 1 28 0c0 6-9 16-14 24Z"/><circle cx="16" cy="14" r="5"/></svg><strong>${safeText(ui.guestComfort)}</strong><small>${safeText(site.city)}</small></span><span><svg viewBox="0 0 40 36" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 29h34M6 25a14 14 0 0 1 28 0H6Zm14-17V4m-5 0h10M2 33h36"/></svg><strong>${safeText(ui.unitCount)}</strong></span><span><svg viewBox="0 0 32 40" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M5 38V2h22v36M1 38h30M12 38V28h8v10M10 8h3m6 0h3M10 14h3m6 0h3M10 20h3m6 0h3"/></svg><strong>${safeText(ui.checkInLabel)} · 14:00</strong><small>${safeText(ui.checkOutLabel)} · 12:00</small></span></div>`;
}

function homeGallerySlides() {
  return publishedHotelGallery?.slice(0, 4) || [];
}

function showHomeGallerySlide(index = homeSlideIndex) {
  const slides = homeGallerySlides();
  const image = document.querySelector("[data-home-slide]");
  if (!image || !slides.length) return;
  homeSlideIndex = ((index % slides.length) + slides.length) % slides.length;
  const item = slides[homeSlideIndex];
  image.src = item.src;
  image.alt = item.alt;
  document.querySelector(".home-lobby")?.classList.toggle("is-live", Boolean(publishedHotelGallery?.length) || homeSlideIndex !== 0);
  document.querySelectorAll("[data-home-dot]").forEach((dot, dotIndex) => dot.toggleAttribute("aria-current", dotIndex === homeSlideIndex));
}

function renderPublishedHomeGallery() {
  const slides = homeGallerySlides();
  const dots = document.querySelector(".home-lobby__dots");
  if (!publishedHotelGallery?.length || !dots) return;
  const lobby = document.querySelector(".home-lobby");
  if (lobby) lobby.hidden = false;
  homeSlideIndex = 0;
  dots.innerHTML = slides.map((_, index) => `<button type="button" data-home-dot="${index}" aria-label="${safeText(ui.gallery)} ${index + 1}"${index === 0 ? ' aria-current="true"' : ""}></button>`).join("");
  document.querySelector(".home-lobby")?.classList.add("is-published-gallery");
  showHomeGallerySlide(0);
}

function activeGalleryItems() {
  return publishedHotelGallery?.length ? publishedHotelGallery : [];
}

function galleryGrid() {
  const images = activeGalleryItems();
  const approved = Boolean(publishedHotelGallery?.length);
  const heading = approved ? ui.gallery : ui.conceptGallery;
  const intro = approved
    ? (locale === "fa" ? "تصاویر تأییدشده‌ای که هتل در نسخهٔ منتشرشدهٔ این صفحه انتخاب کرده است." : locale === "ar" ? "صور معتمدة اختارها الفندق في النسخة المنشورة من هذه الصفحة." : "Approved images selected by the hotel for this published website revision.")
    : (locale === "fa" ? "این تصاویر برای نمایش ترکیب‌بندی هستند؛ هیچ‌کدام عکس واقعی هتل دامون نیستند." : locale === "ar" ? "هذه التصاميم لتوضيح التكوين؛ ولا تمثل صوراً حقيقية لفندق دامون." : "These images illustrate layout and are not actual photographs of Damoon Hotel.");
  if (!images.length) {
    return `<section class="content-section"><div class="section-heading"><p class="eyebrow">${safeText(approved ? ui.gallery : ui.referenceImages)}</p><h2>${safeText(heading)}</h2><p>${safeText(intro)}</p><a class="text-link" href="${routeHref("/virtual-tour")}">${safeText(ui.virtualTour)} ↗</a></div><div class="gallery-grid"><div class="gallery-empty" style="grid-column: 1 / -1; text-align: center; padding: 3rem; color: var(--muted-foreground);"><svg class="lucide lucide-image-off" width="48" height="48" style="margin: 0 auto 1rem; opacity: 0.5;" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><line x1="2" y1="2" x2="22" y2="22"></line><path d="M10.7 10.7H14v3.998"></path><path d="M5.5 19.523A9 9 0 0 1 8.5 5"></path><path d="M17 12.5V5a2 2 0 0 0-2-2H9"></path><path d="M12.5 15H17"></path><path d="M21 11.5V19a2 2 0 0 1-2 2H5.5"></path></svg><p data-i18n="gallery.empty">No gallery images configured for this property.</p></div></div></section>`;
  }
  return `<section class="content-section"><div class="section-heading"><p class="eyebrow">${safeText(approved ? ui.gallery : ui.referenceImages)}</p><h2>${safeText(heading)}</h2><p>${safeText(intro)}</p><a class="text-link" href="${routeHref("/virtual-tour")}">${safeText(ui.virtualTour)} ↗</a></div><div class="gallery-grid">${images.map((image, index) => `<button class="gallery-tile" type="button" data-gallery-index="${index}" aria-label="${safeText(image.alt)}"><img src="${safeText(image.src)}" alt="${safeText(image.alt)}" loading="lazy"></button>`).join("")}</div></section>`;
}

/**
 * Apply the property's operational homepage media. `payload.configured === false` means the
 * property never saved homepage media, so the bundled baseline stays exactly as it is.
 * `configured === true` means the property saved it — including a save that emptied it — so an
 * explicitly cleared hero or gallery never falls back to bundled imagery.
 */
function applyHomepageMedia(payload) {
  if (!payload || typeof payload !== "object") return false;
  const items = Array.isArray(payload.items) ? payload.items : [];
  const valid = items.filter((item) => item && typeof item.src === "string" && isEligibleHomepageMediaSrc(item.src) && typeof item.slot === "string" && Number.isSafeInteger(item.sortOrder) && item.sortOrder >= 0);
  const bySlot = (slot) => valid.filter((item) => item.slot === slot).sort((left, right) => left.sortOrder - right.sortOrder);
  homepageHeroMedia = { desktop: bySlot("HERO_DESKTOP"), mobile: bySlot("HERO_MOBILE") };
  homepageGalleryMedia = bySlot("GALLERY").slice(0, 4);
  homepageHeroTours = Array.isArray(payload.heroTourUrls) ? payload.heroTourUrls.filter((url) => typeof url === "string" && allowedVirtualTourUrl(url)) : [];
  homepageMiddleTourUrl = typeof payload.middleTourUrl === "string" && allowedVirtualTourUrl(payload.middleTourUrl) ? payload.middleTourUrl : null;
  homepageIntervalSeconds = Math.max(2, Math.min(60, Number(payload.heroIntervalSeconds) || 10));
  publishedHomepageMedia = { configured: payload.configured === true };

  const hero = document.querySelector(".page-hero--home .page-hero__visual");
  const heroImage = hero?.querySelector("img");
  if (heroImage && !bundledHeroPicture) {
    bundledHeroPicture = heroImage.parentElement?.cloneNode(true) ?? null;
    bundledHeroCaptionHidden = hero?.querySelector("figcaption")?.hidden ?? true;
  }
  const desktopHero = homepageHeroMedia.desktop[0];
  const mobileHero = homepageHeroMedia.mobile[0];
  const caption = hero?.querySelector("figcaption");
  if (heroImage && desktopHero && applyPublishedResponsiveImage(heroImage, desktopHero, mobileHero, resolveMediaAlt(desktopHero, site.name, locale))) {
    if (caption) caption.hidden = true;
  } else if (publishedHomepageMedia.configured) {
    // Configured without a hero image: the hotel chose its imagery, so keep the site's
    // structure but do not present a bundled photograph as if the hotel had selected it.
    if (caption) caption.hidden = true;
  } else if (heroImage && bundledHeroPicture) {
    heroImage.parentElement?.replaceWith(bundledHeroPicture.cloneNode(true));
    if (caption) caption.hidden = bundledHeroCaptionHidden;
  }

  const gallerySlot = document.querySelector("[data-hospitality-gallery-slot]");
  if (gallerySlot) {
    gallerySlot.innerHTML = galleryGrid();
    wireGalleryTiles(gallerySlot);
  }
  // The operational payload arrives after the page is initially wired.
  wireHomepageTours();
  return true;
}

async function refreshHomepageMedia(activeLocale) {
  try {
    const response = await fetch(`/api/hotel/v1/homepage-media?propertySlug=damoon-hotel`, {
      method: "GET", credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" },
    });
    if (!response.ok) { setHomepageMediaStatus("unavailable"); return; }
    const payload = await response.json();
    if (!payload || !["damoon-hotel", "damoon"].includes(payload.propertySlug) || !Array.isArray(payload.items)) { setHomepageMediaStatus("unavailable"); return; }
    if (locale !== activeLocale) return;
    setHomepageMediaStatus(applyHomepageMedia(payload) ? "applied" : "unchanged");
  } catch {
    setHomepageMediaStatus("unavailable");
  }
}

function setHomepageMediaStatus(state) {
  if (typeof document !== "undefined") document.documentElement.dataset.homepageMedia = state;
}

/**
 * Apply the property's unified hotel gallery from /api/hotel/v1/gallery.
 * `configured === false` means never saved; `configured === true` means saved
 * (including an explicitly emptied gallery).
 */
function applyHotelGallery(payload) {
  if (!payload || typeof payload !== "object") return false;
  const items = Array.isArray(payload.items) ? payload.items : [];
  const valid = items.filter((item) => item && typeof item.src === "string" && isEligibleHomepageMediaSrc(item.src) && typeof item.sortOrder === "number" && Number.isFinite(item.sortOrder));
  valid.sort((left, right) => left.sortOrder - right.sortOrder);
  publishedHotelGallery = valid.map((item) => {
    const md = item.metadata && typeof item.metadata === "object" ? item.metadata : {};
    const altObj = md.altText && typeof md.altText === "object" ? md.altText : {};
    const alt = typeof altObj[locale] === "string" ? altObj[locale] : (typeof altObj.en === "string" ? altObj.en : (typeof altObj.fa === "string" ? altObj.fa : (Object.values(altObj).find((v) => typeof v === "string") || "")));
    return {
      src: item.src,
      alt,
      concept: false,
      metadata: md,
    };
  });
  publishedPropertyGallery = publishedHotelGallery;
  const gallerySlot = document.querySelector("[data-hospitality-gallery-slot]");
  if (publishedHotelGallery.length) {
    renderPublishedHomeGallery();
    if (gallerySlot) {
      gallerySlot.innerHTML = galleryGrid();
      wireGalleryTiles(gallerySlot);
    }
  } else {
    // Explicitly cleared gallery: remove all gallery imagery from landing page.
    publishedPropertyGallery = [];
    const dots = document.querySelector(".home-lobby__dots");
    if (dots) dots.innerHTML = "";
    const lobby = document.querySelector(".home-lobby");
    if (lobby) lobby.hidden = true;
    document.querySelector(".home-lobby")?.classList.remove("is-published-gallery");
    if (gallerySlot) gallerySlot.innerHTML = "";
  }
  if (normalizePath(window.location.pathname) === "/gallery") {
    const section = document.querySelector(".hotel-gallery-page");
    const page = pageForPath("/gallery", locale);
    if (section && page) {
      const template = document.createElement("template");
      template.innerHTML = renderHotelGalleryPage(page, "/gallery");
      const updated = template.content.querySelector(".hotel-gallery-page");
      section.replaceWith(updated);
      wireGalleryTiles(updated);
      wireGalleryCarousel(updated);
    }
  }
  return true;
}

function wireGalleryCarousel(section) {
  const track = section.querySelector(".hotel-gallery__track");
  const slides = [...section.querySelectorAll(".hotel-gallery__slide")];
  if (!track || !slides.length) return;
  let index = 0;
  const select = (next) => {
    index = (next + slides.length) % slides.length;
    slides[index].scrollIntoView({ block: "nearest", inline: "start", behavior: "smooth" });
    section.querySelectorAll("[data-gallery-dot]").forEach((dot, i) => dot.setAttribute("aria-current", String(i === index)));
  };
  section.querySelector("[data-gallery-prev]")?.addEventListener("click", () => select(index - 1));
  section.querySelector("[data-gallery-next]")?.addEventListener("click", () => select(index + 1));
  section.querySelectorAll("[data-gallery-dot]").forEach((dot, i) => dot.addEventListener("click", () => select(i)));
}

async function refreshHotelGallery(activeLocale) {
  try {
    const response = await fetch(`/api/hotel/v1/gallery?propertySlug=damoon-hotel`, {
      method: "GET", credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" },
    });
    if (!response.ok) { setHotelGalleryStatus("unavailable"); return; }
    const payload = await response.json();
    if (!payload || !["damoon-hotel", "damoon"].includes(payload.propertySlug) || !Array.isArray(payload.items)) { setHotelGalleryStatus("unavailable"); return; }
    if (locale !== activeLocale) return;
    setHotelGalleryStatus(applyHotelGallery(payload) ? "applied" : "unchanged");
  } catch {
    setHotelGalleryStatus("unavailable");
  }
}

function setHotelGalleryStatus(state) {
  if (typeof document !== "undefined") document.documentElement.dataset.hotelGallery = state;
}

/**
 * Apply the property's virtual-tour page hero media from /api/hotel/v1/virtual-tour-hero-media.
 */
function applyVirtualTourHeroMedia(payload) {
  if (!payload || typeof payload !== "object") return false;
  virtualTourAltController.abort();
  virtualTourAltController = new AbortController();
  const items = Array.isArray(payload.items) ? payload.items : [];
  const valid = items.filter((item) => item && typeof item.src === "string" && isEligibleHomepageMediaSrc(item.src) && typeof item.slot === "string" && Number.isSafeInteger(item.sortOrder) && item.sortOrder >= 0);
  const bySlot = (slot) => valid.filter((item) => item.slot === slot).sort((left, right) => left.sortOrder - right.sortOrder);
  virtualTourHeroMedia = { desktop: bySlot("HERO_DESKTOP"), mobile: bySlot("HERO_MOBILE") };
  virtualTourHeroTourUrls = Array.isArray(payload.heroTourUrls) ? payload.heroTourUrls.filter((url) => typeof url === "string" && allowedVirtualTourUrl(url)) : [];
  virtualTourHeroIntervalSeconds = Math.max(2, Math.min(60, Number(payload.intervalSeconds) || 10));
  publishedVirtualTourHeroMedia = { configured: payload.configured === true };

  // Inject hero image into the virtual-tour page DOM after operational data arrives.
  const heroSection = document.querySelector(".page-hero");
  const existing = document.querySelector(".page-hero__visual.vtour-hero");
  if (existing) existing.remove();
  if (heroSection) {
    // Never let a conceptual fallback image remain visible alongside configured media.
    document.querySelectorAll(".page-hero__visual:not(.vtour-hero)").forEach((el) => el.remove());

    const desktopItem = virtualTourHeroMedia.desktop[0];
    const mobileItem = virtualTourHeroMedia.mobile[0];
    const hasDesktop = !!desktopItem;
    const hasMobile = !!mobileItem;

    if (hasDesktop || hasMobile) {
      const figure = document.createElement("figure");
      figure.className = "page-hero__visual vtour-hero";

      // Use <picture> with media queries for responsive image selection.
      // Desktop (>=761px): desktop image; Mobile (<=760px): mobile image.
      // If only one is configured, use it for both viewports.
      const desktopSrc = hasDesktop ? desktopItem.src : (hasMobile ? mobileItem.src : null);
      const mobileSrc = hasMobile ? mobileItem.src : (hasDesktop ? desktopItem.src : null);
      const desktopAlt = hasDesktop
        ? (typeof desktopItem.altText === "object" && desktopItem.altText !== null
            ? (typeof desktopItem.altText[locale] === "string" ? desktopItem.altText[locale]
                : typeof desktopItem.altText.en === "string" ? desktopItem.altText.en
                : typeof desktopItem.altText.fa === "string" ? desktopItem.altText.fa
                : Object.values(desktopItem.altText).find((v) => typeof v === "string") || ui.virtualTour)
            : ui.virtualTour)
        : (hasMobile
            ? (typeof mobileItem.altText === "object" && mobileItem.altText !== null
                ? (typeof mobileItem.altText[locale] === "string" ? mobileItem.altText[locale]
                    : typeof mobileItem.altText.en === "string" ? mobileItem.altText.en
                    : typeof mobileItem.altText.fa === "string" ? mobileItem.altText.fa
                    : Object.values(mobileItem.altText).find((v) => typeof v === "string") || ui.virtualTour)
                : ui.virtualTour)
            : ui.virtualTour);
      const mobileAlt = hasMobile
        ? (typeof mobileItem.altText === "object" && mobileItem.altText !== null
            ? (typeof mobileItem.altText[locale] === "string" ? mobileItem.altText[locale]
                : typeof mobileItem.altText.en === "string" ? mobileItem.altText.en
                : typeof mobileItem.altText.fa === "string" ? mobileItem.altText.fa
                : Object.values(mobileItem.altText).find((v) => typeof v === "string") || ui.virtualTour)
            : ui.virtualTour)
        : desktopAlt;

      if (hasDesktop && hasMobile) {
        figure.innerHTML = `<picture>
          <source media="(max-width: 760px)" srcset="${safeText(mobileSrc)}">
          <img src="${safeText(desktopSrc)}" alt="${safeText(desktopAlt)}" loading="lazy">
        </picture>`;
        const breakpoint = matchMedia("(max-width: 760px)");
        const image = figure.querySelector("img");
        const updateAlt = () => { image.alt = breakpoint.matches ? mobileAlt : desktopAlt; };
        updateAlt();
        breakpoint.addEventListener("change", updateAlt, { signal: virtualTourAltController.signal });
      } else {
        // Only one image type configured - use single img
        const src = hasDesktop ? desktopSrc : mobileSrc;
        const alt = hasDesktop ? desktopAlt : mobileAlt;
        figure.innerHTML = `<img src="${safeText(src)}" alt="${safeText(alt)}" loading="lazy">`;
      }

      heroSection.appendChild(figure);
    }
  }
  return true;
}

async function refreshVirtualTourHeroMedia(activeLocale) {
  try {
    const response = await fetch(`/api/hotel/v1/virtual-tour-hero-media?propertySlug=damoon-hotel`, {
      method: "GET", credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" },
    });
    if (!response.ok) { setVirtualTourHeroStatus("unavailable"); return; }
    const payload = await response.json();
    if (!payload || !["damoon-hotel", "damoon"].includes(payload.propertySlug) || !Array.isArray(payload.items)) { setVirtualTourHeroStatus("unavailable"); return; }
    if (locale !== activeLocale) return;
    setVirtualTourHeroStatus(applyVirtualTourHeroMedia(payload) ? "applied" : "unchanged");
  } catch {
    setVirtualTourHeroStatus("unavailable");
  }
}

function setVirtualTourHeroStatus(state) {
  if (typeof document !== "undefined") document.documentElement.dataset.virtualTourHeroMedia = state;
}

function virtualTourPage(page, path) {
  const selection = roomForLocale(new URLSearchParams(window.location.search).get("room"), locale);
  const contact = selection ? `/contact?room=${encodeURIComponent(selection.slug)}` : "/contact";
  const back = selection
    ? [`/rooms/${selection.slug}`, `${locale === "fa" ? "بازگشت به" : locale === "ar" ? "العودة إلى" : "Back to"} ${selection.title}`]
    : page.actions[0];
  const heroMedia = publishedVirtualTourHeroMedia?.configured
    ? (virtualTourHeroMedia.desktop[0] || virtualTourHeroMedia.mobile[0])
    : null;
  let heroVisual = "";
  if (heroMedia) {
    const desktopItem = virtualTourHeroMedia.desktop[0];
    const mobileItem = virtualTourHeroMedia.mobile[0];
    const hasDesktop = !!desktopItem;
    const hasMobile = !!mobileItem;
    if (hasDesktop && hasMobile) {
      const desktopSrc = desktopItem.src;
      const mobileSrc = mobileItem.src;
      const desktopAlt = typeof desktopItem.altText === "object" && desktopItem.altText !== null
        ? (typeof desktopItem.altText[locale] === "string" ? desktopItem.altText[locale]
            : typeof desktopItem.altText.en === "string" ? desktopItem.altText.en
            : typeof desktopItem.altText.fa === "string" ? desktopItem.altText.fa
            : Object.values(desktopItem.altText).find((v) => typeof v === "string") || ui.virtualTour)
        : ui.virtualTour;
      const mobileAlt = typeof mobileItem.altText === "object" && mobileItem.altText !== null
        ? (typeof mobileItem.altText[locale] === "string" ? mobileItem.altText[locale]
            : typeof mobileItem.altText.en === "string" ? mobileItem.altText.en
            : typeof mobileItem.altText.fa === "string" ? mobileItem.altText.fa
            : Object.values(mobileItem.altText).find((v) => typeof v === "string") || ui.virtualTour)
        : ui.virtualTour;
      heroVisual = `<figure class="page-hero__visual vtour-hero"><picture>
        <source media="(max-width: 760px)" srcset="${safeText(mobileSrc)}">
        <img src="${safeText(desktopSrc)}" alt="${safeText(matchMedia("(max-width: 760px)").matches ? mobileAlt : desktopAlt)}" loading="lazy">
      </picture></figure>`;
    } else {
      const src = hasDesktop ? desktopItem.src : mobileItem.src;
      const item = desktopItem || mobileItem;
      const alt = item.altText?.[locale] || item.altText?.en || item.altText?.fa || ui.virtualTour;
      heroVisual = `<figure class="page-hero__visual vtour-hero"><img src="${safeText(src)}" alt="${safeText(alt)}" loading="lazy"></figure>`;
    }
  }
  return `${hero({ ...page, actions: [[contact, ui.contactHotel], back] }, path, { skipVisual: true })}${heroVisual}${virtualTourSection()}`;
}

function virtualTourSection() {
  const tours = publishedDamoonTours();
  const copy = DAMOON_VTOUR_COPY[locale] || DAMOON_VTOUR_COPY.en;
  if (tours.length) return `<section class="content-section vtour-gallery" data-vtour-gallery><div class="section-heading"><p class="eyebrow">${safeText(ui.virtualTour)}</p><h2>${safeText(copy.galleryTitle)}</h2><p>${safeText(copy.galleryIntro)}</p></div><div class="vtour-gallery__cards">${tours.map((tour) => {
    const title = tour.title?.[locale] || tour.title?.en || tour.id;
    const description = tour.description?.[locale] || tour.description?.en || "";
    const directUrl = allowedVirtualTourUrl(tour.url);
    const roomLink = tour.roomSlugs.includes("vip-suite") ? `<a class="vtour-card__room" href="${safeText(routeHref("/rooms/vip-suite"))}">${safeText(copy.roomLink)} ↗</a>` : "";
    return `<article class="vtour-card" id="tour-${safeText(tour.id)}"><span class="vtour-card__mark" aria-hidden="true">360°</span><div class="vtour-card__body"><h3>${safeText(title)}</h3><p>${safeText(description)}</p><div class="vtour-card__actions"><button type="button" class="button button--primary" data-vtour-open="${safeText(tour.id)}">${safeText(copy.openEmbed)}</button><a class="vtour-card__direct" href="${safeText(directUrl)}" target="_blank" rel="noopener noreferrer">${safeText(copy.openDirect)}</a>${roomLink}</div></div></article>`;
  }).join("")}</div><section class="vtour-active" data-vtour-active hidden aria-labelledby="vtour-active-title"><div class="vtour-active__heading"><div><p class="eyebrow">${safeText(ui.virtualTour)}</p><h3 id="vtour-active-title" tabindex="-1" data-vtour-active-title></h3></div><button type="button" class="button button--outline" data-vtour-close>${safeText(copy.close)}</button></div><div data-vtour-active-player></div></section></section>`;
  return `<section class="content-section"><div class="section-heading"><p class="eyebrow">${safeText(ui.virtualTour)}</p><h2>${safeText(ui.virtualTour)}</h2></div><p>${safeText(locale === "fa" ? "نمایش آنلاین تور مجازی در حال آماده‌سازی است. برای هماهنگی با پذیرش تماس بگیرید." : locale === "ar" ? "عرض الجولة الافتراضية قيد الإعداد." : "Online virtual tour display is being prepared.")}</p></section>`;
}

function renderHotelGalleryPage(page, path) {
  const items = publishedHotelGallery?.length ? publishedHotelGallery : [];
  const approved = Boolean(publishedHotelGallery?.length);
  const heading = ui.gallery;
  const intro = approved
    ? (locale === "fa" ? "تصاویر تأییدشده‌ای که هتل در نسخهٔ منتشرشدهٔ این صفحه انتخاب کرده است." : locale === "ar" ? "صور معتمدة اختارها الفندق في النسخة المنشورة من هذه الصفحة." : "Approved images selected by the hotel for this published website revision.")
    : (locale === "fa" ? "هیچ تصویری برای گالری هتل پیکربندی نشده است." : locale === "ar" ? "لم يتم تكوين أي صور لمعرض الفندق." : "No gallery images configured for this property.");
  const isRtl = document.documentElement.dir === "rtl";
  const prevArrow = isRtl ? "›" : "‹";
  const nextArrow = isRtl ? "‹" : "›";
  if (!items.length) {
    return `${hero(page, path, { skipVisual: true })}<section class="content-section hotel-gallery-page" aria-label="${safeText(heading)}"><div class="section-heading"><p class="eyebrow">${safeText(ui.gallery)}</p><h2>${safeText(heading)}</h2><p>${safeText(intro)}</p></div><div class="hotel-gallery__carousel"><div class="hotel-gallery__track"><div class="gallery-empty" style="grid-column: 1 / -1; text-align: center; padding: 3rem; color: var(--muted-foreground);"><svg class="lucide lucide-image-off" width="48" height="48" style="margin: 0 auto 1rem; opacity: 0.5;" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><line x1="2" y1="2" x2="22" y2="22"></line><path d="M10.7 10.7H14v3.998"></path><path d="M5.5 19.523A9 9 0 0 1 8.5 5"></path><path d="M17 12.5V5a2 2 0 0 0-2-2H9"></path><path d="M12.5 15H17"></path><path d="M21 11.5V19a2 2 0 0 1-2 2H5.5"></path></svg><p data-i18n="gallery.empty">No gallery images configured for this property.</p></div></div></div><div class="hotel-gallery__dots"></div></section>`;
  }
  return `${hero(page, path, { skipVisual: true })}<section class="content-section hotel-gallery-page" aria-label="${safeText(heading)}"><div class="section-heading"><p class="eyebrow">${safeText(ui.gallery)}</p><h2>${safeText(heading)}</h2><p>${safeText(intro)}</p></div><div class="hotel-gallery__carousel"><div class="hotel-gallery__track">${items.map((image, index) => `<figure class="hotel-gallery__slide" data-gallery-index="${index}"><img src="${safeText(image.src)}" alt="${safeText(image.alt)}" loading="lazy"></figure>`).join("")}</div><button type="button" class="hotel-gallery__nav hotel-gallery__prev" data-gallery-prev aria-label="${safeText(prevArrow)}">${prevArrow}</button><button type="button" class="hotel-gallery__nav hotel-gallery__next" data-gallery-next aria-label="${safeText(nextArrow)}">${nextArrow}</button></div><div class="hotel-gallery__dots">${items.map((_, index) => `<button type="button" data-gallery-dot="${index}" aria-label="${safeText(heading)} ${index + 1}"${index === 0 ? ' aria-current="true"' : ""}></button>`).join("")}</div></section>`;
}

function wireVtourViewer(viewer, copy) {
  if (!viewer || viewer.dataset.vtourWired === "true") return;
  const iframe = viewer.querySelector("iframe");
  const status = viewer.querySelector("[data-vtour-status]");
  if (!iframe || !status) return;
  viewer.dataset.vtourWired = "true";
  let settled = false;
  const timer = window.setTimeout(() => { if (!settled) status.textContent = copy.slow; }, 12000);
  iframe.addEventListener("load", () => { settled = true; window.clearTimeout(timer); status.textContent = copy.loaded; }, { once: true });
  iframe.addEventListener("error", () => { settled = true; window.clearTimeout(timer); status.textContent = copy.failed; }, { once: true });
  viewer.querySelector("[data-vtour-fullscreen]")?.addEventListener("click", async () => {
    try {
      if (typeof iframe.requestFullscreen !== "function") throw new Error("Fullscreen unavailable");
      await iframe.requestFullscreen();
    } catch {
      status.textContent = copy.fullscreenFailed;
    }
  });
}

function wireHomepageTours() {
  homepageToursCleanup?.();
  homepageToursCleanup = null;
  const visual = root.querySelector(".page-hero--home .page-hero__visual");
  const lobby = root.querySelector(".home-lobby");
  if (!visual || !lobby) return;
  const lobbyUrl = homepageMiddleTourUrl;
  const heroUrls = homepageHeroTours;
  const intervalMs = Math.max(2, Math.min(60, Number(homepageIntervalSeconds) || 10)) * 1000;
  const copy = DAMOON_VTOUR_COPY[locale] || DAMOON_VTOUR_COPY.en;
  let heroObserver;
  let timer;
  let visibilityHandler;
  let player;
  let toggle;
  let middlePlayer;
  let heroImageIndex = 0;

  function mountTour(container, url, title) {
    container.innerHTML = tourViewerMarkup({ url }, title, undefined, locale);
    const viewer = container.querySelector(".vtour-viewer");
    if (viewer) wireVtourViewer(viewer, copy);
  }

  if (lobbyUrl) {
    middlePlayer = document.createElement("div");
    middlePlayer.className = "home-lobby-tour";
    lobby.after(middlePlayer);
    const open = document.createElement("button");
    open.type = "button";
    open.className = "button button--outline";
    open.textContent = ui.virtualTour;
    middlePlayer.append(open);
    open.addEventListener("click", () => {
      middlePlayer.replaceChildren();
      mountTour(middlePlayer, lobbyUrl, locale === "fa" ? "تور فضای میانی هتل" : locale === "ar" ? "جولة مساحة الفندق" : "Hotel middle-section tour");
    });
  }

  const heroImages = homepageHeroMedia.desktop;
  const hasRotatingMedia = heroUrls.length > 1 || heroImages.length > 1;
  if (heroUrls.length) {
    player = document.createElement("div");
    player.className = "home-hero-tour";
    toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "button button--outline home-tour-toggle";
    visual.append(player, toggle);
  }
  const control = {
    fa: ["پخش تورهای اتاق", "توقف تورهای اتاق"],
    ar: ["تشغيل جولات الغرف", "إيقاف جولات الغرف"],
    en: ["Play room tours", "Pause room tours"],
  }[locale] || ["Play room tours", "Pause room tours"];
  let enabled = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  let visible = false;
  let index = 0;
  const heroImage = visual.querySelector("img");
  function showNextHeroImage() {
    if (!heroImage || heroImages.length < 2) return;
    heroImageIndex = (heroImageIndex + 1) % heroImages.length;
    const desktop = heroImages[heroImageIndex];
    const mobile = homepageHeroMedia.mobile.length
      ? homepageHeroMedia.mobile[heroImageIndex % homepageHeroMedia.mobile.length]
      : undefined;
    applyPublishedResponsiveImage(heroImage, desktop, mobile, resolveMediaAlt(desktop, site.name, locale));
  }
  function schedule() {
    clearInterval(timer);
    clearTimeout(timer);
    if (toggle) toggle.textContent = control[Number(enabled)];
    if (player && (!enabled || !visible || document.hidden)) player.replaceChildren();
    if (!visible || document.hidden) return;
    if (player && toggle && enabled) {
      const showNextTour = () => {
        const currentUrl = heroUrls[index];
        mountTour(player, currentUrl, locale === "fa" ? `تور هیرو ${index + 1}` : locale === "ar" ? `جولة الواجهة ${index + 1}` : `Hero tour ${index + 1}`);
        index = (index + 1) % heroUrls.length;
      };
      showNextTour();
    }
    if (hasRotatingMedia) timer = setInterval(() => {
      showNextHeroImage();
      if (player && enabled && heroUrls.length > 1) {
        const currentUrl = heroUrls[index];
        mountTour(player, currentUrl, locale === "fa" ? `تور هیرو ${index + 1}` : locale === "ar" ? `جولة الواجهة ${index + 1}` : `Hero tour ${index + 1}`);
        index = (index + 1) % heroUrls.length;
      }
    }, intervalMs);
  }
  if (toggle) toggle.addEventListener("click", () => { enabled = !enabled; schedule(); });
  if (player || heroImages.length > 1) {
    visibilityHandler = schedule;
    document.addEventListener("visibilitychange", visibilityHandler);
    heroObserver = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; schedule(); });
    heroObserver.observe(visual);
    schedule();
  }
  homepageToursCleanup = () => {
    heroObserver?.disconnect();
    if (visibilityHandler) document.removeEventListener("visibilitychange", visibilityHandler);
    clearInterval(timer);
    clearTimeout(timer);
    middlePlayer?.remove();
    player?.remove();
    toggle?.remove();
  };
}

function wireVtourGallery() {
  const galleryRoot = root.querySelector("[data-vtour-gallery]");
  if (!galleryRoot || galleryRoot.dataset.vtourWired === "true") return;
  const copy = DAMOON_VTOUR_COPY[locale] || DAMOON_VTOUR_COPY.en;
  const tours = publishedDamoonTours();
  const active = galleryRoot.querySelector("[data-vtour-active]");
  const activeTitle = galleryRoot.querySelector("[data-vtour-active-title]");
  const player = galleryRoot.querySelector("[data-vtour-active-player]");
  if (!active || !activeTitle || !player) return;
  galleryRoot.dataset.vtourWired = "true";
  const openTour = (id) => {
    const tour = tours.find((item) => item.id === id);
    const url = allowedVirtualTourUrl(tour?.url);
    if (!tour || !url) return;
    player.replaceChildren();
    const title = tour.title?.[locale] || tour.title?.en || tour.id;
    activeTitle.textContent = title;
    active.hidden = false;
    player.innerHTML = tourViewerMarkup(tour, title, undefined, locale);
    const viewer = player.querySelector(".vtour-viewer");
    wireVtourViewer(viewer, copy);
    active.scrollIntoView({ behavior: "smooth", block: "start" });
    activeTitle.focus({ preventScroll: true });
  };
  galleryRoot.querySelectorAll("[data-vtour-open]").forEach((button) => button.addEventListener("click", () => openTour(button.dataset.vtourOpen)));
  galleryRoot.querySelector("[data-vtour-close]")?.addEventListener("click", () => {
    player.replaceChildren();
    active.hidden = true;
  });
  if (window.location.hash === "#tour-lobby") openTour("lobby");
}
function render() {
  locale = localeForPath(window.location.pathname);
  if (!translations[locale] && locale !== "fa") locale = "fa";
  site = siteForLocale(locale);
  gallery = galleryForLocale(locale);
  ui = translations[locale]?.ui || faUI;
  const appearance = readDamoonAppearance(appearanceStorage());
  applyDamoonAppearance(appearance.brand, appearance.mode, document, appearanceStorage());
  const path = normalizePath(window.location.pathname);
  const reservationStart = path === "/hotel-reservations/start";
  const reservationCopy = reservationStart ? getDamoonReservationPageCopy({
    mode: new URLSearchParams(window.location.search).get("mode"),
    hostname: window.location.hostname,
    locale,
  }) : null;
  const page = pageForPath(path, locale) || (reservationStart ? {
    path,
    title: reservationCopy.title,
    intro: reservationCopy.title,
    text: reservationCopy.description,
    ...(reservationCopy.isDemo ? {
      badge: reservationCopy.badge,
      actions: [["/hotel-reservations/start?mode=DEMO_BOOKING#demo-booking", reservationCopy.start]],
    } : {}),
  } : null);
  document.documentElement.lang = locale;
  document.documentElement.dir = translations[locale]?.direction || "rtl";
  const noScript = document.querySelector("noscript");
  if (noScript) noScript.textContent = ui.noscript || faUI.noscript;
  document.title = page ? `${page.title} | ${site.name}` : `${ui.pageNotFound} | ${site.name}`;
  let description = document.querySelector('meta[name="description"]');
  if (!description) { description = document.createElement("meta"); description.name = "description"; document.head.append(description); }
  description.content = page?.text || ui.pageNotFoundText;
  let robots = document.querySelector('meta[name="robots"]');
  if (!robots) { robots = document.createElement("meta"); robots.name = "robots"; document.head.append(robots); }
  robots.content = "noindex, nofollow";
  const isAccommodation = path === '/rooms' || path.startsWith('/rooms/');
  let body;
  if (!page) body = `<section class="not-found"><p class="eyebrow">404</p><h1>${safeText(ui.pageNotFound)}</h1><p>${safeText(ui.pageNotFoundText)}</p>${link("/", ui.backHome, "button button--primary")}</section>`;
  else if (isAccommodation) body = renderAccommodation({ path, page, locale, site, routeHref, stayHref, escapeHtml: safeText });
  else if (reservationStart) body = `${hero(page, path)}<section class="content-section"><div class="section-heading"><p class="eyebrow">${safeText(page.title)}</p><h2>${safeText(page.title)}</h2><p>${safeText(page.text)}</p></div><div data-booking-slot id="demo-booking"></div></section>`;
  else if (path === '/') body = `<div class="home-top">${hero(page, path)}<div data-booking-slot></div></div>${homeContent()}`;
  else if (path === "/attractions") body = renderDamoonAttractionsPage(locale);
  else if (path.startsWith("/attractions/")) body = renderDamoonAttractionDetailPage(locale, path.slice("/attractions/".length));
  else if (path === "/virtual-tour") body = virtualTourPage(page, path);
  else if (path === "/gallery") body = renderHotelGalleryPage(page, path);
  else body = renderHospitality({ path, page, locale, site, routeHref, escapeHtml: safeText }) || `${hero(page, path)}${cards(page.sections)}`;
  root.innerHTML = `${header(page?.path || path)}<main id="main" class="site-main${path === "/" ? " home-main" : ""}">${body}</main>${footer()}<div id="gallery-dialog-root"></div>`;
  if (path === "/") { void refreshHomepageMedia(locale); }
  if (path === "/" || path === "/gallery") { void refreshHotelGallery(locale); }
  if (path === "/virtual-tour") { void refreshVirtualTourHeroMedia(locale); }
  if (path === "/" || path === "/gallery" || path === "/rooms" || path.startsWith("/rooms/")) { void refreshPublishedAccommodationCatalog(locale).then(() => refreshRoomTypeMedia(locale)); }
  const gallerySlot = root.querySelector('[data-hospitality-gallery-slot]');
  if (gallerySlot) gallerySlot.innerHTML = galleryGrid();
  wireInteractions();
}

function setPublishedCatalogStatus(state) {
  // Non-secret operational signal for support/debugging; never contains content.
  if (typeof document !== "undefined") document.documentElement.dataset.publishedCatalog = state;
}

/**
 * Operational room-type media, independent of the Website Studio publication.
 *
 * The Website Studio payload above may be unpublished (Damoon's HOME publication is currently
 * revoked), so room galleries are read from their own operational endpoint. A failure leaves
 * the reviewed static imagery untouched.
 */
async function refreshRoomTypeMedia(activeLocale) {
  try {
    const response = await fetch(`/api/hotel/v1/room-type-media?propertySlug=damoon-hotel`, {
      method: "GET", credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" },
    });
    if (!response.ok) { setRoomTypeMediaStatus("unavailable"); return; }
    const payload = await response.json();
    if (!payload || !["damoon-hotel", "damoon"].includes(payload.propertySlug) || !Array.isArray(payload.roomGalleries)) { setRoomTypeMediaStatus("unavailable"); return; }
    if (locale !== activeLocale) return;
    const target = document.querySelector(".accommodation-listing, .accommodation-detail, .home-room-list");
    const applied = target ? applyRoomTypeMedia(target, payload.roomGalleries, activeLocale) : false;
    target?.querySelectorAll(".vtour-viewer").forEach((viewer) => wireVtourViewer(viewer, DAMOON_VTOUR_COPY[activeLocale] || DAMOON_VTOUR_COPY.en));
    setRoomTypeMediaStatus(applied ? "applied" : "unchanged");
  } catch {
    setRoomTypeMediaStatus("unavailable");
  }
}

function setRoomTypeMediaStatus(state) {
  if (typeof document !== "undefined") document.documentElement.dataset.roomTypeMedia = state;
}

async function refreshPublishedAccommodationCatalog(activeLocale) {
  try {
      const response = await fetch(`/api/hotel/v1/website/properties/damoon-hotel?locale=${encodeURIComponent(activeLocale)}`, {
      method: "GET", credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" },
    });
    if (!response.ok) { setPublishedCatalogStatus("unavailable"); return; }
    const payload = await response.json();
      if (payload?.mode !== "PUBLISHED" || payload.locale !== activeLocale || !["damoon-hotel", "damoon"].includes(payload.propertySlug) || !payload.content) { setPublishedCatalogStatus("unpublished"); return; }
    const accommodationPage = document.querySelector(".accommodation-listing, .accommodation-detail, .home-room-list");
    if (accommodationPage && locale === activeLocale && payload.content.accommodationCatalog) {
      document.documentElement.dataset.damoonRoomTypeLinks = JSON.stringify(payload.content.accommodationCatalog.categories.filter((item) => item.visible !== false && typeof item.operationalRoomTypeId === "string" && typeof item.slug === "string").map(({ operationalRoomTypeId, slug }) => [operationalRoomTypeId, slug]));
      applyPublishedAccommodationCatalog(accommodationPage, payload.content.accommodationCatalog, activeLocale, payload.roomGalleries);
      accommodationPage.querySelectorAll(".vtour-viewer").forEach((viewer) => wireVtourViewer(viewer, DAMOON_VTOUR_COPY[activeLocale] || DAMOON_VTOUR_COPY.en));
    }
    setPublishedCatalogStatus("applied");
  } catch {
    // Keep the bundled, owner-approved baseline visible when CMS reads are unavailable.
    setPublishedCatalogStatus("unavailable");
    if (typeof console !== "undefined" && console.warn) console.warn("[damoon] published website content unavailable; showing bundled baseline.");
  }
}

function wireInteractions() {
  wireAccommodation(root);
  root.querySelectorAll(".vtour-viewer").forEach((viewer) => wireVtourViewer(viewer, DAMOON_VTOUR_COPY[locale] || DAMOON_VTOUR_COPY.en));
  wireVtourGallery();
  wireHomepageTours();
  if (root.querySelector("[data-da-filter]")) mountDamoonAttractionsPage(root);
  const stayLinks = [...root.querySelectorAll('a[href]')].filter(a => a.origin === window.location.origin && !a.closest('.language-switcher') && !a.getAttribute('href').startsWith('#'));
  const syncStayLinks = () => {
    stayLinks.forEach(a => {
      if (!a.dataset.stayPath) a.dataset.stayPath = normalizePath(a.pathname) + a.search + a.hash;
      a.href = stayHref(a.dataset.stayPath);
    });
    root.querySelectorAll('.language-switcher a[hreflang]').forEach(a => { a.href = languageHref(a.hreflang); });
  };
  document.addEventListener('damoon:stay-change', syncStayLinks);
  syncStayLinks();
  const languageControl = document.querySelector('.language-switcher');
  document.addEventListener('click', (event) => {
    if (languageControl?.open && !languageControl.contains(event.target)) languageControl.open = false;
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && languageControl?.open) {
      languageControl.open = false;
      languageControl.querySelector('summary')?.focus();
    }
  });
  applyDamoonAppearance(document.documentElement.dataset.brand, document.documentElement.dataset.mode, document, appearanceStorage());
  updateThemeButton(document.documentElement.dataset.mode || "light");
  document.querySelectorAll("button[data-brand-choice]").forEach(button => button.addEventListener("click", () => applyDamoonAppearance(button.dataset.brandChoice, document.documentElement.dataset.mode, document, appearanceStorage())));
  const bookingSlot = document.querySelector("[data-booking-slot]");
  const reservationEntry = window.location.pathname.replace(/\/+$/, "").endsWith("/hotel-reservations/start");
  if (bookingSlot) mountBooking(bookingSlot, { routeHref, locale, coordinationOnly: false, requestOnly: !reservationEntry, reservationEntry, homeEntry: normalizePath(window.location.pathname) === "/", demoMode: new URLSearchParams(window.location.search).get("mode") === "DEMO_BOOKING" });
  const isRtl = document.documentElement.dir === "rtl";
  const prevArrow = isRtl ? "›" : "‹";
  const nextArrow = isRtl ? "‹" : "›";
  document.querySelector("[data-home-prev]")?.addEventListener("click", () => showHomeGallerySlide(isRtl ? homeSlideIndex + 1 : homeSlideIndex - 1));
  document.querySelector("[data-home-next]")?.addEventListener("click", () => showHomeGallerySlide(isRtl ? homeSlideIndex - 1 : homeSlideIndex + 1));
  document.querySelector(".home-lobby__dots")?.addEventListener("click", (event) => {
    const dot = event.target.closest("[data-home-dot]");
    if (dot) showHomeGallerySlide(Number(dot.dataset.homeDot));
  });
  showHomeGallerySlide(0);
  if (normalizePath(window.location.pathname) === "/contact" && !root.querySelector(".hospitality-contact-details")) {
    const contact = document.createElement("section");
    contact.className = "contact-actions content-section";
    contact.innerHTML = `<h2>${safeText(`${ui.reception} ${site.name}`)}</h2><p>${safeText(site.address)}</p><div class="page-hero__actions"><a class="button button--primary" href="tel:${site.phone}">${safeText(ui.callReception)} <bdi>${safeText(site.phoneDisplay)}</bdi></a><a class="button button--outline" href="${hotelMapUrl()}" target="_blank" rel="noopener noreferrer">${safeText(locale === "fa" ? "نمایش موقعیت تقریبی" : locale === "ar" ? "عرض الموقع التقريبي" : "View approximate location")}</a></div>${renderDamoonMap({ kind: "hotel", locale })}`;
    document.querySelector("main").append(contact);
  }
  mountDamoonMaps(root);
  if (normalizePath(window.location.pathname) === '/contact') {
    const contactNotice = document.createElement('p');
    contactNotice.className = 'hospitality-note';
    contactNotice.dataset.contactApproval = 'pending';
    contactNotice.textContent = locale === 'fa'
      ? 'شماره و نشانی از منابع عمومی گردآوری شده‌اند و تأیید نهایی مدیریت هتل در انتظار است. هنگام تماس، صحت مقصد را بررسی کنید.'
      : locale === 'ar'
        ? 'جُمعت بيانات الهاتف والعنوان من مصادر عامة، ولا يزال تأكيد إدارة الفندق قيد الانتظار. تحقّق من الجهة عند الاتصال.'
        : 'The phone and address come from public sources and await hotel management confirmation. Verify the destination when calling.';
    root.querySelector('.hospitality-contact-details')?.append(contactNotice);
    const { range, guests, children, childAges } = readStaySelection();
    const selectedRoom = roomForLocale(new URLSearchParams(location.search).get('room'), locale);
    if (selectedRoom || validateStayRange(range, todayLocalISO()) === 'OK') {
      const summary = document.createElement('section');
      summary.className = 'hospitality-stay-context';
      const heading = locale === 'fa' ? 'برنامهٔ اقامت شما' : locale === 'ar' ? 'خطة إقامتك' : 'Your stay plans';
      const hint = locale === 'fa' ? 'این اطلاعات را هنگام تماس با پذیرش مطرح کنید؛ انتخاب شما رزرو قطعی نیست.' : locale === 'ar' ? 'اذكر هذه التفاصيل عند الاتصال بالاستقبال؛ اختيارك ليس حجزاً مؤكداً.' : 'Share these details when calling reception; this selection is not a confirmed reservation.';
      const dates = validateStayRange(range, todayLocalISO()) === 'OK' ? `${jalaliAccessibleDay(range.checkIn, locale)} — ${jalaliAccessibleDay(range.checkOut, locale)}` : '';
      const number = (value) => new Intl.NumberFormat(locale, { useGrouping: false }).format(value);
      const adultCount = locale === 'fa' ? `${number(guests)} بزرگسال` : locale === 'ar' ? `${number(guests)} ${guests === 1 ? 'بالغ' : 'بالغين'}` : `${number(guests)} ${guests === 1 ? 'adult' : 'adults'}`;
      const childCount = children > 0 ? locale === 'fa' ? `${number(children)} کودک` : locale === 'ar' ? `${number(children)} ${children === 1 ? 'طفل' : 'أطفال'}` : `${number(children)} ${children === 1 ? 'child' : 'children'}` : '';
      const parsedAges = parseChildAges(childAges, children);
      const ageLabel = locale === 'fa' ? 'سن کودکان' : locale === 'ar' ? 'أعمار الأطفال' : 'Child ages';
      const unknownAge = locale === 'fa' ? 'نامشخص' : locale === 'ar' ? 'غير محدد' : 'not specified';
      const ageValues = parsedAges.ok ? parsedAges.ages.map(number) : Array.from({ length: children }, (_, index) => {
        const age = parseChildAges([childAges?.[index]], 1);
        return age.ok ? number(age.ages[0]) : unknownAge;
      });
      const ages = children > 0 ? ` · ${ageLabel}: ${ageValues.join(', ')}` : '';
      const party = `${adultCount}${childCount ? ` · ${childCount}${ages}` : ''}`;
      const staySummary = [selectedRoom?.title, dates, party, hint].filter(Boolean).join("\n");
      const copyLabel = locale === 'fa' ? 'کپی خلاصهٔ اقامت' : locale === 'ar' ? 'نسخ ملخص الإقامة' : 'Copy stay summary';
      const copiedMessage = locale === 'fa' ? 'خلاصهٔ اقامت کپی شد.' : locale === 'ar' ? 'تم نسخ ملخص الإقامة.' : 'Stay summary copied.';
      const copyFailedMessage = locale === 'fa' ? 'کپی خودکار انجام نشد. متن را انتخاب و دستی کپی کنید.' : locale === 'ar' ? 'تعذر النسخ تلقائياً. حدّد النص وانسخه يدوياً.' : 'Automatic copying failed. Select and copy the text manually.';
      const manualLabel = locale === 'fa' ? 'خلاصهٔ اقامت برای کپی دستی' : locale === 'ar' ? 'ملخص الإقامة للنسخ اليدوي' : 'Stay summary for manual copying';
      summary.innerHTML = `<h2>${safeText(heading)}</h2>${selectedRoom ? `<p>${safeText(selectedRoom.title)}</p>` : ''}<p>${safeText(dates)} · ${safeText(party)}</p><p>${safeText(hint)}</p><button type="button" class="button button--outline" data-copy-stay>${safeText(copyLabel)}</button><p role="status" aria-live="polite" data-copy-status></p><label data-copy-manual-label hidden>${safeText(manualLabel)}<textarea readonly data-copy-manual></textarea></label>`;
      const copyButton = summary.querySelector('[data-copy-stay]');
      const copyStatus = summary.querySelector('[data-copy-status]');
      const manualLabelElement = summary.querySelector('[data-copy-manual-label]');
      const manualText = summary.querySelector('[data-copy-manual]');
      copyButton.addEventListener('click', async () => {
        try {
          if (!navigator.clipboard?.writeText) throw new Error('Clipboard API unavailable');
          await navigator.clipboard.writeText(staySummary);
          manualLabelElement.hidden = true;
          copyStatus.textContent = copiedMessage;
        } catch {
          manualText.value = staySummary;
          manualLabelElement.hidden = false;
          copyStatus.textContent = copyFailedMessage;
          manualText.focus();
          manualText.select();
        }
      });
      const edit = document.createElement('a');
      edit.className = 'hospitality-text-link';
      edit.href = stayHref(selectedRoom ? `/rooms/${selectedRoom.slug}` : '/rooms');
      edit.textContent = locale === 'fa' ? 'ویرایش برنامهٔ اقامت' : locale === 'ar' ? 'تعديل خطة الإقامة' : 'Edit stay plans';
      summary.append(edit);
      root.querySelector('.hospitality-contact-details')?.after(summary);

      if (validateStayRange(range, todayLocalISO()) === 'OK' && parsedAges.ok) {
        const labels = locale === 'fa'
          ? {title:'درخواست اقامت', name:'نام و نام خانوادگی', adult: index => `نام بزرگسال ${new Intl.NumberFormat('fa-IR', {useGrouping:false}).format(index)}`, child: index => `نام کودک ${new Intl.NumberFormat('fa-IR', {useGrouping:false}).format(index)}`, guests:'نام همراهان اقامت', phone:'شماره تماس', send:'ارسال درخواست', note:'این درخواست رزرو قطعی نیست و قیمت و موجودی هنوز تأیید نشده است.', reference:'کد پیگیری', fail:'ارسال ناموفق بود. بعداً دوباره تلاش کنید.', track:'پیگیری درخواست', check:'بررسی وضعیت'}
          : locale === 'ar'
            ? {title:'طلب إقامة', name:'الاسم الكامل', adult: index => `اسم البالغ ${new Intl.NumberFormat('ar', {useGrouping:false}).format(index)}`, child: index => `اسم الطفل ${new Intl.NumberFormat('ar', {useGrouping:false}).format(index)}`, guests:'أسماء المرافقين في الإقامة', phone:'رقم الهاتف', send:'إرسال الطلب', note:'هذا الطلب ليس حجزاً مؤكداً ولم يتم تأكيد السعر أو التوفر.', reference:'رمز المتابعة', fail:'تعذر إرسال الطلب. حاول لاحقاً.', track:'متابعة الطلب', check:'التحقق من الحالة'}
            : {title:'Request accommodation', name:'Full name', adult: index => `Adult ${index} name`, child: index => `Child ${index} name`, guests:'Names of other guests staying', phone:'Phone number', send:'Send request', note:'This is not a confirmed booking; price and availability have not been confirmed.', reference:'Tracking reference', fail:'The request could not be submitted. Please try again.', track:'Track a request', check:'Check status'};
        const panel = document.createElement('section');
        panel.className = 'hospitality-stay-context';
        const adultGuestFields = Array.from({length: Math.max(0, guests - 1)}, (_, index) => `<label>${safeText(labels.adult(index + 2))} <input data-request-adult-name="${index}" type="text" required minlength="2" maxlength="120" autocomplete="name"></label>`).join('');
        const childGuestFields = Array.from({length: children}, (_, index) => `<label>${safeText(labels.child(index + 1))} <input data-request-child-name="${index}" type="text" required minlength="2" maxlength="120" autocomplete="name"></label>`).join('');
        panel.innerHTML = `<h2>${safeText(labels.title)}</h2><p>${safeText(labels.note)}</p><form data-coordination-request><label>${safeText(labels.name)} <input name="fullName" required minlength="2" maxlength="120" autocomplete="name"></label>${guests + children > 1 ? `<fieldset><legend>${safeText(labels.guests)}</legend>${adultGuestFields}${childGuestFields}</fieldset>` : ''}<label>${safeText(labels.phone)} <input name="phone" type="tel" required minlength="8" maxlength="24" autocomplete="tel"></label><button type="submit">${safeText(labels.send)}</button></form><p role="status" aria-live="polite" data-request-result></p><form data-coordination-track><label>${safeText(labels.track)} <input name="reference" required minlength="40" autocomplete="off"></label><button type="submit">${safeText(labels.check)}</button></form><p role="status" aria-live="polite" data-track-result></p>`;
        summary.after(panel);
        let attempt;
        panel.querySelector('[data-coordination-request]').addEventListener('submit', async (event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const button = form.querySelector('button');
          const output = panel.querySelector('[data-request-result]');
          const preferredCategory = ['vip-suite', 'standard-room', 'studio-suite'].includes(selectedRoom?.slug) ? selectedRoom.slug : undefined;
          const companionAdults = [...form.querySelectorAll('[data-request-adult-name]')].map(input => input.value.trim());
          const companionChildren = [...form.querySelectorAll('[data-request-child-name]')].map(input => input.value.trim());
          const fullName = form.elements.fullName.value.trim();
          const payload = { kind: 'coordination', property: 'damoon-hotel', checkIn: range.checkIn, checkOut: range.checkOut, occupancy: { adults: guests, children, childAges: parsedAges.ages }, contact: { fullName, phone: form.elements.phone.value.trim() }, guestNames: [fullName, ...companionAdults, ...companionChildren], ...(preferredCategory ? { preferredCategory } : {}) };
          const fingerprint = JSON.stringify(payload);
          try {
            if (!attempt || attempt.fingerprint !== fingerprint) attempt = { fingerprint, key: createIdempotencyKey() };
            button.disabled = true;
            const response = await fetch('/api/hotel/v1/requests', { method: 'POST', headers: { 'content-type': 'application/json', 'Idempotency-Key': attempt.key }, body: fingerprint });
            const result = await response.json();
            if (!response.ok || typeof result.reference !== 'string') throw new Error('request failed');
            output.textContent = `${labels.reference}: ${result.reference}`;
            panel.querySelector('[data-coordination-track] input').value = result.reference;
          } catch { output.textContent = labels.fail; } finally { button.disabled = false; }
        });
        panel.querySelector('[data-coordination-track]').addEventListener('submit', async (event) => {
          event.preventDefault();
          const output = panel.querySelector('[data-track-result]');
          try {
            const response = await fetch('/api/hotel/v1/requests/status', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ reference: event.currentTarget.elements.reference.value.trim() }) });
            const result = await response.json();
            if (!response.ok || !['RECEIVED', 'IN_REVIEW', 'DECLINED', 'CLOSED'].includes(result.status)) throw new Error('tracking failed');
            const statuses = locale === 'fa' ? { RECEIVED: 'دریافت‌شده', IN_REVIEW: 'در حال بررسی', DECLINED: 'پذیرفته نشد', CLOSED: 'بسته‌شده' } : locale === 'ar' ? { RECEIVED: 'تم الاستلام', IN_REVIEW: 'قيد المراجعة', DECLINED: 'مرفوض', CLOSED: 'مغلق' } : { RECEIVED: 'Received', IN_REVIEW: 'Under review', DECLINED: 'Declined', CLOSED: 'Closed' };
            output.textContent = statuses[result.status];
          } catch { output.textContent = labels.fail; }
        });
      }

      // The inventory-free coordination form is already available on this page.
      // Keep Damoon guests out of the retired, disabled tenant guest portal.
    }
  }
  document.querySelector("[data-theme-toggle]")?.addEventListener("click", () => {
    const nextMode = document.documentElement.dataset.mode === "dark" ? "light" : "dark";
    setTheme(nextMode);
    updateThemeButton(nextMode);
  });
  const menuButton = document.querySelector("[data-menu-toggle]");
  const mobileMenu = document.querySelector("#mobile-menu");
  const closeMenu = () => { if (!menuButton || !mobileMenu) return; menuButton.setAttribute("aria-expanded", "false"); menuButton.setAttribute("aria-label", ui.openMenu); mobileMenu.hidden = true; };
  menuButton?.addEventListener("click", () => {
    const open = menuButton.getAttribute("aria-expanded") !== "true";
    menuButton.setAttribute("aria-expanded", String(open));
    menuButton.setAttribute("aria-label", open ? ui.closeMenu : ui.openMenu);
    mobileMenu.hidden = !open;
    if (open) mobileMenu.querySelector("a")?.focus();
  });
  mobileMenu?.addEventListener("click", (event) => { if (event.target.closest("a")) closeMenu(); });
  document.addEventListener("keydown", (event) => { if (event.key === "Escape" && menuButton?.getAttribute("aria-expanded") === "true") { closeMenu(); menuButton.focus(); } });
  wireGalleryTiles(document);
}

function wireGalleryTiles(container) {
  container.querySelectorAll("[data-gallery-index]").forEach((button) => button.addEventListener("click", () => openGallery(Number(button.dataset.galleryIndex))));
}

function openGallery(startIndex) {
  const images = activeGalleryItems();
  let index = ((startIndex % images.length) + images.length) % images.length;
  const dialogRoot = document.querySelector("#gallery-dialog-root");
  const opener = document.activeElement;
  const draw = () => {
    const item = images[index];
    const imageLabel = item.concept ? ui.conceptImage : ui.gallery;
    const localized = (obj) => obj && typeof obj === "object" ? (obj[locale] ?? obj.en ?? "") : "";
    const meta = item.metadata || {};
    const titleText = localized(meta.title) || localized(meta.altText);
    const descText = localized(meta.description);
    const linkUrl = meta.linkUrl || "";
    const linkLabelText = localized(meta.linkLabel);
    const caption = item.concept ? `<figcaption>${safeText(item.alt)} · ${safeText(ui.conceptImage)}</figcaption>` : "";
    const metaBlock = !item.concept && (titleText || descText || linkUrl)
      ? `<div class="gallery-dialog__meta"><div class="gallery-dialog__title">${safeText(titleText)}</div>${descText ? `<div class="gallery-dialog__description">${safeText(descText)}</div>` : ""}${linkUrl ? `<a class="gallery-dialog__link" href="${safeText(linkUrl)}" target="_blank" rel="noopener noreferrer">${safeText(linkLabelText || ui.viewLink)}</a>` : ""}</div>`
      : "";
    dialogRoot.innerHTML = `<div class="gallery-dialog-backdrop" data-dialog-backdrop><section class="gallery-dialog" role="dialog" aria-modal="true" aria-label="${safeText(imageLabel)}" tabindex="-1"><button class="gallery-dialog__close" type="button" data-dialog-close aria-label="${safeText(ui.closeImageViewer)}">×</button><button class="gallery-dialog__prev" type="button" data-dialog-prev aria-label="${safeText(ui.previousImage)}">‹</button><figure><img src="${safeText(item.src)}" alt="${safeText(item.alt)}">${caption}</figure>${metaBlock}<button class="gallery-dialog__next" type="button" data-dialog-next aria-label="${safeText(ui.nextImage)}">›</button><p class="gallery-dialog__count">${safeText(ui.imageCount.replace("{current}", String(index + 1)).replace("{total}", String(images.length)))}</p></section></div>`;
    const dialog = dialogRoot.querySelector("[role=dialog]");
    dialog.querySelector("[data-dialog-close]").addEventListener("click", close);
    dialog.querySelector("[data-dialog-next]").addEventListener("click", () => { index = (index + 1) % images.length; draw(); dialogRoot.querySelector("[data-dialog-close]").focus(); });
    dialog.querySelector("[data-dialog-prev]").addEventListener("click", () => { index = (index - 1 + images.length) % images.length; draw(); dialogRoot.querySelector("[data-dialog-close]").focus(); });
    dialogRoot.querySelector("[data-dialog-backdrop]").addEventListener("click", (event) => { if (event.target === event.currentTarget) close(); });
    dialog.addEventListener("keydown", (event) => {
      if (event.key === "Escape") { event.preventDefault(); close(); }
      if (event.key === "ArrowRight") { index = (index - 1 + images.length) % images.length; draw(); dialogRoot.querySelector("[data-dialog-close]").focus(); }
      if (event.key === "ArrowLeft") { index = (index + 1) % images.length; draw(); dialogRoot.querySelector("[data-dialog-close]").focus(); }
      if (event.key === "Tab") {
        const focusable = [...dialog.querySelectorAll("button")];
        if (event.shiftKey && document.activeElement === focusable[0]) { event.preventDefault(); focusable.at(-1).focus(); }
        else if (!event.shiftKey && document.activeElement === focusable.at(-1)) { event.preventDefault(); focusable[0].focus(); }
      }
    });
    dialog.querySelector("[data-dialog-close]").focus();
  };
  const close = () => { dialogRoot.innerHTML = ""; opener?.focus?.(); };
  draw();
}

render();
