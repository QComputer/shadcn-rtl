import { accommodationCategories, roomForLocale, roomForPath } from "./content.js";
import { publishedDamoonTours, tourViewerMarkup } from "./virtual-tour.js";
import { damoonPhysicalCategorySummary, damoonPrintedTariffs } from "./real-accommodation-data.js";

/**
 * P01: verified operational RoomType slugs (docs/hotel/room-type-media/EIGHT-PAGE-MAPPING.local.md).
 * The public API keys galleries by these slugs; the page keys cards by source code. Both public
 * URLs (`/rooms/single`, `/rooms/vip-suite`, ...) stay exactly as they are.
 */
const editorialSlugBySourceCode = Object.freeze({
  single: "single-room", double: "double-room", twin: "twin-room",
  triple_suite: "triple-suite", quad_suite: "quadruple-suite", quint_suite: "quintuple-suite",
  royal: "royal-apartment", vip: "special-one-bedroom-suite",
});

const copy = {
  fa: {
    listingLead: "گروه‌های اقامتی هتل دامون را ببینید و برای انتخاب مناسب برنامه‌تان با پذیرش هماهنگ کنید.",
    categoryCount: (count) => `تعداد گروهی انتخاب‌شده: ${count} · موجودی شبانه نیست`,
    concept: "تصویر مفهومی؛ عکس واقعی اتاق نیست", imageAlt: "تصویر اقامتگاه", detail: "مشاهدهٔ جزئیات", coordinateCategory: "درخواست هماهنگی این گروه", requestOnly: "این درخواست، رزرو یا تأیید اتاق و نرخ نیست.", allRooms: "همهٔ گروه‌های اقامتی",
    returnToAvailability: "بازگشت به گزینه‌های اقامت",
    lobbyLabel: "فضای عمومی هتل · تصویر مفهومی لابی",
    generalTour: "دیدن پیش‌نمایش مفهومی تور عمومی هتل",
    coordination: "برای اقامتتان هماهنگ کنیم", coordinationText: "تاریخ سفر، تعداد مهمانان و نیازهایتان را با پذیرش در میان بگذارید تا ظرفیت، امکانات داخل واحد، نرخ و موجودی بررسی شود.",
    call: "تماس با پذیرش", contact: "ارسال درخواست هماهنگی", general: "امکانات عمومی هتل", generalText: "سالن صبحانهٔ هتل آمادهٔ استفاده است و صبحانه برای مهمانان هتل رایگان ارائه می‌شود. ساعت سرو را از پذیرش بپرسید.",
    timings: "زمان ورود و خروج", checkIn: "ورود: ساعت ۱۴:۰۰", checkOut: "خروج: ساعت ۱۲:۰۰ ظهر", askRoom: "امکانات اختصاصی این گروه را از پذیرش بپرسید.",
    imageOpen: "بزرگ‌نمایی تصویر مفهومی", close: "بستن تصویر",
    crumbsHome: "خانه", crumbsRooms: "اتاق‌ها و سوئیت‌ها", related: "گروه‌های دیگر را هم ببینید",
    sourceCount: (count) => `${new Intl.NumberFormat("fa-IR").format(count)} واحد طبق شناسه‌های منبع؛ موجودی شبانه نیست`, sourceUnknown: "ظرفیت، تخت‌ها، امکانات و موجودی جاری را از پذیرش تأیید کنید.",
    tariffsHeading: "مبالغ درج‌شده در نرخ‌نامهٔ چاپی", tariffsValidity: "نرخ‌نامهٔ چاپی اعتبار خود را از ۱ آبان ۱۴۰۵ تا اطلاع ثانوی اعلام می‌کند.", tariffDisclaimer: "این ارقام فقط بازنشر نرخ‌نامهٔ چاپی به ریال هستند. واحد قیمت‌گذاری، شرایط اعمال، شمول مالیات و امکان معامله تأیید نشده‌اند؛ با این مبالغ رزرو یا فروش آنلاین انجام نمی‌شود. پیش از سفر، نرخ و امکان اقامت را از پذیرش تأیید کنید.", currency: "ریال",
  },
  en: {
    listingLead: "Explore Damoon Hotel’s accommodation categories and contact reception to find an option for your plans.",
    categoryCount: (count) => `Owner-selected category count: ${count} · Not nightly availability`,
    concept: "Concept image; not an actual room photo", imageAlt: "Accommodation image", detail: "Explore this category", coordinateCategory: "Ask about this category", requestOnly: "This request does not confirm a room or rate.", allRooms: "All accommodation",
    returnToAvailability: "Back to availability options",
    lobbyLabel: "Shared hotel space · concept lobby illustration",
    generalTour: "Open the hotel’s general conceptual tour",
    coordination: "Let’s coordinate your stay", coordinationText: "Share your dates, guest count, and needs with reception so they can confirm capacity, in-room amenities, rates, and availability.",
    call: "Call reception", contact: "Send a coordination request", general: "General hotel facilities", generalText: "The hotel breakfast hall is ready for use, and breakfast is complimentary for hotel guests. Ask reception for serving hours.",
    timings: "Check-in and check-out", checkIn: "Check-in: 14:00", checkOut: "Check-out: 12:00 noon", askRoom: "Ask reception which facilities are available in this category.",
    imageOpen: "Enlarge concept image", close: "Close image",
    crumbsHome: "Home", crumbsRooms: "Rooms and suites", related: "Explore other categories",
    sourceCount: (count) => `${count} source-listed units; not nightly availability`, sourceUnknown: "Confirm capacity, beds, amenities, and current availability with reception.",
    tariffsHeading: "Amounts shown on the printed tariff sheet", tariffsValidity: "The printed sheet states validity from 1 Aban 1405 until further notice.", tariffDisclaimer: "These figures reproduce the printed tariff in IRR for information only. The pricing unit, application terms, tax inclusion, and transaction eligibility are unconfirmed. Online booking or sale at these amounts is unavailable. Confirm rates and stay availability with reception before travel.", currency: "IRR",
  },
  ar: {
    listingLead: "تعرّف على فئات الإقامة في فندق دامون وتواصل مع الاستقبال لاختيار ما يناسب خطتك.",
    categoryCount: (count) => `العدد المختار للفئة: ${count} · ليس توافراً ليلياً`,
    concept: "تصميم تصوري؛ ليست صورة فعلية للغرفة", imageAlt: "صورة الإقامة", detail: "استكشف هذه الفئة", coordinateCategory: "استفسر عن هذه الفئة", requestOnly: "هذا الطلب لا يؤكد الغرفة أو السعر.", allRooms: "جميع فئات الإقامة",
    returnToAvailability: "العودة إلى خيارات الإقامة",
    lobbyLabel: "مساحة مشتركة في الفندق · تصميم تصوري للردهة",
    generalTour: "شاهد المعاينة التصورية للجولة العامة في الفندق",
    coordination: "لننسق إقامتك", coordinationText: "أخبر الاستقبال بتاريخ السفر وعدد الضيوف واحتياجاتك للتحقق من السعة والتجهيزات داخل الوحدة والأسعار والتوفر.",
    call: "اتصل بالاستقبال", contact: "إرسال طلب تنسيق", general: "مرافق الفندق العامة", generalText: "قاعة الإفطار في الفندق جاهزة للاستخدام، والإفطار مجاني لنزلاء الفندق. يُرجى سؤال الاستقبال عن ساعات التقديم.",
    timings: "تسجيل الدخول والمغادرة", checkIn: "تسجيل الدخول: ١٤:٠٠", checkOut: "تسجيل المغادرة: ١٢:٠٠ ظهراً", askRoom: "اسأل الاستقبال عن المرافق المتاحة في هذه الفئة.",
    imageOpen: "تكبير الصورة التصورية", close: "إغلاق الصورة",
    crumbsHome: "الرئيسية", crumbsRooms: "الغرف والأجنحة", related: "استكشف الفئات الأخرى",
    sourceCount: (count) => `${new Intl.NumberFormat("ar").format(count)} وحدات بحسب المصدر؛ ليس توافراً ليلياً`, sourceUnknown: "يرجى تأكيد السعة والأسرة والمرافق والتوفر الحالي مع الاستقبال.",
    tariffsHeading: "المبالغ الواردة في قائمة الأسعار المطبوعة", tariffsValidity: "تذكر القائمة المطبوعة أن صلاحيتها تبدأ في 1 آبان 1405 وحتى إشعار آخر.", tariffDisclaimer: "هذه الأرقام نقلٌ لقائمة الأسعار المطبوعة بالريال الإيراني للعلم فقط. وحدة التسعير وشروط التطبيق وشمول الضرائب وأهلية تنفيذ المعاملة غير مؤكدة. لا يتاح الحجز أو البيع عبر الإنترنت بهذه المبالغ. يرجى تأكيد الأسعار وإمكانية الإقامة مع الاستقبال قبل السفر.", currency: "ريال إيراني",
  },
};

