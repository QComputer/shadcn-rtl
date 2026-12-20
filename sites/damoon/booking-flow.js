// Pure helpers for Damoon B2/B3 booking flow (no DOM). Keeps pricing/payload logic testable.

/** Carry only explicit stay selections; never send names, phone numbers or payment data. */
export function withStaySelection(target, { range, adults, guests, children, childAges }) {
  const url = new URL(target);
  for (const key of ["checkIn", "checkOut", "adults", "guests", "children", "childAges"]) url.searchParams.delete(key);
  if (range?.checkIn) url.searchParams.set("checkIn", range.checkIn);
  if (range?.checkOut) url.searchParams.set("checkOut", range.checkOut);
  const count = adults ?? guests ?? 2;
  url.searchParams.set("adults", String(count));
  url.searchParams.set("guests", String(count));
  url.searchParams.set("children", String(children ?? 0));
  if (children > 0 && Array.isArray(childAges) && childAges.length === children) {
    // Empty positions remain explicitly unknown, so language/navigation never invent ages.
    const ages = childAges.map(value => { const parsed = parseChildAges([value], 1); return parsed.ok ? String(parsed.ages[0]) : ""; });
    url.searchParams.set("childAges", ages.join(","));
  }
  return url;
}

export function guestPortalHref(currentUrl, locale, mapping, selection) {
  let current;
  try { current = new URL(currentUrl); } catch { return null; }
  if (!/^https?:$/.test(current.protocol) || current.username || current.password) return null;
  if (!mapping || mapping.enabled !== true || !/^[A-Za-z0-9_-]{1,128}$/.test(mapping.organizationId || "") || !/^[A-Za-z0-9_-]{1,128}$/.test(mapping.propertyId || "")) return null;
  if (!["fa", "en", "ar"].includes(locale)) return null;
  const target = new URL(`/${locale}/hotel/${encodeURIComponent(mapping.organizationId)}/${encodeURIComponent(mapping.propertyId)}`, current.origin);
  const link = withStaySelection(target, selection);
  return link.pathname + link.search;
}

/** Build a same-origin, host-bound entry into the authenticated hotel booking flow. */
export function buildReservationEntryUrl(target, propertySlug, stay) {
  if (typeof propertySlug !== "string" || !/^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/.test(propertySlug)) {
    throw new TypeError("A valid property slug is required");
  }
  const url = withStaySelection(target, stay);
  url.searchParams.set("property", propertySlug);
  return url;
}

export function parseChildAges(inputs, expectedCount) {
  if (expectedCount === 0) return { ok: true, ages: [] };
  if (!Array.isArray(inputs) || inputs.length !== expectedCount) return { ok: false, ages: [] };
  const ages = [];
  for (const value of inputs) {
    const raw = String(value ?? "").trim().replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 1776)).replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 1632));
    if (!/^\d{1,2}$/.test(raw)) return { ok: false, ages: [] };
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 0 || n > 17) return { ok: false, ages: [] };
    ages.push(n);
  }
  return { ok: true, ages };
}

export function validateContact(contact) {
  const fullName = typeof contact?.fullName === "string" ? contact.fullName.trim() : "";
  const phone = typeof contact?.phone === "string" ? contact.phone.trim() : "";
  const email = typeof contact?.email === "string" ? contact.email.trim() : "";
  if (fullName.length < 2 || fullName.length > 120) return { ok: false };
  if (!/^[+\d][\d\s\-()]{7,23}$/.test(phone)) return { ok: false };
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false };
  return { ok: true, value: { fullName, phone, ...(email ? { email } : {}) } };
}

export function availableOptions(result) {
  const options = Array.isArray(result?.options) ? result.options : [];
  return options.filter((o) => o && o.isAvailable !== false && o.roomType?.slug && o.ratePlan?.code);
}

const recommendationReasonCodes = new Set([
  "ONLY_AVAILABLE_OPTION",
  "MATCHES_REQUESTED_AMENITIES",
  "WITHIN_BUDGET",
  "BEST_AVAILABILITY",
  "SMALLEST_SUFFICIENT_CAPACITY",
  "MATCHES_VIEW_PREFERENCE",
  "FLEXIBLE_CANCELLATION",
  "FALLBACK_LOWEST_PRICE",
]);

