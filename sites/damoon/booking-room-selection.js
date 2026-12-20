import { allowedVirtualTourUrl, DAMOON_VTOUR_COPY, tourViewerMarkup } from "./virtual-tour.js";
import { localizedAmenityLabel } from "./booking-flow.js";
import { mountDocumentActions } from "./booking-documents.js";

export const MAX_ROOM_UNITS = 8;
const bedPlaces = { single: 1, double: 2, queen: 2, king: 2, sofa: 2, bunk: 2, crib: 1 };
const bedNames = {
  en: { single: "Single", double: "Double", queen: "Queen", king: "King", sofa: "Sofa", bunk: "Bunk", crib: "Crib" },
  fa: { single: "تک‌نفره", double: "دونفره", queen: "کوئین", king: "کینگ", sofa: "مبل", bunk: "دوطبقه", crib: "تخت کودک" },
  ar: { single: "مفرد", double: "مزدوج", queen: "كوين", king: "كينغ", sofa: "أريكة", bunk: "بطابقين", crib: "سرير طفل" },
};
const copy = {
  en: { details: "Room details and media", gallery: "Room gallery", tour: "Virtual tour", sample: "The hotel assigns the final physical room.", close: "Close", plan: "Plan multiple rooms", preview: "Planning only. Multi-room requests are not available yet.", qty: "Quantity", adults: "Adults", child: "Child", unit: "Room", capacity: "Capacity", beds: "Beds", size: "Size", amenities: "Amenities", nightly: "Average per night", total: "Stay total", estimate: "Estimated total", duration: "Nights", summary: "Selection summary", assign: "Assign each guest to a room", invalid: "Choose up to eight available rooms and assign all guests within each room’s limits.", loading: "Loading room media…", unavailable: "Room media unavailable.", previous: "Previous image", next: "Next image", noMedia: "No room images configured.", select: "Select room", choose: "Choose room", sqm: "m²" },
  fa: { details: "جزئیات و رسانه اتاق", gallery: "گالری اتاق", tour: "تور مجازی", sample: "شماره نهایی اتاق را مدیریت هتل تعیین می‌کند.", close: "بستن", plan: "برنامه‌ریزی چند اتاق", preview: "فقط برنامه‌ریزی؛ ثبت درخواست چند اتاق هنوز فعال نیست.", qty: "تعداد", adults: "بزرگسال", child: "کودک", unit: "اتاق", capacity: "ظرفیت", beds: "تخت‌ها", size: "مساحت", amenities: "امکانات", nightly: "میانگین هر شب", total: "هزینه اقامت", estimate: "مبلغ تقریبی", duration: "شب", summary: "خلاصه انتخاب", assign: "مهمانان را به اتاق‌ها اختصاص دهید", invalid: "حداکثر هشت اتاق موجود انتخاب کنید و ظرفیت هر اتاق را رعایت کنید.", loading: "در حال دریافت رسانه اتاق…", unavailable: "رسانه اتاق در دسترس نیست.", previous: "تصویر قبلی", next: "تصویر بعدی", noMedia: "تصویری برای اتاق ثبت نشده است.", select: "انتخاب اتاق", choose: "انتخاب اتاق", sqm: "متر مربع" },
  ar: { details: "تفاصيل الغرفة والوسائط", gallery: "معرض الغرفة", tour: "جولة افتراضية", sample: "تحدد إدارة الفندق الغرفة الفعلية النهائية.", close: "إغلاق", plan: "تخطيط عدة غرف", preview: "للتخطيط فقط. طلب عدة غرف غير متاح بعد.", qty: "العدد", adults: "البالغون", child: "طفل", unit: "غرفة", capacity: "السعة", beds: "الأسرة", size: "المساحة", amenities: "المرافق", nightly: "متوسط الليلة", total: "إجمالي الإقامة", estimate: "الإجمالي التقديري", duration: "ليالٍ", summary: "ملخص الاختيار", assign: "وزع الضيوف على الغرف", invalid: "اختر حتى ثماني غرف متاحة وراع سعة كل غرفة.", loading: "جار تحميل الوسائط…", unavailable: "وسائط الغرفة غير متاحة.", previous: "الصورة السابقة", next: "الصورة التالية", noMedia: "لا توجد صور للغرفة.", select: "اختر الغرفة", choose: "اختيار الغرفة", sqm: "م²" },
};
const rateLabel = { en: "Rate plan", fa: "نرخ اقامت", ar: "خطة السعر" };
const requestCopy = {
  en: { review: "Review request", contact: "Contact", name: "Full name", phone: "Phone", email: "Email (optional)", note: "Special requests", send: "Submit booking request", received: "Request received. Save both values for secure tracking.", failed: "Request unavailable. Review availability and try again.", back: "Back", total: "Quoted total", track: "Tracking token" },
  fa: { review: "بررسی درخواست", contact: "اطلاعات تماس", name: "نام کامل", phone: "تلفن", email: "ایمیل (اختیاری)", note: "درخواست ویژه", send: "ارسال درخواست رزرو", received: "درخواست دریافت شد. هر دو مقدار را برای پیگیری امن نگه دارید.", failed: "درخواست در دسترس نیست. موجودی را بررسی و دوباره تلاش کنید.", back: "بازگشت", total: "مبلغ پیشنهاد", track: "رمز پیگیری" },
  ar: { review: "مراجعة الطلب", contact: "بيانات الاتصال", name: "الاسم الكامل", phone: "الهاتف", email: "البريد (اختياري)", note: "طلبات خاصة", send: "إرسال طلب الحجز", received: "تم استلام الطلب. احتفظ بالقيمتين للتتبع الآمن.", failed: "الطلب غير متاح. تحقق من التوفر وحاول مجدداً.", back: "رجوع", total: "السعر المعروض", track: "رمز التتبع" },
};
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const localized = (value, locale) => typeof value === "string" ? value : value?.[locale] || value?.en || value?.fa || "";
const imageUrl = value => typeof value === "string" && (/^\/api\/media\/[A-Za-z0-9_/-]+\/[A-Za-z0-9_.-]+$/.test(value) || /^\/uploads\/[A-Za-z0-9_.-]+$/.test(value) || /^https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\//i.test(value)) ? value : "";
const amount = value => typeof value === "string" && /^\d+$/.test(value) ? BigInt(value) : null;
const metricCopy = {
  en: { available: "Available units", beds: "Beds", capacity: "Maximum guests", next: "Continue with selection", quoted: "Price is verified for the assigned guests at review." },
  fa: { available: "واحدهای موجود", beds: "تعداد تخت‌ها", capacity: "حداکثر مهمان", next: "ادامه با انتخاب", quoted: "قیمت برای مهمانان هر اتاق هنگام بررسی تأیید می‌شود." },
  ar: { available: "الوحدات المتاحة", beds: "الأسرة", capacity: "الحد الأقصى للضيوف", next: "المتابعة بالاختيار", quoted: "يتم التحقق من السعر للضيوف الموزعين عند المراجعة." },
};
const metricIcons = {
  available: '<path d="M3 21V5l9-2v18M12 5h8v16M7 12h1m8-3h1m-1 4h1m-1 4h1M2 21h20"/>',
  beds: '<path d="M3 19V8m18 11v-7H3m0 4h18M6 12V8h5v4m2 0V8h5a3 3 0 0 1 3 3v1"/>',
  capacity: '<circle cx="9" cy="8" r="3"/><path d="M2 20v-2a7 7 0 0 1 14 0v2H2Zm14-15a3 3 0 0 1 0 6m2 3a6 6 0 0 1 4 6"/>',
};

/** One card per room type, preserving the server's rate order. */
export function uniqueRoomOptions(options) {
  const byType = new Map();
  for (const option of options) {
    const key = option?.roomType?.id;
    if (!key) continue;
    if (!byType.has(key)) byType.set(key, option);
  }
  return [...byType.values()];
}

export function roomGuestLimit(room) {
  const c = room?.capacity;
  if (!c || !Array.isArray(room?.beds) || !room.beds.length) return 0;
  const beds = room.beds.reduce((sum, b) => sum + (Number.isInteger(b.count) && b.count > 0 ? (bedPlaces[b.kind] || 0) * b.count : 0), 0);
  return Math.max(0, Math.min(Number(c.maxOccupancy) || 0, beds));
}

/** Preview validation mirrors the server's per-room adult, child and bed limits. */
export function validateRoomSelection(options, quantities, units, adults, children, minimumUnits = 1) {
  if (!Array.isArray(options) || !Array.isArray(units) || !quantities) return false;
  const ids = new Set(options.map(o => o.roomType.id));
  if (Object.keys(quantities).some(id => !ids.has(id))) return false;
  if (options.some(o => !Number.isInteger(quantities[o.roomType.id] ?? 0) || (quantities[o.roomType.id] ?? 0) < 0 || (quantities[o.roomType.id] ?? 0) > Math.min(MAX_ROOM_UNITS, o.availableRoomCount))) return false;
  const expected = options.flatMap(o => Array.from({ length: quantities[o.roomType.id] || 0 }, () => o));
  if (expected.length < minimumUnits || expected.length > MAX_ROOM_UNITS || expected.length !== units.length) return false;
  let adultCount = 0, childCount = 0;
  for (let i = 0; i < units.length; i++) {
    const u = units[i], room = expected[i].roomType, c = room.capacity;
    if (!Number.isInteger(u.adults) || u.adults < 1 || u.adults > c.maxAdults || !Number.isInteger(u.children) || u.children < 0 || u.children > c.maxChildren || u.adults + u.children > roomGuestLimit(room)) return false;
    adultCount += u.adults; childCount += u.children;
  }
  return adultCount === adults && childCount === children;
}

export function mountRoomSelectionTools({ root, locale, property, getQuery, search, formatMoney, minimumUnits = 1 }) {
  const t = copy[locale] || copy.en;
  const metric = metricCopy[locale] || metricCopy.en;
  const rt = requestCopy[locale] || requestCopy.en;
  let multiEnabled = false;
  const mediaDialog = document.createElement("dialog"), planner = document.createElement("dialog");
  mediaDialog.className = planner.className = "booking-room-dialog";
  mediaDialog.setAttribute("aria-label", t.details); planner.setAttribute("aria-label", t.plan);
  root.append(mediaDialog, planner);
  function compactRow(option, index) {
    const room = option.roomType || {}, capacity = room.capacity?.maxOccupancy;
    const beds = Array.isArray(room.beds) ? room.beds.reduce((sum, bed) => sum + (Number.isInteger(bed.count) && bed.count > 0 ? bed.count : 0), 0) : 0;
    const values = [["available", option.availableRoomCount], ["beds", beds || null], ["capacity", capacity]];
    const facts = values.filter(([, count]) => Number.isInteger(count) && count > 0).map(([key, count]) =>
      `<span class="booking-room-list__metric" title="${esc(metric[key])}"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${metricIcons[key]}</svg><span class="booking-room-list__sr">${esc(metric[key])}: </span><b>${new Intl.NumberFormat(locale).format(count)}</b></span>`).join("");
    return `<button type="button" class="booking-room-list__row" data-room-row="${index}" aria-haspopup="dialog"><strong>${esc(room.name || room.slug)}</strong><span class="booking-room-list__metrics">${facts}</span></button>`;
  }
  let choosingType = false, advancedOpen = false;
  const labels = ({ en: { add: "Add another room type", remove: "Remove", next: "Continue", approval: "Your request is subject to hotel approval and room assignment." }, fa: { add: "افزودن نوع اتاق دیگر", remove: "حذف", next: "ادامه", approval: "درخواست پس از بررسی و تخصیص اتاق توسط مدیریت تأیید می‌شود." }, ar: { add: "إضافة نوع غرفة آخر", remove: "إزالة", next: "متابعة", approval: "يخضع الطلب لموافقة الإدارة وتخصيص الغرفة." } })[locale] || {};
  let mediaPromise, mediaVersion = 0, plannerVersion = 0, quantities = {}, units = [], options = [], rateOptions = [], opener = null, plannerOpener = null, afterMediaClose = null, planKey = "", compactPlanner = false;
  function media() {
    if (!mediaPromise) mediaPromise = fetch("/api/hotel/v1/room-type-media?propertySlug=" + encodeURIComponent(property), { credentials: "same-origin" })
      .then(r => { if (!r.ok) throw Error(); return r.json(); }).then(data => Array.isArray(data.roomGalleries) ? data.roomGalleries : [])
      .catch(() => { mediaPromise = null; return []; });
    return mediaPromise;
  }
  const galleryFor = (rows, room) => rows.find(r => r.roomTypeSlug === room?.slug);
  const galleryImages = gallery => (Array.isArray(gallery?.items) ? gallery.items : [])
    .filter(item => imageUrl(item.src))
    .sort((a, b) => {
      const priority = slot => slot === "HERO_DESKTOP" ? 0 : slot === "GALLERY" ? 1 : 2;
      return priority(a.slot) - priority(b.slot) || (a.sortOrder || 0) - (b.sortOrder || 0);
    });
  const photo = gallery => imageUrl(galleryImages(gallery)[0]?.src);
  function facts(o, showPrice = true) {
    const r = o.roomType, c = r.capacity || {};
    const beds = Array.isArray(r.beds) ? r.beds.filter(b => bedPlaces[b.kind] && b.count > 0).map(b => b.count + " × " + (bedNames[locale]?.[b.kind] || b.kind)).join(" · ") : "";
    const amenities = Array.isArray(r.amenities) ? r.amenities.map(a => localizedAmenityLabel(a.key, locale) || a.label || a.key).filter(Boolean).join(" · ") : "";
    const rows = [[t.capacity, c.maxOccupancy], [t.beds, beds], [t.size, r.sizeSqm ? r.sizeSqm + " " + t.sqm : ""], [t.amenities, amenities],
      [t.nightly, !showPrice || o.averageNightlyRate == null ? "" : formatMoney(o.averageNightlyRate, o.ratePlan?.currency, locale)],
      [t.total, !showPrice || o.totalRate == null ? "" : formatMoney(o.totalRate, o.ratePlan?.currency, locale)]];
    return "<dl class=\"booking-room-facts\">" + rows.filter(([, v]) => v !== "" && v != null).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("") + "</dl>";
  }
  function closeButton() { return `<button type="button" class="booking-link" data-room-close>${esc(t.close)}</button>`; }
  function specifications(room) {
    const beds = Array.isArray(room?.beds) ? room.beds.filter(b => bedPlaces[b.kind] && b.count > 0).map(b => b.count + " × " + (bedNames[locale]?.[b.kind] || b.kind)).join(" · ") : "";
    return [[t.beds, beds], [t.size, room?.sizeSqm ? room.sizeSqm + " " + t.sqm : ""]]
      .filter(([, value]) => value).map(([label, value]) => `<p>${esc(label)} · ${esc(value)}</p>`).join("");
  }
  function openMedia(o, select, siblings = [], planning = false) {
    if (!mediaDialog.open) opener = document.activeElement;
    const version = ++mediaVersion;
    const max = Math.min(MAX_ROOM_UNITS, getQuery()?.occupancy?.adults || 1, Math.max(0, o.availableRoomCount || 0));
    mediaDialog.innerHTML = `<header><h2>${esc(o.roomType.name)}</h2>${closeButton()}</header>${siblings.length > 1 ? `<label>${esc(t.unit)} <select data-media-room>${siblings.map((item, i) => `<option value="${i}" ${item.roomType.id === o.roomType.id ? "selected" : ""}>${esc(item.roomType.name)}</option>`).join("")}</select></label>` : ""}${facts(o, !planning)}<div data-room-media><p role="status">${esc(t.loading)}</p></div>${planning ? `<label>${esc(t.qty)} <select data-dialog-quantity>${Array.from({ length: max }, (_, n) => `<option value="${n + 1}">${n + 1}</option>`).join("")}</select></label>` : ""}<button type="button" class="booking-submit" data-room-select ${planning && !max ? "disabled" : ""}>${esc(planning ? metric.next : t.select)}</button>`;
    mediaDialog.querySelector("[data-room-close]").onclick = () => mediaDialog.close();
    mediaDialog.querySelector("[data-room-select]").onclick = () => { const count = Number(mediaDialog.querySelector("[data-dialog-quantity]")?.value || 1); afterMediaClose = () => select?.(o, count); mediaDialog.close(); };
    const switcher = mediaDialog.querySelector("[data-media-room]");
    if (switcher) switcher.onchange = () => { openMedia(siblings[+switcher.value], select, siblings, planning); mediaDialog.querySelector("[data-media-room]")?.focus(); };
    if (!mediaDialog.open) mediaDialog.showModal();
    media().then(rows => {
      if (version !== mediaVersion || !mediaDialog.open) return;
      const gallery = galleryFor(rows, o.roomType), target = mediaDialog.querySelector("[data-room-media]");
      const images = galleryImages(gallery); let index = 0;
      const draw = () => {
        const img = images[index];
        target.innerHTML = `<h3>${esc(t.gallery)}</h3>${img ? `<img class="booking-room-photo" src="${esc(imageUrl(img.src))}" alt="${esc(localized(img.altText, locale) || o.roomType.name)}"><div><button type="button" data-prev>${esc(t.previous)}</button><button type="button" data-next>${esc(t.next)}</button> ${index + 1} / ${images.length}</div>` : `<p>${esc(t.noMedia)}</p>`}`;
        target.querySelector("[data-prev]")?.addEventListener("click", () => { index = (index + images.length - 1) % images.length; draw(); target.querySelector("[data-prev]")?.focus(); });
        target.querySelector("[data-next]")?.addEventListener("click", () => { index = (index + 1) % images.length; draw(); target.querySelector("[data-next]")?.focus(); });
      };
      draw();
      if (allowedVirtualTourUrl(gallery?.virtualTourUrl)) {
        const button = document.createElement("button"); button.type = "button"; button.textContent = t.tour;
        const viewer = document.createElement("div");
        button.onclick = () => {
          viewer.innerHTML = tourViewerMarkup({ url: gallery.virtualTourUrl }, o.roomType.name, undefined, locale);
          const iframe = viewer.querySelector("iframe"), status = viewer.querySelector("[data-vtour-status]");
          const tourCopy = DAMOON_VTOUR_COPY[locale] || DAMOON_VTOUR_COPY.en;
          iframe?.addEventListener("load", () => { status.textContent = tourCopy.loaded; }, { once: true });
          iframe?.addEventListener("error", () => { status.textContent = tourCopy.failed; }, { once: true });
          viewer.querySelector("[data-vtour-fullscreen]")?.addEventListener("click", async () => {
            try { await iframe.requestFullscreen(); } catch { status.textContent = tourCopy.fullscreenFailed; }
          });
          button.remove(); viewer.querySelector("[data-vtour-fullscreen]")?.focus();
        };
        target.after(button, viewer, Object.assign(document.createElement("p"), { textContent: t.sample }));
      }
    });
  }
  mediaDialog.addEventListener("close", () => { ++mediaVersion; mediaDialog.innerHTML = ""; const action = afterMediaClose; afterMediaClose = null; opener?.focus(); action?.(); });
  function rebuildUnits() {
    const previous = units;
    units = options.flatMap(o => Array.from({ length: quantities[o.roomType.id] || 0 }, (_, i) =>
      previous.find(u => u.key === o.roomType.id + ":" + i) || { key: o.roomType.id + ":" + i, adults: 1, children: 0 }));
    const party = getQuery()?.occupancy;
    if (!party) return;
    // Rebalance when quantities change. The guest can adjust the resulting allocation.
    units.forEach(u => { u.adults = 1; u.children = 0; });
    let adults = Math.max(0, party.adults - units.length), children = party.children;
    for (const u of units) {
      const room = options.find(o => u.key.startsWith(o.roomType.id + ":"))?.roomType;
      const extra = Math.max(0, Math.min(adults, (room?.capacity?.maxAdults || 0) - 1, roomGuestLimit(room) - 1));
      u.adults += extra; adults -= extra;
    }
    for (const u of units) {
      const room = options.find(o => u.key.startsWith(o.roomType.id + ":"))?.roomType;
      const count = Math.max(0, Math.min(children, room?.capacity?.maxChildren || 0, roomGuestLimit(room) - u.adults));
      u.children = count; children -= count;
    }
  }
  function drawPlanner() {
    const q = getQuery(), total = units.length;
    const maxUnits = Math.min(MAX_ROOM_UNITS, q.occupancy.adults);
    const selected = options.filter(o => quantities[o.roomType.id] > 0);
    const valid = validateRoomSelection(options, quantities, units, q.occupancy.adults, q.occupancy.children, minimumUnits);
    const currencies = new Set(selected.map(o => o.ratePlan?.currency));
    const currency = currencies.size === 1 ? [...currencies][0] : null;
    const sum = currencies.size > 1 ? null : selected.reduce((n, o) => {
      const a = amount(o.totalRate);
      return n === null || a === null ? null : n + a * BigInt(quantities[o.roomType.id]);
    }, 0n);
    const canAdd = total < maxUnits;
    const addable = options.filter(o => !quantities[o.roomType.id] && o.availableRoomCount > 0);
    const selectedRows = selected.map(o => {
      const i = options.indexOf(o), count = quantities[o.roomType.id];
      const max = Math.min(o.availableRoomCount, maxUnits - total + count);
      const rates = rateOptions.filter(r => r.roomType.id === o.roomType.id);
      return `<li><strong>${esc(o.roomType.name)}</strong><label>${esc(t.qty)} <select data-quantity="${i}">${Array.from({ length: max }, (_, n) => `<option value="${n + 1}" ${count === n + 1 ? "selected" : ""}>${n + 1}</option>`).join("")}</select></label><button type="button" class="booking-link" data-remove-type="${i}">${esc(labels.remove)}</button>${rates.length > 1 ? `<label>${esc(rateLabel[locale] || rateLabel.en)} <select data-plan-rate="${i}">${rates.map(r => `<option value="${esc(r.ratePlan.id)}" ${r.ratePlan.id === o.ratePlan.id ? "selected" : ""}>${esc(r.ratePlan.name)}</option>`).join("")}</select></label>` : ""}</li>`;
    }).join("");
    planner.innerHTML = `<header><h2>${esc(t.plan)}</h2>${closeButton()}</header>
      <section><h3>${esc(t.summary)}</h3><ul class="booking-room-selected">${selectedRows}</ul>
      ${canAdd && addable.length ? `<button type="button" class="booking-link" data-add-room>${esc(labels.add)}</button>` : ""}
      ${choosingType && canAdd ? `<div class="booking-room-list">${addable.map(o => `<button type="button" class="booking-room-list__row" data-add-type="${options.indexOf(o)}">${esc(o.roomType.name)}</button>`).join("")}</div>` : ""}
      <p>${esc(labels.approval)}</p></section>
      ${total > 1 || q.occupancy.children > 0 ? `<details data-allocation ${advancedOpen ? "open" : ""}><summary>${esc(t.assign)}</summary>
      ${units.map((u, i) => `<fieldset class="booking-room-unit"><legend>${esc(t.unit)} ${i + 1} · ${esc(options.find(o => u.key.startsWith(o.roomType.id + ":"))?.roomType.name)}</legend><label>${esc(t.adults)} <input type="number" min="1" max="12" value="${u.adults}" data-unit-adults="${i}"></label><label>${esc(t.child)} <input type="number" min="0" max="12" value="${u.children}" data-unit-children="${i}"></label></fieldset>`).join("")}</details>` : ""}
      <section aria-live="polite"><p>${esc(t.estimate)}: ${sum === null || !currencies.size ? "—" : esc(formatMoney(String(sum), currency, locale))}</p>
      ${valid ? "" : `<p>${esc(t.invalid)}</p>`}
      ${multiEnabled ? `<button type="button" class="booking-submit" data-review-request ${valid ? "" : "disabled"}>${esc(labels.next)}</button>` : `<p>${esc(t.preview)}</p>`}</section>`;
    planner.querySelector("[data-review-request]")?.addEventListener("click", () => void reviewRequest());
    planner.querySelector("[data-room-close]").onclick = () => planner.close();
    planner.querySelector("[data-add-room]")?.addEventListener("click", () => { choosingType = !choosingType; drawPlanner(); planner.querySelector("[data-add-room]")?.focus(); });
    planner.querySelectorAll("[data-add-type]").forEach(el => el.onclick = () => {
      if (units.length >= maxUnits) return;
      quantities[options[+el.dataset.addType].roomType.id] = 1;
      choosingType = false; rebuildUnits(); drawPlanner(); planner.querySelector("[data-add-room]")?.focus();
    });
    planner.querySelectorAll("[data-remove-type]").forEach(el => el.onclick = () => {
      delete quantities[options[+el.dataset.removeType].roomType.id];
      choosingType = false; rebuildUnits(); drawPlanner(); planner.querySelector("[data-add-room]")?.focus();
    });
    planner.querySelectorAll("[data-quantity]").forEach(el => el.onchange = () => {
      quantities[options[+el.dataset.quantity].roomType.id] = +el.value;
      choosingType = false; rebuildUnits(); drawPlanner(); planner.querySelector(`[data-quantity="${el.dataset.quantity}"]`)?.focus();
    });
    planner.querySelectorAll("[data-plan-rate]").forEach(el => el.onchange = () => {
      const index = +el.dataset.planRate, roomId = options[index].roomType.id;
      const rate = rateOptions.find(r => r.roomType.id === roomId && r.ratePlan.id === el.value);
      if (rate) options[index] = rate;
      drawPlanner(); planner.querySelector(`[data-plan-rate="${index}"]`)?.focus();
    });
    planner.querySelector("[data-allocation]")?.addEventListener("toggle", event => { advancedOpen = event.target.open; });
    planner.querySelectorAll("[data-unit-adults],[data-unit-children]").forEach(el => el.onchange = () => {
      const adult = el.dataset.unitAdults !== undefined, i = +(adult ? el.dataset.unitAdults : el.dataset.unitChildren);
      units[i][adult ? "adults" : "children"] = Number(el.value); advancedOpen = true; drawPlanner();
      planner.querySelector(`[data-unit-${adult ? "adults" : "children"}="${i}"]`)?.focus();
    });
  }
  async function reviewRequest() {
    const selection = getQuery();
    if (!multiEnabled || !selection || !validateRoomSelection(options, quantities, units, selection.occupancy.adults, selection.occupancy.children, minimumUnits)) return;
    const q = selection, childAges = [...(q.occupancy.childAges || [])];
    let childIndex = 0;
    const requestedUnits = units.map(u => {
      const option = options.find(o => u.key.startsWith(o.roomType.id + ":"));
      const ages = childAges.slice(childIndex, childIndex + u.children); childIndex += u.children;
      return { roomTypeId: option.roomType.id, ratePlanId: option.ratePlan.id, adults: u.adults, childAges: ages };
    });
    const status = document.createElement("p"); status.role = "status"; status.textContent = t.loading; planner.append(status);
    const failureCopy = error => {
      const status = error.status;
      if (error.stayLimit) return locale === "fa" ? "تاریخ ورود یا مدت اقامت خارج از محدوده مجاز است. تاریخ‌ها را دوباره انتخاب کنید." : locale === "ar" ? "تاريخ الوصول أو مدة الإقامة خارج الحدود المسموحة. اختر التواريخ مجدداً." : "The arrival date or stay length is outside the allowed range. Select your dates again.";
      const messages = {
        en: { changed: "Availability or price changed. Check the room selection again.", busy: "Requests are temporarily unavailable. Please try again later.", invalid: "Check the room and guest details before continuing.", retry: "The result could not be verified. Retry the same request or use your tracking details if received." },
        fa: { changed: "موجودی یا قیمت تغییر کرده است. انتخاب اتاق را دوباره بررسی کنید.", busy: "ثبت درخواست موقتاً در دسترس نیست. کمی بعد تلاش کنید.", invalid: "اطلاعات اتاق و مهمانان را بررسی کنید.", retry: "نتیجه قابل تأیید نیست. همین درخواست را دوباره تلاش کنید یا از کد پیگیری استفاده کنید." },
        ar: { changed: "تغير التوفر أو السعر. تحقق من اختيار الغرف مجدداً.", busy: "الطلبات غير متاحة مؤقتاً. حاول لاحقاً.", invalid: "تحقق من بيانات الغرف والضيوف.", retry: "تعذر التحقق من النتيجة. أعد محاولة الطلب نفسه أو استخدم بيانات التتبع إن استلمتها." }
      };
      const m = messages[locale] || messages.en;
      return status === 409 || status === 404 ? m.changed : status === 400 || status === 422 ? m.invalid : status === 429 || status === 503 ? m.busy : m.retry;
    };
    async function call(action, data, key) {
      const response = await fetch("/api/hotel/v1/requests/multi", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", ...(key ? { "Idempotency-Key": key } : {}) }, body: JSON.stringify({ action, data }) });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        const message = typeof body?.error === "string" ? body.error : body?.error?.message;
        throw Object.assign(Error(), { status: response.status, stayLimit: response.status === 422 && message === "Stay outside property limits" });
      }
      return response.json();
    }
    try {
      const quote = await call("quote", { property, checkIn: q.checkIn, checkOut: q.checkOut, units: requestedUnits });
      if (!planner.open) return;
      const key = crypto.randomUUID();
      planner.innerHTML = `<header><h2>${esc(rt.review)}</h2>${closeButton()}</header><p>${esc(rt.total)}: ${esc(formatMoney(String(quote.totals.reduce((n, v) => n + BigInt(v), 0n)), quote.currency, locale))}</p>
        <form data-multi-request><fieldset><legend>${esc(rt.contact)}</legend><label>${esc(rt.name)} <input name="name" required minlength="2" maxlength="120"></label><label>${esc(rt.phone)} <input name="phone" type="tel" required></label><label>${esc(rt.email)} <input name="email" type="email"></label></fieldset>
        ${units.map((u, i) => `<fieldset><legend>${esc(t.unit)} ${i + 1}</legend>${Array.from({ length: u.adults + u.children }, (_, j) => `<label>${esc(rt.name)} ${j + 1} <input data-guest="${i}:${j}" required minlength="2" maxlength="120"></label>`).join("")}</fieldset>`).join("")}
        <label>${esc(rt.note)} <textarea name="note" maxlength="500"></textarea></label>
        ${(quote.policies || []).map(p => `<p>${esc(p.name)} · ${esc(p.description)}</p>`).join("")}
        <label><input type="checkbox" name="policy" required> ${esc(locale === "fa" ? "شرایط و مبلغ را می‌پذیرم" : locale === "ar" ? "أوافق على الشروط والمبلغ" : "I accept the terms and quoted amount")}</label>
        <p role="status" data-request-status></p><button type="button" data-review-back>${esc(rt.back)}</button><button type="submit">${esc(rt.send)}</button></form>`;
      planner.querySelector("[data-room-close]").onclick = () => planner.close();
      planner.querySelector("[data-review-back]").onclick = () => drawPlanner();
      const form = planner.querySelector("[data-multi-request]");
      form.querySelector("[name=name]").oninput = event => {
        const first = form.querySelector('[data-guest="0:0"]');
        if (!first.dataset.edited) first.value = event.target.value;
      };
      form.querySelector('[data-guest="0:0"]').oninput = event => { event.target.dataset.edited = "1"; };
      form.onsubmit = async event => {
        event.preventDefault();
        const values = new FormData(form), guests = units.map((u, i) => Array.from({ length: u.adults + u.children }, (_, j) => form.querySelector(`[data-guest="${i}:${j}"]`).value.trim()));
        const button = form.querySelector("[type=submit]"); button.disabled = true;
        try {
          const result = await call("submit", { token: quote.token, policyAccepted: values.get("policy") === "on", guests, contact: { fullName: values.get("name"), phone: values.get("phone"), ...(values.get("email") ? { email: values.get("email") } : {}) }, specialRequests: values.get("note") }, key);
          const tracking = ({
            en: { code: "Tracking code", track: "Track request", received: "Received", keep: "Keep this six-digit code to track your request." },
            fa: { code: "کد پیگیری", track: "پیگیری درخواست", received: "دریافت‌شده", keep: "این کد شش‌رقمی را برای پیگیری درخواست نگه دارید." },
            ar: { code: "رمز المتابعة", track: "متابعة الطلب", received: "تم الاستلام", keep: "احتفظ بهذا الرمز المكون من ستة أرقام لمتابعة الطلب." }
          })[locale] || { code: "Tracking code", track: "Track request", received: "Received", keep: "" };
          const code = /^[0-9]{6}$/.test(result.trackingCode || "") ? result.trackingCode : "";
          planner.innerHTML = `<header><h2>${esc(locale === "fa" ? "درخواست دریافت شد" : locale === "ar" ? "تم استلام الطلب" : "Request received")}</h2>${closeButton()}</header>
            ${code ? `<p>${esc(tracking.code)}: <code data-receipt-code dir="ltr">${esc(code)}</code></p><p>${esc(tracking.keep)}</p>` : ""}
            <p data-receipt-status>${esc(tracking.received)}</p><button type="button" class="booking-link" data-track-receipt>${esc(tracking.track)}</button>`;
          planner.querySelector("[data-track-receipt]").onclick = () => {
            planner.close();
            const details = root.querySelector(".booking-tracking"), input = root.querySelector("[data-track-code]");
            if (details && input) { details.open = true; input.value = code; input.focus(); }
          };
          mountDocumentActions(planner, { kind: "request", reference: result.reference, trackingToken: result.trackingToken }, locale);
          planner.querySelector("[data-room-close]").onclick = () => planner.close();
          planner.querySelector("[data-room-close]").focus();
        } catch (error) { form.querySelector("[data-request-status]").textContent = failureCopy(error); button.disabled = false; }
      };
      form.querySelector("[name=name]")?.focus();
    } catch (error) { status.textContent = failureCopy(error); }
  }
  planner.addEventListener("close", () => {
    ++plannerVersion;
    root.querySelectorAll("[data-room-quantity]").forEach(el => { el.value = String(quantities[el.dataset.roomId] || 0); });
    plannerOpener?.focus();
  });
  async function openPlanner(initialId, initialCount, discovered) {
    const q = getQuery(); if (!q) return;
    compactPlanner = Boolean(discovered); choosingType = false; advancedOpen = false;
    plannerOpener = document.activeElement; const version = ++plannerVersion;
    planner.innerHTML = `<header><h2>${esc(t.plan)}</h2>${closeButton()}</header><p role="status">${esc(t.loading)}</p>`;
    planner.querySelector("[data-room-close]").onclick = () => planner.close(); planner.showModal();
    // A one-adult availability search discovers sellable room types for a multi-room plan.
    // Each unit is validated against its own capacity. No request or hold is submitted.
    try {
      const response = discovered ? { ok: true, data: discovered } : await search({ ...q, occupancy: { adults: 1, children: 0, childAges: [] } });
      if (version !== plannerVersion || !planner.open) return;
      if (!response.ok) throw Error();
      multiEnabled = response.data?.multiRoomRequestsEnabled === true;
      rateOptions = (response.data?.options || []).filter(o => o.isAvailable !== false && o.availableRoomCount > 0);
      options = uniqueRoomOptions(rateOptions);
      const key = JSON.stringify(q);
      if (key !== planKey) { quantities = {}; units = []; planKey = key; }
      for (const id of Object.keys(quantities)) {
        const o = options.find(item => item.roomType.id === id);
        if (!o) delete quantities[id]; else quantities[id] = Math.min(quantities[id], o.availableRoomCount);
      }
      if (initialId && Number.isInteger(initialCount)) {
        const o = options.find(item => item.roomType.id === initialId);
        if (o) quantities[initialId] = Math.max(0, Math.min(initialCount, o.availableRoomCount, Math.min(MAX_ROOM_UNITS, q.occupancy.adults) - options.filter(item => item.roomType.id !== initialId).reduce((n, item) => n + (quantities[item.roomType.id] || 0), 0)));
      }
      rebuildUnits(); drawPlanner();
    } catch { if (version === plannerVersion && planner.open) planner.querySelector('[role="status"]').textContent = t.unavailable; }
  }
  function decorate(container, list) {
    media().then(rows => container.querySelectorAll("[data-room-photo]").forEach(img => {
      const option = list[+img.dataset.roomPhoto], src = photo(galleryFor(rows, option?.roomType));
      if (src) { img.src = src; img.hidden = false; }
    }));
  }
  return { labels: t, rateLabel: rateLabel[locale] || rateLabel.en, openMedia, openPlanner, compactRow, decorate, facts, specifications, quantity: id => JSON.stringify(getQuery()) === planKey ? quantities[id] || 0 : 0 };
}
