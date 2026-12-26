import { headers } from "next/headers";
import { CustomerPhoneLogin } from "@/components/auth/customer-phone-login";
import { ProgressiveCustomerPhoneLogin } from "@/components/auth/progressive-customer-phone-login";
import { UssdOtpLogin } from "@/components/auth/ussd-otp-login";
import { progressiveCustomerEnrollmentEnabled } from "@/lib/customer-auth/progressive-contract";
import { safeCustomerPhoneLoginCallback } from "@/lib/customer-auth/phone-login-callback";
import { normalizeDomainHost } from "@/lib/custom-domain-routing";
import { prisma } from "@/lib/db";

type PageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ organization?: string | string[]; callbackUrl?: string | string[] }>;
};

export default async function CustomerPhoneLoginPage({ params, searchParams }: PageProps) {
  const [{ locale }, query] = await Promise.all([params, searchParams]);
  let organizationHint = typeof query.organization === "string" ? query.organization : undefined;
  const callbackUrl = safeCustomerPhoneLoginCallback(query.callbackUrl, locale, "https://same-origin.invalid", "") || undefined;
  if (!organizationHint && callbackUrl) {
    try { organizationHint = new URL(callbackUrl, "https://same-origin.invalid").searchParams.get("organization") ?? undefined; } catch { /* ignore malformed callback context */ }
  }
  if (!organizationHint) {
    try {
      const host = (await headers()).get("host") ?? "";
      const normalized = normalizeDomainHost(host);
      const route = await prisma.organizationDomain.findFirst({
        where: { normalizedDomain: normalized, status: "ACTIVE", deletedAt: null },
        select: { organization: { select: { id: true, slug: true } } },
      });
      if (route) organizationHint = route.organization.slug;
    } catch { /* ignore */ }
  }

  // Progressive enrollment disabled — always use USSD OTP login
  // if (progressiveCustomerEnrollmentEnabled()) {
  //   return <ProgressiveCustomerPhoneLogin key={`${locale}:${organizationHint ?? ""}`} locale={locale} organizationHint={organizationHint} callbackUrl={callbackUrl} />;
  // }

  let organization = null;
  let dialPath: string | null = null;
  if (organizationHint) {
    organization = await prisma.organization.findFirst({
      where: { slug: organizationHint, isActive: true, deletedAt: null },
      select: { id: true, slug: true, name: true, logo: true },
    });
    if (organization) {
      const route = await prisma.customerUssdEnrollmentRoute.findFirst({
        where: { organizationId: organization.id, enabled: true },
        select: { dialPath: true },
      });
      dialPath = route?.dialPath ?? null;
    }
  }

  return <UssdOtpLogin locale={locale} organization={organization} callbackUrl={callbackUrl} dialPath={dialPath} />;
}
