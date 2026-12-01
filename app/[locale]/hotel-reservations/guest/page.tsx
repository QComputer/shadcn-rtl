import { headers } from "next/headers";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { HotelGuestHome } from "@/components/customer/hotel-guest-home";
import { auth } from "@/lib/auth";
import { resolveCustomerAuthContext } from "@/lib/customer-auth/context.server";
import { guestClaimHttpEnabled } from "@/lib/customer-auth/guest-claim-http.contract";
import { resolveHotelTenantForHost } from "@/lib/hotel/services/hotel-publication.service";
import { resolveTenantPwaRequestContext } from "@/lib/tenant-pwa-context.server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function HotelGuestHomePage({ params, searchParams }: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ brand?: string | string[] }>;
}) {
  const [{ locale }, search, requestHeaders, session] = await Promise.all([params, searchParams, headers(), auth()]);
  const host = requestHeaders.get("host");
  const [tenant, pwaContext] = await Promise.all([
    resolveHotelTenantForHost(host),
    resolveTenantPwaRequestContext(requestHeaders).catch(() => ({ kind: "unknown" as const })),
  ]);
  if (!tenant) notFound();

  let customerSlug: string | null = null;
  if (session?.user?.id && session.user.role === "CUSTOMER" && !session.user.isTeamMember &&
      session.user.phoneSessionId && session.user.customerOrigin && session.user.organizationId === tenant.organizationId) {
    const context = await resolveCustomerAuthContext(new Request(new URL("/", session.user.customerOrigin), { headers: requestHeaders }));
    if (context && context.organizationId === tenant.organizationId && context.origin === session.user.customerOrigin) {
      customerSlug = context.slug;
    }
  }

  return <HotelGuestHome
    locale={locale}
    customerSlug={customerSlug}
    claimEnabled={Boolean(customerSlug && guestClaimHttpEnabled() && process.env.HOTEL_GUEST_RESERVATION_CLAIM_ENABLED === "1")}
    brandColor={pwaContext.kind === "tenant" ? pwaContext.branding.themeColor : null}
    brandName={pwaContext.kind === "tenant" ? pwaContext.branding.displayName : null}
    brandDirection={search.brand === "A" || search.brand === "D" ? search.brand : null}
  />;
}
