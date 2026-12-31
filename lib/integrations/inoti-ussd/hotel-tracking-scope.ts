type HotelPropertyScopeWhere = {
  organizationId?: string;
  slug?: string;
  isActive: true;
  deletedAt: null;
  organization?: { isActive: true; deletedAt: null; isPlatformOwner: false };
};

export type HotelTrackingScope = {
  organizationId: string;
  isPlatformOwner?: boolean;
};

const propertySlugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Build the property scope for USSD hotel tracking. The platform-owner USSD
 * integration serves every active tenant, so its default scope covers all
 * active tenant hotel properties; code plus caller-phone ownership disambiguates
 * matches. A tenant-scoped integration remains limited to its own organization.
 * An explicitly configured property slug narrows the scope on either path.
 * Malformed configuration fails closed by returning null.
 */
export function buildHotelTrackingPropertyWhere(
  scopeOrOrganizationId: HotelTrackingScope | string,
  configuredSlug: string | undefined = process.env.INOTI_USSD_HOTEL_PROPERTY_SLUG,
): HotelPropertyScopeWhere | null {
  const scope: HotelTrackingScope = typeof scopeOrOrganizationId === "string"
    ? { organizationId: scopeOrOrganizationId }
    : scopeOrOrganizationId;
  const slug = configuredSlug?.trim() ?? "";
  if (slug && !propertySlugPattern.test(slug)) return null;
  if (scope.isPlatformOwner) {
    return {
      ...(slug ? { slug } : {}),
      isActive: true,
      deletedAt: null,
      organization: { isActive: true, deletedAt: null, isPlatformOwner: false },
    };
  }
  return {
    organizationId: scope.organizationId,
    ...(slug ? { slug } : {}),
    isActive: true,
    deletedAt: null,
  };
}
