import { DAMOON_DEMO_BOOKING, isDamoonDemoOrganizationSlug } from "@/lib/hotel/services/damoon-demo-booking";

export type HotelWorkspaceProperty = {
  id: string;
  name: string;
  environment: "OPERATIONS" | "TRAINING";
  environmentSource?: "EXISTING_DEMO_MARKER" | "ACTIVE_PROPERTY_DEFAULT";
};

export type HotelWorkspaceSelectorResponse = {
  contractVersion: 1;
  scope: {
    organization: {
      id: string;
      name: string;
      vertical: "HOTEL";
      effectiveRole: "ADMIN" | "MANAGER" | "STAFF" | "SUPER_ADMIN";
      activeCapabilities: string[];
    };
    properties: Array<HotelWorkspaceProperty & { slug: string; timezone: string; environmentSource: "EXISTING_DEMO_MARKER" | "ACTIVE_PROPERTY_DEFAULT" }>;
  };
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Validate an authorized selector response before it replaces page-scoped fallback data. */
export function readHotelWorkspaceSelectorResponse(
  value: unknown,
  expected: { organizationId: string; organizationName: string; propertyId: string; role: string; capability: "HOTEL_BOOKING" | "HOTEL_WEBSITE" },
): HotelWorkspaceSelectorResponse | null {
  if (!isRecord(value) || value.contractVersion !== 1 || !isRecord(value.scope)) return null;
  const organization = value.scope.organization;
  const properties = value.scope.properties;
  if (!isRecord(organization) || !Array.isArray(properties)) return null;
  if (organization.id !== expected.organizationId || organization.name !== expected.organizationName || organization.vertical !== "HOTEL" || organization.effectiveRole !== expected.role) return null;
  if (!Array.isArray(organization.activeCapabilities)
    || !organization.activeCapabilities.every((capability) => typeof capability === "string")
    || !organization.activeCapabilities.includes(expected.capability)) return null;
  const validProperties = properties.every((property) => isRecord(property)
    && typeof property.id === "string"
    && property.id.length > 0
    && typeof property.name === "string"
    && property.name.length > 0
    && typeof property.slug === "string"
    && property.slug.length > 0
    && typeof property.timezone === "string"
    && property.timezone.length > 0
    && (property.environment === "OPERATIONS" || property.environment === "TRAINING")
    && (property.environmentSource === "EXISTING_DEMO_MARKER" || property.environmentSource === "ACTIVE_PROPERTY_DEFAULT")
    && ((property.environment === "TRAINING") === (property.environmentSource === "EXISTING_DEMO_MARKER")));
  if (!validProperties) return null;
  const propertyIds = properties.map((property) => (property as Record<string, unknown>).id as string);
  if (new Set(propertyIds).size !== propertyIds.length || !propertyIds.includes(expected.propertyId)) return null;
  return value as HotelWorkspaceSelectorResponse;
}

type AuthorizedProperty = { id: string; name: string; slug: string };

/**
 * Initial server-authorized fallback for the shared switcher. It uses the
 * existing explicit demo marker only; display names never establish training.
 */
export function hotelWorkspacePropertiesFromAuthorizedContext(
  organizationSlug: string,
  properties: readonly AuthorizedProperty[],
): HotelWorkspaceProperty[] {
  const isDamoonOrganization = isDamoonDemoOrganizationSlug(organizationSlug);
  return properties.map((property) => {
    const isTraining = isDamoonOrganization && property.slug === DAMOON_DEMO_BOOKING.propertySlug;
    return {
      id: property.id,
      name: property.name,
      environment: isTraining ? "TRAINING" : "OPERATIONS",
      environmentSource: isTraining ? "EXISTING_DEMO_MARKER" : "ACTIVE_PROPERTY_DEFAULT",
    };
  });
}