function t(locale) { return copy[locale] || copy.fa; }
function sourceCategoryTitle(item, locale) { return locale === "fa" ? item.label : locale === "en" ? item.titleEn : item.titleAr; }

/** Resolve an accessible alt text for a published media item without ever
 * dropping the image when its per-locale alt text is missing. Fallback order:
 * active-locale alt → localized accommodation category title → generic
 * active-locale description. Decorative-only callers may pass an empty
 * fallback to intentionally keep alt="". */
export function resolveMediaAlt(item, fallbackTitle, locale) {
  if (item && typeof item.altText === "string" && item.altText.trim()) return item.altText;
  // Operational media stores per-locale alt text ({ fa, en, ar }), never a bare string.
  const localized = item && item.altText && typeof item.altText === "object" ? item.altText[locale] : undefined;
  if (typeof localized === "string" && localized.trim()) return localized.trim();
  if (typeof fallbackTitle === "string" && fallbackTitle.trim()) return fallbackTitle;
  return t(locale).imageAlt;
}

let responsiveMediaAltSyncInstalled = false;
function syncResponsiveMediaAltText() {
  if (typeof window === "undefined" || typeof document === "undefined" || !window.matchMedia) return;
  const mobile = window.matchMedia("(max-width: 640px)").matches;
  document.querySelectorAll('source[data-cms-mobile-hero="true"]').forEach((source) => {
    const image = source.parentElement?.querySelector("img");
    const altText = mobile ? source.dataset.altText : image?.dataset.desktopAltText;
    if (image && typeof altText === "string") image.alt = altText;
  });
}

function installResponsiveMediaAltSync() {
  if (responsiveMediaAltSyncInstalled || typeof window === "undefined" || !window.matchMedia) return;
  window.matchMedia("(max-width: 640px)").addEventListener("change", syncResponsiveMediaAltText);
  responsiveMediaAltSyncInstalled = true;
}

export function applyPublishedResponsiveImage(image, desktopMedia, mobileMedia, fallbackAlt = "") {
  if (!image || typeof desktopMedia?.src !== "string" || !desktopMedia.src.startsWith("/api/hotel/v1/website/media/")) return false;
  const desktopAlt = typeof desktopMedia.altText === "string" && desktopMedia.altText.trim() ? desktopMedia.altText : fallbackAlt;
  const mobileAlt = typeof mobileMedia?.altText === "string" && mobileMedia.altText.trim() ? mobileMedia.altText : fallbackAlt;
  image.src = desktopMedia.src;
  image.alt = desktopAlt;
  image.removeAttribute("loading");
  let picture = image.parentElement;
  const hasMobileMedia = typeof mobileMedia?.src === "string" && mobileMedia.src.startsWith("/api/hotel/v1/website/media/");
  if (!hasMobileMedia) {
    if (picture?.tagName?.toLowerCase() === "picture") picture.querySelectorAll("source").forEach((source) => source.remove());
    if (image.dataset) delete image.dataset.desktopAltText;
    return true;
  }
  if (picture?.tagName?.toLowerCase() !== "picture") {
    picture = document.createElement("picture");
    image.replaceWith(picture);
    picture.append(image);
  }
  picture.querySelectorAll("source").forEach((source) => source.remove());
  const source = document.createElement("source");
  source.dataset.cmsMobileHero = "true";
  source.dataset.altText = mobileAlt;
  source.media = "(max-width: 640px)";
  source.srcset = mobileMedia.src;
  image.dataset.desktopAltText = desktopAlt;
  picture.insertBefore(source, image);
  installResponsiveMediaAltSync();
  syncResponsiveMediaAltText();
  return true;
}
function localizedPath(path, locale, routeHref) {
  return routeHref(path, locale);
}