const recommendationLabels = {
  ONLY_AVAILABLE_OPTION: { fa: "تنها گزینهٔ موجود", en: "Only available option", ar: "الخيار المتاح الوحيد" },
  MATCHES_REQUESTED_AMENITIES: { fa: "ویژگی‌های درخواستی شما را دارد", en: "Matches your requested features", ar: "يطابق الميزات المطلوبة" },
  WITHIN_BUDGET: { fa: "در محدودهٔ بودجهٔ شما", en: "Within your budget", ar: "ضمن ميزانيتكم" },
  BEST_AVAILABILITY: { fa: "موجودی مناسب‌تری دارد", en: "Best availability", ar: "أفضل توفراً" },
  SMALLEST_SUFFICIENT_CAPACITY: { fa: "ظرفیت متناسب با تعداد مهمانان", en: "Capacity fits your guest count", ar: "سعة تناسب عدد الضيوف" },
  MATCHES_VIEW_PREFERENCE: { fa: "با ترجیح شما هماهنگ است", en: "Matches your preference", ar: "يطابق تفضيلكم" },
  FLEXIBLE_CANCELLATION: { fa: "شرایط لغو انعطاف‌پذیر", en: "Flexible cancellation terms", ar: "شروط إلغاء مرنة" },
  FALLBACK_LOWEST_PRICE: { fa: "کمترین مبلغ در گزینه‌های موجود", en: "Lowest price among available options", ar: "أقل سعر بين الخيارات المتاحة" },
};

const amenityLabels = {
  western_toilet: { fa: "توالت فرنگی", en: "Western toilet", ar: "مرحاض غربي" },
  window: { fa: "پنجره", en: "Window", ar: "نافذة" },
  wifi: { fa: "وای‌فای", en: "Wi-Fi", ar: "واي فاي" },
  breakfast_included: { fa: "صبحانه", en: "Breakfast included", ar: "الإفطار مشمول" },
  breakfast_optional: { fa: "صبحانه با انتخاب مهمان", en: "Breakfast available", ar: "الإفطار متاح" },
  air_conditioning: { fa: "تهویهٔ مطبوع", en: "Air conditioning", ar: "تكييف الهواء" },
  heating: { fa: "گرمایش", en: "Heating", ar: "تدفئة" },
  private_bathroom: { fa: "حمام اختصاصی", en: "Private bathroom", ar: "حمام خاص" },
  bathtub: { fa: "وان", en: "Bathtub", ar: "حوض استحمام" },
  shower: { fa: "دوش", en: "Shower", ar: "دش" },
  kettle: { fa: "کتری", en: "Kettle", ar: "غلاية" },
  minibar: { fa: "مینی‌بار", en: "Minibar", ar: "ميني بار" },
  safe_box: { fa: "گاوصندوق", en: "Safe", ar: "خزنة" },
  airport_shuttle: { fa: "ترانسفر فرودگاه", en: "Airport shuttle", ar: "نقل من المطار" },
  parking: { fa: "پارکینگ", en: "Parking", ar: "موقف سيارات" },
  pool: { fa: "استخر", en: "Pool", ar: "مسبح" },
  gym: { fa: "باشگاه ورزشی", en: "Gym", ar: "صالة رياضية" },
  spa: { fa: "اسپا", en: "Spa", ar: "سبا" },
  restaurant: { fa: "رستوران", en: "Restaurant", ar: "مطعم" },
  bar: { fa: "بار", en: "Bar", ar: "بار" },
  room_service: { fa: "خدمات اتاق", en: "Room service", ar: "خدمة الغرف" },
  laundry: { fa: "خشکشویی", en: "Laundry", ar: "غسيل الملابس" },
  iron: { fa: "اتو", en: "Iron", ar: "مكواة" },
  tv: { fa: "تلویزیون", en: "TV", ar: "تلفاز" },
  work_desk: { fa: "میز کار", en: "Work desk", ar: "مكتب عمل" },
  elevator: { fa: "آسانسور", en: "Elevator", ar: "مصعد" },
  wheelchair_accessible: { fa: "دسترسی‌پذیر با ویلچر", en: "Wheelchair accessible", ar: "ملائم للكراسي المتحركة" },
  connecting_rooms: { fa: "اتاق‌های متصل", en: "Connecting rooms", ar: "غرف متصلة" },
  family_room: { fa: "مناسب خانواده", en: "Family room", ar: "غرفة عائلية" },
  sea_view: { fa: "نمای دریا", en: "Sea view", ar: "إطلالة بحرية" },
  city_view: { fa: "نمای شهر", en: "City view", ar: "إطلالة على المدينة" },
  garden_view: { fa: "نمای باغ", en: "Garden view", ar: "إطلالة على الحديقة" },
};

