import { moveWebsiteSection } from "@/lib/website-studio/core";
import type { HotelWebsiteContent } from "@/lib/hotel/content/hotel-website-contract";
import type { HotelCmsDraft, HotelCmsLocale, HotelCmsMedia } from "./hotel-cms-api";

export type EditorContent = HotelWebsiteContent;
export type EditorMedia = HotelCmsMedia;
export const locales: readonly HotelCmsLocale[] = ["fa", "en", "ar"];

export function isDamoonWebsiteScope(siteScope?: { organizationSlug: string; propertySlug: string }): boolean {
  return Boolean(siteScope && ["damoon", "damoon-hotel"].includes(siteScope.organizationSlug) && ["damoon", "damoon-hotel"].includes(siteScope.propertySlug));
}

const damoonSourceFacts = [
  { slug: "single", kind: "ROOM" as const, count: 3, title: { fa: "اتاق یک‌تخته", en: "Single room", ar: "غرفة مفردة" } },
  { slug: "double", kind: "ROOM" as const, count: 9, title: { fa: "اتاق دوتخته دبل", en: "Double room", ar: "غرفة بسرير مزدوج" } },
  { slug: "twin", kind: "ROOM" as const, count: 8, title: { fa: "اتاق دوتخته توئین", en: "Twin room", ar: "غرفة بسريرين منفصلين" } },
  { slug: "triple_suite", kind: "SUITE" as const, count: 6, title: { fa: "سوئیت سه‌تخته", en: "Triple suite", ar: "جناح ثلاثي" } },
  { slug: "quad_suite", kind: "SUITE" as const, count: 2, title: { fa: "سوئیت چهارتخته", en: "Quad suite", ar: "جناح رباعي" } },
  { slug: "quint_suite", kind: "SUITE" as const, count: 1, title: { fa: "سوئیت پنج‌تخته", en: "Quint suite", ar: "جناح خماسي" } },
  { slug: "royal", kind: "SUITE" as const, count: 1, title: { fa: "آپارتمان رویال", en: "Royal apartment", ar: "شقة رويال" } },
  { slug: "vip", kind: "SUITE" as const, count: 1, title: { fa: "سوئیت یک‌خوابه ویژه", en: "One-bedroom VIP suite", ar: "جناح VIP بغرفة نوم واحدة" } },
];
const legacyDamoonEditorialSlug: Record<string, string> = {
  "suite-3-person": "triple_suite", "suite-4-person": "quad_suite", "suite-5-person": "quint_suite",
};

export function damoonSelectedAccommodationCatalog(): NonNullable<EditorContent["accommodationCatalog"]> {
  return {
    totalRooms: 20,
    totalSuites: 11,
    categories: damoonSourceFacts.map((source, order) => ({
      ...source, order, visible: true,
      title: source.title,
      description: {
        fa: `${source.title.fa}؛ برای تأیید ظرفیت و جزئیات واحد با پذیرش هماهنگ کنید.`,
        en: `${source.title.en}; contact reception to confirm unit details and capacity.`,
        ar: `${source.title.ar}؛ تواصل مع الاستقبال لتأكيد تفاصيل الوحدة وسعتها.`,
      },
      amenities: [], capacitySpecification: {},
    })),
  };
}