function breadcrumb(label, locale, routeHref, escapeHtml, detail = false, stayHref = (path) => localizedPath(path, locale, routeHref)) {
  const ui = t(locale);
  return `<nav class="accommodation-crumbs" aria-label="${escapeHtml(locale === "ar" ? "مسار التنقل" : locale === "en" ? "Breadcrumb" : "مسیر صفحه")}"><a href="${escapeHtml(stayHref("/"))}">${escapeHtml(ui.crumbsHome)}</a><span aria-hidden="true">/</span>${detail ? `<a href="${escapeHtml(stayHref("/rooms"))}">${escapeHtml(ui.crumbsRooms)}</a><span aria-hidden="true">/</span>` : ""}<span aria-current="page">${escapeHtml(label)}</span></nav>`;
}

function bookingSlot() { return '<div class="accommodation-booking" data-booking-slot></div>'; }

export function renderAccommodation({ path, page, locale = "fa", site, routeHref, stayHref, escapeHtml }) {
  const ui = t(locale);
  const localizedRooms = accommodationCategories.map(({ slug }) => roomForLocale(slug, locale));
  const sourceListing = locale === "fa" || locale === "en" || locale === "ar";
  const tariffLocale = locale === "ar" ? "ar" : locale === "en" ? "en" : "fa-IR";
  const tariffLabel = (item) => locale === "ar" ? item.labelAr : locale === "en" ? item.labelEn : item.label;
  const printedTariffs = `<section class="accommodation-general" lang="${escapeHtml(locale)}" dir="${locale === "en" ? "ltr" : "rtl"}" data-damoon-printed-tariffs><div><h2>${escapeHtml(ui.tariffsHeading)}</h2><p>${escapeHtml(ui.tariffsValidity)}</p></div><div><ul>${damoonPrintedTariffs.map((item) => `<li><strong>${escapeHtml(tariffLabel(item))}</strong>: <bdi>${escapeHtml(new Intl.NumberFormat(tariffLocale).format(BigInt(item.amountIrr)))}</bdi> ${escapeHtml(ui.currency)}</li>`).join("")}</ul><p class="accommodation-muted">${escapeHtml(ui.tariffDisclaimer)}</p></div></section>`;
  if (path === "/rooms") {
    return `<div class="accommodation-page accommodation-listing" lang="${escapeHtml(locale)}" dir="${locale === "en" ? "ltr" : "rtl"}">
      <header class="accommodation-heading">${breadcrumb(ui.crumbsRooms, locale, routeHref, escapeHtml, false, stayHref)}<h1>${escapeHtml(page?.title || ui.crumbsRooms)}</h1><p>${escapeHtml(ui.listingLead)}</p></header>
      <div class="accommodation-grid">${(sourceListing ? damoonPhysicalCategorySummary : accommodationCategories.map((item) => ({ ...item, detailSlug: item.slug }))).map((item, index) => {
        const detailSlug = item.detailSlug || item.slug;
        const presentationRoom = roomForLocale(detailSlug, locale);
        const title = sourceListing ? sourceCategoryTitle(item, locale) : roomForLocale(item.slug, locale).title;
        const href = stayHref(`/rooms/${detailSlug}`);
        return `<article class="accommodation-card" data-accommodation-category="${escapeHtml(item.code || item.slug)}" ${sourceListing ? `data-damoon-source-category data-accommodation-editorial-slug="${escapeHtml(editorialSlugBySourceCode[item.code])}"` : ""}>
          <figure class="accommodation-card__image">
            <a class="accommodation-card__media" data-accommodation-image="0" href="${escapeHtml(href)}" aria-label="${escapeHtml(`${ui.imageOpen}: ${title}`)}">
              <img src="${escapeHtml(presentationRoom?.image || "/damoon-front/assets/room-concept-1.webp")}" alt="" loading="${index ? "lazy" : "eager"}">
              <span class="home-source-room__concept">${escapeHtml(ui.concept)}</span>
            </a>
            <figcaption>${escapeHtml(ui.concept)}</figcaption>
          </figure>
          <div class="accommodation-card__body">
            <h2 data-accommodation-title>${escapeHtml(title)}</h2>
            <p data-accommodation-description>${escapeHtml(sourceListing ? "" : item.description)}</p>

            <div class="accommodation-card__actions"><a class="accommodation-link" href="${escapeHtml(href)}" aria-label="${escapeHtml(`${ui.detail}: ${title}`)}">${escapeHtml(ui.detail)} <span aria-hidden="true">↗</span></a><p>${escapeHtml(ui.requestOnly)}</p></div>
          </div>
        </article>`;
      }).join("")}</div>
      ${printedTariffs}
      ${bookingSlot()}
    </div>`;
  }

  const room = roomForPath(path, locale);
  if (!room) return "";
  const { slug, image: heroImage } = room;
  const category = accommodationCategories.find((item) => item.slug === slug);
  const sourceCategories = damoonPhysicalCategorySummary.filter((item) => item.detailSlug === slug);
  const relatedRooms = sourceCategories.length
    ? [...new Set(damoonPhysicalCategorySummary.map((item) => item.detailSlug))].map((detailSlug) => roomForLocale(detailSlug, locale)).filter(Boolean)
    : localizedRooms;
  const coordinationCategory = sourceCategories[0]?.code || slug;

  const generalAmenities = ui.generalText;
  const editorialCategorySlug = sourceCategories.length ? editorialSlugBySourceCode[sourceCategories[0].code] : null;
  const sourceCategoryDetails = sourceCategories.length ? `<div class="accommodation-card__count" data-accommodation-count><ul>${sourceCategories.map((item) => `<li>${escapeHtml(sourceCategoryTitle(item, locale))}: ${escapeHtml(ui.sourceCount(item.count))}</li>`).join("")}</ul><p>${escapeHtml(ui.sourceUnknown)}</p></div>` : "";
  return `<div class="accommodation-page accommodation-detail" ${category ? `data-accommodation-category="${escapeHtml(sourceCategories[0]?.code || category.slug)}"` : sourceCategories.length ? `data-accommodation-category="${escapeHtml(sourceCategories[0].code)}"` : ""} ${sourceCategories.length ? `data-damoon-source-category data-accommodation-detail-slug="${escapeHtml(editorialCategorySlug)}" data-accommodation-editorial-slug="${escapeHtml(editorialCategorySlug)}"` : ""} lang="${escapeHtml(locale)}" dir="${locale === "en" ? "ltr" : "rtl"}">
    <header class="accommodation-detail__heading">${breadcrumb(room.title, locale, routeHref, escapeHtml, true, stayHref)}<button class="accommodation-return" type="button" data-return-availability hidden>${escapeHtml(ui.returnToAvailability)}</button><h1 data-accommodation-title>${escapeHtml(room.title)}</h1><p data-accommodation-description>${escapeHtml(room.description)}</p>${sourceCategoryDetails}${category ? `<p data-accommodation-amenities hidden></p><p data-accommodation-capacity hidden></p>` : ""}</header>    <section class="accommodation-detail__layout" aria-label="${escapeHtml(room.title)}">
      <div class="accommodation-gallery" data-accommodation-gallery>
        <div data-category-tour hidden></div><button class="accommodation-gallery__main" type="button" data-accommodation-image="0" aria-label="${escapeHtml(`${ui.imageOpen}: ${room.title}`)}"><img src="${escapeHtml(heroImage)}" alt=""><span>${escapeHtml(ui.concept)}</span></button>
        <div class="accommodation-gallery__thumbs" data-accommodation-thumbs><button type="button" data-accommodation-image="1" aria-label="${escapeHtml(`${ui.imageOpen}: ${ui.lobbyLabel}`)}"><img src="/damoon-front/assets/lobby-concept.webp" alt="" loading="lazy"><span>${escapeHtml(ui.lobbyLabel)}</span></button></div>
      </div>
      <aside class="accommodation-coordination"><h2>${escapeHtml(ui.coordination)}</h2><p>${escapeHtml(ui.coordinationText)}</p><div class="accommodation-coordination__actions"><a class="button button--primary" href="tel:${escapeHtml(site.phone)}">${escapeHtml(ui.call)} <bdi>${escapeHtml(site.phoneDisplay)}</bdi></a><a class="accommodation-link" href="${escapeHtml(stayHref(`/contact?room=${encodeURIComponent(coordinationCategory)}`))}">${escapeHtml(ui.contact)}</a></div><p class="accommodation-coordination__note">${escapeHtml(ui.requestOnly)}</p><div class="accommodation-times"><h3>${escapeHtml(ui.timings)}</h3><p>${escapeHtml(ui.checkIn)} <span aria-hidden="true">·</span> ${escapeHtml(ui.checkOut)}</p></div></aside>
    </section>
    <div class="accommodation-detail__after">${bookingSlot()}<section class="accommodation-general"><div><h2>${escapeHtml(ui.general)}</h2></div><div><p>${escapeHtml(generalAmenities)}</p><p class="accommodation-muted">${escapeHtml(ui.askRoom)}</p><a class="accommodation-link" href="${escapeHtml(stayHref("/facilities"))}">${escapeHtml(locale === "fa" ? "آشنایی با امکانات هتل" : locale === "ar" ? "تعرّف على مرافق الفندق" : "Explore hotel facilities")}</a></div></section></div>
    <section class="accommodation-related"><h2>${escapeHtml(ui.related)}</h2><div>${relatedRooms.filter((other) => other.slug !== slug).map((other) => { const href = stayHref(`/rooms/${other.slug}`); return `<a href="${escapeHtml(href)}">${escapeHtml(other.title)} <span aria-hidden="true">↗</span></a>`; }).join("")}</div><a class="accommodation-back" href="${escapeHtml(stayHref("/rooms"))}">← ${escapeHtml(ui.allRooms)}</a></section>
    <dialog class="accommodation-lightbox" data-accommodation-dialog aria-label="${escapeHtml(ui.concept)}"><button type="button" class="accommodation-lightbox__close" data-accommodation-close>${escapeHtml(ui.close)}</button><img data-accommodation-dialog-image src="${escapeHtml(heroImage)}" alt=""><p data-accommodation-dialog-caption>${escapeHtml(ui.concept)}</p></dialog>
  </div>`;
}