const mealPlanLabels = {
  none: { fa: "بدون وعدهٔ غذایی", en: "No meals included", ar: "لا تشمل وجبات" },
  breakfast_included: { fa: "صبحانه شامل است", en: "Breakfast included", ar: "الإفطار مشمول" },
  half_board: { fa: "نیم‌پانسیون", en: "Half board", ar: "إقامة نصف شاملة" },
  full_board: { fa: "فول‌برد", en: "Full board", ar: "إقامة كاملة" },
};

/** Localized comparison facts from the approved availability projection only. */
export function optionComparisonFacts(option, locale = "fa") {
  const capacity = option?.roomType?.capacity;
  const positiveCapacity = (value) => Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
  const amenities = Array.isArray(option?.roomType?.amenities)
    ? [...new Set(option.roomType.amenities.map((feature) => {
      return localizedAmenityLabel(feature?.key, locale) || (typeof feature?.label === "string" ? feature.label.trim() : "");
    }).filter(Boolean))]
    : [];
  const mealPlanKey = typeof option?.ratePlan?.mealPlan === "string" ? mealPlanLabels[option.ratePlan.mealPlan] : null;
  const averageNightlyRate = option?.averageNightlyRate;
  return {
    capacity: {
      maxOccupancy: positiveCapacity(capacity?.maxOccupancy),
      maxAdults: positiveCapacity(capacity?.maxAdults),
      maxChildren: positiveCapacity(capacity?.maxChildren),
    },
    amenities,
    mealPlan: mealPlanKey?.[locale] || mealPlanKey?.en || null,
    averageNightlyRate: averageNightlyRate !== null && averageNightlyRate !== undefined && Number.isFinite(Number(averageNightlyRate))
      ? formatMoney(averageNightlyRate, option?.ratePlan?.currency, locale)
      : null,
  };
}

export function localizedAmenityLabel(key, locale = "fa") {
  return typeof key === "string" ? amenityLabels[key]?.[locale] || amenityLabels[key]?.en || null : null;
}

/** Only display amenities supplied by the approved property catalog. */
export function publishedAmenityOptions(amenities, locale = "fa") {
  if (!Array.isArray(amenities)) return [];
  const seen = new Set();
  return amenities.flatMap(item => {
    const key = item?.key;
    if (typeof key !== "string" || !/^[a-z][a-z0-9_]{0,63}$/.test(key) || seen.has(key)) return [];
    const label = (typeof item.localizedText === "string" && item.localizedText.trim())
      || localizedAmenityLabel(key, locale) || (typeof item.label === "string" && item.label.trim());
    if (!label) return [];
    seen.add(key);
    return [{ key, label }];
  });
}

/** Parse a non-negative integer Toman amount without accepting localized separators. */
export function parseTomanAmount(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return { ok: true, value: null };
  const digits = raw.replace(/[۰-۹٠-٩]/g, (digit) => {
    const code = digit.charCodeAt(0);
    return String(code >= 0x06f0 ? code - 0x06f0 : code - 0x0660);
  });
  if (!/^\d+$/.test(digits)) return { ok: false, value: null };
  const amount = Number(digits);
  return Number.isSafeInteger(amount) ? { ok: true, value: amount } : { ok: false, value: null };
}

