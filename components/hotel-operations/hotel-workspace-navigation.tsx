import Link from "next/link";

const labels = {
  fa: {
    title: "میز کار هتل",
    description: "برای دسترسی سریع، بخش موردنظر این ملک را انتخاب کنید.",
    today: "وضعیت امروز",
    guestRequests: "درخواست‌های مهمان",
    reception: "تنظیم درخواست مهمان",
    drafts: "پیش‌نویس واحدها",
    rooms: "اتاق‌ها، نرخ‌ها و موجودی",
    reservations: "مرکز رزروها",
    media: "رسانه اقامت",
  },
  en: {
    title: "Hotel workspace",
    description: "Jump directly to the work area for this property.",
    today: "Today’s overview",
    guestRequests: "Guest requests",
    reception: "Guest request settings",
    drafts: "Accommodation drafts",
    rooms: "Rooms, rates & inventory",
    reservations: "Reservation center",
    media: "Accommodation media",
  },
  ar: {
    title: "مساحة عمل الفندق",
    description: "انتقل مباشرة إلى قسم العمل الخاص بهذا العقار.",
    today: "نظرة اليوم",
    guestRequests: "طلبات الضيوف",
    reception: "إعداد طلبات الضيوف",
    drafts: "مسودات الإقامة",
    rooms: "الغرف والأسعار والمخزون",
    reservations: "مركز الحجوزات",
    media: "وسائط الإقامة",
  },
} as const;

export function HotelWorkspaceNavigation({
  locale,
  organizationId,
  propertyId,
}: {
  locale: string;
  organizationId: string;
  propertyId: string;
}) {
  const language = locale === "en" || locale === "ar" ? locale : "fa";
  const text = labels[language];
  const base = `/${locale}/dashboard/hotel-operations/${encodeURIComponent(organizationId)}/${encodeURIComponent(propertyId)}`;
  const shortcuts = [
    { href: "#hotel-daily-operations", label: text.today },
    { href: "#hotel-stay-requests", label: text.guestRequests },
    { href: "#hotel-request-reception", label: text.reception },
    { href: "#hotel-draft-accommodations", label: text.drafts },
    { href: "#hotel-operational-workspace", label: text.rooms },
  ];

  return (
    <nav aria-label={text.title} dir={language === "en" ? "ltr" : "rtl"} className="space-y-3 rounded-xl border bg-card p-4">
      <div>
        <h1 className="text-lg font-semibold">{text.title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{text.description}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {shortcuts.map((shortcut) => (
          <Link
            key={shortcut.href}
            href={shortcut.href}
            className="inline-flex min-h-11 items-center rounded-md border bg-background px-3 py-2 text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {shortcut.label}
          </Link>
        ))}
        <Link
          href={`${base}/reservations`}
          className="inline-flex min-h-11 items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {text.reservations}
        </Link>
        <Link
          href={`${base}/media`}
          className="inline-flex min-h-11 items-center rounded-md border bg-background px-3 py-2 text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {text.media}
        </Link>
      </div>
    </nav>
  );
}