/** Project approved editorial fields onto the immutable source-backed category fallback. */
export function applyPublishedAccommodationCatalog(root, catalog, locale = "fa", roomGalleries = []) {
  if (!root || !Array.isArray(catalog?.categories)) return false;
  const categories = new Map();
  for (const category of catalog.categories) {
    if (!category || typeof category.slug !== "string" || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(category.slug)) continue;
    if (category.visible !== false && (typeof category.title !== "string" || !category.title.trim())) continue;
    if (category.visible !== false && category.order !== undefined && (!Number.isSafeInteger(category.order) || category.order < 0)) continue;
    categories.set(category.slug, category);
  }
  const galleryByCategory = new Map((Array.isArray(roomGalleries) ? roomGalleries : [])
    .filter((group) => typeof group?.categorySlug === "string" && Array.isArray(group.items))
    .map((group) => [group.categorySlug, group.items.filter((item) => typeof item?.src === "string" && item.src.startsWith("/api/hotel/v1/website/media/"))]));
  const tourByCategory = new Map((Array.isArray(roomGalleries) ? roomGalleries : [])
    .filter((group) => typeof group?.categorySlug === "string" && typeof group?.virtualTourUrl === "string" && group.virtualTourUrl.trim())
    .map((group) => [group.categorySlug, group.virtualTourUrl]));
  const sourceCards = [
    ...(root.matches?.("[data-damoon-source-category], .home-source-room[data-home-category]") ? [root] : []),
    ...root.querySelectorAll("[data-damoon-source-category], .home-source-room[data-home-category]"),
  ];
  const projectedOrder = new Map();
  for (const card of sourceCards) {
    const sourceCode = card.dataset.accommodationCategory || card.dataset.homeCategory;
    const editorialSlug = card.dataset.accommodationEditorialSlug || editorialSlugBySourceCode[sourceCode];
    const category = categories.get(sourceCode) || (editorialSlug ? categories.get(editorialSlug) : undefined);
    const mediaSlug = galleryByCategory.has(sourceCode) ? sourceCode : editorialSlug;
    if (!category) continue; // Keep static reviewed content when no editorial entry is published.
    if (category.visible === false) { card.hidden = true; continue; }
    const title = card.querySelector("[data-accommodation-title]") || card.querySelector(".home-source-room strong");
    if (title && typeof category.title === "string" && category.title.trim()) {
      const count = title.querySelector("small");
      if (count && title.firstChild?.nodeType === Node.TEXT_NODE) title.firstChild.textContent = category.title;
      else title.textContent = category.title;
    }
    const description = card.querySelector("[data-accommodation-description]");
    if (description && typeof category.description === "string" && category.description.trim()) description.textContent = category.description;
    const tourContainer = card.querySelector("[data-category-tour]");
    const tourUrl = tourByCategory.get(sourceCode) || tourByCategory.get(editorialSlug) || (typeof category.virtualTourUrl === "string" ? category.virtualTourUrl : null);
    if (tourContainer && tourUrl) {
      tourContainer.innerHTML = tourViewerMarkup({ url: tourUrl }, typeof category.title === "string" ? category.title : "Virtual tour", undefined, locale);
    }
    const media = galleryByCategory.get(mediaSlug) ?? [];
    const explicitlyListed = galleryByCategory.has(mediaSlug);
    const isClearedGallery = explicitlyListed && media.length === 0;
    const fallbackTitle = typeof category.title === "string" && category.title.trim() ? category.title : title?.textContent?.trim() || "";
    const mainButton = card.querySelector("[data-accommodation-image='0']");
    const mainImage = mainButton?.querySelector("img") || (card.matches(".home-source-room") ? card.querySelector("img") : card.querySelector(".accommodation-card__image img"));
    const preferredHero = media.find((item) => item.slot === "HERO_DESKTOP") || media.find((item) => item.slot === "GALLERY");
    if (mainImage && preferredHero) {
      const mobileHero = media.find((item) => item.slot === "HERO_MOBILE");
      const heroAlt = resolveMediaAlt(preferredHero, fallbackTitle, locale);
      applyPublishedResponsiveImage(mainImage, preferredHero, mobileHero, heroAlt);
      const concept = mainButton?.querySelector("span") || card.querySelector?.(".home-source-room__concept") || card.querySelector?.(".accommodation-card__image figcaption");
      if (concept) concept.hidden = true;
      if (mainButton) { mainButton.setAttribute("aria-label", heroAlt); mainButton.dataset.caption = ""; }
    } else if (mainImage && isClearedGallery) {
      // Explicitly removed hero: neutral placeholder - hide the concept label,
      // do not apply any CMS image and do not restore a conceptual image.
      const concept = mainButton?.querySelector("span") || card.querySelector?.(".home-source-room__concept") || card.querySelector?.(".accommodation-card__image figcaption");
      if (concept) concept.hidden = true;
      if (mainButton) { mainButton.setAttribute("aria-label", fallbackTitle || t(locale).imageAlt); mainButton.dataset.caption = ""; }
    }
    const thumbs = card.querySelector("[data-accommodation-thumbs]");
    if (thumbs) {
      if (isClearedGallery) {
        // Explicitly empty gallery: render no gallery.
        thumbs.replaceChildren();
      } else {
        const items = media.filter((item) => item.slot === "GALLERY" && item.src !== preferredHero?.src);
        if (items.length) thumbs.replaceChildren(...items.map((item, index) => {
          const alt = resolveMediaAlt(item, fallbackTitle, locale);
          const button = document.createElement("button");
          button.type = "button"; button.dataset.accommodationImage = String(index + 1); button.dataset.caption = ""; button.setAttribute("aria-label", alt);
          const image = document.createElement("img"); image.src = item.src; image.alt = alt; image.loading = "lazy";
          button.append(image);
          return button;
        }));
      }
    }
    card.hidden = false;
    if (Number.isSafeInteger(category.order)) projectedOrder.set(card, category.order);
  }
  const sourceParents = new Set(sourceCards.map((card) => card.parentElement).filter(Boolean));
  for (const parent of sourceParents) {
    const ordered = [...parent.children].filter((card) => projectedOrder.has(card));
    ordered.sort((left, right) => projectedOrder.get(left) - projectedOrder.get(right));
    for (const card of ordered) parent.append(card);
  }
  const cards = [
    ...(root.matches?.("[data-accommodation-category]:not([data-damoon-source-category])") ? [root] : []),
    ...root.querySelectorAll("[data-accommodation-category]:not([data-damoon-source-category])"),
  ];
  for (const card of cards) {
    const category = categories.get(card.dataset.accommodationCategory);
    if (!category) { card.hidden = true; continue; }
    const title = card.querySelector("[data-accommodation-title]");
    const description = card.querySelector("[data-accommodation-description]");
    const count = card.querySelector("[data-accommodation-count]");
    if (title && typeof category.title === "string" && category.title.trim()) title.textContent = category.title;
    if (description && typeof category.description === "string") description.textContent = category.description;
    if (count) count.textContent = t(locale).categoryCount(category.count);
    const amenities = card.querySelector("[data-accommodation-amenities]");
    if (amenities) { amenities.textContent = Array.isArray(category.amenities) ? category.amenities.filter((item) => typeof item === "string" && item.trim()).join(" · ") : ""; amenities.hidden = !amenities.textContent; }
    const capacity = card.querySelector("[data-accommodation-capacity]");
    if (capacity) { capacity.textContent = typeof category.capacitySpecification === "string" ? category.capacitySpecification : ""; capacity.hidden = !capacity.textContent; }
    card.hidden = false;
  }
  return true;
}

