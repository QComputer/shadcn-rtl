import {
  jalaliAccessibleDay,
  jalaliMonthGrid,
  jalaliMonthTitle,
  moveJalaliMonth,
  selectStayDate,
  todayLocalISO,
  validateStayRange,
} from "./calendar.js";
import { accommodationCategories, localeForPath, normalizePath, roomForPath } from "./content.js";
import translations from "./translations.js";
import { mountRoomSelectionTools, uniqueRoomOptions } from "./booking-room-selection.js";
import { mountDocumentActions } from "./booking-documents.js";
import {
  availableOptions,
  buildReservationEntryUrl,
  buildHoldPayload,
  buildGuestRequestPayload,
  createIdempotencyKey,
  formatMoney,
  holdAttemptFingerprint,
  localizedAmenityLabel,
  publishedAmenityOptions,
  parseTomanAmount as parseBudgetAmount,
  parseChildAges,
  policySummary,
  recommendationForOption,
  optionComparisonFacts,
  requestAttemptFingerprint,
  validateContact,
  withStaySelection,
} from "./booking-flow.js";
import { getDamoonDemoBookingCopy, isDamoonDemoBookingActivated, isDamoonPublicBookingActivated, isDamoonPublicMultiRoomRequestActivated, isDamoonPublishedMultiRoomCatalog } from "./booking-activation.js";

const STORAGE_KEY = "damoon-stay-selection-v2";
const LEGACY_STORAGE_KEY = "damoon-stay-selection-v1";
const COORDINATION_STORAGE_KEY = "damoon-coordination-request-v1";
const AVAILABILITY_RETURN_STATE = "damoonAvailabilityReturnV1";
const AVAILABILITY_RETURN_TAB_KEY = "damoon-availability-return-tab-v1";
const DAMOON_PROPERTY_SLUG = "damoon-hotel";
const DAMOON_DEMO_PROPERTY_SLUG = "damoon-demo";
const FA_WEEKDAYS = ["شنبه", "یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه"];
const ADULT_OPTIONS = Array.from({ length: 8 }, (_, index) => index + 1);
const CHILD_OPTIONS = [0, 1, 2, 3, 4];
const dateIcon = '<svg class="booking-field__symbol" viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="4" y="6" width="24" height="23" rx="2"/><path d="M4 12h24M10 2v8M22 2v8M9 17h3m3 0h3m3 0h3M9 22h3m3 0h3m3 0h3"/></svg>';
const guestIcon = '<svg class="booking-field__symbol" viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="14" cy="9" r="6"/><path d="M3 29v-5c0-5 4-8 11-8s11 3 11 8v5H3Zm21-25c6 2 6 10 0 12m3 3c3 2 4 5 3 10"/></svg>';
const submitArrow = '<svg class="booking-submit__arrow" viewBox="0 0 32 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M2 12h27M21 4l8 8-8 8"/></svg>';
const requestCopy = {
  fa: { submit: "ارسال درخواست هماهنگی اقامت", notBooking: "این فرم فقط درخواست هماهنگی برای پذیرش می‌فرستد؛ اتاق نگه‌داری یا رزرو نمی‌شود و پرداخت آنلاین ندارد.", unavailable: "ثبت درخواست هماهنگی در حال حاضر فعال نیست.", received: "درخواست هماهنگی برای پذیرش ارسال شد", reference: "کد پیگیری امن", keepReference: "این کد را برای پیگیری نزد خود نگه دارید.", legacyReceiptUnavailable: "یک درخواست قبلی ثبت شده است، اما کد پیگیری در این مرورگر نگه‌داری نشده. برای جلوگیری از ثبت تکراری، درخواست را دوباره ارسال نکنید؛ اگر کد را دارید از بخش پیگیری استفاده کنید یا با پذیرش تماس بگیرید.", newRequest: "شروع درخواست تازه", status: "وضعیت درخواست", check: "بررسی وضعیت", checking: "در حال بررسی وضعیت...", trackLabel: "پیگیری با کد امن", trackButton: "نمایش وضعیت", trackError: "درخواستی با این کد پیدا نشد یا کد معتبر نیست.", statuses: { RECEIVED: "دریافت‌شده", IN_REVIEW: "در حال بررسی", OPTION_OFFERED: "پیشنهاد برای بررسی شما آماده است", UNAVAILABLE: "در این زمان در دسترس نیست", DECLINED: "پذیرفته نشد", CLOSED: "بسته‌شده" } },
  en: { submit: "Send a stay coordination request", notBooking: "This form sends a coordination request to reception only. It does not select or hold a room, confirm a booking, or take payment.", unavailable: "Stay coordination requests are not enabled yet.", received: "Coordination request sent to reception", reference: "Secure tracking reference", keepReference: "Keep this reference to check your request later.", legacyReceiptUnavailable: "A previous request was sent, but its tracking reference was not kept in this browser. To avoid creating a duplicate, do not submit it again. Use the tracking form if you have the reference, or contact reception.", newRequest: "Start a new request", status: "Request status", check: "Check status", checking: "Checking status...", trackLabel: "Track with secure reference", trackButton: "Show status", trackError: "No request was found for this reference.", statuses: { RECEIVED: "Received", IN_REVIEW: "Under review", OPTION_OFFERED: "An option is ready for your review", UNAVAILABLE: "Unavailable for these dates", DECLINED: "Declined", CLOSED: "Closed" } },
  ar: { submit: "إرسال طلب تنسيق الإقامة", notBooking: "يرسل هذا النموذج طلب تنسيق إلى الاستقبال فقط. لا يختار غرفة ولا يحجزها ولا يؤكد الحجز أو يستلم دفعة.", unavailable: "طلبات تنسيق الإقامة غير مفعلة حالياً.", received: "تم إرسال طلب التنسيق إلى الاستقبال", reference: "رمز متابعة آمن", keepReference: "احتفظ بهذا الرمز لمتابعة طلبك لاحقاً.", legacyReceiptUnavailable: "تم إرسال طلب سابق، لكن رمز المتابعة لم يُحفظ في هذا المتصفح. لتجنب إنشاء طلب مكرر، لا ترسله مرة أخرى. استخدم نموذج المتابعة إذا كان الرمز متوفراً لديك، أو تواصل مع الاستقبال.", newRequest: "بدء طلب جديد", status: "حالة الطلب", check: "تحقق من الحالة", checking: "جارٍ التحقق من الحالة...", trackLabel: "المتابعة باستخدام الرمز الآمن", trackButton: "عرض الحالة", trackError: "لم يتم العثور على طلب بهذا الرمز.", statuses: { RECEIVED: "تم الاستلام", IN_REVIEW: "قيد المراجعة", OPTION_OFFERED: "الخيار جاهز لمراجعتك", UNAVAILABLE: "غير متاح في هذه التواريخ", DECLINED: "مرفوض", CLOSED: "مغلق" } },
};
const requestReferenceCopy = {
  fa: { copy: "کپی کد پیگیری", copied: "کد پیگیری کپی شد.", failed: "کپی نشد؛ کد را انتخاب و دستی کپی کنید." },
  en: { copy: "Copy tracking code", copied: "Tracking code copied.", failed: "Could not copy. Select the code and copy it manually." },
  ar: { copy: "نسخ رمز المتابعة", copied: "تم نسخ رمز المتابعة.", failed: "تعذر النسخ. حدد الرمز وانسخه يدوياً." },
};
const shortTrackingLabel = { fa: "کد کوتاه پیگیری (اختیاری)", en: "Short tracking code (optional)", ar: "رمز المتابعة المختصر (اختياري)" };
const requestConflictCopy = {
  fa: "این کلید قبلاً با اطلاعات دیگری استفاده شده است؛ برای جلوگیری از درخواست تکراری، آن را دوباره ارسال نکنید و با پذیرش تماس بگیرید.",
  en: "This request key was already used with different details. To avoid a duplicate, do not submit a new request; contact reception.",
  ar: "استُخدم مفتاح الطلب هذا مع بيانات مختلفة. لتجنب التكرار، لا ترسل طلباً جديداً وتواصل مع الاستقبال.",
};
const comparisonCopy = {
  fa: { comparisonDetails: "جزئیات اقامت", comparisonCapacity: "ظرفیت", maximumGuests: "حداکثر {count} مهمان", maximumAdults: "حداکثر {count} بزرگسال", maximumChildren: "حداکثر {count} کودک", amenities: "امکانات", mealPlan: "وعدهٔ غذایی", averageNightlyPrice: "میانگین هر شب", moreAmenities: "+ {count} مورد دیگر", roomDetails: "جزئیات این گروه اقامتی", compareOption: "مقایسه", compareOptionForRoom: "مقایسهٔ {room}", compareTitle: "مقایسهٔ گزینه‌های اقامت", compareHint: "تا سه گزینه را بر اساس اطلاعات همین جست‌وجو مقایسه کنید.", compareOneMore: "برای مقایسه، یک گزینهٔ دیگر انتخاب کنید ({count}/{limit}).", compareSelected: "{count} گزینه انتخاب شده؛ پیشنهادها راهنمایی هستند و تضمین نیستند.", compareClear: "پاک‌کردن مقایسه", compareChooseOption: "انتخاب این گزینه", compareRecommendation: "پیشنهاد برای گروه اقامتی", recommendedRoomCategory: "گروه اقامتی پیشنهادی", rankLabel: "رتبه", recommendationAdvisory: "این رتبه‌بندی راهنمایی است و تأیید موجودی یا رزرو نیست.", compareTotal: "مبلغ کل", compareCancellation: "شرایط لغو", compareUnavailable: "در اطلاعات این گزینه ثبت نشده است", compareNotRecommended: "پیشنهاد رتبه‌بندی‌شده‌ای برای این گزینه ارائه نشده است" },
  en: { comparisonDetails: "Stay details", comparisonCapacity: "Capacity", maximumGuests: "Up to {count} guests", maximumAdults: "Up to {count} adults", maximumChildren: "Up to {count} children", amenities: "Amenities", mealPlan: "Meals", averageNightlyPrice: "Average per night", moreAmenities: "+ {count} more", roomDetails: "Room details", compareOption: "Compare", compareOptionForRoom: "Compare {room}", compareTitle: "Compare accommodation options", compareHint: "Compare up to three options using details from this search.", compareOneMore: "Choose one more option to compare ({count}/{limit}).", compareSelected: "{count} options selected. Recommendations are guidance, not a guarantee.", compareClear: "Clear comparison", compareChooseOption: "Choose this option", compareRecommendation: "Room category suggestion", recommendedRoomCategory: "Recommended room category", rankLabel: "Rank", recommendationAdvisory: "This ranking is guidance; it does not confirm availability or a reservation.", compareTotal: "Total price", compareCancellation: "Cancellation terms", compareUnavailable: "Not provided for this option", compareNotRecommended: "No ranked recommendation was provided for this option" },
  ar: { comparisonDetails: "تفاصيل الإقامة", comparisonCapacity: "السعة", maximumGuests: "حتى {count} ضيوف", maximumAdults: "حتى {count} بالغين", maximumChildren: "حتى {count} أطفال", amenities: "المرافق", mealPlan: "الوجبات", averageNightlyPrice: "المتوسط لكل ليلة", moreAmenities: "+ {count} أخرى", roomDetails: "تفاصيل هذه الفئة", compareOption: "مقارنة", compareOptionForRoom: "مقارنة {room}", compareTitle: "مقارنة خيارات الإقامة", compareHint: "قارن حتى ثلاثة خيارات باستخدام تفاصيل هذا البحث.", compareOneMore: "اختر خياراً آخر للمقارنة ({count}/{limit}).", compareSelected: "تم اختيار {count} خيارات. التوصيات إرشادية وليست ضماناً.", compareClear: "مسح المقارنة", compareChooseOption: "اختيار هذا الخيار", compareRecommendation: "اقتراح فئة الإقامة", recommendedRoomCategory: "فئة الإقامة المقترحة", rankLabel: "الترتيب", recommendationAdvisory: "هذا الترتيب إرشادي ولا يؤكد التوفر أو الحجز.", compareTotal: "السعر الإجمالي", compareCancellation: "شروط الإلغاء", compareUnavailable: "هذه المعلومة غير متوفرة لهذا الخيار", compareNotRecommended: "لا توجد توصية مرتبة لهذا الخيار" },
};
const searchPreferenceCopy = {
  fa: { title: "ترجیحات اختیاری", maxNightlyRate: "حداکثر میانگین قیمت هر شب (ریال)", requiredAmenities: "امکانات ضروری", helper: "گزینه‌هایی نمایش داده می‌شوند که همهٔ امکانات انتخاب‌شده را داشته باشند و از سقف قیمت بیشتر نباشند.", noMatches: "گزینه‌ای با این ترجیحات پیدا نشد.", clearAndSearch: "پاک‌کردن ترجیحات و جست‌وجوی دوباره", invalidBudget: "برای سقف قیمت، عدد صحیح و معتبر وارد کنید." },
  en: { title: "Optional preferences", maxNightlyRate: "Maximum average nightly price (IRR)", requiredAmenities: "Must-have amenities", helper: "Only options with every selected amenity and an average nightly price within your limit are shown.", noMatches: "No options matched these preferences.", clearAndSearch: "Clear preferences and search again", invalidBudget: "Enter a valid whole number for the nightly price limit." },
  ar: { title: "تفضيلات اختيارية", maxNightlyRate: "الحد الأقصى لمتوسط السعر لكل ليلة (ريال إيراني)", requiredAmenities: "المرافق المطلوبة", helper: "تظهر الخيارات التي تشمل جميع المرافق المحددة ولا يتجاوز متوسط سعرها الليلي الحد الذي اخترته.", noMatches: "لم يتم العثور على خيارات تطابق هذه التفضيلات.", clearAndSearch: "مسح التفضيلات وإعادة البحث", invalidBudget: "أدخل رقماً صحيحاً صالحاً للحد الأقصى للسعر الليلي." },
};
const accountReservationCopy = {
  fa: { start: "رزرو در حساب مشتری", reserveGuest: "ادامه به‌عنوان مهمان", signIn: "ورود امن به حساب هتل", guestsTitle: "نام همهٔ مهمانان اقامت", guest: (index) => `نام مهمان ${formattedCount(index, "fa")}`, child: (index) => `نام کودک ${formattedCount(index, "fa")}`, quote: "بررسی قیمت نهایی", quotePending: "در حال بررسی قیمت نهایی…", accountUnavailable: "رزرو حساب کاربری اکنون در دسترس نیست. اگر مایلید، جداگانه مسیر مهمان را ادامه دهید.", namesRequired: "نام تمام مهمانان را وارد کنید.", quoteChanged: "قیمت یا شرایط تغییر کرده است. قیمت نهایی را دوباره بررسی کنید.", reviewTitle: "بازبینی قیمت نهایی", stayDates: "تاریخ اقامت", party: "ترکیب مهمانان", adultsCount: "{count} بزرگسال", adultsCountOther: "{count} بزرگسال", childrenCount: "{count} کودک", childrenCountOther: "{count} کودک", childAges: "سن کودکان", roomCategory: "گروه اقامتی", ratePlan: "طرح قیمت", averageNightly: "میانگین هر شب بر پایهٔ قیمت نهایی", accepted: "قیمت و شرایط لغو را بررسی کردم و ادامه می‌دهم.", confirm: "ثبت اقامت در حساب", confirming: "در حال ثبت اقامت در حساب…", pendingTitle: "اقامت در حساب ثبت شد؛ در انتظار پرداخت", pendingText: "این اقامت در وضعیت انتظار پرداخت است؛ هنوز پرداخت یا تأیید نهایی ثبت نشده است.", dashboard: "دیدن اقامت‌های حساب", edit: "ویرایش نام مهمانان", reserveFailed: "ثبت اقامت در حساب انجام نشد. شرایط را دوباره بررسی کنید." },
  en: { start: "Reserve to my customer account", reserveGuest: "Continue as a guest", signIn: "Secure hotel account access", guestsTitle: "Names of everyone staying", guest: (index) => `Guest ${index} name`, child: (index) => `Child ${index} name`, quote: "Check final price", quotePending: "Checking the final price…", accountUnavailable: "Account reservation is unavailable now. You can choose the separate guest path if you wish.", namesRequired: "Enter a name for every guest.", quoteChanged: "The price or terms changed. Check the final price again.", reviewTitle: "Review final price", stayDates: "Stay dates", party: "Guests", adultsCount: "{count} adults", adultsCountOne: "{count} adult", adultsCountOther: "{count} adults", childrenCount: "{count} children", childrenCountOne: "{count} child", childrenCountOther: "{count} children", childAges: "Children's ages", roomCategory: "Room category", ratePlan: "Rate plan", averageNightly: "Average per night based on final quote", accepted: "I reviewed the final price and cancellation terms.", confirm: "Save stay to my account", confirming: "Saving the stay to your account…", pendingTitle: "Stay saved to your account · payment pending", pendingText: "This stay is pending payment; payment and final confirmation have not been recorded.", dashboard: "View account stays", edit: "Edit guest names", reserveFailed: "The account stay could not be saved. Review the terms and try again." },
  ar: { start: "الحجز في حساب العميل", reserveGuest: "المتابعة كضيف", signIn: "الوصول الآمن إلى حساب الفندق", guestsTitle: "أسماء جميع النزلاء", guest: (index) => `اسم الضيف ${formattedCount(index, "ar")}`, child: (index) => `اسم الطفل ${formattedCount(index, "ar")}`, quote: "تحقق من السعر النهائي", quotePending: "جارٍ التحقق من السعر النهائي…", accountUnavailable: "الحجز عبر الحساب غير متاح الآن. يمكنك اختيار مسار الضيف بشكل منفصل إذا رغبت.", namesRequired: "أدخل أسماء جميع النزلاء.", quoteChanged: "تغير السعر أو الشروط. تحقق من السعر النهائي مرة أخرى.", reviewTitle: "مراجعة السعر النهائي", stayDates: "تواريخ الإقامة", party: "النزلاء", adultsCount: "{count} بالغين", adultsCountOne: "{count} بالغ", adultsCountTwo: "{count} بالغان", adultsCountFew: "{count} بالغين", adultsCountMany: "{count} بالغ", adultsCountOther: "{count} بالغ", childrenCount: "{count} أطفال", childrenCountOne: "{count} طفل", childrenCountTwo: "{count} طفلين", childrenCountFew: "{count} أطفال", childrenCountMany: "{count} طفل", childrenCountOther: "{count} طفل", childAges: "أعمار الأطفال", roomCategory: "فئة الإقامة", ratePlan: "خطة السعر", averageNightly: "متوسط الليلة استناداً إلى السعر النهائي", accepted: "راجعت السعر النهائي وشروط الإلغاء.", confirm: "حفظ الإقامة في حسابي", confirming: "جارٍ حفظ الإقامة في حسابك…", pendingTitle: "تم حفظ الإقامة في حسابك · الدفع معلق", pendingText: "هذه الإقامة بانتظار الدفع؛ لم يتم تسجيل الدفع أو التأكيد النهائي.", dashboard: "عرض إقامات الحساب", edit: "تعديل أسماء النزلاء", reserveFailed: "تعذر حفظ الإقامة في الحساب. راجع الشروط وحاول مرة أخرى." },
};
const guestQuoteRefreshCopy = {
  fa: {
    checking: "در حال بررسی دوبارهٔ قیمت و موجودی…",
    retrying: "در حال تلاش دوباره با همان درخواست رزرو…",
    updated: "قیمت و شرایط لغو به‌روز شد؛ پیش از ادامه آن‌ها را بررسی کنید.",
    changed: "موجودی، قیمت یا شرایط تغییر کرده است. جزئیات به‌روز را بررسی و دوباره تأیید کنید.",
    unavailable: "این گزینه دیگر برای این اقامت در دسترس نیست. موجودی را دوباره بررسی کنید.",
    failed: "بررسی تازهٔ قیمت و موجودی انجام نشد. دوباره گزینه‌ها را بررسی کنید.",
    stayChanged: "ترکیب مهمانان یا تاریخ اقامت پس از جست‌وجو تغییر کرده است. قبل از ادامه، دوباره موجودی را بررسی کنید.",
  },
  en: {
    checking: "Rechecking current price and availability…",
    retrying: "Retrying the same booking request…",
    updated: "Current price and cancellation terms are refreshed. Review them before continuing.",
    changed: "Availability, price or terms changed. Review the updated details and accept them again.",
    unavailable: "This option is no longer available for these dates. Check availability again.",
    failed: "We could not refresh price and availability. Check the options again.",
    stayChanged: "The stay dates or guest ages changed after search. Check availability again before continuing.",
  },
  ar: {
    checking: "جارٍ إعادة التحقق من السعر والتوفر…",
    retrying: "جارٍ إعادة إرسال طلب الحجز نفسه…",
    updated: "تم تحديث السعر وشروط الإلغاء. راجعهما قبل المتابعة.",
    changed: "تغيّر التوفر أو السعر أو الشروط. راجع التفاصيل المحدّثة واقبلها من جديد.",
    unavailable: "لم يعد هذا الخيار متاحاً لهذه التواريخ. تحقق من التوفر مرة أخرى.",
    failed: "تعذر تحديث السعر والتوفر. تحقق من الخيارات مرة أخرى.",
    stayChanged: "تغيّرت تواريخ الإقامة أو أعمار النزلاء بعد البحث. تحقق من التوفر مرة أخرى قبل المتابعة.",
  },
};
const searchableAmenityKeys = ["wifi", "air_conditioning", "private_bathroom", "breakfast_included", "parking", "wheelchair_accessible", "family_room", "city_view"];

