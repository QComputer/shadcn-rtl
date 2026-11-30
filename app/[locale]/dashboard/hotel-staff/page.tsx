import { redirect } from "next/navigation";
import { HotelStaffDashboard } from "@/components/hotel-operations/hotel-staff-dashboard";
import { auth } from "@/lib/auth";

export default async function HotelStaffDashboardPage({ params }: { params: Promise<{ locale: string }> }) {
  const [{ locale }, session] = await Promise.all([params, auth()]);
  if (!session?.user?.id) redirect(`/${locale}/login?callbackUrl=${encodeURIComponent(`/${locale}/dashboard/hotel-staff`)}`);

  return <HotelStaffDashboard organizationId={session.user.organizationId ?? null} locale={locale} />;
}
