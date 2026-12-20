import { getHotelWorkspacePageContext } from "@/lib/hotel/dashboard/workspace-page-context.server";
import { HotelPropertyWorkspaceHeader } from "@/components/hotel-operations/hotel-property-workspace";
import { HotelRoomTypeMediaPageContent } from "@/components/hotel-operations/hotel-room-type-media-page-content";
import { HotelHomepageMediaSection } from "@/components/hotel-operations/hotel-homepage-media-section";
import { HotelVirtualTourHeroMediaSection } from "@/components/hotel-operations/hotel-virtual-tour-hero-media-section";
import { HotelPropertyGallerySection } from "@/components/hotel-operations/hotel-property-gallery-section";
import Link from "next/link";

const labels = {
  fa: ["صفحه اصلی و هیرو", "گالری هتل", "تصاویر انواع واحد", "هیرو و تور مجازی"],
  en: ["Homepage and hero", "Hotel gallery", "Unit-type media", "Virtual-tour hero and tours"],
  ar: ["الصفحة الرئيسية والواجهة", "معرض الفندق", "وسائط أنواع الوحدات", "واجهة الجولة الافتراضية والجولات"],
};
const tabs = ["homepage", "gallery", "rooms", "tours"] as const;

export default async function HotelOperationsMediaPage({ params, searchParams }: {
  params: Promise<{ locale: string; organizationId: string; propertyId: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const context = await getHotelWorkspacePageContext({ ...(await params), surface: "operations" });
  const requested = (await searchParams).tab;
  const tab = tabs.find(item => item === requested) ?? "homepage";
  const language = context.locale === "en" || context.locale === "ar" ? context.locale : "fa";
  const base = `/${context.locale}/dashboard/hotel-operations/${encodeURIComponent(context.organization.id)}/${encodeURIComponent(context.property.id)}/media`;
  const scope = { organizationId: context.organization.id, propertyId: context.property.id, locale: context.locale, role: context.organization.role };
  return <main className="mx-auto min-w-0 w-full max-w-[1600px] space-y-5 p-3 sm:p-6">
    <HotelPropertyWorkspaceHeader locale={context.locale} organization={context.organization} property={context.properties.find((item) => item.id === context.property.id)!} properties={context.properties} section="media" effectiveRole={context.organization.role} />
    <nav aria-label={{ fa: "بخش‌های مدیریت رسانه", en: "Media management sections", ar: "أقسام إدارة الوسائط" }[language]} className="flex flex-wrap gap-2" dir={language === "en" ? "ltr" : "rtl"}>
      {tabs.map((item, index) => <Link key={item} href={`${base}?tab=${item}`} aria-current={tab === item ? "page" : undefined}
        className={`inline-flex min-h-11 items-center rounded-md border px-4 py-2 text-sm ${tab === item ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted"}`}>{labels[language][index]}</Link>)}
    </nav>
    <div key={`${context.organization.id}:${context.property.id}:${tab}`}>
      {tab === "homepage" && <HotelHomepageMediaSection {...scope} />}
      {tab === "gallery" && <HotelPropertyGallerySection {...scope} />}
      {tab === "rooms" && <HotelRoomTypeMediaPageContent {...scope} />}
      {tab === "tours" && <HotelVirtualTourHeroMediaSection {...scope} />}
    </div>
  </main>;
}