function validArrival(value, minISO) {
  if (typeof value !== "string" || !value) return false;
  try { return jalaliMonthGrid(value, minISO).some((day) => day.iso === value && !day.disabled); } catch { return false; }
}
function validCount(value, min, max) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const number = typeof value === "number" ? value : Number(value);
  return Number.isInteger(number) && number >= min && number <= max ? number : null;
}
function normalizeChildAges(ages, children) {
  if (children === 0) return [];
  if (!Array.isArray(ages) || ages.length !== children) return Array.from({ length: children }, () => "");
  return ages.map(value => { const parsed = parseChildAges([value], 1); return parsed.ok ? parsed.ages[0] : ""; });
}
function readStored(minISO) {
  for (const key of [STORAGE_KEY, LEGACY_STORAGE_KEY]) {
    try {
      const stored = JSON.parse(sessionStorage.getItem(key) || "null");
      if (!stored || typeof stored !== "object") continue;
      let range = { checkIn: "", checkOut: "" };
      if (validArrival(stored.checkIn, minISO)) {
        range = { checkIn: stored.checkIn, checkOut: "" };
        if (typeof stored.checkOut === "string" && validateStayRange({ checkIn: stored.checkIn, checkOut: stored.checkOut }, minISO) === "OK") range.checkOut = stored.checkOut;
      }
      const adults = validCount(stored.adults ?? stored.guests, 1, 8) ?? 2;
      const children = validCount(stored.children, 0, 4) ?? 0;
      return { range, adults, children, childAges: normalizeChildAges(stored.childAges, children) };
    } catch {}
  }
  return { range: { checkIn: "", checkOut: "" }, adults: 2, children: 0, childAges: [] };
}
function readCoordinationDraft() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(COORDINATION_STORAGE_KEY) || "null");
    if (!saved || ![1, 2].includes(saved.version) || typeof saved !== "object") return null;
    const draftContact = {
      fullName: typeof saved.draftContact?.fullName === "string" ? saved.draftContact.fullName.slice(0, 120) : "",
      phone: typeof saved.draftContact?.phone === "string" ? saved.draftContact.phone.slice(0, 24) : "",
      email: typeof saved.draftContact?.email === "string" ? saved.draftContact.email.slice(0, 200) : "",
    };
    const draftSpecialRequests = typeof saved.draftSpecialRequests === "string" ? saved.draftSpecialRequests.slice(0, 500) : "";
    const pendingKey = typeof saved.pendingAttempt?.key === "string" && /^damoon-[a-f0-9]{64}$/.test(saved.pendingAttempt.key)
      ? saved.pendingAttempt.key : null;
    const request = saved.request && typeof saved.request.reference === "string" && /^[A-Za-z0-9_-]{32,128}$/.test(saved.request.reference)
      && typeof saved.request.status === "string"
      ? { reference: saved.request.reference, status: saved.request.status } : null;
    if (saved.version === 1) {
      // Migrate and immediately remove legacy contact details, request bodies and
      // tracking references from same-tab storage. Keep legacy form values only
      // in this page's memory for the current render.
      sessionStorage.removeItem(COORDINATION_STORAGE_KEY);
      sessionStorage.setItem(COORDINATION_STORAGE_KEY, JSON.stringify({
        version: 2,
        step: saved.step === "confirmed" && request ? "legacy-confirmed" : saved.step === "coordination-details" ? "coordination-details" : "search",
        pendingAttempt: pendingKey ? { key: pendingKey } : null,
      }));
    }
    return {
      step: saved.version === 2 && saved.step === "legacy-confirmed" ? "legacy-confirmed" : saved.step === "confirmed" && request ? "confirmed" : saved.step === "coordination-details" ? "coordination-details" : "search",
      draftContact: saved.version === 1 ? draftContact : { fullName: "", phone: "", email: "" },
      draftSpecialRequests: saved.version === 1 ? draftSpecialRequests : "",
      pendingAttempt: pendingKey ? { key: pendingKey, body: "" } : null,
      request,
    };
  } catch { return null; }
}
function initialSelection(minISO) {
  const params = new URL(window.location.href).searchParams;
  const queryCheckIn = params.get("checkIn") || "";
  const queryCheckOut = params.get("checkOut") || "";
  const queryIsValidRange = validateStayRange({ checkIn: queryCheckIn, checkOut: queryCheckOut }, minISO) === "OK";
  const queryHasValidArrival = validArrival(queryCheckIn, minISO);
  const stored = readStored(minISO);
  const hasQueryDates = params.has("checkIn") || params.has("checkOut");
  const range = queryIsValidRange ? { checkIn: queryCheckIn, checkOut: queryCheckOut } : queryHasValidArrival ? { checkIn: queryCheckIn, checkOut: "" } : hasQueryDates ? { checkIn: "", checkOut: "" } : stored.range;
  const adults = params.has("adults") || params.has("guests") ? validCount(params.get("adults") ?? params.get("guests"), 1, 8) ?? 2 : stored.adults;
  const children = params.has("children") ? validCount(params.get("children"), 0, 4) ?? 0 : stored.children;
  const queryAges = params.get("childAges");
  const childAges = normalizeChildAges(params.has("childAges") ? queryAges.split(",") : params.has("children") ? [] : stored.childAges, children);
  return { range, adults, children, childAges };
}

let activeSelection;
export function readStaySelection() {
  const selection = activeSelection || initialSelection(todayLocalISO());
  const adults = selection.adults || 2;
  const children = selection.children || 0;
  return { range: { ...selection.range }, adults, children, childAges: Array.isArray(selection.childAges) ? [...selection.childAges] : null, guests: adults };
}