/** Return an advisory label only when the API recommendation belongs to this visible room type. */
export function recommendationForOption(recommendations, option) {
  const roomTypeId = option?.roomType?.id;
  if (typeof roomTypeId !== "string" || !roomTypeId || !Array.isArray(recommendations)) return null;
  const recommendation = recommendations.find((item) => item?.roomTypeId === roomTypeId
    && Number.isInteger(item.rank) && item.rank > 0);
  if (!recommendation) return null;
  const reasonCodes = Array.isArray(recommendation.reasonCodes)
    ? [...new Set(recommendation.reasonCodes.filter((code) => recommendationReasonCodes.has(code)))]
    : [];
  const reasons = reasonCodes.map((code) => recommendationLabels[code]);
  return {
    rank: recommendation.rank,
    reason: reasons[0] || null,
    reasons,
  };
}

export function formatMoney(amount, currency, locale) {
  const value = typeof amount === "bigint" ? amount
    : typeof amount === "string" && /^-?\d+$/.test(amount) ? BigInt(amount)
    : Number(amount);
  if (typeof value !== "bigint" && !Number.isFinite(value)) return "";
  const formatted = new Intl.NumberFormat(locale || "fa", { maximumFractionDigits: 0 }).format(value);
  if (currency === "IRR" || !currency) {
    const unit = !locale || locale === "fa" ? "ریال" : locale === "ar" ? "ريال إيراني" : "IRR";
    return `${formatted} ${unit}`;
  }
  if (currency === "TOMAN") return locale === "fa" ? `${formatted} تومان` : locale === "ar" ? `${formatted} تومان` : `${formatted} Toman`;
  return `${formatted} ${currency}`;
}

function retentionText(basisPoints, penaltyBasis, locale) {
  const pct = Math.round((Number(basisPoints) / 10000) * 100);
  const firstNight = penaltyBasis === "FIRST_NIGHT";
  if (locale === "fa") return `${pct}% ${firstNight ? "شب اول" : "کل اقامت"}`;
  if (locale === "ar") return `${pct}% ${firstNight ? "الليلة الأولى" : "إجمالي الإقامة"}`;
  return `${pct}% of ${firstNight ? "first night" : "total stay"}`;
}

export function policySummary(policy, locale) {
  if (!policy || typeof policy !== "object") return null;
  const parts = [];
  const name = typeof policy.name === "string" ? policy.name.trim() : "";
  if (name) parts.push(name);
  const tiers = Array.isArray(policy.cancellationTiers) ? [...policy.cancellationTiers].filter((t) => t && Number.isFinite(Number(t.cutoffHours))) : [];
  tiers.sort((a, b) => Number(a.cutoffHours) - Number(b.cutoffHours));
  for (const tier of tiers) {
    const hours = Number(tier.cutoffHours);
    const bp = Number(tier.retentionBasisPoints);
    const basis = tier.penaltyBasis === "FIRST_NIGHT" ? "FIRST_NIGHT" : "RESERVATION_TOTAL";
    if (locale === "fa") parts.push(`تا ${hours} ساعت قبل از ورود: جریمه ${retentionText(bp, basis, locale)}`);
    else if (locale === "ar") parts.push(`حتى ${hours} ساعة قبل الوصول: غرامة ${retentionText(bp, basis, locale)}`);
    else parts.push(`Up to ${hours}h before check-in: penalty ${retentionText(bp, basis, locale)}`);
  }
  const freeHours = Number(policy.freeCancellationCutoffHours);
  const retention = Number(policy.fullCancellationRetention);
  if (tiers.length === 0 && Number.isFinite(freeHours) && freeHours >= 0 && Number.isFinite(retention)) {
    if (freeHours > 0 && retention < 1) {
      if (locale === "fa") parts.push(`لغو رایگان تا ${freeHours} ساعت قبل از ورود`);
      else if (locale === "ar") parts.push(`إلغاء مجاني حتى ${freeHours} ساعة قبل الوصول`);
      else parts.push(`Free cancellation until ${freeHours} hours before check-in`);
      if (retention > 0) {
        if (locale === "fa") parts.push(`پس از آن: ${Math.round(retention * 100)}% کل اقامت`);
        else if (locale === "ar") parts.push(`بعد ذلك: ${Math.round(retention * 100)}% من إجمالي الإقامة`);
        else parts.push(`After that: ${Math.round(retention * 100)}% of total stay`);
      }
    } else if (retention >= 1 || (freeHours === 0 && retention >= 1)) {
      if (locale === "fa") parts.push("غیرقابل استرداد");
      else if (locale === "ar") parts.push("غير قابل للاسترداد");
      else parts.push("Non-refundable");
    }
  }
  return parts.length ? parts.join(locale === "ar" ? " — " : " — ") : (policy.key || null);
}