/**
 * Operational room-type media, as returned by `/api/hotel/v1/room-type-media`.
 *
 * This is presentation data managed in Hotel Operations, independent of the Website Studio
 * editorial payload. Rules that must hold:
 *  - a gallery with items replaces the card/detail imagery;
 *  - a gallery reported `migrated: true` with no items was intentionally cleared, so the
 *    manager's choice is respected: no concept image and no gallery thumbnails are restored;
 *  - a gallery that is absent or `migrated: false` was never configured, so the reviewed
 *    static imagery already in the markup stays exactly as it is.
 */
/**
 * P07: mirrors `isCanonicalTenantDiskUrl` — `/api/media/{org}/tenants/{org}/uploads/{filename}`,
 * every segment properly encoded. Never looser: a foreign host or path is refused.
 */
export function isCanonicalRoomTypeMediaSrc(src) {
  if (typeof src !== "string") return false;
  const parts = src.split("/");
  if (parts.length !== 8 || parts[0] !== "" || parts[1] !== "api" || parts[2] !== "media") return false;
  const [, , , routeOrg, tenants, keyOrg, uploads, filename] = parts;
  if (!routeOrg || !keyOrg || !filename) return false;
  if (encodeURIComponent(routeOrg) !== routeOrg || encodeURIComponent(keyOrg) !== keyOrg || encodeURIComponent(filename) !== filename) return false;
  return routeOrg === keyOrg && tenants === "tenants" && uploads === "uploads";
}

