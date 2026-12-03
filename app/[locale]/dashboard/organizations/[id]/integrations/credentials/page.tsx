import { redirect } from "next/navigation";
import { requireAuthSession } from "@/lib/api-guards";
import { supportedLocales, type SupportedLocale } from "@/lib/i18n";
import { requireTenantContext } from "@/lib/tenant-context";
import { IntegrationCredentialsClient } from "./integration-credentials-client";

export const dynamic = "force-dynamic";

export default async function IntegrationCredentialsPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale: rawLocale, id } = await params;
  const locale: SupportedLocale = supportedLocales.includes(rawLocale as SupportedLocale) ? rawLocale as SupportedLocale : "fa";
  const session = await requireAuthSession().catch(() => null);
  if (!session?.user?.id || !session.user.role) redirect(`/${locale}/login?callbackUrl=${encodeURIComponent(`/${locale}/dashboard/organizations/${id}/integrations/credentials`)}`);
  try { await requireTenantContext(session, id, ["ADMIN", "MANAGER"]); }
  catch { redirect(`/${locale}/dashboard`); }
  return <IntegrationCredentialsClient locale={locale === "en" ? "en" : "fa"} organizationId={id} />;
}
