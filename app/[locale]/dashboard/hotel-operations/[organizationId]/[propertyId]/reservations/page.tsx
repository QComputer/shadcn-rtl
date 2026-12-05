import { notFound, redirect } from "next/navigation";
import { HotelPropertyWorkspaceHeader, type HotelWorkspaceProperty } from "@/components/hotel-operations/hotel-property-workspace";
import { HotelTransferInstructionsEditor } from "@/components/hotel-operations/hotel-offline-policy-settings";
import { HotelOperationalReservations } from "@/components/hotel-operations/hotel-operational-reservations";
import { HotelReservationOccupancyCalendar } from "@/components/hotel-operations/hotel-reservation-occupancy-calendar";
import { auth } from "@/lib/auth";
import { getHotelReservationCenterContext } from "@/lib/hotel/management/hotel-operations-dashboard-context.server";
import { getHotelWorkspacePageContext } from "@/lib/hotel/dashboard/workspace-page-context.server";
import { HotelDashboardPropertiesService } from "@/lib/hotel/management/hotel-dashboard-properties.service";

const intro = {
  fa: "ورود و خروج امروز، وضعیت اتاق‌ها و رزروهای هتل را از یک صفحه مدیریت کنید.",
  en: "Manage today's arrivals and departures, room occupancy, and hotel reservations in one place.",
  ar: "أدر وصول اليوم ومغادرته وإشغال الغرف والحجوزات من مكان واحد.",
} as const;

const staffReceptionScope = {
  fa: "پذیرش کارکنان می‌تواند از صف روزانه اتاق تخصیص دهد و ورود یا خروج استاندارد را ثبت کند. تغییر اقامت، جابه‌جایی، لغو و مدیریت رزرو در دسترس مدیر است.",
  en: "Staff reception can assign rooms and record standard check-in or check-out from the daily queues. Stay changes, room moves, cancellations and reservation management remain manager-only.",
  ar: "يمكن لموظفي الاستقبال تخصيص الغرف وتسجيل الوصول أو المغادرة القياسية من القوائم اليومية. تظل تعديلات الإقامة ونقل الغرف والإلغاء وإدارة الحجوزات للمدير فقط.",
} as const;

export default async function HotelReservationCenterPage({ params }: { params: Promise<{ locale: string; organizationId: string; propertyId: string }> }) {
  const { locale, organizationId, propertyId } = await params;
  const session = await auth();
  if (!session?.user?.id || !session.user.role) redirect(`/${locale}/login?callbackUrl=${encodeURIComponent(`/${locale}/dashboard/hotel-operations/${organizationId}/${propertyId}/reservations`)}`);
  const access = await getHotelReservationCenterContext({ userId: session.user.id, sessionOrganizationId: session.user.organizationId, sessionRole: session.user.role, organizationId, propertyId });
  if (!access) notFound();

  let organization: { id: string; name: string };
  let property: HotelWorkspaceProperty;
  let properties: HotelWorkspaceProperty[];
  let effectiveRole: "ADMIN" | "MANAGER" | "STAFF" | "SUPER_ADMIN";
  if (access.role === "STAFF") {
    const selector = await new HotelDashboardPropertiesService().listForStaff({
      actor: { userId: session.user.id, role: access.role, globalRole: session.user.role, organizationId: session.user.organizationId },
      organizationId,
    });
    organization = selector.scope.organization;
    effectiveRole = selector.scope.organization.effectiveRole;
    properties = selector.scope.properties.map(({ id, name, environment }) => ({ id, name, environment }));
    const selected = properties.find((item) => item.id === propertyId);
    if (!selected) notFound();
    property = selected;
  } else {
    const context = await getHotelWorkspacePageContext({ locale, organizationId, propertyId, surface: "operations" });
    organization = context.organization;
    effectiveRole = context.organization.role;
    properties = context.properties;
    const selected = properties.find((item) => item.id === propertyId);
    if (!selected) notFound();
    property = selected;
  }

  const direction = locale === "en" ? "ltr" : "rtl";
  const translatedIntro = intro[locale as keyof typeof intro] ?? intro.fa;
  const translatedStaffScope = staffReceptionScope[locale as keyof typeof staffReceptionScope] ?? staffReceptionScope.fa;
  return <main className="mx-auto min-w-0 w-full max-w-[1600px] space-y-5 p-3 sm:p-6 [overflow-wrap:anywhere]" dir={direction}>
    <HotelPropertyWorkspaceHeader locale={locale} organization={organization} property={property} properties={properties} section="reservations" effectiveRole={effectiveRole} />
    <p className="text-sm text-muted-foreground">{translatedIntro}</p>
    {effectiveRole === "STAFF" ? <p role="status" className="rounded-md border bg-muted/40 p-3 text-sm text-muted-foreground">{translatedStaffScope}</p> : null}
    <HotelOperationalReservations key={`${organizationId}:${propertyId}:${session.user.id}`} organizationId={organizationId} propertyId={propertyId} locale={locale} mode="reception" canConfigure={effectiveRole === "ADMIN" || effectiveRole === "SUPER_ADMIN"} canOperate={effectiveRole !== "STAFF"} centerMode staffReceptionOnly={effectiveRole === "STAFF"} propertyTimezone={access.property.timezone} />
    {effectiveRole === "ADMIN" || effectiveRole === "MANAGER" ? <HotelTransferInstructionsEditor key={`${organizationId}:${propertyId}:${session.user.id}`} organizationId={organizationId} propertyId={propertyId} locale={locale} apiWired /> : null}
    <HotelReservationOccupancyCalendar key={`${organizationId}:${propertyId}:${session.user.id}`} organizationId={organizationId} propertyId={propertyId} propertyTimezone={access.property.timezone} locale={locale} />
  </main>;
}