/**
 * P04: a deliberately cleared gallery shows no imagery at all. The concept image and its
 * disclosure caption are removed together, and the media control stops being an image button.
 */
function removeConceptImage(mainImage, mainButton, concept, fallbackTitle, locale) {
  if (concept) { concept.hidden = true; concept.remove?.(); }
  if (mainButton) {
    mainButton.removeAttribute?.("data-accommodation-image");
    try { delete mainButton.dataset.accommodationImage; } catch { /* ignore */ }
    mainButton.setAttribute("aria-label", fallbackTitle || t(locale).imageAlt);
    mainButton.dataset.caption = "";
    mainButton.hidden = true;
  }
  if (mainImage) {
    mainImage.hidden = true;
    mainImage.setAttribute?.("data-cms-cleared", "true");
    mainImage.removeAttribute?.("src");
    try { delete mainImage.src; } catch { /* a real HTMLImageElement keeps its own attribute handling */ }
    mainImage.alt = "";
  }
}

/**
 * A03/A04: a real `<picture>` carries the responsive hero. The rendered parent is a `<button>`,
 * never a picture, so one is created (or the existing one reused) around the image. The desktop
 * `<img>` keeps its own alt text, the mobile `<source>` gets the mobile alt text, and any obsolete
 * source from a previous room type is removed first.
 */
function ensureHeroPicture(image) {
  if (typeof document === "undefined" || !image) return null;
  const parent = image.parentElement;
  if (!parent) return null;
  if (parent.tagName === "PICTURE") return parent;
  const existing = parent.querySelector?.('picture[data-cms-hero-picture="true"]');
  if (existing) return existing;
  const picture = document.createElement("picture");
  picture.dataset.cmsHeroPicture = "true";
  // Move the image inside the picture; a stub parent (tests) has no tree, so link it by hand.
  try { picture.appendChild(image); } catch { /* ignore */ }
  // Only a stub (no real tree) needs the manual link; a real node rejects an assigned parent.
  if (image.parentElement !== picture) { try { image.parentElement = picture; } catch { /* real tree already linked it */ } }
  parent.insertBefore?.(picture, parent.firstChild ?? null);
  return picture;
}

function applyMobileHero(image, mobileHero, desktopHero, fallbackTitle, locale) {
  const picture = ensureHeroPicture(image);
  if (!picture) return;
  const desktopAlt = resolveMediaAlt(desktopHero, fallbackTitle, locale);
  // A04: drop every source left over from the previous gallery before writing the new one.
  for (const stale of picture.querySelectorAll?.('source[data-cms-hero-source="true"]') ?? []) {
    // Detach the source from both the tree and the picture's own child list.
    stale.remove?.();
    const at = picture.children ? Array.prototype.indexOf.call(picture.children, stale) : -1;
    if (at >= 0) picture.children.splice(at, 1);
  }
  picture.dataset.desktopAlt = desktopAlt;
  if (!mobileHero || mobileHero === desktopHero) {
    image.alt = desktopAlt;
    delete picture.dataset.mobileHero;
    delete picture.dataset.mobileAlt;
    return;
  }
  const mobileAlt = resolveMediaAlt(mobileHero, fallbackTitle, locale);
  picture.dataset.mobileHero = "true";
  picture.dataset.mobileAlt = mobileAlt;
  image.alt = desktopAlt;
  const source = document.createElement("source");
  source.setAttribute("media", "(max-width: 640px)");
  source.setAttribute("srcset", mobileHero.src);
  source.dataset.cmsHeroSource = "true";
  source.dataset.altText = mobileAlt;
  picture.insertBefore?.(source, image);
}

/**
 * A04: applying valid media after a clear must undo every hidden state, so a room type that was
 * cleared and then configured again renders its real photograph instead of a blank card.
 */
