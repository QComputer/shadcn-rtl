import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { listHotelOperationsOrganizations } from "@/lib/hotel/management/hotel-operations-dashboard-context.server";
import { hotelWorkspacePropertiesFromAuthorizedContext } from "@/lib/hotel/dashboard/workspace-properties";

const labels = {
  fa: { title: "عملیات هتل", intro: "اتاق‌ها، نرخ‌ها و ظرفیت هر ملک را مدیریت کنید.", timezone: "منطقهٔ زمانی", open: "ورود به عملیات", reservations: "مرکز رزروها", empty: "ملک فعالی برای عملیات هتل در دسترس نیست.", demo: "دمو", training: "محیط آموزشی" },
  en: { title: "Hotel operations", intro: "Manage rooms, rates, and inventory for each property.", timezone: "Time zone", open: "Open operations", reservations: "Reservation center", empty: "No active Hotel properties are available for operations.", demo: "Demo", training: "Training" },
  ar: { title: "عمليات الفندق", intro: "أدر الغرف والأسعار والمخزون لكل عقار.", timezone: "المنطقة الزمنية", open: "فتح العمليات", reservations: "مركز الحجوزات", empty: "لا توجد عقارات فندقية نشطة متاحة.", demo: "تجريبي", training: "تدريب" },
} as const;

export default async function HotelOperationsDashboardPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ organizationId?: string | string[] }> }) {
  const [{ locale }, query, session] = await Promise.all([params, searchParams, auth()]);
  if (!session?.user?.id || !session.user.role) redirect(`/${locale}/login?callbackUrl=${encodeURIComponent(`/${locale}/dashboard/hotel-operations`)}`);
  const requestedOrganizationId = Array.isArray(query.organizationId) ? query.organizationId[0] : query.organizationId;
  const organizations = await listHotelOperationsOrganizations({ userId: session.user.id, sessionOrganizationId: session.user.organizationId, sessionRole: session.user.role, requestedOrganizationId });
  if (organizations.length === 0 && session.user.role !== "SUPER_ADMIN") redirect(`/${locale}/dashboard`);
  const text = labels[locale as keyof typeof labels] ?? labels.fa;
  const rtl = locale === "fa" || locale === "ar";
  return <main className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6" dir={rtl ? "rtl" : "ltr"}>
    <header className="space-y-2"><h1 className="text-2xl font-bold">{text.title}</h1><p className="text-sm text-muted-foreground">{text.intro}</p></header>
    {organizations.length === 0 ? <p className="rounded-lg border bg-card p-5 text-sm">{text.empty}</p> : organizations.map((organization) => {
      const workspaceProperties = hotelWorkspacePropertiesFromAuthorizedContext(organization.slug, organization.properties);
      return <section key={organization.id} className="space-y-3 rounded-xl border bg-card p-4 sm:p-5">
        <h2 className="text-lg font-semibold">{organization.name}</h2>
        {organization.properties.length === 0 ? <p className="text-sm text-muted-foreground">{text.empty}</p> : <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{organization.properties.map((property) => {
          const workspaceProperty = workspaceProperties.find((item) => item.id === property.id)!;
          const name = workspaceProperty.environment === "TRAINING" ? text.demo : property.name;
          return <li key={property.id} className="flex flex-col gap-3 rounded-lg border bg-background p-4">
            <div className="min-w-0 space-y-1"><h3 className="break-words font-medium">{name}{workspaceProperty.environment === "TRAINING" ? <span className="ms-2 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-xs">{text.training}</span> : null}</h3><p className="text-sm text-muted-foreground">{text.timezone} <bdi>{property.timezone}</bdi></p></div>
            <div className="mt-auto flex flex-wrap gap-2"><Link aria-label={`${text.open} · ${name}`} className="inline-flex min-h-10 items-center rounded-md border px-3 text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" href={`/${locale}/dashboard/hotel-operations/${encodeURIComponent(organization.id)}/${encodeURIComponent(property.id)}`}>{text.open}</Link><Link aria-label={`${text.reservations} · ${name}`} className="inline-flex min-h-10 items-center rounded-md bg-primary px-3 text-sm text-primary-foreground hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" href={`/${locale}/dashboard/hotel-operations/${encodeURIComponent(organization.id)}/${encodeURIComponent(property.id)}/reservations`}>{text.reservations}</Link></div>
          </li>;
        })}</ul>}
      </section>;
    })}
  </main>;
}