function shortStayDate(iso, locale) { return new Intl.DateTimeFormat(`${locale}-u-ca-persian`, { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`)); }
function rangeSummary(range, locale) { const separator = locale === "fa" ? " تا " : locale === "ar" ? " إلى " : " – "; return `${jalaliAccessibleDay(range.checkIn, locale)}${separator}${jalaliAccessibleDay(range.checkOut, locale)}`; }
function formatAverageNightlyQuote(amount, nights, currency, locale) {
  if (!/^\d+$/.test(String(amount)) || !Number.isInteger(nights) || nights < 1) return "";
  try {
    const total = BigInt(amount);
    const divisor = BigInt(nights);
    const cents = (total * 100n + divisor / 2n) / divisor;
    if (cents > BigInt(Number.MAX_SAFE_INTEGER) * 100n) return "";
    const numeric = Number(cents) / 100;
    const formatted = new Intl.NumberFormat(locale || "fa", { maximumFractionDigits: 2 }).format(numeric);
    if (currency === "IRR" || !currency) {
      const unit = !locale || locale === "fa" ? "ریال" : locale === "ar" ? "ريال إيراني" : "IRR";
      return `${formatted} ${unit}`;
    }
    if (currency === "TOMAN") return locale === "fa" ? `${formatted} تومان` : locale === "ar" ? `${formatted} تومان` : `${formatted} Toman`;
    return `${formatted} ${currency}`;
  } catch { return ""; }
}

const faUi = {
  bookingSummary: "انتخاب فعلی", guests: "بزرگسالان", adults: "بزرگسالان", children: "کودکان", checkIn: "تاریخ ورود", checkOut: "تاریخ خروج", datePlanningOnly: "انتخاب تاریخ برای بررسی موجودی و رزرو موقت.", contactForStay: "تماس برای هماهنگی این اقامت", stayPlanning: "برنامه‌ریزی اقامت", selectStayDates: "تاریخ اقامتتان را انتخاب کنید", selectArrivalDate: "انتخاب تاریخ ورود", selectDepartureDate: "انتخاب تاریخ خروج", selectDate: "انتخاب تاریخ", selectGuestCount: "تعداد بزرگسالان", bookingSubmit: "بررسی گزینه‌های اقامت", calendar: "تاریخ ورود و خروج", closeCalendar: "بستن تقویم", previousMonth: "ماه قبل", nextMonth: "ماه بعد", chooseArrivalFirst: "ابتدا روز ورود را انتخاب کنید.", chooseDepartureNext: "حالا روز خروج را انتخاب کنید.", arrivalCannotBePast: "تاریخ ورود نمی‌تواند در گذشته باشد.", departureAfterArrival: "تاریخ خروج باید پس از تاریخ ورود باشد.", selectBothDates: "ابتدا تاریخ ورود و خروج را انتخاب کنید.", childAge: "سن کودک {index}", childAgeRequired: "برای هر کودک سن معتبر (۰ تا ۱۷) وارد کنید.", selectRoom: "انتخاب اتاق", pricePerNight: "هر شب", totalPrice: "جمع", nightsCountOther: "{count} شب", guestDetails: "اطلاعات مهمان", fullName: "نام و نام خانوادگی", phone: "شماره تماس", email: "ایمیل (اختیاری)", policyAcceptance: "قوانین لغو را خوانده‌ام و می‌پذیرم.", policyRequired: "برای ادامه باید قوانین لغو را بپذیرید.", holdRoom: "رزرو موقت این اتاق", holdUnavailable: "سرویس رزرو موقت در حال حاضر فعال نیست.", holdCreated: "اتاق به‌صورت موقت رزرو شد.", holdReference: "کد پیگیری", holdExpires: "انقضای رزرو موقت", backToOptions: "بازگشت به گزینه‌ها", invalidContact: "نام کامل و شماره تماس معتبر وارد کنید.", searching: "در حال بررسی موجودی...", adultsCountOther: "{count} بزرگسال",
};

function weekdayLabels(locale) { if (locale === "fa") return FA_WEEKDAYS; const saturday = Date.UTC(2023, 2, 25); return Array.from({ length: 7 }, (_, index) => new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(new Date(saturday + index * 86400000))); }
function formattedCount(value, locale) { return new Intl.NumberFormat(locale, { useGrouping: false }).format(value); }
function adultsCountLabel(value, locale, ui) {
  if (locale === "fa") return `${formattedCount(value, locale)} بزرگسال`;
  const category = new Intl.PluralRules(locale).select(value);
  const key = `adultsCount${category[0].toUpperCase()}${category.slice(1)}`;
  return (ui[key] || ui.adultsCountOther || "{count} adults").replace("{count}", formattedCount(value, locale));
}
function nightsLabel(count, locale, ui) {
  if (locale === "fa") return `${formattedCount(count, locale)} شب`;
  const category = new Intl.PluralRules(locale).select(count);
  const key = `nightsCount${category[0].toUpperCase()}${category.slice(1)}`;
  return (ui[key] || ui.nightsCountOther || "{count} nights").replace("{count}", formattedCount(count, locale));
}
function readAvailabilityReturnState({ enabled, property, returnPath, historyState, navigationType, amenityKeys }) {
  const marker = historyState && typeof historyState === "object" ? historyState[AVAILABILITY_RETURN_STATE] : null;
  if (!marker || typeof marker !== "object") return null;
  try {
    const nextState = { ...historyState };
    delete nextState[AVAILABILITY_RETURN_STATE];
    window.history.replaceState(nextState, "");
  } catch { return null; }
  if (!enabled || navigationType !== "back_forward" || marker.property !== property || marker.returnPath !== returnPath
    || !/^\/(?:fa\/|en\/|ar\/)?rooms\/[a-z0-9-]+\/?$/.test(marker.detailPath || "")
    || !Number.isSafeInteger(marker.createdAt)) return null;
  const rawPreferences = marker.preferences && typeof marker.preferences === "object" ? marker.preferences : {};
  const budget = rawPreferences.maxNightlyRate;
  const amenities = Array.isArray(rawPreferences.amenities)
    ? [...new Set(rawPreferences.amenities.filter(key => amenityKeys.includes(key)))].slice(0, amenityKeys.length)
    : [];
  if (budget !== undefined && (!Number.isSafeInteger(budget) || budget <= 0)) return null;
  return {
    ...(budget !== undefined ? { maxNightlyRate: budget } : {}),
    ...(amenities.length ? { amenities } : {}),
  };
}
function escapeHtml(value) { return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]); }

export function mountBooking(slot, options = {}) {
  if (!(slot instanceof Element)) return () => {};
  if ((!options.reservationEntry && !options.homeEntry) || options.demoMode || !isDamoonPublicMultiRoomRequestActivated()) {
    return mountBookingContent(slot, options);
  }
  // An in-page anchor must not invalidate the pending catalog request.
  const entryUrl = new URL(window.location.href);
  entryUrl.hash = "";
  const currentEntryUrl = () => {
    const url = new URL(window.location.href);
    url.hash = "";
    return url.href;
  };
  const locale = options.locale || localeForPath(window.location.pathname);
  const controller = new AbortController();
  let disposed = false, interacted = false;
  let unmount = mountBookingContent(slot, { ...options, publicMultiRoomReady: false });
  // Keep the existing fields usable while publication is being checked.
  // Restore the coordination fallback only if the catalog cannot be verified.
  const headingHint = options.homeEntry ? slot.querySelector(".booking-strip__heading > p:last-child") : null;
  const submit = options.homeEntry ? slot.querySelector(".booking-form .booking-submit") : null;
  const fallbackHint = headingHint?.textContent;
  const fallbackSubmit = submit?.innerHTML;
  let ready = false;
  if (headingHint) headingHint.textContent = locale === "fa" ? "در حال بررسی اطلاعات اتاق‌ها..." : locale === "ar" ? "جارٍ التحقق من معلومات الغرف..." : "Checking room information...";
  if (submit) {
    submit.textContent = locale === "fa" ? "در حال آماده‌سازی..." : locale === "ar" ? "جارٍ التحضير..." : "Preparing...";
    submit.disabled = true;
  }
  const events = ["pointerdown", "keydown", "input", "change", "submit", "focusin"];
  const markInteraction = () => { interacted = true; };
  const removeListeners = () => events.forEach(event => slot.removeEventListener(event, markInteraction, true));
  events.forEach(event => slot.addEventListener(event, markInteraction, true));
  const timeout = window.setTimeout(() => controller.abort(), 3000);
  fetch(`/api/hotel/v1/properties/damoon-hotel/room-types?locale=${encodeURIComponent(locale)}`, {
    credentials: "same-origin", cache: "no-store", signal: controller.signal,
  }).then(response => response.ok ? response.json() : null).then(data => {
    if (!isDamoonPublishedMultiRoomCatalog(data, locale) || disposed
      || controller.signal.aborted || !slot.isConnected || currentEntryUrl() !== entryUrl.href) return;
    ready = true;
    if (interacted) {
      unmount.enableReservationFlow?.(publishedAmenityOptions(data.amenities, locale));
      return;
    }
    removeListeners();
    unmount();
    unmount = mountBookingContent(slot, { ...options, reservationEntry: true, requestOnly: false, publicMultiRoomReady: true, publishedAmenities: publishedAmenityOptions(data.amenities, locale) });
  }).catch(() => { /* Keep the coordination fallback when publication cannot be verified. */ })
    .finally(() => {
      window.clearTimeout(timeout);
      removeListeners();
      if (!ready && !disposed && slot.isConnected) {
        if (headingHint) headingHint.textContent = fallbackHint;
        if (submit) { submit.innerHTML = fallbackSubmit; submit.disabled = false; }
      }
    });
  return () => { disposed = true; controller.abort(); window.clearTimeout(timeout); removeListeners(); unmount(); };
}

function mountBookingContent(slot, { routeHref = (path) => path, locale = localeForPath(window.location.pathname), coordinationOnly = true, requestOnly = false, reservationEntry = false, homeEntry = false, demoMode = false, publicMultiRoomReady = false, publishedAmenities = [] } = {}) {
  if (!(slot instanceof Element)) return () => {};
  const demoModeActive = demoMode === true && isDamoonDemoBookingActivated(window.location.hostname);
  let multiRoomRequestOnly = !demoModeActive && reservationEntry && publicMultiRoomReady && isDamoonPublicMultiRoomRequestActivated();
  const searchAmenities = multiRoomRequestOnly ? publishedAmenities : searchableAmenityKeys.map(key => ({ key, label: localizedAmenityLabel(key, locale) || key }));
  const amenityKeys = searchAmenities.map(item => item.key);
  const bookingPropertySlug = demoModeActive ? DAMOON_DEMO_PROPERTY_SLUG : DAMOON_PROPERTY_SLUG;
  if (demoModeActive) { coordinationOnly = false; requestOnly = false; }
  const selectedRoom = roomForPath(normalizePath(window.location.pathname))?.slug;
  const provisionalCategory = accommodationCategories.some(({ slug }) => slug === selectedRoom);
  if (provisionalCategory) {
    coordinationOnly = true;
    requestOnly = false;
  }
  // Public booking stays disabled until the checked-in activation record contains
  // explicit property-owner approval. This central gate prevents a public route
  // from opting into availability, holds, reservations, or payment on its own.
  if (!demoModeActive && (!isDamoonPublicBookingActivated() || (reservationEntry && isDamoonPublicMultiRoomRequestActivated() && !publicMultiRoomReady))) requestOnly = true;
  const availabilityReturn = reservationEntry && isDamoonPublicMultiRoomRequestActivated() && !publicMultiRoomReady ? null : readAvailabilityReturnState({
    enabled: reservationEntry && !requestOnly && !coordinationOnly,
    amenityKeys,
    property: bookingPropertySlug,
    returnPath: window.location.pathname,
    historyState: window.history.state,
    navigationType: window.performance?.getEntriesByType?.("navigation")?.[0]?.type,
  });
  const ui = { ...faUi, ...(translations[locale]?.ui || {}) };
  Object.assign(ui, comparisonCopy[locale] || comparisonCopy.en);
  const searchPreferencesText = searchPreferenceCopy[locale] || searchPreferenceCopy.en;
  if (requestOnly) {
    ui.datePlanningOnly = locale === "fa" ? "تاریخ و تعداد مهمانان را برای درخواست هماهنگی با پذیرش انتخاب کنید؛ این فرم نرخ یا موجودی نشان نمی‌دهد." : locale === "ar" ? "اختر التواريخ وعدد الضيوف لإرسال طلب تنسيق إلى الاستقبال؛ لا يعرض هذا النموذج الأسعار أو التوفر." : "Choose dates and guest counts for reception coordination; this form does not show rates or availability.";
    ui.bookingSubmit = locale === "fa" ? "ادامه برای ثبت درخواست هماهنگی" : locale === "ar" ? "المتابعة لإرسال طلب التنسيق" : "Continue to coordination request";
  }
  if (coordinationOnly) {
    ui.datePlanningOnly = locale === "fa" ? "تاریخ و مهمانان را برای هماهنگی با پذیرش انتخاب کنید؛ این انتخاب تأیید اتاق، نرخ یا موجودی نیست." : locale === "ar" ? "اختر التواريخ والضيوف للتنسيق مع الاستقبال؛ هذا الاختيار لا يؤكد الغرفة أو السعر أو التوفر." : "Choose dates and guests to coordinate with reception; this does not confirm a room, rate or availability.";
    ui.bookingSubmit = locale === "fa" ? "ادامه برای هماهنگی اقامت" : locale === "ar" ? "المتابعة لتنسيق الإقامة" : "Continue to stay coordination";
  }
  if (reservationEntry) {
    if (!requestOnly) ui.datePlanningOnly = locale === "fa" ? "این جست‌وجو موجودی فعلی را بررسی می‌کند؛ انتخاب گزینه به‌تنهایی اتاق را نگه نمی‌دارد یا رزرو را تأیید نمی‌کند." : locale === "ar" ? "يتحقق هذا البحث من التوفر الحالي؛ اختيار الخيار وحده لا يحجز غرفة أو يؤكد الإقامة." : "This search checks current availability; selecting an option alone does not hold a room or confirm the stay.";
    if (!requestOnly && multiRoomRequestOnly) ui.bookingSubmit = locale === "fa" ? "بررسی موجودی" : locale === "ar" ? "تحقق من التوفر" : "Check availability";
  }
  if (demoModeActive) {
    const demoCopy = getDamoonDemoBookingCopy(locale);
    ui.datePlanningOnly = demoCopy.planning;
    ui.bookingSubmit = demoCopy.search;
  }
  const weekdays = weekdayLabels(locale);
  const today = todayLocalISO();
  let selection = initialSelection(today);
  let range = selection.range;
  let adults = selection.adults;
  let children = selection.children;
  let childAges = Array.isArray(selection.childAges) ? [...selection.childAges] : [];
  // Read legacy coordination state even when its stay dates have expired, so
  // PII from the previous format is scrubbed from sessionStorage on every visit.
  const restoredCoordination = requestOnly ? readCoordinationDraft() : null;
  const savedCoordination = restoredCoordination && (
    validateStayRange(range, today) === "OK" ||
    restoredCoordination.step === "legacy-confirmed" ||
    (restoredCoordination.step === "confirmed" && restoredCoordination.request)
  ) ? restoredCoordination : null;
  let activeSegment = "checkIn";
  let monthCursor = range.checkIn || today;
  let dialogOpener = null;
  let focusISO = "";
  let flow = { step: savedCoordination?.step || "search", options: [], selected: null, hold: null, busy: false, message: "", error: false, draftContact: savedCoordination?.draftContact || { fullName: "", phone: "", email: "" }, draftSpecialRequests: savedCoordination?.draftSpecialRequests || "", request: savedCoordination?.request || null, requestStatus: savedCoordination?.request?.status || "", policyAccepted: false };
  let lastAvailabilityQuery = null;
  let recoveryIssuanceAvailable = false;
  let recoveryOptIn = false;
  let holdAttempt = { key: "", fingerprint: "", payload: null };
  let coordinationAttempt = savedCoordination?.pendingAttempt || null;
  let accountAttempt = null;
  const accountCopy = accountReservationCopy[locale] || accountReservationCopy.en;
  const refreshCopy = guestQuoteRefreshCopy[locale] || guestQuoteRefreshCopy.en;
  function clearHoldAttempt() { holdAttempt = { key: "", fingerprint: "", payload: null }; }
  if (!requestOnly && !demoModeActive) fetch("/api/auth/customer/config", { cache: "no-store" }).then(response => response.ok ? response.json() : null).then(data => {
    recoveryIssuanceAvailable = data?.hotelGuestRecoveryIssuance === true;
    if (flow.step === "details") renderFlow();
  }).catch(() => {});
  function persistCoordinationDraft() {
    try {
      if (!requestOnly) return;
      sessionStorage.setItem(COORDINATION_STORAGE_KEY, JSON.stringify({
        version: 2,
        // The request and tracking reference are retained only in page memory.
        // Persisting the opaque idempotency key enables a safe retry after reload.
        step: flow.step === "legacy-confirmed" ? "legacy-confirmed" : flow.step === "confirmed" || flow.step === "coordination-details" ? "coordination-details" : "search",
        pendingAttempt: coordinationAttempt?.key ? { key: coordinationAttempt.key } : null,
      }));
    } catch {}
  }

  function rememberAvailabilityReturn(detailUrl) {
    if (!reservationEntry || requestOnly || coordinationOnly) return;
    let target;
    try { target = new URL(detailUrl, window.location.href); } catch { return; }
    if (target.origin !== window.location.origin || !/^\/(?:fa\/|en\/|ar\/)?rooms\/[a-z0-9-]+\/?$/.test(target.pathname)) return;
    const budget = parseBudgetAmount(slot.querySelector("[data-max-nightly-rate]")?.value || "");
    if (!budget.ok) return;
    const amenities = [...slot.querySelectorAll("[data-required-amenity]:checked")]
      .map(input => input.value)
      .filter((key, index, list) => amenityKeys.includes(key) && list.indexOf(key) === index);
    const marker = {
      property: bookingPropertySlug,
      returnPath: window.location.pathname,
      detailPath: target.pathname,
      createdAt: Date.now(),
      preferences: {
        ...(budget.value !== null ? { maxNightlyRate: budget.value } : {}),
        ...(amenities.length ? { amenities } : {}),
      },
    };
    try {
      window.history.replaceState({ ...(window.history.state || {}), [AVAILABILITY_RETURN_STATE]: marker }, "");
      window.sessionStorage.setItem(AVAILABILITY_RETURN_TAB_KEY, target.pathname);
    } catch {}
  }

  const persist = () => {
    activeSelection = { range: { ...range }, adults, children, childAges: [...childAges] };
    document.dispatchEvent(new CustomEvent("damoon:stay-change"));
    try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ ...range, adults, children, childAges })); } catch {}
  };
  const bookingIsValid = () => validateStayRange(range, today) === "OK";

  if (selectedRoom && (!coordinationOnly || provisionalCategory) && bookingIsValid()) {
    const contactUrl = new URL(routeHref("/contact"), window.location.href);
    contactUrl.searchParams.set("checkIn", range.checkIn); contactUrl.searchParams.set("checkOut", range.checkOut);
    contactUrl.searchParams.set("adults", String(adults)); contactUrl.searchParams.set("children", String(children));
    if (childAges.length === children && children) contactUrl.searchParams.set("childAges", childAges.join(","));
    contactUrl.searchParams.set("room", selectedRoom);
    slot.innerHTML = `<section class="booking-summary" aria-labelledby="booking-summary-title"><div class="booking-summary__details"><p class="booking-kicker">${escapeHtml(ui.bookingSummary)}</p><h2 id="booking-summary-title">${escapeHtml(rangeSummary(range, locale))}</h2><p>${escapeHtml(adultsCountLabel(adults, locale, ui))} · ${escapeHtml(ui.datePlanningOnly)}</p></div><a class="booking-submit" href="${escapeHtml(contactUrl.href)}">${escapeHtml(ui.contactForStay)}</a></section>`;
    persist();
    return () => {};
  }

  slot.innerHTML = `<section class="booking-strip" aria-labelledby="booking-title">
    <div class="booking-strip__heading"><p class="booking-kicker">${escapeHtml(ui.stayPlanning)}</p><h2 id="booking-title">${escapeHtml(ui.selectStayDates)}</h2><p>${escapeHtml(ui.datePlanningOnly)}</p></div>
    <form class="booking-form" novalidate>
      <div class="booking-form__fields">
        <button class="booking-field" type="button" data-date-field="checkIn" aria-haspopup="dialog" aria-controls="booking-calendar" aria-expanded="false" aria-label="${escapeHtml(ui.selectArrivalDate)}">${dateIcon}<span>${escapeHtml(ui.checkIn)}</span><strong data-date-value="checkIn">${escapeHtml(ui.selectDate)}</strong><span class="booking-field__icon" aria-hidden="true">⌄</span></button>
        <button class="booking-field" type="button" data-date-field="checkOut" aria-haspopup="dialog" aria-controls="booking-calendar" aria-expanded="false" aria-label="${escapeHtml(ui.selectDepartureDate)}">${dateIcon}<span>${escapeHtml(ui.checkOut)}</span><strong data-date-value="checkOut">${escapeHtml(ui.selectDate)}</strong><span class="booking-field__icon" aria-hidden="true">⌄</span></button>
        <label class="booking-field booking-field--guests">${guestIcon}<span>${escapeHtml(ui.adults || ui.guests)}</span><select data-adult-count aria-label="${escapeHtml(ui.selectGuestCount)}">${ADULT_OPTIONS.map((count) => `<option value="${count}">${escapeHtml(adultsCountLabel(count, locale, ui))}</option>`).join("")}</select><span class="booking-field__icon" aria-hidden="true">⌄</span></label>
        <label class="booking-field booking-field--children"><span>${escapeHtml(ui.children)}</span><select data-child-count aria-label="${escapeHtml(ui.children)}">${CHILD_OPTIONS.map((c) => `<option value="${c}">${escapeHtml(formattedCount(c, locale))}</option>`).join("")}</select><span class="booking-field__icon" aria-hidden="true">⌄</span></label>
        <button class="booking-submit" type="submit">${escapeHtml(ui.bookingSubmit)}${submitArrow}</button>
      </div>
      ${!requestOnly && !coordinationOnly ? `<details class="booking-preferences" data-search-preferences><summary>${escapeHtml(searchPreferencesText.title)}</summary><div class="booking-preferences__body"><label class="booking-preferences__budget"><span>${escapeHtml(searchPreferencesText.maxNightlyRate)}</span><input data-max-nightly-rate type="text" inputmode="numeric" autocomplete="off" maxlength="16" pattern="[0-9۰-۹٠-٩]{0,16}" /></label>${searchAmenities.length ? `<fieldset class="booking-preferences__amenities"><legend>${escapeHtml(searchPreferencesText.requiredAmenities)}</legend>${searchAmenities.map(({ key, label }) => `<label><input type="checkbox" data-required-amenity value="${escapeHtml(key)}" /><span>${escapeHtml(label)}</span></label>`).join("")}</fieldset>` : ""}<p class="booking-preferences__hint">${escapeHtml(searchPreferencesText.helper)}</p></div></details>` : ""}
      <div class="booking-child-ages-search" data-child-ages-root aria-live="polite"></div>
      <div class="booking-flow" data-booking-flow aria-live="polite"></div>
      <p class="booking-message" role="status" aria-live="polite"></p>
    </form>
${!demoModeActive ? `<details class="booking-tracking"><summary class="booking-tracking__summary"><span>${escapeHtml(requestCopy[locale]?.trackLabel || requestCopy.en.trackLabel)}</span><span class="booking-tracking__chevron" aria-hidden="true">⌄</span></summary><form class="booking-tracking__form" data-track-request novalidate><label class="booking-field booking-field--text"><span>${escapeHtml(requestCopy[locale]?.trackLabel || requestCopy.en.trackLabel)}</span><input data-track-reference type="text" inputmode="text" autocomplete="off" minlength="40" maxlength="64" dir="ltr" /></label><label class="booking-field booking-field--text"><span>${escapeHtml(locale === "fa" ? "رمز امن سند" : locale === "ar" ? "رمز التتبع الآمن" : "Secure tracking token")}</span><input data-track-token type="password" autocomplete="off" maxlength="45" dir="ltr" /></label><label class="booking-field booking-field--text"><span>${escapeHtml(shortTrackingLabel[locale] || shortTrackingLabel.en)}</span><input data-track-code type="text" autocomplete="off" maxlength="12" dir="ltr" /></label><button class="booking-link" type="submit">${escapeHtml(requestCopy[locale]?.trackButton || requestCopy.en.trackButton)}</button><div data-track-result role="status" aria-live="polite"></div></form></details>` : ""}
    <dialog id="booking-calendar" class="booking-calendar" aria-labelledby="booking-calendar-title">
      <div class="booking-calendar__panel">
        <div class="booking-calendar__top"><div><p class="booking-kicker" data-calendar-active-label></p><h3 id="booking-calendar-title">${escapeHtml(ui.calendar)}</h3></div><button class="booking-calendar__close" type="button" data-calendar-close aria-label="${escapeHtml(ui.closeCalendar)}">×</button></div>
        <div class="booking-calendar__month"><button type="button" data-month-prev aria-label="${escapeHtml(ui.previousMonth)}">‹</button><h4 data-month-title></h4><button type="button" data-month-next aria-label="${escapeHtml(ui.nextMonth)}">›</button></div>
        <div class="booking-calendar__weekdays" role="row">${weekdays.map((day) => `<span role="columnheader">${escapeHtml(day)}</span>`).join("")}</div>
        <div class="booking-calendar__days" role="grid" aria-labelledby="booking-calendar-title"></div>
        <p class="booking-calendar__hint" data-calendar-hint></p>
      </div>
    </dialog>
  </section>`;

  const form = slot.querySelector(".booking-form");
  const dialog = slot.querySelector(".booking-calendar");
  const message = slot.querySelector(".booking-message");
  const flowNode = slot.querySelector("[data-booking-flow]");
  const roomTools = mountRoomSelectionTools({
    root: slot, locale, property: bookingPropertySlug, minimumUnits: 1, getQuery: () => lastAvailabilityQuery,
    search: query => postJson("/api/hotel/v1/availability/search", query), formatMoney,
  });
  flowNode.addEventListener("click", event => {
    const row = event.target.closest("[data-room-row]");
    if (row && multiRoomRequestOnly) {
      const options = availableOptions({ options: flow.options });
      const option = options[Number(row.dataset.roomRow)];
      if (option) roomTools.openMedia(option, (selected, count) => void roomTools.openPlanner(selected.roomType.id, count, { options: flow.rateOptions, multiRoomRequestsEnabled: flow.multiEnabled }), options, true);
      return;
    }
    if (event.target.closest("[data-plan-rooms]")) { void roomTools.openPlanner(); return; }
    const details = event.target.closest("[data-room-details]");
    if (details) {
      const option = availableOptions({ options: flow.options })[Number(details.dataset.roomDetails)];
      if (option) roomTools.openMedia(option, selected => flowNode.querySelector(`[data-select-option="${flow.options.findIndex(item => item.roomType.id === selected.roomType.id)}"]`)?.click(), flow.options);
    }
  });
  flowNode.addEventListener("change", event => {
    const rate = event.target.closest("[data-room-rate]");
    if (rate) {
      const index = Number(rate.dataset.roomRate), choices = (flow.rateOptions || []).filter(item => item.roomType.id === flow.options[index]?.roomType.id);
      if (choices[Number(rate.value)]) {
        flow.options[index] = choices[Number(rate.value)]; renderFlow();
        flowNode.querySelector(`[data-room-rate="${index}"]`)?.focus();
      }
      return;
    }
    const quantity = event.target.closest("[data-room-quantity]");
    if (quantity) {
      const option = flow.options[Number(quantity.dataset.roomQuantity)];
      const count = Number(quantity.value);

      if (option) void roomTools.openPlanner(option.roomType.id, count);
    }
  });
  const adultSelect = slot.querySelector("[data-adult-count]");
  const childSelect = slot.querySelector("[data-child-count]");
  const dateValues = Object.fromEntries([...slot.querySelectorAll("[data-date-value]")].map((node) => [node.dataset.dateValue, node]));

  function setMessage(text, isError = false) { flow.message = text || ""; flow.error = Boolean(isError); renderFlow(); }
  function updateFields() {
    for (const segment of ["checkIn", "checkOut"]) {
      const iso = range[segment];
      dateValues[segment].textContent = iso ? shortStayDate(iso, locale) : ui.selectDate;
      const button = slot.querySelector(`[data-date-field="${segment}"]`);
      button.setAttribute("aria-label", iso ? `${segment === "checkIn" ? ui.checkIn : ui.checkOut}: ${jalaliAccessibleDay(iso, locale)}` : segment === "checkIn" ? ui.selectArrivalDate : ui.selectDepartureDate);
    }
    adultSelect.value = String(adults); childSelect.value = String(children);
  }
  function drawCalendar() {
    slot.querySelector("[data-month-title]").textContent = jalaliMonthTitle(monthCursor, locale);
    const activeDateLabel = activeSegment === "checkIn" ? ui.selectArrivalDate : ui.selectDepartureDate;
    slot.querySelector("#booking-calendar-title").textContent = activeDateLabel;
    slot.querySelector("[data-calendar-active-label]").textContent = activeDateLabel;
    slot.querySelector("[data-calendar-hint]").textContent = activeSegment === "checkIn" ? ui.chooseArrivalFirst : ui.chooseDepartureNext;
    const days = jalaliMonthGrid(monthCursor, today);
    const rows = Array.from({ length: 6 }, (_, rowIndex) => days.slice(rowIndex * 7, rowIndex * 7 + 7));
    slot.querySelector(".booking-calendar__days").innerHTML = rows.map((week) => `<div class="booking-calendar__week" role="row">${week.map((day) => {
      const isStart = day.iso === range.checkIn; const isEnd = day.iso === range.checkOut; const inRange = range.checkIn && range.checkOut && day.iso > range.checkIn && day.iso < range.checkOut;
      const classes = ["booking-day", !day.currentMonth && "is-outside", day.friday && "is-friday", isStart && "is-range-start", isEnd && "is-range-end", inRange && "is-in-range"].filter(Boolean).join(" ");
      return `<div role="gridcell" aria-selected="${isStart || isEnd}"><button class="${classes}" type="button" data-calendar-day="${day.iso}" aria-label="${escapeHtml(jalaliAccessibleDay(day.iso, locale))}"${day.disabled ? " disabled" : ""}${focusISO === day.iso ? ' data-focus-target="true"' : ""}>${formattedCount(day.jalaliDay, locale)}</button></div>`;
    }).join("")}</div>`).join("");
    if (focusISO) { slot.querySelector('[data-focus-target="true"]')?.focus(); focusISO = ""; }
    slot.querySelectorAll("[data-calendar-day]").forEach((button) => button.addEventListener("click", () => {
      const selected = button.dataset.calendarDay; const result = selectStayDate(range, selected, activeSegment);
      range = result.range; activeSegment = result.nextSegment; monthCursor = selected; clearHoldAttempt(); flow = { step: "search", options: [], selected: null, hold: null, busy: false, message: "", error: false }; persist(); updateFields(); renderSearchChildAges();
      if (result.complete && bookingIsValid()) { drawCalendar(); dialog.close(); } else { focusISO = selected; drawCalendar(); }
    }));
  }
  function openCalendar(segment) {
    activeSegment = segment === "checkOut" && !range.checkIn ? "checkIn" : segment; monthCursor = range.checkIn || today; dialogOpener = slot.querySelector(`[data-date-field="${activeSegment}"]`);
    dialogOpener.setAttribute("aria-expanded", "true"); drawCalendar(); dialog.showModal(); slot.querySelector("[data-calendar-close]").focus();
  }
  function childAgeInputsHtml(values) {
    if (!children) return "";
    return `<div class="booking-child-ages">${Array.from({ length: children }, (_, i) => {
      const label = (ui.childAge || "Child {index} age").replace("{index}", formattedCount(i + 1, locale));
      const value = Number.isInteger(values?.[i]) ? values[i] : "";
      return `<label class="booking-field booking-field--child-age"><span>${escapeHtml(label)}</span><input data-child-age="${i}" type="text" inputmode="numeric" pattern="[0-9۰-۹٠-٩]{1,2}" maxlength="2" required value="${escapeHtml(value)}" /></label>`;
    }).join("")}</div>`;
  }
  function renderSearchChildAges() {
    const root = slot.querySelector("[data-child-ages-root]");
    if (!root) return;
    if (!children) { root.innerHTML = ""; return; }
    const ages = Array.isArray(childAges) && childAges.length === children ? childAges : Array.from({ length: children }, () => "");
    root.innerHTML = `<p class="booking-step__label">${escapeHtml(ui.childAgeRequired || "")}</p>${childAgeInputsHtml(ages)}`;
    root.querySelectorAll("[data-child-age]").forEach(input => input.addEventListener("input", () => {
      childAges = normalizeChildAges([...root.querySelectorAll("[data-child-age]")].map(node => node.value), children);
      persist();
    }));
  }
  function optionCard(option, index) {
    if (multiRoomRequestOnly) return roomTools.compactRow(option, index);
    const nights = Array.isArray(option.nights) ? option.nights.length : 0;
    const policy = option.ratePlan?.cancellationPolicy;
    const summary = policySummary(policy, locale);
    const recommendation = recommendationForOption(flow.recommendations, option);
    const facts = optionComparisonFacts(option, locale);
    const categoryPaths = { single: "single", double: "double", twin: "twin", triple_suite: "suite-3-person", quad_suite: "suite-4-person", quint_suite: "suite-5-person", royal: "royal-apartment", vip: "vip-suite" };
    let linkedCategory;
    try { linkedCategory = JSON.parse(document.documentElement.dataset.damoonRoomTypeLinks || "[]").find(([id]) => id === option.roomType?.id)?.[1]; } catch { /* Missing publication keeps existing fallback. */ }
    const linkedPath = categoryPaths[linkedCategory];
    const mappedRoom = linkedPath ? roomForPath(`/rooms/${linkedPath}`, locale) : typeof option.roomType?.slug === "string" ? roomForPath(`/rooms/${option.roomType.slug}`, locale) : null;
    const roomDetails = mappedRoom
      ? `<a class="booking-option__details" data-availability-room-details href="${escapeHtml(routeHref(`/rooms/${mappedRoom.slug}`))}" aria-label="${escapeHtml(`${ui.roomDetails}: ${mappedRoom.title}`)}">${escapeHtml(ui.roomDetails)}</a>`
      : "";
    const recommendedLabel = ui.recommendedRoomCategory;
    const recommendationReasons = recommendation?.reasons?.map(reason => reason?.[locale]).filter(Boolean)
      || (recommendation?.reason?.[locale] ? [recommendation.reason[locale]] : []);
    const recommendationRank = recommendation ? formattedCount(recommendation.rank, locale) : "";
    const recommendationMarkup = recommendation ? `<div class="booking-option__recommendation" aria-label="${escapeHtml([recommendedLabel, ui.rankLabel, recommendationRank, ...recommendationReasons, ui.recommendationAdvisory].filter(Boolean).join(" — "))}"><span class="booking-option__badge">${escapeHtml(recommendedLabel)} · ${escapeHtml(ui.rankLabel)} ${escapeHtml(recommendationRank)}</span>${recommendationReasons.length ? `<span class="booking-option__reason">${recommendationReasons.map(escapeHtml).join(" · ")}</span>` : ""}<span class="booking-option__advisory">${escapeHtml(ui.recommendationAdvisory)}</span></div>` : "";
    const capacity = facts.capacity;
    const capacityFacts = [
      capacity.maxOccupancy && (ui.maximumGuests || "Up to {count} guests").replace("{count}", formattedCount(capacity.maxOccupancy, locale)),
      capacity.maxAdults && (ui.maximumAdults || "Up to {count} adults").replace("{count}", formattedCount(capacity.maxAdults, locale)),
      capacity.maxChildren && (ui.maximumChildren || "Up to {count} children").replace("{count}", formattedCount(capacity.maxChildren, locale)),
    ].filter(Boolean);
    const amenityItems = facts.amenities.slice(0, 4).map(label => `<li>${escapeHtml(label)}</li>`);
    if (facts.amenities.length > 4) amenityItems.push(`<li class="booking-option__amenity-more">${escapeHtml(ui.moreAmenities.replace("{count}", formattedCount(facts.amenities.length - 4, locale)))}</li>`);
    const factsMarkup = capacityFacts.length || facts.mealPlan || amenityItems.length
      ? `<dl class="booking-option__facts" aria-label="${escapeHtml(ui.comparisonDetails)}">${capacityFacts.length ? `<div><dt>${escapeHtml(ui.comparisonCapacity)}</dt><dd>${capacityFacts.map(escapeHtml).join(" · ")}</dd></div>` : ""}${facts.mealPlan ? `<div><dt>${escapeHtml(ui.mealPlan)}</dt><dd>${escapeHtml(facts.mealPlan)}</dd></div>` : ""}${amenityItems.length ? `<div class="booking-option__amenities"><dt>${escapeHtml(ui.amenities)}</dt><dd><ul>${amenityItems.join("")}</ul></dd></div>` : ""}</dl>`
      : "";
    const averageMarkup = facts.averageNightlyRate ? `<span class="booking-option__average"><span>${escapeHtml(ui.averageNightlyPrice)}</span><strong>${escapeHtml(facts.averageNightlyRate)}</strong></span>` : "";
    const compareSelection = Array.isArray(flow.compareSelection) ? flow.compareSelection : [];
    const compareChecked = compareSelection.includes(index);
    const compareDisabled = compareSelection.length >= 3 && !compareChecked;
    const compareLabel = ui.compareOptionForRoom.replace("{room}", option.roomType?.name || option.roomType?.slug || ui.compareOption);
    const rates = (flow.rateOptions || []).filter(item => item.roomType.id === option.roomType.id);
    const rateChoices = rates.length > 1 ? `<label>${escapeHtml(roomTools.rateLabel)} <select data-room-rate="${index}">${rates.map((item, i) => `<option value="${i}" ${item.ratePlan.id === option.ratePlan.id ? "selected" : ""}>${escapeHtml(item.ratePlan.name)} · ${escapeHtml(formatMoney(item.totalRate, item.ratePlan.currency, locale))}</option>`).join("")}</select></label>` : "";
    return `<article class="booking-option${recommendation ? " booking-option--recommended" : ""}"><div class="booking-option__main"><img class="booking-room-photo" data-room-photo="${index}" alt="" loading="lazy" hidden>${recommendationMarkup}<h4>${escapeHtml(option.roomType?.name || option.roomType?.slug || "")}</h4><p>${escapeHtml(option.ratePlan?.name || option.ratePlan?.code || "")} · ${escapeHtml(nightsLabel(nights, locale, ui))}</p>${factsMarkup}${roomTools.specifications(option.roomType)}${rateChoices}${summary ? `<p class="booking-option__policy">${escapeHtml(summary)}</p>` : ""}${roomDetails}<button type="button" class="booking-link" data-room-details="${index}">${escapeHtml(roomTools.labels.details)}</button><p>${escapeHtml(roomTools.labels.qty)}: ${escapeHtml(option.availableRoomCount ?? "—")}</p><label>${escapeHtml(roomTools.labels.qty)} <select data-room-quantity="${index}" data-room-id="${escapeHtml(option.roomType.id)}">${Array.from({ length: Math.min(8, Math.max(0, option.availableRoomCount)) + 1 }, (_, n) => `<option value="${n}" ${roomTools.quantity(option.roomType.id) === n ? "selected" : ""}>${n}</option>`).join("")}</select></label></div><div class="booking-option__price"><span class="booking-option__total"><strong>${escapeHtml(formatMoney(option.totalRate, option.ratePlan?.currency, locale))}</strong><span>${escapeHtml(ui.totalPrice || "Total")}</span></span>${averageMarkup}<label class="booking-option__compare"><input type="checkbox" data-compare-option="${index}" aria-label="${escapeHtml(compareLabel)}" ${compareChecked ? "checked" : ""} ${compareDisabled ? "disabled" : ""}><span>${escapeHtml(ui.compareOption)}</span></label><button type="button" class="booking-option__select" data-select-option="${index}">${escapeHtml(ui.selectRoom || "Select")}</button></div></article>`;
  }
  function comparisonItem(option, index) {
    const facts = optionComparisonFacts(option, locale);
    const recommendation = recommendationForOption(flow.recommendations, option);
    const capacity = facts.capacity;
    const capacityFacts = [
      capacity.maxOccupancy && (ui.maximumGuests || "Up to {count} guests").replace("{count}", formattedCount(capacity.maxOccupancy, locale)),
      capacity.maxAdults && (ui.maximumAdults || "Up to {count} adults").replace("{count}", formattedCount(capacity.maxAdults, locale)),
      capacity.maxChildren && (ui.maximumChildren || "Up to {count} children").replace("{count}", formattedCount(capacity.maxChildren, locale)),
    ].filter(Boolean);
    const recommendationReasons = recommendation?.reasons?.map(reason => reason?.[locale]).filter(Boolean)
      || (recommendation?.reason?.[locale] ? [recommendation.reason[locale]] : []);
    const recommendationText = recommendation
      ? `${ui.compareRecommendation} · ${ui.rankLabel} ${formattedCount(recommendation.rank, locale)}${recommendationReasons.length ? ` · ${recommendationReasons.join(" · ")}` : " · " + ui.compareNotRecommended} · ${ui.recommendationAdvisory}`
      : ui.compareNotRecommended;
    const rows = [
      [ui.compareRecommendation, recommendationText],
      [ui.comparisonCapacity, capacityFacts.join(" · ") || ui.compareUnavailable],
      [ui.mealPlan, facts.mealPlan || ui.compareUnavailable],
      [ui.amenities, facts.amenities.join(" · ") || ui.compareUnavailable],
      [ui.compareTotal, formatMoney(option.totalRate, option.ratePlan?.currency, locale) || ui.compareUnavailable],
      [ui.averageNightlyPrice, facts.averageNightlyRate || ui.compareUnavailable],
      [ui.compareCancellation, policySummary(option.ratePlan?.cancellationPolicy, locale) || ui.compareUnavailable],
    ];
    const roomName = option.roomType?.name || option.roomType?.slug || ui.compareUnavailable;
    const planName = option.ratePlan?.name || option.ratePlan?.code || "";
    const chooseLabel = ui.compareChooseOption || ui.selectRoom || "Select this option";
    const chooseAriaLabel = `${chooseLabel}: ${roomName}${planName ? `, ${planName}` : ""}`;
    return `<article class="booking-comparison__card" aria-labelledby="booking-comparison-option-${index}"><h4 id="booking-comparison-option-${index}">${escapeHtml(roomName)}</h4>${planName ? `<p>${escapeHtml(planName)}</p>` : ""}<dl>${rows.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join("")}</dl><button type="button" class="booking-option__select booking-comparison__select" data-select-option="${index}" aria-label="${escapeHtml(chooseAriaLabel)}">${escapeHtml(chooseLabel)}</button></article>`;
  }
  function comparisonPanel(items) {
    const selection = Array.isArray(flow.compareSelection) ? flow.compareSelection : [];
    const indexes = [...new Set(selection)].filter(index => Number.isInteger(index) && index >= 0 && index < items.length).slice(0, 3);
    if (!indexes.length) return "";
    const count = formattedCount(indexes.length, locale);
    const status = indexes.length === 1
      ? ui.compareOneMore.replace("{count}", count).replace("{limit}", formattedCount(3, locale))
      : ui.compareSelected.replace("{count}", count);
    return `<section class="booking-comparison" aria-labelledby="booking-comparison-title"><header><div><h3 id="booking-comparison-title" tabindex="-1">${escapeHtml(ui.compareTitle)}</h3><p>${escapeHtml(ui.compareHint)}</p></div><button type="button" class="booking-link" data-clear-comparison>${escapeHtml(ui.compareClear)}</button></header><p class="booking-comparison__status" role="status" aria-live="polite">${escapeHtml(status)}</p>${indexes.length > 1 ? `<div class="booking-comparison__cards">${indexes.map(index => comparisonItem(items[index], index)).join("")}</div>` : ""}</section>`;
  }
  function selectedOptionPanel() {
    const option = flow.selected; if (!option) return "";
    const policy = option.ratePlan?.cancellationPolicy; const summary = policySummary(policy, locale);
    const ages = childAges.length === children ? childAges : Array.from({ length: children }, () => "");
    const draft = flow.draftContact || { fullName: "", phone: "", email: "" };
    const accountAdults = Array.isArray(flow.accountGuests) ? flow.accountGuests.filter(guest => !guest.isChild) : [];
    const accountChildren = Array.isArray(flow.accountGuests) ? flow.accountGuests.filter(guest => guest.isChild) : [];
    const requestGuestFields = requestOnly ? coordinationGuestNameFields(flow.draftGuestNames || []) : "";
    const accountGuestFields = flow.accountMode ? `<div class="booking-guest-form" data-account-guest-list><p class="booking-step__label">${escapeHtml(accountCopy.guestsTitle)}</p>${Array.from({ length: Math.max(0, adults - 1) }, (_, index) => `<label class="booking-field booking-field--text"><span>${escapeHtml(accountCopy.guest(index + 2))}</span><input data-account-adult-name="${index}" type="text" autocomplete="name" minlength="2" maxlength="150" required value="${escapeHtml(accountAdults[index + 1]?.fullName || "")}" /></label>`).join("")}${Array.from({ length: children }, (_, index) => `<label class="booking-field booking-field--text"><span>${escapeHtml(accountCopy.child(index + 1))}</span><input data-account-child-name="${index}" type="text" autocomplete="name" minlength="2" maxlength="150" required value="${escapeHtml(accountChildren[index]?.fullName || "")}" /></label>`).join("")}</div>` : "";
    const accountResumeUrl = buildReservationEntryUrl(new URL(routeHref("/hotel-reservations/start"), window.location.href), bookingPropertySlug, { range, adults, children, childAges });
    const accountLoginHref = `${routeHref("/login")}?callbackUrl=${encodeURIComponent(`${accountResumeUrl.pathname}${accountResumeUrl.search}`)}`;
    const accountActions = reservationEntry && !requestOnly && !demoModeActive
      ? flow.accountMode
        ? `${accountGuestFields}<div class="booking-step__actions"><button type="button" class="booking-link" data-account-mode-reset>${escapeHtml(ui.backToOptions || "Back")}</button><button type="button" class="booking-submit" data-account-quote ${flow.busy ? "disabled" : ""}>${escapeHtml(flow.busy ? accountCopy.quotePending : accountCopy.quote)}</button></div>`
        : `<div class="booking-step__actions"><button type="button" class="booking-link" data-account-start ${flow.busy ? "disabled" : ""}>${escapeHtml(accountCopy.start)}</button>${flow.accountLoginNeeded ? `<a class="booking-link" data-account-signin href="${escapeHtml(accountLoginHref)}">${escapeHtml(accountCopy.signIn)}</a>` : ""}</div>`
      : "";
    return `<section class="booking-step"><div class="booking-step__head"><h4 tabindex="-1" data-selected-option-heading>${escapeHtml(option.roomType?.name || "")} · ${escapeHtml(option.ratePlan?.name || "")}</h4><button type="button" class="booking-link" data-flow-back>${escapeHtml(ui.backToOptions || "Back")}</button></div>
      <p class="booking-step__price">${escapeHtml(formatMoney(option.totalRate, option.ratePlan?.currency, locale))} · ${escapeHtml(nightsLabel((option.nights || []).length, locale, ui))}${demoModeActive ? ` · ${escapeHtml(locale === "fa" ? "قیمت نمایشی" : locale === "ar" ? "سعر تجريبي" : "Demo price")}` : ""}</p>
      ${children ? `<div class="booking-child-age-block"><p class="booking-step__label">${escapeHtml(ui.childAgeRequired || "")}</p>${childAgeInputsHtml(ages)}</div>` : ""}
      ${demoModeActive ? `<p class="booking-policy__text">${escapeHtml(locale === "fa" ? "این نمایش از نام، شماره تماس یا اطلاعات پرداخت واقعی استفاده نمی‌کند." : locale === "ar" ? "لا يستخدم هذا العرض اسماً أو رقم هاتف أو بيانات دفع حقيقية." : "This demo does not use real names, phone numbers, or payment details.")}</p>` : `<div class="booking-guest-form"><p class="booking-step__label">${escapeHtml(ui.guestDetails || "Guest details")}</p>
        <label class="booking-field booking-field--text"><span>${escapeHtml(ui.fullName || "Full name")}</span><input data-guest-name type="text" autocomplete="name" required minlength="2" maxlength="120" value="${escapeHtml(draft.fullName || "")}" /></label>
        <label class="booking-field booking-field--text"><span>${escapeHtml(ui.phone || "Phone")}</span><input data-guest-phone type="tel" autocomplete="tel" required minlength="8" maxlength="24" dir="ltr" value="${escapeHtml(draft.phone || "")}" /></label>
        <label class="booking-field booking-field--text"><span>${escapeHtml(ui.email || "Email")}</span><input data-guest-email type="email" autocomplete="email" maxlength="200" dir="ltr" value="${escapeHtml(draft.email || "")}" /></label>
      </div>`}
      ${requestOnly ? `${requestGuestFields}<p class="booking-policy__text">${escapeHtml(requestCopy[locale]?.notBooking || requestCopy.en.notBooking)}</p><label class="booking-field booking-field--text"><span>${escapeHtml(locale === "fa" ? "درخواست ویژه (اختیاری)" : locale === "ar" ? "طلبات خاصة (اختياري)" : "Special requests (optional)")}</span><textarea data-special-request maxlength="500">${escapeHtml(flow.draftSpecialRequests || "")}</textarea></label>` : `<div class="booking-policy"><p class="booking-step__label">${escapeHtml(ui.policies || "Policy")}</p><div class="booking-policy__text">${escapeHtml(demoModeActive ? (locale === "fa" ? "شرایط نمایشی: بدون پرداخت واقعی یا تعهد رزرو" : locale === "ar" ? "شروط تجريبية: بلا دفع حقيقي أو التزام حجز" : "Demo terms: no real payment or booking commitment") : summary || policy?.name || policy?.key || "—")}</div><label class="booking-policy__accept"><input type="checkbox" data-policy-accept ${policy?.key ? "" : "disabled"} ${flow.policyAccepted ? "checked" : ""} /> <span>${escapeHtml(demoModeActive ? (locale === "fa" ? "شرایط نمایشی را می‌پذیرم" : locale === "ar" ? "أوافق على الشروط التجريبية" : "I accept the demo terms") : ui.policyAcceptance || "I accept the cancellation policy.")}</span></label></div>`}
      ${!requestOnly && !demoModeActive && recoveryIssuanceAvailable ? `<label class="booking-policy__accept"><input type="checkbox" data-recovery-opt-in ${recoveryOptIn ? "checked" : ""} /> <span>${escapeHtml(locale === "fa" ? "می‌خواهم کد بازیابی یک‌بارنمایش را برای نگهداری دریافت کنم." : locale === "ar" ? "أريد الحصول على رمز استرداد يُعرض مرة واحدة للاحتفاظ به." : "I want a recovery credential shown once for me to save.")}</span></label>` : ""}
      ${accountActions}
      <div class="booking-step__actions"><button type="button" class="booking-submit" data-create-${requestOnly ? "request" : "hold"} ${flow.busy || (!requestOnly && !policy?.key) ? "disabled" : ""}>${escapeHtml(requestOnly ? (requestCopy[locale]?.submit || requestCopy.en.submit) : accountCopy.reserveGuest)}</button></div>
    </section>`;
  }
  function coordinationGuestNameFields(savedNames = []) {
    const title = locale === "fa" ? "نام همراهان اقامت" : locale === "ar" ? "أسماء المرافقين في الإقامة" : "Names of other guests staying";
    const adultLabel = index => locale === "fa" ? `نام بزرگسال ${formattedCount(index, "fa")}` : locale === "ar" ? `اسم البالغ ${formattedCount(index, "ar")}` : `Adult ${index} name`;
    const childLabel = index => locale === "fa" ? `نام کودک ${formattedCount(index, "fa")}` : locale === "ar" ? `اسم الطفل ${formattedCount(index, "ar")}` : `Child ${index} name`;
    const adultFields = Array.from({ length: Math.max(0, adults - 1) }, (_, index) => `<label class="booking-field booking-field--text"><span>${escapeHtml(adultLabel(index + 2))}</span><input data-request-adult-name="${index}" type="text" autocomplete="name" minlength="2" maxlength="120" required value="${escapeHtml(savedNames[index] || "")}" /></label>`).join("");
    const childFields = Array.from({ length: children }, (_, index) => `<label class="booking-field booking-field--text"><span>${escapeHtml(childLabel(index + 1))}</span><input data-request-child-name="${index}" type="text" autocomplete="name" minlength="2" maxlength="120" required value="${escapeHtml(savedNames[adults - 1 + index] || "")}" /></label>`).join("");
    return `<div class="booking-guest-form" data-request-guest-list><p class="booking-step__label">${escapeHtml(title)}</p>${adultFields}${childFields}</div>`;
  }
  function accountReviewPanel() {
    const quote = flow.accountQuote;
    if (!quote || typeof quote.id !== "string") return selectedOptionPanel();
    const summary = policySummary(quote.policy, locale);
    const guests = Array.isArray(flow.accountGuests) ? flow.accountGuests : [];
    const option = flow.selected;
    const quoteMatchesSelection = option?.roomType?.id === quote.roomTypeId && option?.ratePlan?.id === quote.ratePlanId;
    const stayNights = Array.isArray(option?.nights) ? option.nights.length : 0;
    const childGuests = guests.filter(guest => guest.isChild);
    const adultPlural = new Intl.PluralRules(locale).select(adults);
    const adultCountLabel = (accountCopy[`adultsCount${adultPlural[0].toUpperCase()}${adultPlural.slice(1)}`] || accountCopy.adultsCountOther || "{count} adults").replace("{count}", formattedCount(adults, locale));
    const pluralCategory = new Intl.PluralRules(locale).select(children);
    const childCountLabel = (accountCopy[`childrenCount${pluralCategory[0].toUpperCase()}${pluralCategory.slice(1)}`] || accountCopy.childrenCountOther || "{count} children").replace("{count}", formattedCount(children, locale));
    const partySummary = [adultCountLabel, ...(children ? [childCountLabel] : [])].join(locale === "en" ? ", " : "، ");
    const quotedAverage = formatAverageNightlyQuote(quote.totalAmount, stayNights, quote.currency, locale);
    const cancellationText = summary || quote.policy?.name || quote.policy?.key || "—";
    const summaryRows = [
      [accountCopy.stayDates, `${range.checkIn && range.checkOut ? rangeSummary(range, locale) : "—"} · ${nightsLabel(stayNights, locale, ui)}`],
      [accountCopy.party, partySummary],
      ...(children && childGuests.length ? [[accountCopy.childAges, childGuests.map(guest => formattedCount(guest.age, locale)).join(locale === "fa" ? "، " : ", ")]] : []),
      ...(quoteMatchesSelection && option.roomType?.name ? [[accountCopy.roomCategory, option.roomType.name]] : []),
      ...(quoteMatchesSelection && option.ratePlan?.name ? [[accountCopy.ratePlan, option.ratePlan.name]] : []),
      [ui.totalPrice || "Total", formatMoney(quote.totalAmount, quote.currency, locale)],
      ...(quotedAverage ? [[accountCopy.averageNightly, quotedAverage]] : []),
      [ui.compareCancellation || accountCopy.reviewTitle, cancellationText],
    ];
    return `<section class="booking-step booking-step--account-review"><div class="booking-step__head"><h4>${escapeHtml(accountCopy.reviewTitle)}</h4><button type="button" class="booking-link" data-account-edit>${escapeHtml(accountCopy.edit)}</button></div><dl class="booking-quote-summary" aria-label="${escapeHtml(accountCopy.reviewTitle)}">${summaryRows.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join("")}</dl><p class="booking-step__label">${escapeHtml(locale === "fa" ? "مهمانان اقامت" : locale === "ar" ? "نزلاء الإقامة" : "Stay guests")}: ${escapeHtml(guests.map(guest => guest.fullName).join("، "))}</p><label class="booking-policy__accept"><input type="checkbox" data-account-policy-accept ${flow.accountPolicyAccepted ? "checked" : ""} /> <span>${escapeHtml(accountCopy.accepted)}</span></label><div class="booking-step__actions"><button type="button" class="booking-link" data-account-edit>${escapeHtml(accountCopy.edit)}</button><button type="button" class="booking-submit" data-account-reserve ${flow.busy || !flow.accountPolicyAccepted ? "disabled" : ""}>${escapeHtml(flow.busy ? accountCopy.confirming : accountCopy.confirm)}</button></div></section>`;
  }
  function coordinationRequestPanel() {
    const copy = requestCopy[locale] || requestCopy.en;
    const draft = flow.draftContact || { fullName: "", phone: "", email: "" };
    return `<section class="booking-step booking-step--coordination"><div class="booking-step__head"><h4>${escapeHtml(copy.submit)}</h4><button type="button" class="booking-link" data-coordination-back>${escapeHtml(ui.backToOptions || "Back")}</button></div>
      <p class="booking-policy__text">${escapeHtml(copy.notBooking)}</p>
      <div class="booking-guest-form"><p class="booking-step__label">${escapeHtml(ui.guestDetails || "Guest details")}</p>
        <label class="booking-field booking-field--text"><span>${escapeHtml(ui.fullName || "Full name")}</span><input data-coordination-name type="text" autocomplete="name" required minlength="2" maxlength="120" value="${escapeHtml(draft.fullName || "")}" /></label>
        ${coordinationGuestNameFields(flow.draftGuestNames || [])}
        <label class="booking-field booking-field--text"><span>${escapeHtml(ui.phone || "Phone")}</span><input data-coordination-phone type="tel" autocomplete="tel" required minlength="8" maxlength="24" dir="ltr" value="${escapeHtml(draft.phone || "")}" /></label>
        <label class="booking-field booking-field--text"><span>${escapeHtml(ui.email || "Email")}</span><input data-coordination-email type="email" autocomplete="email" maxlength="200" dir="ltr" value="${escapeHtml(draft.email || "")}" /></label>
        <label class="booking-field booking-field--text"><span>${escapeHtml(locale === "fa" ? "درخواست ویژه (اختیاری)" : locale === "ar" ? "طلب خاص (اختياري)" : "Special request (optional)")}</span><textarea data-coordination-note maxlength="500">${escapeHtml(flow.draftSpecialRequests || "")}</textarea></label>
      </div><div class="booking-step__actions"><button type="button" class="booking-submit" data-create-coordination-request ${flow.busy ? "disabled" : ""}>${escapeHtml(copy.submit)}</button></div>
    </section>`;
  }
  function confirmationPanel() {
    if (flow.accountReservation && flow.hold?.reservation) {
      const reservation = flow.hold.reservation;
      return `<section class="booking-step booking-step--confirmed" aria-live="polite"><h4>${escapeHtml(accountCopy.pendingTitle)}</h4><p><strong>${escapeHtml(ui.holdReference || "Reference")}:</strong> <span dir="ltr">${escapeHtml(reservation.reference || "")}</span></p><p><strong>${escapeHtml(ui.totalPrice || "Total")}:</strong> ${escapeHtml(formatMoney(reservation.totalAmount, reservation.currency, locale))}</p><p><strong>${escapeHtml(locale === "fa" ? "وضعیت" : locale === "ar" ? "الحالة" : "Status")}:</strong> ${escapeHtml(reservation.status || "PENDING_PAYMENT")}</p><p class="booking-policy__text">${escapeHtml(accountCopy.pendingText)}</p><div class="booking-step__actions"><a class="booking-link" href="${escapeHtml(routeHref("/hotel-reservations/guest"))}">${escapeHtml(accountCopy.dashboard)}</a></div></section>`;
    }
    if (demoModeActive && flow.hold?.reservation) {
      const reservation = flow.hold.reservation;
      const confirmed = reservation.status === "CONFIRMED";
      return `<section class="booking-step booking-step--confirmed booking-step--demo" aria-live="polite"><p class="booking-demo-label">${escapeHtml(locale === "fa" ? "رزرو نمایشی؛ بدون پرداخت واقعی" : locale === "ar" ? "حجز تجريبي؛ بلا دفع حقيقي" : "Demo reservation · no real payment")}</p><h4>${escapeHtml(confirmed ? (locale === "fa" ? "رزرو نمایشی تأیید شد" : locale === "ar" ? "تم تأكيد الحجز التجريبي" : "Demo reservation confirmed") : (locale === "fa" ? "رزرو نمایشی آمادهٔ پرداخت شبیه‌سازی‌شده" : locale === "ar" ? "الحجز التجريبي جاهز لمحاكاة الدفع" : "Demo reservation ready for simulated payment"))}</h4><p><strong>${escapeHtml(locale === "fa" ? "کد نمایشی" : locale === "ar" ? "المرجع التجريبي" : "Demo reference")}:</strong> <span dir="ltr">${escapeHtml(reservation.reference)}</span></p><p><strong>${escapeHtml(locale === "fa" ? "مبلغ ساختگی" : locale === "ar" ? "المبلغ الاصطناعي" : "Synthetic amount")}:</strong> ${escapeHtml(formatMoney(reservation.totalAmount, reservation.currency, locale))}</p><p>${escapeHtml(locale === "fa" ? "هیچ وجهی دریافت نمی‌شود و این رزرو اقامت واقعی ایجاد نمی‌کند." : locale === "ar" ? "لن يتم تحصيل أي مبلغ ولا ينشئ هذا الحجز إقامة حقيقية." : "No money is collected and this demo does not create a real stay.")}</p>${confirmed ? `<p class="booking-demo-label">${escapeHtml(locale === "fa" ? "وضعیت پرداخت: شبیه‌سازی موفق" : locale === "ar" ? "حالة الدفع: محاكاة ناجحة" : "Payment status: simulated success")}</p>` : `<div class="booking-step__actions"><button type="button" class="booking-submit" data-demo-payment="SUCCESS" ${flow.busy ? "disabled" : ""}>${escapeHtml(locale === "fa" ? "شبیه‌سازی پرداخت موفق" : locale === "ar" ? "محاكاة نجاح الدفع" : "Simulate payment success")}</button><button type="button" class="booking-link" data-demo-payment="FAILURE" ${flow.busy ? "disabled" : ""}>${escapeHtml(locale === "fa" ? "شبیه‌سازی پرداخت ناموفق" : locale === "ar" ? "محاكاة فشل الدفع" : "Simulate payment failure")}</button></div>`}<div class="booking-step__actions"><button type="button" class="booking-link" data-flow-reset>${escapeHtml(locale === "fa" ? "شروع نمایش تازه" : locale === "ar" ? "بدء عرض جديد" : "Start a new demo")}</button></div></section>`;
    }
    if (requestOnly && flow.step === "legacy-confirmed" && !flow.request) {
      const copy = requestCopy[locale] || requestCopy.en;
      return `<section class="booking-step booking-step--confirmed"><h4>${escapeHtml(copy.received)}</h4><p>${escapeHtml(copy.legacyReceiptUnavailable)}</p><div class="booking-step__actions"><button type="button" class="booking-link" data-flow-reset>${escapeHtml(copy.newRequest)}</button></div></section>`;
    }
    if (requestOnly && flow.request) {
      const request = flow.request;
      const status = flow.requestStatus || request.status;
      const copy = requestCopy[locale] || requestCopy.en;
return `<section class="booking-step booking-step--confirmed"><h4>${escapeHtml(copy.received)}</h4><p><strong>${escapeHtml(copy.reference)}:</strong> <span dir="ltr">${escapeHtml(request.reference)}</span></p>${request.trackingCode ? `<p><strong>${escapeHtml(shortTrackingLabel[locale] || shortTrackingLabel.en)}:</strong> <code dir="ltr">${escapeHtml(request.trackingCode)}</code></p>` : ""}<p>${escapeHtml(copy.keepReference)}</p>${request.documentToken ? `<p>${escapeHtml(locale === "fa" ? "رمز امن سند" : locale === "ar" ? "رمز التتبع الآمن" : "Secure document token")}: <code dir="ltr">${escapeHtml(request.documentToken)}</code></p>` : ""}<button type="button" class="booking-link" data-copy-request-reference>${escapeHtml(requestReferenceCopy[locale]?.copy || requestReferenceCopy.en.copy)}</button><p data-copy-reference-feedback role="status" aria-live="polite"></p><p><strong>${escapeHtml(copy.status)}:</strong> ${escapeHtml(copy.statuses[status] || status)}</p>${request.managerMessage ? `<p class="booking-policy__text">${escapeHtml(request.managerMessage)}</p>` : ""}<div class="booking-step__actions"><button type="button" class="booking-link" data-check-request-status ${flow.busy ? "disabled" : ""}>${escapeHtml(copy.check)}</button><button type="button" class="booking-link" data-flow-reset>${escapeHtml(copy.newRequest)}</button></div></section>`;
    }
    const h = flow.hold; if (!h) return "";
    const expires = h.expiresAt ? new Date(h.expiresAt) : null;
    const expiresText = expires && !Number.isNaN(expires.getTime()) ? expires.toLocaleString(locale === "fa" ? "fa-IR" : locale === "ar" ? "ar" : "en-US") : String(h.expiresAt || "");
    const reservation = h.reservation;
    const recoveryMarkup = reservation?.recoveryCredential ? `<div class="booking-policy"><p>${escapeHtml(locale === "fa" ? "این کد فقط اکنون نمایش داده می‌شود. آن را در محل امن نگه دارید؛ در صورت گم شدن بازیابی خودکار ممکن نیست." : locale === "ar" ? "يظهر هذا الرمز الآن فقط. احتفظ به بأمان؛ لا يمكن استعادته تلقائياً عند فقده." : "This credential is shown only now. Save it securely; it cannot be recovered if lost.")}</p><code dir="ltr" data-recovery-credential>${escapeHtml(reservation.recoveryCredential)}</code><button type="button" class="booking-link" data-export-recovery>${escapeHtml(locale === "fa" ? "دریافت کد" : locale === "ar" ? "تنزيل الرمز" : "Download credential")}</button></div>` : "";
    const statusText = locale === "fa" ? (reservation?.status === "PENDING_PAYMENT" ? "در انتظار پرداخت و تأیید پذیرش" : "رزرو موقت") : locale === "ar" ? (reservation?.status === "PENDING_PAYMENT" ? "بانتظار الدفع وتأكيد الاستقبال" : "حجز مؤقت") : (reservation?.status === "PENDING_PAYMENT" ? "Awaiting payment and reception confirmation" : "Temporary hold");
    return `<section class="booking-step booking-step--confirmed"><h4>${escapeHtml(reservation ? (locale === "fa" ? "درخواست رزرو ثبت شد" : locale === "ar" ? "تم تسجيل طلب الحجز" : "Reservation request received") : (ui.holdCreated || "Hold created"))}</h4><p><strong>${escapeHtml(ui.holdReference || "Reference")}:</strong> <span dir="ltr">${escapeHtml(reservation?.reference || h.reference || h.holdId || "")}</span></p><p><strong>${escapeHtml(ui.totalPrice || "Total")}:</strong> ${escapeHtml(formatMoney(reservation?.totalAmount || h.totalRate || h.totalAmount, reservation?.currency || h.currency, locale))}</p><p><strong>${escapeHtml(locale === "fa" ? "وضعیت" : locale === "ar" ? "الحالة" : "Status")}:</strong> ${escapeHtml(reservation ? statusText : expiresText)}</p>${reservation ? `<p>${escapeHtml(locale === "fa" ? "وضعیت پرداخت: " + (reservation.paymentStatus === "PAID" ? "پرداخت آزمایشی تأیید شد" : "پرداخت‌نشده") + "؛ تأیید نهایی اقامت با پذیرش هتل است." : locale === "ar" ? "حالة الدفع: " + (reservation.paymentStatus === "PAID" ? "تم التحقق من الدفع التجريبي" : "غير مدفوع") + "؛ ويظل التأكيد النهائي لدى الاستقبال." : "Payment: " + (reservation.paymentStatus === "PAID" ? "sandbox payment verified" : "unpaid") + "; reception still confirms the stay.")}</p><div class="booking-step__actions">${reservation.paymentStatus !== "PAID" && reservation.status === "PENDING_PAYMENT" ? `<button type="button" class="booking-submit" data-start-sandbox-payment ${flow.busy ? "disabled" : ""}>${escapeHtml(locale === "fa" ? "پرداخت آزمایشی" : locale === "ar" ? "الدفع التجريبي" : "Sandbox payment")}</button>` : ""}<button type="button" class="booking-link" data-check-reservation>${escapeHtml(locale === "fa" ? "بررسی وضعیت" : locale === "ar" ? "تحقق من الحالة" : "Check status")}</button>${reservation.paymentStatus !== "PAID" && reservation.status === "PENDING_PAYMENT" ? `<button type="button" class="booking-link" data-cancel-reservation>${escapeHtml(locale === "fa" ? "لغو رزرو پرداخت‌نشده" : locale === "ar" ? "إلغاء الحجز غير المدفوع" : "Cancel unpaid reservation")}</button>` : ""}</div>` : ""}${recoveryMarkup}<div class="booking-step__actions"><button type="button" class="booking-link" data-flow-reset>${escapeHtml(ui.backToOptions || "Back")}</button></div></section>`;
  }
  function renderFlow() {
    if (message) message.textContent = flow.message || ""; else message.textContent = "";
    message.classList.toggle("is-error", Boolean(flow.error));
    if (flow.step === "confirmed" || flow.step === "legacy-confirmed") {
      flowNode.innerHTML = confirmationPanel(); bindFlow();
      if (requestOnly && flow.request?.documentToken) {
        const panel = flowNode.querySelector(".booking-step");
        if (panel) mountDocumentActions(panel, { kind: "request", reference: flow.request.reference, trackingToken: flow.request.documentToken }, locale,
          ["DECLINED", "UNAVAILABLE"].includes(flow.requestStatus) ? "OUTCOME" : "REQUEST");
      }
      return;
    }
    if (flow.step === "refreshing-option") { flowNode.innerHTML = `<section class="booking-step" aria-busy="true"><p role="status" aria-live="polite">${escapeHtml(refreshCopy.checking)}</p></section>`; return; }
    if (flow.step === "account-review") { flowNode.innerHTML = accountReviewPanel(); bindFlow(); return; }
    if (flow.step === "coordination-details") { flowNode.innerHTML = coordinationRequestPanel(); bindFlow(); return; }
    if (flow.step === "details" || flow.selected) { flowNode.innerHTML = selectedOptionPanel(); bindFlow(); return; }
    if (flow.step === "options") {
      const items = availableOptions({ options: flow.options });
      if (!items.length) {
        flowNode.innerHTML = flow.noPreferenceMatches
          ? `<section class="booking-preferences__empty"><button class="booking-link" type="button" data-clear-search-preferences>${escapeHtml(searchPreferencesText.clearAndSearch)}</button></section>`
          : "";
        flowNode.querySelector("[data-clear-search-preferences]")?.addEventListener("click", () => {
          const budget = slot.querySelector("[data-max-nightly-rate]");
          if (budget) budget.value = "";
          slot.querySelectorAll("[data-required-amenity]").forEach((input) => { input.checked = false; });
          form.requestSubmit();
        });
        if (lastAvailabilityQuery) flowNode.insertAdjacentHTML("beforeend", `<button type="button" class="booking-link" data-plan-rooms>${escapeHtml(roomTools.labels.plan)}</button>`);
        return;
      }
      if (multiRoomRequestOnly) {
        flowNode.innerHTML = `<section class="booking-room-list" aria-label="${escapeHtml(ui.bookingSubmit)}">${items.map((o, i) => optionCard(o, i)).join("")}</section>`;
        return;
      }
      flowNode.innerHTML = `<section class="booking-options" aria-label="${escapeHtml(ui.bookingSubmit)}">${items.map((o, i) => optionCard(o, i)).join("")}</section>${comparisonPanel(items)}<button type="button" class="booking-link" data-plan-rooms>${escapeHtml(roomTools.labels.plan)}</button>`;
      roomTools.decorate(flowNode, items); bindFlow(); return;
    }
    flowNode.innerHTML = "";
  }
  async function postJson(path, body, headers = {}) {
    const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
    const text = await res.text();
    let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = { error: text }; }
    return { ok: res.ok, status: res.status, data, rawText: text };
  }
  async function postAccountReservationCommand(command, idempotencyKey) {
    return postJson("/api/hotel/v1/guest-reservations", { property: bookingPropertySlug, command }, { "Idempotency-Key": idempotencyKey });
  }
  function acceptedOptionTerms(option) {
    const policy = option?.ratePlan?.cancellationPolicy;
    return JSON.stringify({
      totalRate: String(option?.totalRate ?? ""),
      currency: option?.ratePlan?.currency || "",
      policy: policy ? {
        key: policy.key || "",
        version: Number.isInteger(policy.version) ? policy.version : null,
        name: policy.name || "",
        description: policy.description || "",
        freeCancellationCutoffHours: policy.freeCancellationCutoffHours ?? null,
        fullCancellationRetention: policy.fullCancellationRetention ?? null,
        cancellationTiers: Array.isArray(policy.cancellationTiers) ? policy.cancellationTiers : [],
      } : null,
    });
  }
  function staySelectionSnapshot(ages) {
    return { range: { ...range }, adults, children, childAges: [...ages] };
  }
  function staySelectionSignature(snapshot) {
    return JSON.stringify({ checkIn: snapshot.range.checkIn, checkOut: snapshot.range.checkOut, adults: snapshot.adults, children: snapshot.children, childAges: snapshot.childAges });
  }
  function currentStaySelectionSnapshot() {
    const ageRoot = flow.step === "details" ? flowNode : slot.querySelector("[data-child-ages-root]");
    const ages = children ? parseChildAges([...(ageRoot?.querySelectorAll("[data-child-age]") || [])].map(input => input.value), children) : { ok: true, ages: [] };
    return ages.ok ? staySelectionSnapshot(ages.ages) : null;
  }
  function stayMatchesLastSearch(snapshot) {
    const occupancy = lastAvailabilityQuery?.occupancy;
    return Boolean(lastAvailabilityQuery && occupancy
      && snapshot.range.checkIn === lastAvailabilityQuery.checkIn
      && snapshot.range.checkOut === lastAvailabilityQuery.checkOut
      && snapshot.adults === occupancy.adults
      && snapshot.children === occupancy.children
      && JSON.stringify(snapshot.childAges) === JSON.stringify(occupancy.childAges || []));
  }
  async function refreshSelectedAvailability(selected, renderedFlow, staySnapshot) {
    if (!selected?.roomType?.slug || !selected?.ratePlan?.code || !lastAvailabilityQuery) return { state: "FAILED" };
    if (!stayMatchesLastSearch(staySnapshot)) return { state: "STALE_STAY" };
    const query = { ...lastAvailabilityQuery };
    let result;
    try { result = await postJson("/api/hotel/v1/availability/search", query); } catch { return flow === renderedFlow ? { state: "FAILED" } : { state: "STALE" }; }
    if (flow !== renderedFlow || flow.selected !== selected) return { state: "STALE" };
    const currentStay = currentStaySelectionSnapshot();
    if (!currentStay || staySelectionSignature(currentStay) !== staySelectionSignature(staySnapshot)) return { state: "STALE_STAY" };
    if (!result.ok) return { state: "FAILED" };
    const fresh = availableOptions(result.data).find(option => option.roomType?.id === selected.roomType.id && option.ratePlan?.id === selected.ratePlan.id);
    if (!fresh) return { state: "UNAVAILABLE" };
    return { state: acceptedOptionTerms(selected) === acceptedOptionTerms(fresh) ? "UNCHANGED" : "CHANGED", option: fresh };
  }
  let trackingAttemptId = 0;
  slot.querySelector("[data-track-request]")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const trackingAttempt = ++trackingAttemptId;
    const copy = requestCopy[locale] || requestCopy.en;
    const reference = slot.querySelector("[data-track-reference]")?.value.trim() || "";
    const trackingCode = slot.querySelector("[data-track-code]")?.value.trim().toUpperCase() || "";
    const output = slot.querySelector("[data-track-result]");
    if (!reference || reference.length < 40 || (trackingCode && !/^[A-Z0-9]{6,12}$/.test(trackingCode))) { output.textContent = copy.trackError; return; }
    output.textContent = copy.checking;
    try {
      const token = slot.querySelector("[data-track-token]")?.value.trim();
      if (token?.startsWith("l.")) {
        const result = await postJson("/api/hotel/v1/requests/status", { reference, ...(trackingCode ? { trackingCode } : {}) });
        if (trackingAttempt !== trackingAttemptId) return;
        if (!result.ok || typeof result.data?.status !== "string") { output.textContent = copy.trackError; return; }
        output.textContent = copy.statuses[result.data.status] || result.data.status;
        mountDocumentActions(output, { kind: "request", reference, trackingToken: token }, locale, ["DECLINED", "UNAVAILABLE"].includes(result.data.status) ? "OUTCOME" : "REQUEST");
        return;
      }
      if (token) {
        const result = await postJson("/api/hotel/v1/requests/multi", { action: "track", data: { reference, trackingToken: token, ...(trackingCode ? { trackingCode } : {}) } });
        if (trackingAttempt !== trackingAttemptId) return;
        if (!result.ok || !Array.isArray(result.data?.lines)) { output.textContent = copy.trackError; return; }
        const p = result.data;
        const words = locale === "fa" ? ["وضعیت", "تاریخ", "ورود / خروج", "شب", "اتاق", "مهمان", "مبلغ", "پرداخت‌شده", "مانده", "وضعیت پرداخت", "پیام", "درخواست ویژه", "شرایط", "ساعت ورود / خروج"] :
          locale === "ar" ? ["الحالة", "التاريخ", "الوصول / المغادرة", "ليالٍ", "الغرفة", "الضيف", "المبلغ", "المدفوع", "المتبقي", "حالة الدفع", "الرسالة", "طلبات خاصة", "الشروط", "وقت الوصول / المغادرة"] :
          ["Status", "Date", "Check-in / check-out", "Nights", "Room", "Guests", "Total", "Paid", "Balance", "Payment status", "Message", "Special requests", "Policy", "Check-in / check-out time"];
        const payment = locale === "fa" ? { UNPAID: "پرداخت‌نشده", PAID: "پرداخت‌شده", PARTIALLY_PAID: "پرداخت جزئی", REFUNDED: "بازپرداخت‌شده", PARTIALLY_REFUNDED: "بازپرداخت جزئی" } : locale === "ar" ? { UNPAID: "غير مدفوع", PAID: "مدفوع", PARTIALLY_PAID: "مدفوع جزئياً", REFUNDED: "مسترد", PARTIALLY_REFUNDED: "مسترد جزئياً" } : { UNPAID: "Unpaid", PAID: "Paid", PARTIALLY_PAID: "Partially paid", REFUNDED: "Refunded", PARTIALLY_REFUNDED: "Partially refunded" };
        const reservationStates = locale === "fa" ? { CONFIRMED: "تأییدشده", CANCELLED: "لغوشده", CHECKED_IN: "پذیرش‌شده", CHECKED_OUT: "پایان اقامت", NO_SHOW: "عدم مراجعه" } : locale === "ar" ? { CONFIRMED: "مؤكد", CANCELLED: "ملغى", CHECKED_IN: "تم الوصول", CHECKED_OUT: "تمت المغادرة", NO_SHOW: "لم يحضر" } : { CONFIRMED: "Confirmed", CANCELLED: "Cancelled", CHECKED_IN: "Checked in", CHECKED_OUT: "Checked out", NO_SHOW: "No show" };
        const rows = [reference, words[0] + ": " + (p.reservationStatuses?.length ? p.reservationStatuses.map(s => reservationStates[s] || s).join(" / ") : (copy.statuses[p.status] || p.status)),
          ...p.timeline.map(e => words[1] + ": " + (copy.statuses[e.status] || e.status) + " · " + new Date(e.at).toLocaleString(locale)),
          words[2] + ": " + p.checkIn + " / " + p.checkOut, words[3] + ": " + p.nights,
          ...p.lines.map(l => [words[4] + ": " + (l.room?.room?.name || ""), l.assignedRoom || "", l.room?.room?.sizeSqm ? l.room.room.sizeSqm + " m²" : "", l.room?.rate?.name,
            Array.isArray(l.room?.room?.beds) ? l.room.room.beds.map(b => b.count + " × " + b.kind).join(", ") : "",
            words[5] + ": " + l.guestNames.join(", "), formatMoney(l.totalAmount, l.currency, locale), words[12] + ": " + (l.policy?.description || l.policy?.name || "")].filter(Boolean).join(" · ")),
          words[6] + ": " + formatMoney(p.totalAmount, p.lines[0].currency, locale), words[7] + ": " + formatMoney(p.paidAmount, p.lines[0].currency, locale),
          words[8] + ": " + formatMoney(p.outstandingAmount, p.lines[0].currency, locale), words[9] + ": " + (payment[p.paymentStatus] || p.paymentStatus),
          p.hotel?.name, p.hotel?.address, p.hotel?.contact?.phone, p.hotel?.contact?.email, words[13] + ": " + p.hotel?.checkInTime + " / " + p.hotel?.checkOutTime,
          p.message && words[10] + ": " + p.message, p.specialRequests && words[11] + ": " + p.specialRequests];
        output.replaceChildren(...rows.filter(Boolean).map(row => { const line = document.createElement("p"); line.textContent = row; return line; }));
        const states = p.reservationStatuses || [];
        const kind = states.some(s => ["CANCELLED", "NO_SHOW", "REFUNDED", "EXPIRED"].includes(s)) || ["DECLINED", "UNAVAILABLE"].includes(p.status) ? "OUTCOME" :
          states.length && states.every(s => ["CONFIRMED", "CHECKED_IN", "CHECKED_OUT"].includes(s)) ? "VOUCHER" : "REQUEST";
        mountDocumentActions(output, { kind: "request", reference, trackingToken: token }, locale, kind);
        return;
      }
      const result = await postJson("/api/hotel/v1/requests/status", { reference, ...(trackingCode ? { trackingCode } : {}) });
      if (trackingAttempt !== trackingAttemptId) return;
      if (!result.ok || typeof result.data?.status !== "string") { output.textContent = copy.trackError; return; }
      const label = copy.statuses[result.data.status] || result.data.status;
      output.textContent = result.data.managerMessage ? `${label} · ${result.data.managerMessage}` : label;
    } catch { if (trackingAttempt === trackingAttemptId) output.textContent = copy.trackError; }
  });
  function apiErrorMessage(status, data, fallback) {
    const err = typeof data?.error === "string" ? data.error : data?.error?.message || "";
    if (requestOnly && status === 429) return locale === "fa" ? "درخواست‌های زیادی ثبت شده است. کمی بعد دوباره تلاش کنید." : locale === "ar" ? "تم إرسال طلبات كثيرة. حاول مرة أخرى بعد قليل." : "Too many requests. Try again shortly.";
    if (requestOnly && status === 400) return locale === "fa" ? "اطلاعات درخواست معتبر نیست. تاریخ و اطلاعات تماس را بررسی کنید." : locale === "ar" ? "بيانات الطلب غير صالحة. تحقق من التواريخ ومعلومات الاتصال." : "The request details are invalid. Check the dates and contact information.";
    if (requestOnly && status === 404) return locale === "fa" ? "درخواست هماهنگی برای این اقامتگاه در دسترس نیست." : locale === "ar" ? "طلبات التنسيق غير متاحة لهذا العقار." : "Coordination requests are unavailable for this property.";
    if (requestOnly && status === 409 && /idempotency-key was used with a different request/i.test(err)) return requestConflictCopy[locale] || requestConflictCopy.en;
    if (requestOnly && status === 409) return locale === "fa" ? "این درخواست با پیگیری قبلی هم‌خوان نیست. اطلاعات را بررسی و دوباره تلاش کنید." : locale === "ar" ? "لا يتطابق الطلب مع المحاولة السابقة. راجع البيانات وحاول مجدداً." : "This request does not match the previous attempt. Review the details and try again.";
    if (requestOnly && status === 503) return requestCopy[locale]?.unavailable || requestCopy.en.unavailable;
    if (requestOnly && status >= 500) return locale === "fa" ? "ثبت درخواست موقتاً ناموفق بود. کمی بعد با همان اطلاعات دوباره تلاش کنید." : locale === "ar" ? "تعذر إرسال الطلب مؤقتاً. حاول لاحقاً بالمعلومات نفسها." : "The request could not be sent temporarily. Retry later with the same details.";
    if (err && status < 500) return `${status}: ${err}`;
    if (status === 400) return locale === "fa" ? "درخواست نامعتبر است. تاریخ‌ها و اطلاعات را بررسی کنید." : locale === "ar" ? "طلب غير صالح. تحقق من التواريخ والمعلومات." : "Invalid request. Check dates and details.";
    if (status === 404) return locale === "fa" ? "این اقامتگاه یا انتشار آن در دسترس نیست." : locale === "ar" ? "هذا العقار أو نشره غير متاح." : "This property or its publication is unavailable.";
    if (status === 409) return locale === "fa" ? "وضعیت موجودی یا شرایط تغییر کرده است. دوباره بررسی کنید." : locale === "ar" ? "تغيرت حالة التوفر أو الشروط. تحقق مرة أخرى." : "Availability or terms changed. Review again.";
    if (status === 429) return locale === "fa" ? "درخواست‌های زیادی ارسال شد. کمی بعد دوباره تلاش کنید." : locale === "ar" ? "تم إرسال طلبات كثيرة. حاول مرة أخرى بعد قليل." : "Too many requests. Try again shortly.";
    if (status === 503) return requestOnly ? (requestCopy[locale]?.unavailable || requestCopy.en.unavailable) : (ui.holdUnavailable || (locale === "fa" ? "سرویس موقتاً در دسترس نیست." : locale === "ar" ? "الخدمة غير متاحة مؤقتاً." : "Service temporarily unavailable."));
    if (status >= 500) return locale === "fa" ? "خطای موقت سرور. کمی بعد دوباره تلاش کنید." : locale === "ar" ? "خطأ مؤقت في الخادم. حاول مرة أخرى لاحقاً." : "Temporary server error. Try again later.";
    return fallback || (locale === "fa" ? "خطایی رخ داد." : locale === "ar" ? "حدث خطأ." : "An error occurred.");
  }
  function collectChildAgesFromInputs() {
    if (!children) return { ok: true, ages: [] };
    // The search form keeps its own age inputs mounted while the selected-room
    // details panel renders editable copies. Submit only the active details panel.
    const inputs = [...flowNode.querySelectorAll("[data-child-age]")];
    return parseChildAges(inputs.map((i) => i.value), children);
  }
  function bindFlow() {
    slot.querySelectorAll("[data-compare-option]").forEach((input) => input.addEventListener("change", () => {
      const index = Number(input.dataset.compareOption);
      const selected = new Set(Array.isArray(flow.compareSelection) ? flow.compareSelection : []);
      if (input.checked) {
        if (selected.size >= 3) return;
        selected.add(index);
      } else selected.delete(index);
      flow.compareSelection = [...selected].sort((a, b) => a - b);
      renderFlow();
      flowNode.querySelector(`[data-compare-option="${index}"]`)?.focus();
    }));
    slot.querySelector("[data-clear-comparison]")?.addEventListener("click", () => {
      flow.compareSelection = [];
      renderFlow();
      flowNode.querySelector("[data-compare-option]")?.focus();
    });
    slot.querySelector("[data-account-start]")?.addEventListener("click", async () => {
      if (flow.busy || !flow.selected || requestOnly || demoModeActive || !reservationEntry) return;
      flow.busy = true; flow.message = ""; flow.error = false; renderFlow();
      try {
        const response = await fetch(`/api/hotel/v1/guest-reservations?property=${encodeURIComponent(bookingPropertySlug)}`, { cache: "no-store", credentials: "same-origin" });
        let data = null; try { data = await response.json(); } catch {}
        if (!response.ok || data?.view !== "guest" || data?.mode !== "RESERVATION") {
          flow.busy = false; flow.accountLoginNeeded = response.status === 401; flow.message = accountCopy.accountUnavailable; flow.error = true; renderFlow(); return;
        }
        // The authorized response is used only as an availability check. Do not retain its private reservation projection.
        flow.accountMode = true; flow.accountLoginNeeded = false; flow.accountGuests = []; flow.busy = false; flow.message = ""; flow.error = false; renderFlow();
      } catch {
        flow.busy = false; flow.accountLoginNeeded = false; flow.message = accountCopy.accountUnavailable; flow.error = true; renderFlow();
      }
    });
    slot.querySelector("[data-account-mode-reset]")?.addEventListener("click", () => {
      flow.accountMode = false; flow.accountGuests = []; flow.accountLoginNeeded = false; flow.message = ""; flow.error = false; accountAttempt = null; renderFlow();
    });
    slot.querySelector("[data-account-quote]")?.addEventListener("click", async () => {
      if (flow.busy || !flow.selected || !flow.accountMode) return;
      const agesResult = collectChildAgesFromInputs();
      if (!agesResult.ok) { setMessage(ui.childAgeRequired || "Enter valid ages for each child.", true); slot.querySelector("[data-child-age]")?.focus(); return; }
      const primary = slot.querySelector("[data-guest-name]")?.value.trim() || "";
      flow.draftContact = { ...(flow.draftContact || {}), fullName: primary, phone: slot.querySelector("[data-guest-phone]")?.value || "", email: slot.querySelector("[data-guest-email]")?.value || "" };
      const adultNames = [...slot.querySelectorAll("[data-account-adult-name]")].map(input => input.value.trim());
      const childNames = [...slot.querySelectorAll("[data-account-child-name]")].map(input => input.value.trim());
      const guestNames = [primary, ...adultNames, ...childNames];
      if (guestNames.length !== adults + children || guestNames.some(name => name.length < 2 || name.length > 150)) {
        flow.accountGuests = [
          { fullName: primary, isPrimary: true, isChild: false },
          ...adultNames.map(fullName => ({ fullName, isPrimary: false, isChild: false })),
          ...childNames.map((fullName, index) => ({ fullName, isPrimary: false, isChild: true, age: agesResult.ages[index] })),
        ];
        setMessage(accountCopy.namesRequired, true);
        const invalid = [...slot.querySelectorAll("[data-guest-name], [data-account-adult-name], [data-account-child-name]")].find(input => input.value.trim().length < 2 || input.value.trim().length > 150);
        invalid?.focus();
        return;
      }
      childAges = agesResult.ages;
      const guests = [
        { fullName: primary, isPrimary: true, isChild: false },
        ...adultNames.map(fullName => ({ fullName, isPrimary: false, isChild: false })),
        ...childNames.map((fullName, index) => ({ fullName, isPrimary: false, isChild: true, age: agesResult.ages[index] })),
      ];
      const option = flow.selected;
      const command = {
        action: "quote",
        roomTypeId: option.roomType?.id,
        ratePlanId: option.ratePlan?.id,
        checkIn: range.checkIn,
        checkOut: range.checkOut,
        adults,
        childAges: agesResult.ages,
      };
      if (typeof command.roomTypeId !== "string" || typeof command.ratePlanId !== "string") {
        setMessage(accountCopy.reserveFailed, true); return;
      }
      flow.accountGuests = guests;
      const quoteFingerprint = JSON.stringify(command);
      if (!accountAttempt || accountAttempt.quoteFingerprint !== quoteFingerprint) {
        accountAttempt = { quoteFingerprint, quoteKey: createIdempotencyKey(), quoteId: "", holdKey: "", holdId: "", reserveKey: "", reserveFingerprint: "" };
      }
      flow.busy = true; flow.message = ""; flow.error = false; renderFlow();
      try {
        const result = await postAccountReservationCommand(command, accountAttempt.quoteKey);
        const quote = result.data?.quote;
        if (!result.ok || !quote || typeof quote.id !== "string" || !/^\d+$/.test(String(quote.totalAmount)) || typeof quote.currency !== "string" || !quote.policy) {
          if (result.status === 409) accountAttempt = null;
          flow.busy = false; flow.message = result.status === 409 ? accountCopy.quoteChanged : accountCopy.reserveFailed; flow.error = true; renderFlow(); return;
        }
        accountAttempt.quoteId = quote.id;
        flow.accountQuote = quote; flow.accountPolicyAccepted = false; flow.step = "account-review"; flow.busy = false; flow.message = ""; flow.error = false; renderFlow();
      } catch {
        flow.busy = false; flow.message = accountCopy.reserveFailed; flow.error = true; renderFlow();
      }
    });
    slot.querySelectorAll("[data-account-edit]").forEach(button => button.addEventListener("click", () => {
      flow.step = "details"; flow.accountPolicyAccepted = false; flow.message = ""; flow.error = false; renderFlow();
    }));
    slot.querySelector("[data-account-policy-accept]")?.addEventListener("change", event => {
      flow.accountPolicyAccepted = event.currentTarget.checked;
      const button = slot.querySelector("[data-account-reserve]");
      if (button) button.disabled = flow.busy || !flow.accountPolicyAccepted;
    });
    slot.querySelector("[data-account-reserve]")?.addEventListener("click", async () => {
      if (flow.busy || !flow.accountPolicyAccepted || !accountAttempt?.quoteId || !flow.accountGuests?.length) return;
      flow.busy = true; flow.message = ""; flow.error = false; renderFlow();
      try {
        if (!accountAttempt.holdKey) accountAttempt.holdKey = createIdempotencyKey();
        if (!accountAttempt.holdId) {
          const held = await postAccountReservationCommand({ action: "hold", quoteId: accountAttempt.quoteId }, accountAttempt.holdKey);
          if (!held.ok || typeof held.data?.hold?.id !== "string") {
            if (held.status === 409) {
              accountAttempt = null;
              flow.accountQuote = null;
              flow.accountPolicyAccepted = false;
              flow.step = "details";
            }
            flow.busy = false; flow.message = held.status === 409 ? accountCopy.quoteChanged : accountCopy.reserveFailed; flow.error = true; renderFlow(); return;
          }
          accountAttempt.holdId = held.data.hold.id;
        }
        if (!accountAttempt.reserveKey) accountAttempt.reserveKey = createIdempotencyKey();
        const reserveCommand = { action: "reserve", quoteId: accountAttempt.quoteId, holdId: accountAttempt.holdId, guests: flow.accountGuests };
        const reserveFingerprint = JSON.stringify(reserveCommand);
        if (accountAttempt.reserveFingerprint !== reserveFingerprint) {
          accountAttempt.reserveFingerprint = reserveFingerprint;
          accountAttempt.reserveKey = createIdempotencyKey();
        }
        const reserved = await postAccountReservationCommand(reserveCommand, accountAttempt.reserveKey);
        if (!reserved.ok || typeof reserved.data?.reservation?.id !== "string" || reserved.data.reservation.status !== "PENDING_PAYMENT") {
          if (reserved.status === 409) {
            accountAttempt = null;
            flow.accountQuote = null;
            flow.accountPolicyAccepted = false;
            flow.step = "details";
          }
          flow.busy = false; flow.message = reserved.status === 409 ? accountCopy.quoteChanged : accountCopy.reserveFailed; flow.error = true; renderFlow(); return;
        }
        flow.accountReservation = true;
        flow.hold = { reservation: reserved.data.reservation };
        flow.step = "confirmed"; flow.busy = false; flow.message = ""; flow.error = false;
        accountAttempt = null;
        renderFlow();
      } catch {
        flow.busy = false; flow.message = accountCopy.reserveFailed; flow.error = true; renderFlow();
      }
    });
    slot.querySelectorAll("[data-availability-room-details]").forEach(link => link.addEventListener("click", event => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      rememberAvailabilityReturn(link.href);
    }));
    slot.querySelector("[data-export-recovery]")?.addEventListener("click", () => {
      const value = flow.hold?.reservation?.recoveryCredential;
      if (!value) return;
      const url = URL.createObjectURL(new Blob([value], { type: "text/plain;charset=utf-8" }));
      const link = document.createElement("a"); link.href = url; link.download = "reservation-recovery.txt"; link.click(); URL.revokeObjectURL(url);
    });
    slot.querySelector("[data-copy-request-reference]")?.addEventListener("click", async () => {
      const reference = flow.request?.reference;
      const feedback = slot.querySelector("[data-copy-reference-feedback]");
      if (!reference || !feedback) return;
      try {
        await navigator.clipboard.writeText(reference);
        feedback.textContent = requestReferenceCopy[locale]?.copied || requestReferenceCopy.en.copied;
      } catch {
        feedback.textContent = requestReferenceCopy[locale]?.failed || requestReferenceCopy.en.failed;
      }
    });
    const contactInputs = [
      ["[data-coordination-name]", "fullName"],
      ["[data-coordination-phone]", "phone"],
      ["[data-coordination-email]", "email"],
    ];
    for (const [selector, field] of contactInputs) {
      const input = slot.querySelector(selector);
      input?.addEventListener("input", () => {
        flow.draftContact = { ...(flow.draftContact || {}), [field]: input.value };
        persistCoordinationDraft();
      });
      input?.addEventListener("keydown", event => {
        if (event.key !== "Enter" || flow.busy) return;
        event.preventDefault();
        slot.querySelector("[data-create-coordination-request]")?.click();
      });
    }
    slot.querySelectorAll("[data-request-adult-name], [data-request-child-name]").forEach(input => input.addEventListener("input", () => {
      flow.draftGuestNames = [...slot.querySelectorAll("[data-request-adult-name], [data-request-child-name]")].map(node => node.value);
    }));
    slot.querySelector("[data-coordination-note]")?.addEventListener("input", event => {
      flow.draftSpecialRequests = event.currentTarget.value;
      persistCoordinationDraft();
    });
    slot.querySelector("[data-coordination-back]")?.addEventListener("click", () => {
      flow = { ...flow, step: "search", message: "", error: false };
      persistCoordinationDraft();
      renderFlow();
    });
    slot.querySelector("[data-create-coordination-request]")?.addEventListener("click", async () => {
      if (flow.busy) return;
      const contact = validateContact({
        fullName: slot.querySelector("[data-coordination-name]")?.value || "",
        phone: slot.querySelector("[data-coordination-phone]")?.value || "",
        email: slot.querySelector("[data-coordination-email]")?.value || "",
      });
      if (!contact.ok) {
        setMessage(ui.invalidContact || "Invalid contact details.", true);
        slot.querySelector("[data-coordination-name]")?.focus();
        return;
      }
      const specialRequests = slot.querySelector("[data-coordination-note]")?.value.trim() || "";
      const companions = [...slot.querySelectorAll("[data-request-adult-name], [data-request-child-name]")].map(input => input.value.trim());
      const guestNames = [contact.value.fullName, ...companions];
      const invalidGuest = [...slot.querySelectorAll("[data-request-adult-name], [data-request-child-name]")].find(input => input.value.trim().length < 2 || input.value.trim().length > 120);
      if (guestNames.length !== adults + children || invalidGuest) {
        flow.draftGuestNames = companions;
        setMessage(locale === "fa" ? "نام همهٔ همراهان را وارد کنید." : locale === "ar" ? "أدخل أسماء جميع المرافقين." : "Enter the names of all other guests.", true);
        invalidGuest?.focus();
        return;
      }
      flow.draftContact = contact.value;
      flow.draftSpecialRequests = specialRequests;
      const payload = {
        kind: "coordination",
        property: bookingPropertySlug,
        checkIn: range.checkIn,
        checkOut: range.checkOut,
        occupancy: { adults, children, ...(children ? { childAges } : {}) },
        contact: contact.value,
        guestNames,
        ...(specialRequests ? { specialRequests } : {}),
      };
      const body = JSON.stringify(payload);
      if (!coordinationAttempt) coordinationAttempt = { body, key: createIdempotencyKey() };
      else {
        // After reload the key is restored without its PII-bearing request body.
        // Bind it to the first re-entered payload in memory; the server enforces
        // fingerprint equality and returns 409 if this key already meant other data.
        coordinationAttempt.body = body;
      }
      persistCoordinationDraft();
      flow.busy = true;
      renderFlow();
      try {
        const result = await postJson("/api/hotel/v1/requests", payload, { "Idempotency-Key": coordinationAttempt.key });
        if (!result.ok || typeof result.data?.reference !== "string") {
          const errorText = typeof result.data?.error === "string" ? result.data.error : "";
          flow.busy = false;
          renderFlow();
          setMessage(result.status === 503 ? (requestCopy[locale]?.unavailable || requestCopy.en.unavailable) : apiErrorMessage(result.status, result.data, errorText), true);
          return;
        }
        flow = { ...flow, step: "confirmed", request: result.data, requestStatus: result.data.status, busy: false, message: "", error: false };
        persistCoordinationDraft();
        renderFlow();
      } catch {
        flow.busy = false;
        renderFlow();
        setMessage(locale === "fa" ? "پاسخی دریافت نشد؛ همان فرم را دوباره ارسال کنید." : locale === "ar" ? "لم يصل رد؛ أعد إرسال النموذج نفسه." : "No response received. Retry the same form.", true);
      }
    });
    slot.querySelector("[data-check-reservation]")?.addEventListener("click", async () => {
      const reservation = flow.hold?.reservation;
      if (!reservation?.reference || flow.busy) return;
      flow.busy = true; renderFlow();
      try {
        const result = await postJson("/api/hotel/v1/reservations/status", { reference: reservation.reference, contactPhone: flow.draftContact?.phone || "" });
        if (!result.ok || typeof result.data?.status !== "string") throw new Error(apiErrorMessage(result.status, result.data, "Status unavailable."));
        Object.assign(reservation, result.data);
        flow.message = locale === "fa" ? "وضعیت رزرو به‌روز شد." : locale === "ar" ? "تم تحديث حالة الحجز." : "Reservation status updated.";
      } catch (error) { flow.message = error instanceof Error ? error.message : "Status unavailable."; flow.error = true; }
      finally { flow.busy = false; renderFlow(); }
    });
    slot.querySelector("[data-cancel-reservation]")?.addEventListener("click", async () => {
      const reservation = flow.hold?.reservation;
      if (!reservation?.reference || flow.busy) return;
      flow.busy = true; renderFlow();
      try {
        const result = await postJson("/api/hotel/v1/reservations/cancel", { reference: reservation.reference, contactPhone: flow.draftContact?.phone || "" });
        if (!result.ok || result.data?.status !== "CANCELLED") throw new Error(apiErrorMessage(result.status, result.data, "Cancellation unavailable."));
        reservation.status = "CANCELLED";
        flow.message = locale === "fa" ? "رزرو لغو و موجودی آزاد شد." : locale === "ar" ? "تم إلغاء الحجز وإعادة التوفر." : "Reservation cancelled and inventory released.";
      } catch (error) { flow.message = error instanceof Error ? error.message : "Cancellation unavailable."; flow.error = true; }
      finally { flow.busy = false; renderFlow(); }
    });
    slot.querySelectorAll("[data-demo-payment]").forEach((button) => button.addEventListener("click", async () => {
      const reservation = flow.hold?.reservation;
      const outcome = button.dataset.demoPayment;
      if (!demoModeActive || !reservation?.reference || !["SUCCESS", "FAILURE"].includes(outcome) || flow.busy) return;
      flow.busy = true; renderFlow();
      try {
        const result = await postJson("/api/hotel/v1/demo-payments", { property: bookingPropertySlug, reference: reservation.reference, outcome, idempotencyKey: flow.hold.idempotencyKey });
        if (!result.ok || result.data?.mode !== "DEMO_BOOKING" || result.data?.charged !== false) throw new Error(apiErrorMessage(result.status, result.data, "Demo payment simulation failed."));
        reservation.status = result.data.reservationStatus;
        reservation.paymentStatus = result.data.payment;
        flow.error = false;
        flow.message = result.data.payment === "SIMULATED_FAILURE"
          ? (locale === "fa" ? "پرداخت نمایشی ناموفق بود؛ می‌توانید دوباره تلاش کنید. هیچ وجهی دریافت نشد." : locale === "ar" ? "فشلت محاكاة الدفع؛ يمكنك إعادة المحاولة. لم يتم تحصيل أي مبلغ." : "Simulated payment failed. You can retry; no money was collected.")
          : (locale === "fa" ? "پرداخت نمایشی موفق شد؛ رزرو فقط برای نمایش در پذیرش ثبت شد." : locale === "ar" ? "نجحت محاكاة الدفع؛ وسُجل الحجز التجريبي في الاستقبال." : "Simulated payment succeeded; the demo reservation is visible to reception.");
      } catch (error) { flow.message = error instanceof Error ? error.message : "Demo payment simulation failed."; flow.error = true; }
      finally { flow.busy = false; renderFlow(); }
    }));
    slot.querySelector("[data-start-sandbox-payment]")?.addEventListener("click", async () => {
      const reservation = flow.hold?.reservation;
      if (!reservation?.reference || flow.busy) return;
      flow.busy = true; renderFlow();
      try {
        const started = await postJson("/api/hotel/v1/sandbox-payments", { reference: reservation.reference, idempotencyKey: flow.hold.idempotencyKey, contactPhone: flow.draftContact?.phone || "" });
        if (!started.ok || typeof started.data?.ticket !== "string") throw new Error(apiErrorMessage(started.status, started.data, "Sandbox payment unavailable."));
        const verified = await postJson("/api/hotel/v1/sandbox-payments/verify", { ticket: started.data.ticket });
        if (!verified.ok || !verified.data?.paymentStatus) throw new Error(apiErrorMessage(verified.status, verified.data, "Sandbox payment verification failed."));
        flow.hold.reservation.paymentStatus = verified.data.paymentStatus;
        flow.hold.reservation.status = verified.data.reservationStatus;
        flow.message = locale === "fa" ? "پرداخت آزمایشی توسط سرور تأیید شد؛ رزرو همچنان در انتظار پذیرش است." : locale === "ar" ? "أكد الخادم الدفع التجريبي؛ ولا يزال الحجز بانتظار الاستقبال." : "Sandbox payment was verified by the server; reception confirmation is still pending.";
      } catch (error) { flow.message = error instanceof Error ? error.message : "Sandbox payment failed."; flow.error = true; }
      finally { flow.busy = false; renderFlow(); }
    });
    slot.querySelectorAll("[data-select-option]").forEach((btn) => btn.addEventListener("click", async () => {
      if (flow.busy) return;
      const option = availableOptions({ options: flow.options })[Number(btn.dataset.selectOption)];
      if (!option) return;
      if (multiRoomRequestOnly) { void roomTools.openPlanner(option.roomType.id, 1); return; }
      if (!Array.isArray(childAges) || childAges.length !== children) childAges = [];
      clearHoldAttempt();
      if (!reservationEntry && !demoModeActive) {
        flow = { ...flow, step: "details", selected: option, hold: null, message: "", error: false, policyAccepted: false };
        renderFlow();
        flowNode.querySelector("[data-selected-option-heading]")?.focus();
        return;
      }
      const searchAgeInputs = [...slot.querySelectorAll("[data-child-ages-root] [data-child-age]")];
      const agesResult = children ? parseChildAges(searchAgeInputs.map(input => input.value), children) : { ok: true, ages: [] };
      if (!agesResult.ok) { setMessage(ui.childAgeRequired || "Enter valid ages for each child.", true); searchAgeInputs[0]?.focus(); return; }
      const staySnapshot = staySelectionSnapshot(agesResult.ages);
      if (!stayMatchesLastSearch(staySnapshot)) {
        flow = { ...flow, step: "search", options: [], selected: null, hold: null, busy: false, policyAccepted: false };
        setMessage(refreshCopy.stayChanged, true);
        return;
      }
      flow = { ...flow, step: "refreshing-option", selected: option, hold: null, busy: true, message: "", error: false, policyAccepted: false };
      const renderedFlow = flow;
      setMessage(refreshCopy.checking);
      const refreshed = await refreshSelectedAvailability(option, renderedFlow, staySnapshot);
      if (refreshed.state === "STALE") return;
      if (refreshed.state === "STALE_STAY") {
        flow = { ...flow, step: "search", options: [], selected: null, hold: null, busy: false, policyAccepted: false };
        setMessage(refreshCopy.stayChanged, true);
        return;
      }
      if (refreshed.state === "FAILED" || refreshed.state === "UNAVAILABLE") {
        flow = { ...flow, step: "options", selected: null, hold: null, busy: false, policyAccepted: false };
        setMessage(refreshed.state === "UNAVAILABLE" ? refreshCopy.unavailable : refreshCopy.failed, true);
        return;
      }
      flow = { ...flow, step: "details", selected: refreshed.option, hold: null, busy: false, message: "", error: false, policyAccepted: false };
      setMessage(refreshed.state === "CHANGED" ? refreshCopy.updated : "");
      flowNode.querySelector("[data-selected-option-heading]")?.focus();
    }));
    slot.querySelector("[data-flow-back]")?.addEventListener("click", () => { clearHoldAttempt(); flow = { ...flow, step: "options", selected: null, hold: null, message: "", error: false }; renderFlow(); });
    slot.querySelector("[data-flow-reset]")?.addEventListener("click", () => { clearHoldAttempt(); coordinationAttempt = null; flow = { step: requestOnly ? "search" : "options", options: flow.options, selected: null, hold: null, busy: false, message: "", error: false, draftContact: { fullName: "", phone: "", email: "" }, draftSpecialRequests: "", request: null, requestStatus: "", policyAccepted: false }; persistCoordinationDraft(); renderFlow(); });
    slot.querySelector("[data-check-request-status]")?.addEventListener("click", async () => {
      if (flow.busy || !flow.request?.reference) return;
      flow.busy = true; renderFlow();
      const copy = requestCopy[locale] || requestCopy.en;
      setMessage(copy.checking);
      try {
        const result = await postJson("/api/hotel/v1/requests/status", { reference: flow.request.reference, ...(flow.request.trackingCode ? { trackingCode: flow.request.trackingCode } : {}) });
        if (!result.ok || typeof result.data?.status !== "string") {
          setMessage(apiErrorMessage(result.status, result.data, copy.check), true);
          return;
        }
        flow.requestStatus = result.data.status;
        flow.request.managerMessage = typeof result.data.managerMessage === "string" ? result.data.managerMessage : "";
        persistCoordinationDraft();
        setMessage("");
      } catch {
        setMessage(locale === "fa" ? "بررسی وضعیت ناموفق بود؛ دوباره تلاش کنید." : locale === "ar" ? "تعذر التحقق من الحالة؛ حاول مرة أخرى." : "Status check failed. Try again.", true);
      } finally {
        flow.busy = false; renderFlow();
      }
    });
    slot.querySelector(`[data-create-${requestOnly ? "request" : "hold"}]`)?.addEventListener("click", async () => {
      if (multiRoomRequestOnly || flow.busy || !flow.selected) return;
      const agesResult = collectChildAgesFromInputs();
      if (!agesResult.ok) { setMessage(ui.childAgeRequired || "Enter valid ages for each child.", true); slot.querySelector("[data-child-age]")?.focus(); return; }
      childAges = agesResult.ages;
      const draft = demoModeActive ? { fullName: "Demo Guest", phone: "0000000000", email: "demo@example.invalid" } : { fullName: slot.querySelector("[data-guest-name]")?.value || "", phone: slot.querySelector("[data-guest-phone]")?.value || "", email: slot.querySelector("[data-guest-email]")?.value || "" };
      const contact = validateContact(draft);
      if (!contact.ok) { flow.draftContact = draft; setMessage(ui.invalidContact || "Invalid contact details.", true); renderFlow(); slot.querySelector("[data-guest-name]")?.focus(); return; }
      flow.draftContact = contact.value;
      if (requestOnly) {
        const companions = [...slot.querySelectorAll("[data-request-adult-name], [data-request-child-name]")].map(input => input.value.trim());
        const guestNames = [contact.value.fullName, ...companions];
        const invalidGuest = [...slot.querySelectorAll("[data-request-adult-name], [data-request-child-name]")].find(input => input.value.trim().length < 2 || input.value.trim().length > 120);
        if (guestNames.length !== adults + children || invalidGuest) {
          flow.draftGuestNames = companions;
          setMessage(locale === "fa" ? "نام همهٔ همراهان را وارد کنید." : locale === "ar" ? "أدخل أسماء جميع المرافقين." : "Enter the names of all other guests.", true);
          invalidGuest?.focus();
          return;
        }
        const specialRequests = slot.querySelector("[data-special-request]")?.value || "";
        flow.draftSpecialRequests = specialRequests;
        const payload = buildGuestRequestPayload({ property: bookingPropertySlug, range, adults, children, childAges, option: flow.selected, contact: contact.value, guestNames, specialRequests });
        const fingerprint = requestAttemptFingerprint({ property: bookingPropertySlug, range, adults, children, childAges, option: flow.selected, contact: contact.value, guestNames, specialRequests });
        if (!holdAttempt.key || holdAttempt.fingerprint !== fingerprint) holdAttempt = { key: createIdempotencyKey(), fingerprint, payload };
        flow.busy = true; persist(); renderFlow();
        setMessage(locale === "fa" ? "در حال ارسال درخواست هماهنگی..." : locale === "ar" ? "جارٍ إرسال طلب التنسيق..." : "Submitting your stay request...");
        try {
          const result = await postJson("/api/hotel/v1/requests", holdAttempt.payload || payload, { "Idempotency-Key": holdAttempt.key });
          if (result.ok && typeof result.data?.reference === "string") {
            clearHoldAttempt();
            flow = { ...flow, step: "confirmed", request: result.data, requestStatus: result.data.status, busy: false, message: "", error: false };
            renderFlow();
            return;
          }
          const errorText = typeof result.data?.error === "string" ? result.data.error : result.data?.error?.message || "";
          if (result.status === 409 && /idempotency-key was used with a different request/i.test(errorText)) clearHoldAttempt();
          setMessage(result.status === 503 ? (requestCopy[locale]?.unavailable || requestCopy.en.unavailable) : apiErrorMessage(result.status, result.data, errorText), true);
        } catch {
          setMessage(locale === "fa" ? "پاسخ سرور دریافت نشد؛ همان درخواست را دوباره ارسال کنید." : locale === "ar" ? "لم يصل رد من الخادم؛ أعد إرسال الطلب نفسه." : "No server response. Retry the same request.", true);
        } finally {
          flow.busy = false; renderFlow();
        }
        return;
      }
      recoveryOptIn = Boolean(slot.querySelector("[data-recovery-opt-in]")?.checked);
      const accepted = slot.querySelector("[data-policy-accept]")?.checked;
      const policyKey = flow.selected.ratePlan?.cancellationPolicy?.key || "";
      if (!policyKey || !accepted) { flow.draftContact = contact.value; flow.policyAccepted = Boolean(accepted); setMessage(ui.policyRequired || "Accept the cancellation policy.", true); renderFlow(); return; }
      const staySnapshot = staySelectionSnapshot(agesResult.ages);
      if (!stayMatchesLastSearch(staySnapshot)) {
        flow = { ...flow, step: "search", options: [], selected: null, hold: null, busy: false, policyAccepted: false };
        setMessage(refreshCopy.stayChanged, true);
        return;
      }
      const selectedBeforeRefresh = flow.selected;
      const retryFingerprint = holdAttemptFingerprint({ property: bookingPropertySlug, range: staySnapshot.range, adults: staySnapshot.adults, children: staySnapshot.children, childAges: staySnapshot.childAges, option: selectedBeforeRefresh, contact: contact.value });
      const retryExistingAttempt = Boolean(holdAttempt.key && holdAttempt.fingerprint === retryFingerprint);
      flow.policyAccepted = true;
      flow.busy = true; persist(); renderFlow();
      const renderedFlow = flow;
      setMessage(retryExistingAttempt ? refreshCopy.retrying : refreshCopy.checking);
      const refreshed = retryExistingAttempt
        ? { state: "UNCHANGED", option: selectedBeforeRefresh }
        : await refreshSelectedAvailability(selectedBeforeRefresh, renderedFlow, staySnapshot);
      if (refreshed.state === "STALE") return;
      if (refreshed.state === "STALE_STAY") {
        flow = { ...flow, step: "search", options: [], selected: null, hold: null, busy: false, policyAccepted: false };
        setMessage(refreshCopy.stayChanged, true);
        return;
      }
      if (refreshed.state === "FAILED" || refreshed.state === "UNAVAILABLE") {
        flow = { ...flow, step: "search", options: [], selected: null, hold: null, busy: false, policyAccepted: false };
        setMessage(refreshed.state === "UNAVAILABLE" ? refreshCopy.unavailable : refreshCopy.failed, true);
        return;
      }
      flow.selected = refreshed.option;
      if (refreshed.state === "CHANGED") {
        flow.busy = false;
        flow.policyAccepted = false;
        setMessage(refreshCopy.changed, true);
        return;
      }
      setMessage("");
      setMessage(locale === "fa" ? "در حال ثبت رزرو موقت..." : locale === "ar" ? "جارٍ إنشاء الحجز المؤقت..." : "Creating hold...");
      const payload = buildHoldPayload({ property: bookingPropertySlug, range: staySnapshot.range, adults: staySnapshot.adults, children: staySnapshot.children, childAges: staySnapshot.childAges, option: flow.selected, contact: contact.value });
      const fingerprint = holdAttemptFingerprint({ property: bookingPropertySlug, range: staySnapshot.range, adults: staySnapshot.adults, children: staySnapshot.children, childAges: staySnapshot.childAges, option: flow.selected, contact: contact.value });
      if (!holdAttempt.key || holdAttempt.fingerprint !== fingerprint) holdAttempt = { key: createIdempotencyKey(), fingerprint, payload };
      const submitPayload = holdAttempt.payload || payload;
      let result;
      try {
        result = await postJson("/api/hotel/v1/holds", submitPayload, { "Idempotency-Key": holdAttempt.key });
      } catch {
        flow.busy = false;
        setMessage(locale === "fa" ? "خطای شبکه هنگام ثبت رزرو موقت. وضعیت نامشخص است؛ با همان درخواست دوباره تلاش کنید." : locale === "ar" ? "خطأ في الشبكة أثناء الحجز المؤقت. الحالة غير واضحة؛ أعد المحاولة بنفس الطلب." : "Network error while creating the hold. Outcome is ambiguous; retry the same request.", true);
        renderFlow();
        return;
      } finally {
        flow.busy = false;
      }
      if (result.ok && result.data?.holdId) {
        const holdKey = holdAttempt.key;
        let confirmation;
        try {
          confirmation = await postJson("/api/hotel/v1/reservations", { ...submitPayload, idempotencyKey: holdKey, holdId: result.data.holdId, holdIdempotencyKey: holdKey, ...(recoveryOptIn ? { recoveryOptIn: true } : {}) });
        } catch {
          flow.busy = false;
          setMessage(locale === "fa" ? "پاسخ رزرو دریافت نشد. با همان درخواست تلاش کنید؛ اگر رزرو ثبت شده باشد کد بازیابی دوباره نمایش داده نمی‌شود." : locale === "ar" ? "لم يصل رد الحجز. أعد المحاولة بنفس الطلب؛ إذا تم الحجز فلن يظهر رمز الاسترداد مجدداً." : "No booking response. Retry the same request; if the booking was created, its recovery credential cannot be shown again.", true);
          renderFlow(); return;
        }
        if (confirmation.ok && typeof confirmation.data?.reference === "string") {
          clearHoldAttempt();
          const missingRecovery = recoveryOptIn && !confirmation.data.recoveryCredential;
          flow = { ...flow, step: "confirmed", hold: { ...result.data, idempotencyKey: holdKey, reservation: confirmation.data }, message: missingRecovery ? (locale === "fa" ? "رزرو قبلاً ثبت شده و کد بازیابی دیگر قابل نمایش نیست." : locale === "ar" ? "تم الحجز سابقاً ولا يمكن عرض رمز الاسترداد مجدداً." : "This booking already exists and its recovery credential cannot be displayed again.") : "", error: missingRecovery, policyAccepted: false };
          renderFlow(); return;
        }
        flow.busy = false;
        setMessage(apiErrorMessage(confirmation.status, confirmation.data, locale === "fa" ? "ثبت رزرو انجام نشد؛ همان درخواست را دوباره ارسال کنید." : locale === "ar" ? "تعذر تسجيل الحجز؛ أعد إرسال الطلب نفسه." : "Reservation could not be created; retry the same request."), true);
        renderFlow(); return;
      }
      const err = typeof result.data?.error === "string" ? result.data.error : result.data?.error?.message || "";
      const lower = String(err).toLower();
      const policyChanged = result.status === 409 && /policy|terms|acceptance does not match|changed/i.test(lower);
      const inventoryChanged = result.status === 409 && /inventory|not available|no longer active/i.test(lower);
      if (policyChanged) {
        clearHoldAttempt();
        flow = { step: "search", options: [], selected: null, hold: null, busy: false, message: "", error: false, draftContact: flow.draftContact, policyAccepted: false };
        renderFlow();
        setMessage(locale === "fa" ? "قوانین لغو یا شرایط/قیمت تغییر کرده است. موجودی و قوانین را دوباره بررسی و تأیید کنید." : locale === "ar" ? "تغيرت سياسة الإلغاء أو الشروط/السعر. راجع التوفر والسياسة وأكدها مرة أخرى." : (err || "Policy or terms changed. Review availability and policy again."), true);
        return;
      }
      if (inventoryChanged) {
        clearHoldAttempt();
        flow = { step: "search", options: [], selected: null, hold: null, busy: false, message: "", error: false, draftContact: flow.draftContact, policyAccepted: false };
        renderFlow();
        setMessage(locale === "fa" ? "این گزینه دیگر در دسترس نیست. موجودی را دوباره بررسی کنید." : locale === "ar" ? "لم يعد هذا الخيار متاحاً. تحقق من التوفر مرة أخرى." : (err || "This option is no longer available. Check availability again."), true);
        return;
      }
      if (result.status === 503) { setMessage(ui.holdUnavailable || "Hold service unavailable.", true); renderFlow(); return; }
      if (result.status === 409) {
        const permanentConflict = /idempotency-key was used with a different request/i.test(lower);
        if (permanentConflict) {
          clearHoldAttempt();
          setMessage(locale === "fa" ? "این درخواست با کلید قبلی ناسازگار است. لطفاً جزئیات را بررسی و دوباره ثبت کنید." : locale === "ar" ? "هذا الطلب غير متوافق مع المفتاح السابق. راجع التفاصيل وأعد الإرسال." : (err || "Request conflicts with a previous idempotency key. Review details and submit a new request."), true);
        } else {
          setMessage(locale === "fa" ? "تعارض در درخواست رزرو موقت. با همان درخواست دوباره تلاش کنید." : locale === "ar" ? "تعارض في طلب الحجز المؤقت. أعد المحاولة بنفس الطلب." : (err || "Hold request conflict. Retry the same request."), true);
        }
        renderFlow();
        return;
      }
      if (!err) { setMessage(locale === "fa" ? "پاسخ نامشخص دریافت شد. با همان درخواست دوباره تلاش کنید." : locale === "ar" ? "تم استلام استجابة غير واضحة. أعد المحاولة بنفس الطلب." : "Ambiguous response. Retry the same request.", true); renderFlow(); return; }
      setMessage(`${result.status}: ${err}`, true);
      renderFlow();
    });
  }

  slot.querySelectorAll("[data-date-field]").forEach((button) => button.addEventListener("click", () => openCalendar(button.dataset.dateField)));
  slot.querySelector("[data-calendar-close]").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => { dialogOpener?.setAttribute("aria-expanded", "false"); dialogOpener?.focus(); });
  slot.querySelector("[data-month-prev]").addEventListener("click", () => { monthCursor = moveJalaliMonth(monthCursor, -1); drawCalendar(); slot.querySelector("[data-month-prev]").focus(); });
  slot.querySelector("[data-month-next]").addEventListener("click", () => { monthCursor = moveJalaliMonth(monthCursor, 1); drawCalendar(); slot.querySelector("[data-month-next]").focus(); });
  adultSelect.addEventListener("change", () => { adults = validCount(adultSelect.value, 1, 8) || 2; clearHoldAttempt(); flow = { step: "search", options: [], selected: null, hold: null, busy: false, message: "", error: false }; persist(); renderSearchChildAges(); renderFlow(); });
  childSelect.addEventListener("change", () => {
    children = validCount(childSelect.value, 0, 4) ?? 0;
    if (children === 0) childAges = []; else if (childAges.length !== children) childAges = Array.from({ length: children }, (_, i) => (Number.isInteger(childAges[i]) ? childAges[i] : ""));
    clearHoldAttempt();
    flow = { step: "search", options: [], selected: null, hold: null, busy: false, message: "", error: false }; persist(); renderSearchChildAges(); renderFlow();
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (flow.busy) return;
    const validation = validateStayRange(range, today);
    if (validation !== "OK") {
      setMessage(validation === "PAST" ? ui.arrivalCannotBePast : validation === "ORDER" ? ui.departureAfterArrival : ui.selectBothDates, true);
      if (validation === "MISSING") openCalendar(range.checkIn ? "checkOut" : "checkIn");
      return;
    }
    let validatedAges = [];
    if (children) {
      const ageInputs = slot.querySelectorAll("[data-child-age]");
      const raw = ageInputs.length === children ? [...ageInputs].map((i) => i.value) : (childAges.length === children ? childAges : []);
      const agesResult = parseChildAges(raw, children);
      if (!agesResult.ok) {
        childAges = normalizeChildAges(raw, children);
        persist();
        flow = { step: "search", options: [], selected: null, hold: null, busy: false, message: ui.childAgeRequired || "Enter a valid age (0-17) for each child.", error: true };
        renderSearchChildAges(); renderFlow();
        slot.querySelector("[data-child-age]")?.focus();
        return;
      }
      validatedAges = agesResult.ages;
      childAges = validatedAges;
    }
    persist();
    if (coordinationOnly) {
      const target = withStaySelection(new URL(routeHref("/contact"), window.location.href), { range, adults, children, childAges: validatedAges });
      if (selectedRoom) target.searchParams.set("room", selectedRoom);
      window.location.assign(target.href);
      return;
    }
    if (requestOnly) {
      coordinationAttempt = null;
      flow = { step: "coordination-details", options: [], selected: null, hold: null, busy: false, message: "", error: false, draftContact: { fullName: "", phone: "", email: "" }, draftSpecialRequests: "" };
      persistCoordinationDraft();
      renderFlow();
      slot.querySelector("[data-coordination-name]")?.focus();
      return;
    }
    const budgetInput = slot.querySelector("[data-max-nightly-rate]");
    const budget = budgetInput ? parseBudgetAmount(budgetInput.value) : { ok: true, value: null };
    if (!budget.ok) {
      setMessage(searchPreferencesText.invalidBudget, true);
      budgetInput?.focus();
      return;
    }
    const requiredAmenities = [...slot.querySelectorAll("[data-required-amenity]:checked")].map(input => input.value).filter(key => amenityKeys.includes(key));
    const searchPreferences = {
      ...(budget.value !== null ? { maxNightlyRate: budget.value } : {}),
      ...(requiredAmenities.length ? { amenities: requiredAmenities } : {}),
    };
    clearHoldAttempt();
    flow = { step: "search", options: [], selected: null, hold: null, busy: true, message: ui.searching || "Checking availability...", error: false }; renderFlow();
    const submitButton = form.querySelector(".booking-submit[type=submit]"); if (submitButton) submitButton.disabled = true;
    try {
      const availabilityQuery = { property: bookingPropertySlug, checkIn: range.checkIn, checkOut: range.checkOut, occupancy: { adults, children, childAges: validatedAges }, ...searchPreferences };
      // Discover types for one unit, then validate the original party across selected units.
      const discoveryQuery = multiRoomRequestOnly ? { ...availabilityQuery, occupancy: { adults: 1, children: 0, childAges: [] } } : availabilityQuery;
      const { ok, status, data } = await postJson("/api/hotel/v1/availability/search", discoveryQuery);
      const items = ok ? uniqueRoomOptions(availableOptions(data)) : [];
      if (ok) lastAvailabilityQuery = availabilityQuery;
      if (!ok) {
        flow = { step: "search", options: [], selected: null, hold: null, busy: false, message: apiErrorMessage(status, data, locale === "fa" ? "دریافت موجودی ناموفق بود." : locale === "ar" ? "فشل التحقق من التوفر." : "Availability check failed."), error: true };
        renderFlow();
        return;
      }
      if (multiRoomRequestOnly && data?.multiRoomRequestsEnabled !== true) {
        requestOnly = true; multiRoomRequestOnly = false; lastAvailabilityQuery = null;
        ui.datePlanningOnly = locale === "fa" ? "انتخاب اتاق در دسترس نیست؛ می‌توانید درخواست هماهنگی به پذیرش بفرستید." : locale === "ar" ? "اختيار الغرفة غير متاح؛ يمكنك إرسال طلب تنسيق إلى الاستقبال." : "Room selection is unavailable. You can send a coordination request to reception.";
        ui.bookingSubmit = locale === "fa" ? "ادامه برای درخواست هماهنگی" : locale === "ar" ? "المتابعة لطلب التنسيق" : "Continue to coordination request";
        const headingHint = slot.querySelector(".booking-strip__heading > p:last-child");
        if (headingHint) headingHint.textContent = ui.datePlanningOnly;
        if (submitButton) submitButton.innerHTML = escapeHtml(ui.bookingSubmit) + submitArrow;
        flow = { step: "search", options: [], selected: null, hold: null, busy: false, message: ui.datePlanningOnly, error: false };
        renderFlow(); return;
      }
      // Successful response with no bookable options is genuine sold-out/unavailable inventory.
      if (!items.length) {
        const preferencesActive = Boolean(budget.value !== null || requiredAmenities.length);
        flow = {
          step: "options",
          options: [], selected: null, hold: null, busy: false,
          noPreferenceMatches: preferencesActive,
          message: preferencesActive ? searchPreferencesText.noMatches : locale === "fa" ? "برای این تاریخ اتاقی موجود نیست." : locale === "ar" ? "لا توجد غرف متاحة." : "No rooms available for these dates.",
          error: true,
        };
        renderFlow();
        return;
      }
      lastAvailabilityQuery = availabilityQuery;
      flow = { step: "options", options: items, rateOptions: availableOptions(data), multiEnabled: data?.multiRoomRequestsEnabled === true, recommendations: Array.isArray(data?.recommendations) ? data.recommendations : [], selected: null, hold: null, busy: false, message: multiRoomRequestOnly ? "" : (locale === "fa" ? "گزینه‌های موجود: " : locale === "ar" ? "الخيارات المتاحة: " : "Available options: ") + items.length, error: false, draftContact: flow.draftContact, policyAccepted: false }; renderFlow();
      slot.querySelector("[data-booking-flow]")?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    } catch {
      flow = { step: "search", options: [], selected: null, hold: null, busy: false, message: locale === "fa" ? "خطای شبکه در دریافت موجودی. وضعیت نامشخص است؛ دوباره تلاش کنید." : locale === "ar" ? "خطأ في الشبكة أثناء التحقق من التوفر. أعد المحاولة." : "Network error while checking availability. Try again.", error: true }; renderFlow();
    } finally { if (submitButton) submitButton.disabled = false; }
  });

  updateFields(); renderSearchChildAges(); renderFlow(); if (bookingIsValid()) persist();
  if (availabilityReturn) {
    const budget = slot.querySelector("[data-max-nightly-rate]");
    if (budget && availabilityReturn.maxNightlyRate !== undefined) budget.value = String(availabilityReturn.maxNightlyRate);
    slot.querySelectorAll("[data-required-amenity]").forEach(input => { input.checked = availabilityReturn.amenities?.includes(input.value) || false; });
    if (availabilityReturn.maxNightlyRate !== undefined || availabilityReturn.amenities?.length) slot.querySelector("[data-search-preferences]")?.setAttribute("open", "");
    if (bookingIsValid()) window.queueMicrotask(() => form.requestSubmit());
  }
  const dispose = () => { if (dialog.open) dialog.close(); slot.replaceChildren(); };
  // A slow catalog must not discard dates or input already entered on the homepage.
  dispose.enableReservationFlow = amenities => {
    if (demoModeActive || (!homeEntry && !reservationEntry) || flow.step !== "search") return;
    reservationEntry = true; requestOnly = false; publicMultiRoomReady = true; multiRoomRequestOnly = isDamoonPublicMultiRoomRequestActivated();
    publishedAmenities = amenities;
    const hint = locale === "fa" ? "تاریخ و تعداد مهمانان را برای بررسی موجودی انتخاب کنید؛ انتخاب اتاق رزرو را تأیید نمی‌کند." : locale === "ar" ? "اختر التواريخ وعدد الضيوف للتحقق من التوفر؛ الاختيار لا يؤكد الحجز." : "Choose dates and guests to check availability. Selecting a room does not confirm a reservation.";
    const headingHint = slot.querySelector(".booking-strip__heading > p:last-child");
    if (headingHint) headingHint.textContent = hint;
    const submit = form.querySelector(".booking-submit");
    if (submit) {
      submit.innerHTML = escapeHtml(ui.searchAvailability || (locale === "fa" ? "بررسی موجودی" : locale === "ar" ? "تحقق من التوفر" : "Check availability")) + submitArrow;
      submit.disabled = false;
    }
  };
  return dispose;
}