function restoreHeroControls(mainImage, mainButton, thumbs, dialogImage) {
  if (mainImage) { mainImage.hidden = false; mainImage.removeAttribute?.("data-cms-cleared"); }
  if (mainButton) { mainButton.hidden = false; mainButton.removeAttribute?.("data-accommodation-image"); mainButton.setAttribute("data-accommodation-image", "0"); }
  if (thumbs) thumbs.hidden = false;
  if (dialogImage) dialogImage.hidden = false;
}

/** A gallery may be keyed by the editorial room-type slug or the source code. */
function lookupGallery(bySlug, keys) {
  for (const key of keys) {
    if (!key) continue;
    const gallery = bySlug.get(key);
    if (gallery) return gallery;
  }
  return undefined;
}

export function applyRoomTypeMedia(root, galleries, locale = "fa") {
  if (!root || !Array.isArray(galleries)) return false;
  const bySlug = new Map();
  for (const gallery of galleries) {
    if (!gallery || typeof gallery.roomTypeSlug !== "string") continue;
    const items = (Array.isArray(gallery.items) ? gallery.items : [])
      .filter((item) => isCanonicalRoomTypeMediaSrc(item?.src) && Number.isSafeInteger(item.sortOrder) && item.sortOrder >= 0)
      .sort((left, right) => (left.slot === right.slot ? left.sortOrder - right.sortOrder : left.slot.localeCompare(right.slot)));
    const virtualTourUrl = typeof gallery.virtualTourUrl === "string" && gallery.virtualTourUrl.trim() ? gallery.virtualTourUrl : null;
    bySlug.set(gallery.roomTypeSlug, { items, migrated: gallery.migrated === true, virtualTourUrl });
    // The API keys galleries by room-type slug; the page keys cards by source code. Index both.
    const sourceCode = Object.keys(editorialSlugBySourceCode).find((code) => editorialSlugBySourceCode[code] === gallery.roomTypeSlug);
    if (sourceCode && sourceCode !== gallery.roomTypeSlug) bySlug.set(sourceCode, bySlug.get(gallery.roomTypeSlug));
  }
  if (!bySlug.size) return false;
  let applied = false;

  const cards = [
    ...(root.matches?.("[data-damoon-source-category]") ? [root] : []),
    ...root.querySelectorAll("[data-damoon-source-category]"),
  ];
  for (const card of cards) {
    // The card's source code (single, double, ...) maps to the editorial room-type slug.
    const sourceCode = card.dataset.accommodationCategory;
    const slug = card.dataset.accommodationEditorialSlug || editorialSlugBySourceCode[sourceCode];
    const gallery = lookupGallery(bySlug, [slug, sourceCode, editorialSlugBySourceCode[sourceCode]]);
    if (!gallery) continue;
    const fallbackTitle = card.querySelector("[data-accommodation-title]")?.textContent?.trim() || "";
    const mainButton = card.querySelector("[data-accommodation-image='0']");
    const mainImage = mainButton?.querySelector("img") || card.querySelector(".accommodation-card__image img") || (card.matches(".home-source-room") ? card.querySelector("img") : null);
    const concept = mainButton?.querySelector("span") || card.querySelector?.(".home-source-room__concept") || card.querySelector?.(".accommodation-card__image figcaption");
    // P05: the mobile hero wins on small screens; both carry their own alt text.
    const desktopHero = gallery.items.find((item) => item.slot === "HERO_DESKTOP") || gallery.items.find((item) => item.slot === "GALLERY");
    const mobileHero = gallery.items.find((item) => item.slot === "HERO_MOBILE") || desktopHero;
    const hero = desktopHero;
    const thumbs = card.querySelector("[data-accommodation-thumbs]");
    if (mainImage && hero) {
      restoreHeroControls(mainImage, mainButton, thumbs, null);
      const alt = resolveMediaAlt(desktopHero, fallbackTitle, locale);
      mainImage.src = desktopHero.src; mainImage.alt = alt; mainImage.removeAttribute("loading");
      applyMobileHero(mainImage, mobileHero, desktopHero, fallbackTitle, locale);
      if (concept) concept.hidden = true;
      if (mainButton) { mainButton.setAttribute("aria-label", alt); mainButton.dataset.caption = ""; }
      applied = true;
    } else if (mainImage && gallery.migrated) {
      // P04: an intentionally cleared gallery removes the concept image itself. Never leave an
      // undisclosed placeholder on the page looking like real hotel photography.
      removeConceptImage(mainImage, mainButton, concept, fallbackTitle, locale);
      applied = true;
    }
    if (thumbs) {
      if (gallery.migrated) {
        const items = gallery.items.filter((item) => item.slot === "GALLERY" && item.src !== hero?.src);
        thumbs.replaceChildren(...items.map((item, index) => {
          const alt = resolveMediaAlt(item, fallbackTitle, locale);
          const button = document.createElement("button");
          button.type = "button"; button.dataset.accommodationImage = String(index + 1); button.dataset.caption = ""; button.setAttribute("aria-label", alt);
          const image = document.createElement("img"); image.src = item.src; image.alt = alt; image.loading = "lazy";
          button.append(image);
          return button;
        }));
        // P04: a cleared gallery exposes no lightbox controls at all.
        if (!items.length) thumbs.hidden = true;
        applied = true;
      }
    }
  }

  const details = [
    ...(root.matches?.("[data-accommodation-detail-slug]") ? [root] : []),
    ...root.querySelectorAll("[data-accommodation-detail-slug]"),
  ];
  for (const detail of details) {
    const detailSlug = detail.dataset.accommodationDetailSlug;
    const gallery = lookupGallery(bySlug, [detailSlug, editorialSlugBySourceCode[detailSlug]]);
    if (!gallery) continue;
    const title = detail.querySelector("[data-accommodation-title]")?.textContent?.trim() || "";
    const desktopHero = gallery.items.find((item) => item.slot === "HERO_DESKTOP") || gallery.items.find((item) => item.slot === "GALLERY");
    const mobileHero = gallery.items.find((item) => item.slot === "HERO_MOBILE") || desktopHero;
    const hero = desktopHero;
    const mainButton = detail.querySelector("[data-accommodation-image='0']");
    const mainImage = mainButton?.querySelector("img");
    const concept = mainButton?.querySelector("span");
    const dialogImage = detail.querySelector("[data-accommodation-dialog-image]");
    const tourContainer = detail.querySelector("[data-category-tour]");
    const operationalTourUrl = gallery.virtualTourUrl && gallery.virtualTourUrl.trim() ? gallery.virtualTourUrl : null;


    if (mainImage && hero) {
      restoreHeroControls(mainImage, mainButton, null, dialogImage);
      const alt = resolveMediaAlt(desktopHero, title, locale);
      mainImage.src = desktopHero.src; mainImage.alt = alt; mainImage.removeAttribute("loading");
      applyMobileHero(mainImage, mobileHero, desktopHero, title, locale);
      if (concept) concept.hidden = true;
      if (mainButton) { mainButton.setAttribute("aria-label", alt); mainButton.dataset.caption = ""; }
      if (dialogImage) { dialogImage.hidden = false; dialogImage.src = desktopHero.src; dialogImage.alt = alt; }
      applied = true;
    } else if (gallery.migrated) {
      // P04: a cleared gallery removes the hero, its caption and every lightbox control.
      removeConceptImage(mainImage, mainButton, concept, title, locale);
      if (dialogImage) { dialogImage.hidden = true; dialogImage.removeAttribute?.("src"); dialogImage.alt = ""; }
      applied = true;
    }
    if (tourContainer) {
      detail.querySelector("[data-room-tour-toggle]")?.remove();
      tourContainer.innerHTML = operationalTourUrl ? tourViewerMarkup({ url: operationalTourUrl }, title, undefined, locale) : "";
      const viewer = tourContainer.querySelector(".vtour-viewer");
      tourContainer.hidden = !viewer;
      if (viewer && mainButton) {
        mainButton.hidden = true;
        const showPhotos = document.createElement("button");
        showPhotos.type = "button";
        showPhotos.textContent = locale === "fa" ? "نمایش تصاویر" : locale === "ar" ? "عرض الصور" : "Show photos";
        showPhotos.addEventListener("click", () => { tourContainer.hidden = true; mainButton.hidden = false; });
        if (hero || !gallery.migrated) tourContainer.append(showPhotos);
        const showTour = document.createElement("button");
        showTour.type = "button";
        showTour.textContent = locale === "fa" ? "تور مجازی" : locale === "ar" ? "الجولة الافتراضية" : "Virtual tour";
        showTour.addEventListener("click", () => { tourContainer.hidden = false; mainButton.hidden = true; });
        tourContainer.after(showTour);
        showTour.dataset.roomTourToggle = "";
      } else if (mainButton && hero) mainButton.hidden = false;
      applied = applied || Boolean(viewer);
    }
    const thumbs = detail.querySelector("[data-accommodation-thumbs]");
    if (thumbs && gallery.migrated) {
      const items = gallery.items.filter((item) => item.slot === "GALLERY" && item.src !== hero?.src);
      thumbs.replaceChildren(...items.map((item, index) => {
        const alt = resolveMediaAlt(item, title, locale);
        const button = document.createElement("button");
        button.type = "button"; button.dataset.accommodationImage = String(index + 1); button.dataset.caption = ""; button.setAttribute("aria-label", alt);
        const image = document.createElement("img"); image.src = item.src; image.alt = alt; image.loading = "lazy";
        button.append(image);
        return button;
      }));
      if (!items.length) thumbs.hidden = true;
      applied = true;
    }
  }
  return applied;
}

