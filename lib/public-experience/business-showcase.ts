export const BUSINESS_SHOWCASE_SAMPLES = [
  { id: "aka-shoes", name: "آکاشوز", category: "فروشگاه", description: "کاتالوگ کفش، مشاهدهٔ محصولات و انتخاب مدل دلخواه.", href: "https://www.akashoes.ir/", previewPath: "https://www.akashoes.ir/" },
  { id: "cafe-leo", name: "کافه لئو", category: "کافه", description: "منوی آنلاین کافه لئو در بازارباز، بدون نیاز به دامنهٔ اختصاصی.", href: "https://bazarbaaz.ir/fa/cafe-leo", previewPath: "/cafe-leo" },
  { id: "restaurant-13", name: "رستوران سیزده", category: "رستوران", description: "معرفی رستوران و دسترسی آسان به منوی آنلاین.", href: "https://bazarbaaz.ir/fa/italiano-13", previewPath: "https://fastfood13.ir/" },
  { id: "damoon-hotel", name: "هتل دامون", category: "هتل", description: "وب‌سایت زندهٔ هتل دامون؛ مشاهدهٔ اتاق‌ها و امکانات.", href: "https://damoon-hotel.ir/", previewPath: "https://damoon-hotel.ir/" },
] as const;

export type BusinessShowcaseLocale = "fa" | "en" | "ar";

const localizedSamples = {
  en: [
    { name: "Aka Shoes", category: "Shoe store", description: "Browse the shoe catalog, explore products, and find a style you like." },
    { name: "Cafe Leo", category: "Cafe", description: "Cafe Leo’s online menu on Bazarbaaz, with no dedicated domain required." },
    { name: "Restaurant 13", category: "Restaurant", description: "Discover the restaurant and browse its online menu." },
    { name: "Hotel Damoon", category: "Hotel", description: "Explore Hotel Damoon’s live website, rooms, and amenities." },
  ],
  ar: [
    { name: "آكا شوز", category: "متجر أحذية", description: "تصفّح كتالوج الأحذية والمنتجات واختر الطراز المناسب لك." },
    { name: "مقهى ليو", category: "مقهى", description: "قائمة مقهى ليو على بازارباز دون الحاجة إلى نطاق خاص." },
    { name: "مطعم ١٣", category: "مطعم", description: "تعرّف على المطعم وانتقل بسهولة إلى قائمته الإلكترونية." },
    { name: "فندق دامون", category: "فندق", description: "استكشف الموقع المباشر لفندق دامون وغرفه ومرافقه." },
  ],
} as const;

export function getBusinessShowcaseSamples(locale: BusinessShowcaseLocale) {
  if (locale === "fa") return BUSINESS_SHOWCASE_SAMPLES;
  const translations = localizedSamples[locale];
  return BUSINESS_SHOWCASE_SAMPLES.map((sample, index) => ({
    ...sample,
    ...translations[index],
  }));
}
