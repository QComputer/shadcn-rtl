import { redirect } from "next/navigation";
import { requireAuthSession } from "@/lib/api-guards";
import { supportedLocales, type SupportedLocale } from "@/lib/i18n";
import { requireTenantContext } from "@/lib/tenant-context";

function validateLocale(locale: string): SupportedLocale {
  return supportedLocales.includes(locale as SupportedLocale) ? (locale as SupportedLocale) : "fa";
}

export default async function OrganizationIntegrationsRedirectPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale: rawLocale, id } = await params;
  const locale = validateLocale(rawLocale);
  const session = await requireAuthSession().catch(() => null);

  if (!session?.user?.id || !session.user.role) {
    redirect(`/${locale}/login?callbackUrl=${encodeURIComponent(`/${locale}/dashboard/organizations/${id}/integrations/inoti`)}`);
  }
  if (session.user.role !== "SUPER_ADMIN") {
    let allowed = false;
    try {
      await requireTenantContext(session, id, ["ADMIN", "MANAGER"]);
      allowed = true;
    } catch {
      allowed = false;
    }
    if (!allowed) redirect(`/${locale}/dashboard`);
    redirect(`/${locale}/dashboard/organizations/${id}/integrations/credentials`);
  }

  redirect(`/${locale}/dashboard/organizations/${id}/integrations/inoti`);
}