export function wireAccommodation(root) {
  if (!root || root.dataset.accommodationWired === "true") return;
  root.dataset.accommodationWired = "true";
  const returnButton = root.querySelector("[data-return-availability]");
  let cameFromAvailability = false;
  let sameTabDetailPath = "";
  try {
    sameTabDetailPath = window.sessionStorage.getItem("damoon-availability-return-tab-v1") || "";
    window.sessionStorage.removeItem("damoon-availability-return-tab-v1");
  } catch { /* Direct details visits keep the return action hidden. */ }
  try {
    const referrer = new URL(document.referrer);
    cameFromAvailability = referrer.origin === window.location.origin
      && /^\/(?:fa\/|en\/|ar\/)?hotel-reservations\/start\/?$/.test(referrer.pathname)
      && sameTabDetailPath === window.location.pathname
      && window.history.length > 1;
  } catch { /* Direct details visits keep the return action hidden. */ }
  if (returnButton && cameFromAvailability) {
    returnButton.hidden = false;
    returnButton.addEventListener("click", () => window.history.back());
  }
  const dialog = root.querySelector("[data-accommodation-dialog]");
  if (!dialog) return;
  let opener;
  root.addEventListener("click", (event) => {
    const trigger = event.target.closest("[data-accommodation-image]");
    if (trigger) {
      // On listing pages, the image is wrapped in an <a> tag for navigation.
      // Do not open the lightbox if the trigger is a link (has href).
      if (trigger.tagName === "A" || trigger.hasAttribute("href")) {
        return;
      }
      const image = dialog.querySelector("[data-accommodation-dialog-image]");
      const caption = dialog.querySelector("[data-accommodation-dialog-caption]");
      const triggerImage = trigger.querySelector("img");
      image.src = triggerImage.src;
      image.alt = triggerImage.alt;
      caption.textContent = Object.hasOwn(trigger.dataset, "caption") ? trigger.dataset.caption : trigger.querySelector("span")?.textContent ?? "";
      caption.hidden = !caption.textContent;
      opener = trigger;
      dialog.showModal();
      return;
    }
    if (event.target.closest("[data-accommodation-close]")) dialog.close();
  });
  dialog.addEventListener("close", () => opener?.focus());
  dialog.addEventListener("click", (event) => {
    if (event.target === event.currentTarget) event.currentTarget.close();
  });
}