export function blankContent(siteScope?: { organizationSlug: string; propertySlug: string }): EditorContent {
  return {
    title: {}, hero: { heading: {} }, introduction: { body: {} }, sections: [], contact: {},
    ...(isDamoonWebsiteScope(siteScope) ? { accommodationCatalog: damoonSelectedAccommodationCatalog() } : {}),
  };
}
export function blankDraft(siteScope?: { organizationSlug: string; propertySlug: string }): HotelCmsDraft { return { content: blankContent(siteScope), media: [] }; }
export function withSiteDefaults(content: EditorContent, siteScope?: { organizationSlug: string; propertySlug: string }): EditorContent {
  if (!isDamoonWebsiteScope(siteScope)) return content;
  const defaults = damoonSelectedAccommodationCatalog();
  const existing = content.accommodationCatalog?.categories ?? [];
  const previous = new Map(existing.map((category) => [legacyDamoonEditorialSlug[category.slug] ?? category.slug, category]));
  return {
    ...content,
    accommodationCatalog: {
      ...defaults,
      categories: defaults.categories.map((category) => {
        const prior = previous.get(category.slug);
        return prior ? { ...category, order: prior.order, visible: prior.visible, title: category.slug === "vip" && prior.title.fa === "سوئیت یک‌خوابه VIP" ? { ...prior.title, fa: "سوئیت یک‌خوابه ویژه" } : prior.title, description: prior.description, virtualTourUrl: prior.virtualTourUrl, operationalRoomTypeId: prior.operationalRoomTypeId } : category;
      }),
    },
  };
}
export function localized(text: Partial<Record<HotelCmsLocale, string>> | undefined, locale: HotelCmsLocale): string {
  return text?.[locale] ?? "";
}
export function setLocalized<T extends Partial<Record<HotelCmsLocale, string>>>(source: T | undefined, locale: HotelCmsLocale, value: string): T {
  const next = { ...(source ?? {}) } as T;
  if (value.length) (next as Record<string, string>)[locale] = value;
  else delete (next as Record<string, string>)[locale];
  return next;
}
export function checkDraftMinimum(draft: HotelCmsDraft, siteScope?: { organizationSlug: string; propertySlug: string }): string | null {
  const hasText = (obj: Partial<Record<HotelCmsLocale, string>>) => locales.some((language) => Boolean(obj?.[language]?.trim()));
  for (const category of draft.content.accommodationCatalog?.categories ?? []) {
    if (!category.virtualTourUrl) continue;
    try {
      const url = new URL(category.virtualTourUrl);
      if (url.protocol !== "https:" || url.origin !== "https://andarama.bazarbaaz.ir" || url.username || url.password) return "لینک تور باید یک نشانی امن Andarama باشد.";
    } catch { return "لینک تور معتبر نیست."; }
  }

  if (!hasText(draft.content.title)) return "عنوان صفحه را در دست‌کم یک زبان وارد کنید.";
  if (!hasText(draft.content.hero.heading)) return "عنوان اصلی را وارد کنید.";
  if (!hasText(draft.content.introduction.body)) return "توضیح معرفی هتل را وارد کنید.";
  if (draft.content.sections.length > 40) return "حداکثر ۴۰ بخش در هر صفحه مجاز است.";
  const keys = new Set<string>();
  const orders = new Set<number>();
  for (const section of draft.content.sections) {
    if (keys.has(section.key) || orders.has(section.order)) return "شناسه و ترتیب بخش‌ها باید یکتا باشند.";
    keys.add(section.key); orders.add(section.order);
    if (section.kind === "TEXT" && !hasText(section.body)) return "متن بخش‌های اضافه‌شده را تکمیل کنید.";
    if (section.kind === "FEATURE_LIST") {
      if (!hasText(section.heading)) return "عنوان بخش امکانات را تکمیل کنید.";
      if (section.items.length > 30) return "هر فهرست می‌تواند حداکثر ۳۰ مورد داشته باشد.";
      const itemKeys = new Set<string>();
      for (const item of section.items) {
        if (itemKeys.has(item.key)) return "شناسه‌های موارد امکانات باید یکتا باشند.";
        itemKeys.add(item.key);
        if (!hasText(item.label)) return "عنوان هر مورد از امکانات را تکمیل کنید.";
      }
    }
    if (section.kind === "FAQ") {
      if (section.items.length > 30) return "هر بخش پرسش‌های متداول می‌تواند حداکثر ۳۰ پرسش داشته باشد.";
      for (const item of section.items) {
        if (!hasText(item.question) || !hasText(item.answer)) return "پرسش و پاسخ هر مورد را تکمیل کنید.";
      }
    }
  }
  const catalog = draft.content.accommodationCatalog;
  if (catalog) {
    const categorySlugs = new Set<string>();
    const categoryOrders = new Set<number>();
    let roomTotal = 0;
    let suiteTotal = 0;
    for (const category of catalog.categories) {
      if (categorySlugs.has(category.slug) || categoryOrders.has(category.order)) return "شناسه و ترتیب دسته‌های اقامت باید یکتا باشند.";
      categorySlugs.add(category.slug); categoryOrders.add(category.order);
      if (!locales.every((language) => Boolean(category.title[language]?.trim()))) return "عنوان هر دسته را به فارسی، انگلیسی و عربی تکمیل کنید.";
      if (!Number.isSafeInteger(category.count) || category.count < 0 || category.count > 1000) return "تعداد دسته باید عدد صحیح غیرمنفی باشد.";
      if (category.kind === "ROOM") roomTotal += category.count; else suiteTotal += category.count;
    }
    if (isDamoonWebsiteScope(siteScope)) {
      const expected = new Map(damoonSourceFacts.map((category) => [category.slug, category]));
      if (catalog.totalRooms !== 20 || catalog.totalSuites !== 11 || catalog.categories.length !== damoonSourceFacts.length) return "فهرست دسته‌های منبع دامون باید هر هشت گروه تأییدشده را حفظ کند.";
      for (const category of catalog.categories) {
        const source = expected.get(category.slug);
        if (!source || source.kind !== category.kind || source.count !== category.count) return "شناسه، نوع و تعداد منبع اقامت فقط‌خواندنی هستند و از دادهٔ تأییدشده پیروی می‌کنند.";
      }
    }
    if (roomTotal !== catalog.totalRooms || suiteTotal !== catalog.totalSuites) return "جمع تعداد اتاق‌ها و سوئیت‌ها باید با جمع کل دسته‌های متناظر برابر باشد.";
    if (roomTotal + suiteTotal > 1000) return "جمع واحدها از حد مجاز فراتر است.";
  }
  if (draft.media.length > 80) return "حداکثر ۸۰ تصویر در هر نسخه مجاز است.";
  const seen = new Set<string>();
  for (const item of draft.media) {
    if (!item.imageId.trim()) return "شناسه تصویر نمی‌تواند خالی باشد.";
    if (item.scope === "PROPERTY" && (item.roomTypeId != null || item.categorySlug != null)) return "تصویر عمومی نباید شناسه دسته اقامت داشته باشد.";
    if (item.scope === "ROOM_CATEGORY" && Boolean(item.roomTypeId) === Boolean(item.categorySlug)) return "برای تصویر گروه اقامتی دقیقاً یک شناسه لازم است.";
    if (item.categorySlug && !isDamoonWebsiteScope(siteScope)) return "اتصال تصویر به گروه منبع فقط در وب‌سایت دامون پشتیبانی می‌شود.";
    if (item.categorySlug && !catalog?.categories.some((category) => category.slug === item.categorySlug)) return "دستهٔ رسانه باید در همین نسخهٔ وب‌سایت تعریف شده باشد.";
    const key = [item.scope, item.roomTypeId ?? item.categorySlug ?? "", item.slot, item.sortOrder].join("|");
    if (seen.has(key)) return "ترتیب تصاویر در یک گالری باید یکتا باشد.";
    seen.add(key);
  }
  return null;
}