export function holdAttemptFingerprint({ property, range, adults, children, childAges, option, contact }) {
  const policy = option?.ratePlan?.cancellationPolicy || {};
  return JSON.stringify({
    property,
    roomType: option?.roomType?.slug || "",
    ratePlan: option?.ratePlan?.code || "",
    checkIn: range?.checkIn || "",
    checkOut: range?.checkOut || "",
    adults,
    children,
    childAges: Array.isArray(childAges) ? childAges : [],
    contact: { fullName: contact?.fullName || "", phone: contact?.phone || "", email: contact?.email || "" },
    acceptedCancellationPolicyKey: policy.key || "",
    acceptedCancellationPolicyVersion: Number.isInteger(policy.version) ? policy.version : null,
    acceptedTotalRate: option?.totalRate == null ? null : String(option.totalRate),
    acceptedCurrency: option?.ratePlan?.currency || "",
  });
}

export function buildHoldPayload({ property, range, adults, children, childAges, option, contact }) {
  const policy = option?.ratePlan?.cancellationPolicy || {};
  const payload = {
    property,
    roomType: option.roomType.slug,
    ratePlan: option.ratePlan.code,
    checkIn: range.checkIn,
    checkOut: range.checkOut,
    occupancy: { adults, children, childAges },
    guests: [{ fullName: contact.fullName, isPrimary: true }],
    contact,
    acceptedCancellationPolicyKey: policy.key || "",
  };
  if (Number.isInteger(policy.version)) payload.acceptedCancellationPolicyVersion = policy.version;
  if (option?.totalRate != null) payload.acceptedTotalRate = String(option.totalRate);
  if (option?.ratePlan?.currency) payload.acceptedCurrency = option.ratePlan.currency;
  return payload;
}

export function requestAttemptFingerprint({ property, range, adults, children, childAges, option, contact, guestNames, specialRequests }) {
  return JSON.stringify({
    property,
    roomType: option?.roomType?.slug || "",
    ratePlan: option?.ratePlan?.code || "",
    checkIn: range?.checkIn || "",
    checkOut: range?.checkOut || "",
    adults,
    children,
    childAges: Array.isArray(childAges) ? childAges : [],
    contact: { fullName: contact?.fullName || "", phone: contact?.phone || "", email: contact?.email || "" },
    guestNames: Array.isArray(guestNames) ? guestNames : [],
    specialRequests: String(specialRequests || "").trim(),
  });
}

export function buildGuestRequestPayload({ property, range, adults, children, childAges, option, contact, guestNames, specialRequests }) {
  return {
    property,
    roomType: option.roomType.slug,
    ratePlan: option.ratePlan.code,
    checkIn: range.checkIn,
    checkOut: range.checkOut,
    occupancy: { adults, children, childAges },
    contact,
    guestNames: Array.isArray(guestNames) ? guestNames : [contact.fullName],
    ...(String(specialRequests || "").trim() ? { specialRequests: String(specialRequests).trim() } : {}),
  };
}

export function createIdempotencyKey() {
  if (typeof crypto === "undefined" || typeof crypto.getRandomValues !== "function") throw new Error("Secure request keys are unavailable");
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return `damoon-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}
