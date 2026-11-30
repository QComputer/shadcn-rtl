import { accommodationCategories, roomForLocale, roomForPath } from "./content.js";
import { publishedDamoonTours, tourViewerMarkup } from "./virtual-tour.js";
import { damoonPhysicalCategorySummary, damoonPrintedTariffs } from "./real-accommodation-data.js";

const copy = {
  fa: {
    listingLead: "گروه‌های اقامتی هتل دامون را ببینید و برای انتخاب مناسب برنامه‌تان با پذیرش هماهنگ کنید.",
    categoryCount: (count) => `تعداد گروهی انتخاب‌شده: ${count} · موجودی شبانه نیست`,
    concept: "تصویر مفهومی؛ عکس واقعی اتاق نیست", detail: "مشاهدهٔ جزئیات", coordinateCategory: "درخواست هماهنگی این گروه", requestOnly: "این درخواست، رزرو یا تأیید اتاق و نرخ نیست.", allRooms: "همهٔ گروه‌های اقامتی",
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
    concept: "Concept image; not an actual room photo", detail: "Explore this category", coordinateCategory: "Ask about this category", requestOnly: "This request does not confirm a room or rate.", allRooms: "All accommodation",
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
    concept: "تصميم تصوري؛ ليست صورة فعلية للغرفة", detail: "استكشف هذه الفئة", coordinateCategory: "استفسر عن هذه الفئة", requestOnly: "هذا الطلب لا يؤكد الغرفة أو السعر.", allRooms: "جميع فئات الإقامة",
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
        const coordinateHref = stayHref(`/contact?room=${encodeURIComponent(item.code || item.slug)}`);
        return `<article class="accommodation-card" data-accommodation-category="${escapeHtml(item.code || item.slug)}" ${sourceListing ? "data-damoon-source-category" : ""}>
          <figure class="accommodation-card__image">
            <img src="${escapeHtml(presentationRoom?.image || "/damoon-front/assets/room-concept-1.webp")}" alt="" loading="${index ? "lazy" : "eager"}">
            <figcaption>${escapeHtml(ui.concept)}</figcaption>
          </figure>
          <div class="accommodation-card__body">
            <h2 data-accommodation-title>${escapeHtml(title)}</h2>
            <p data-accommodation-description>${escapeHtml(sourceListing ? ui.sourceUnknown : item.description)}</p>
            <p class="accommodation-card__count" data-accommodation-count>${escapeHtml(sourceListing ? ui.sourceCount(item.count) : ui.categoryCount(item.count))}</p>
            <div class="accommodation-card__actions"><a class="accommodation-link" href="${escapeHtml(href)}" aria-label="${escapeHtml(`${ui.detail}: ${title}`)}">${escapeHtml(ui.detail)} <span aria-hidden="true">↗</span></a><a class="button button--primary accommodation-card__coordinate" href="${escapeHtml(coordinateHref)}" aria-label="${escapeHtml(`${ui.coordinateCategory}: ${title}`)}">${escapeHtml(ui.coordinateCategory)}</a><p>${escapeHtml(ui.requestOnly)}</p></div>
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
  const sourceCategoryDetails = sourceCategories.length ? `<div class="accommodation-card__count" data-accommodation-count><ul>${sourceCategories.map((item) => `<li>${escapeHtml(sourceCategoryTitle(item, locale))}: ${escapeHtml(ui.sourceCount(item.count))}</li>`).join("")}</ul><p>${escapeHtml(ui.sourceUnknown)}</p></div>` : "";
  const roomTours = publishedDamoonTours().filter((tour) =>
    tour.representation !== "CONCEPTUAL_PREVIEW" && tour.roomSlugs.includes(slug));
  const generalAmenities = ui.generalText;
  return `<div class="accommodation-page accommodation-detail" ${category ? `data-accommodation-category="${escapeHtml(sourceCategories[0]?.code || category.slug)}"` : sourceCategories.length ? `data-accommodation-category="${escapeHtml(sourceCategories[0].code)}"` : ""} ${sourceCategories.length ? "data-damoon-source-category" : ""} lang="${escapeHtml(locale)}" dir="${locale === "en" ? "ltr" : "rtl"}">
    <header class="accommodation-detail__heading">${breadcrumb(room.title, locale, routeHref, escapeHtml, true, stayHref)}<h1 data-accommodation-title>${escapeHtml(room.title)}</h1><p data-accommodation-description>${escapeHtml(room.description)}</p>${sourceCategoryDetails}${category ? `<p data-accommodation-amenities hidden></p><p data-accommodation-capacity hidden></p>` : ""}</header>
    <section class="accommodation-detail__layout" aria-label="${escapeHtml(room.title)}">
      <div class="accommodation-gallery" data-accommodation-gallery>
        <button class="accommodation-gallery__main" type="button" data-accommodation-image="0" aria-label="${escapeHtml(`${ui.imageOpen}: ${room.title}`)}"><img src="${escapeHtml(heroImage)}" alt=""><span>${escapeHtml(ui.concept)}</span></button>
        <div class="accommodation-gallery__thumbs"><button type="button" data-accommodation-image="1" aria-label="${escapeHtml(`${ui.imageOpen}: ${ui.lobbyLabel}`)}"><img src="/damoon-front/assets/lobby-concept.webp" alt="" loading="lazy"><span>${escapeHtml(ui.lobbyLabel)}</span></button></div>
        <a class="accommodation-link" href="${escapeHtml(stayHref(`/virtual-tour?room=${encodeURIComponent(slug)}`))}">${escapeHtml(ui.generalTour)}</a>
      </div>
      <aside class="accommodation-coordination"><h2>${escapeHtml(ui.coordination)}</h2><p>${escapeHtml(ui.coordinationText)}</p><div class="accommodation-coordination__actions"><a class="button button--primary" href="tel:${escapeHtml(site.phone)}">${escapeHtml(ui.call)} <bdi>${escapeHtml(site.phoneDisplay)}</bdi></a><a class="accommodation-link" href="${escapeHtml(stayHref(`/contact?room=${encodeURIComponent(coordinationCategory)}`))}">${escapeHtml(ui.contact)}</a></div><p class="accommodation-coordination__note">${escapeHtml(ui.requestOnly)}</p><div class="accommodation-times"><h3>${escapeHtml(ui.timings)}</h3><p>${escapeHtml(ui.checkIn)} <span aria-hidden="true">·</span> ${escapeHtml(ui.checkOut)}</p></div></aside>
    </section>
    <div class="accommodation-detail__after">${bookingSlot()}${roomTours.length ? `<section class="accommodation-tour"><h2>${escapeHtml(locale === "fa" ? "تور این گروه اقامتی" : locale === "ar" ? "جولة فئة الإقامة" : "Tour this room category")}</h2>${roomTours.map((tour) => tourViewerMarkup(tour, `${room.title} · ${tour.id}`, undefined, locale)).join("")}</section>` : ""}<section class="accommodation-general"><div><h2>${escapeHtml(ui.general)}</h2></div><div><p>${escapeHtml(generalAmenities)}</p><p class="accommodation-muted">${escapeHtml(ui.askRoom)}</p><a class="accommodation-link" href="${escapeHtml(stayHref("/facilities"))}">${escapeHtml(locale === "fa" ? "آشنایی با امکانات هتل" : locale === "ar" ? "تعرّف على مرافق الفندق" : "Explore hotel facilities")}</a></div></section></div>
    <section class="accommodation-related"><h2>${escapeHtml(ui.related)}</h2><div>${relatedRooms.filter((other) => other.slug !== slug).map((other) => { const href = stayHref(`/rooms/${other.slug}`); return `<a href="${escapeHtml(href)}">${escapeHtml(other.title)} <span aria-hidden="true">↗</span></a>`; }).join("")}</div><a class="accommodation-back" href="${escapeHtml(stayHref("/rooms"))}">← ${escapeHtml(ui.allRooms)}</a></section>
    <dialog class="accommodation-lightbox" data-accommodation-dialog aria-label="${escapeHtml(ui.concept)}"><button type="button" class="accommodation-lightbox__close" data-accommodation-close>${escapeHtml(ui.close)}</button><img data-accommodation-dialog-image src="${escapeHtml(heroImage)}" alt=""><p data-accommodation-dialog-caption>${escapeHtml(ui.concept)}</p></dialog>
  </div>`;
}

/** Apply only published locale-specific labels and counts to stable local cards. */
export function applyPublishedAccommodationCatalog(root, catalog, locale = "fa") {
  if (!root || !Array.isArray(catalog?.categories)) return false;
  const categories = new Map();
  for (const category of catalog.categories) {
    if (!category || typeof category.slug !== "string" || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(category.slug)) continue;
    if (typeof category.title !== "string" || !category.title.trim() || !Number.isSafeInteger(category.count) || category.count < 0) continue;
    categories.set(category.slug, category);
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
    if (title) title.textContent = category.title;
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

export function wireAccommodation(root) {
  if (!root || root.dataset.accommodationWired === "true") return;
  root.dataset.accommodationWired = "true";
  const dialog = root.querySelector("[data-accommodation-dialog]");
  if (!dialog) return;
  let opener;
  root.addEventListener("click", (event) => {
    const trigger = event.target.closest("[data-accommodation-image]");
    if (trigger) {
      const image = dialog.querySelector("[data-accommodation-dialog-image]");
      const caption = dialog.querySelector("[data-accommodation-dialog-caption]");
      image.src = trigger.querySelector("img").src;
      caption.textContent = trigger.querySelector("span").textContent;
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