export function addAccommodationCategory(catalog: NonNullable<EditorContent["accommodationCatalog"]>) {
  if (catalog.categories.length >= 30) return catalog;
  const slugs = new Set(catalog.categories.map((category) => category.slug));
  let index = 1;
  while (slugs.has(`accommodation-${index}`)) index++;
  const order = catalog.categories.reduce((maximum, category) => Math.max(maximum, category.order), -1) + 1;
  return { ...catalog, categories: [...catalog.categories, { slug: `accommodation-${index}`, kind: "ROOM" as const, order, visible: false, count: 0, title: {}, description: {}, amenities: [], capacitySpecification: {} }] };
}
export type HotelCmsSectionKind = EditorContent["sections"][number]["kind"];
export function addSection(content: EditorContent, kind: HotelCmsSectionKind): EditorContent {
  if (content.sections.length >= 40) return content;
  const keys = new Set(content.sections.map((section) => section.key));
  let index = 1;
  while (keys.has(`section-${index}`)) index++;
  const order = content.sections.reduce((maximum, section) => Math.max(maximum, section.order), -1) + 1;
  const common = { key: `section-${index}`, order, visible: true };
  const section: EditorContent["sections"][number] =
    kind === "TEXT" ? { ...common, kind, heading: {}, body: {} } :
    kind === "FEATURE_LIST" ? { ...common, kind, heading: {}, items: [] } :
    { ...common, kind: "FAQ", heading: {}, items: [] };
  return { ...content, sections: [...content.sections, section] };
}
export function addTextSection(content: EditorContent): EditorContent { return addSection(content, "TEXT"); }

/** Reorders sections using the persisted order field while leaving all other
 * section data untouched. Sorting is deterministic for legacy drafts. */
export const moveSection = moveWebsiteSection<EditorContent>;

export function addFeatureItem(section: Extract<EditorContent["sections"][number], { kind: "FEATURE_LIST" }>) {
  if (section.items.length >= 30) return section;
  const keys = new Set(section.items.map((item) => item.key));
  let index = 1;
  while (keys.has(`feature-${index}`)) index++;
  return { ...section, items: [...section.items, { key: `feature-${index}`, label: {} }] };
}
export function addFaqItem(section: Extract<EditorContent["sections"][number], { kind: "FAQ" }>) {
  if (section.items.length >= 30) return section;
  return { ...section, items: [...section.items, { question: {}, answer: {} }] };
}
