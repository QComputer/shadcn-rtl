export type HotelStaffDashboardProperty = {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  environment: "OPERATIONS" | "TRAINING";
  environmentSource: "EXISTING_DEMO_MARKER" | "ACTIVE_PROPERTY_DEFAULT";
};

export type HotelStaffDashboardPropertiesResponse = {
  contractVersion: 1;
  scope: {
    organization: {
      id: string;
      name: string;
      vertical: "HOTEL";
      effectiveRole: "STAFF";
      activeCapabilities: string[];
    };
    properties: HotelStaffDashboardProperty[];
  };
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readHotelStaffDashboardProperties(
  value: unknown,
  organizationId: string,
): HotelStaffDashboardPropertiesResponse | null {
  if (!isRecord(value) || value.contractVersion !== 1 || !isRecord(value.scope)) return null;
  const { organization, properties } = value.scope;
  if (!isRecord(organization) || !Array.isArray(properties)) return null;
  if (organization.id !== organizationId || organization.vertical !== "HOTEL" || organization.effectiveRole !== "STAFF") return null;
  if (!Array.isArray(organization.activeCapabilities) || !organization.activeCapabilities.includes("HOTEL_BOOKING")) return null;

  const validProperties = properties.every((property) => isRecord(property)
    && typeof property.id === "string"
    && typeof property.name === "string"
    && typeof property.slug === "string"
    && typeof property.timezone === "string"
    && (property.environment === "OPERATIONS" || property.environment === "TRAINING")
    && (property.environmentSource === "EXISTING_DEMO_MARKER" || property.environmentSource === "ACTIVE_PROPERTY_DEFAULT"));
  if (!validProperties) return null;

  return value as HotelStaffDashboardPropertiesResponse;
}

export function selectHotelStaffDashboardProperty(
  properties: readonly HotelStaffDashboardProperty[],
  selectedPropertyId: string,
): HotelStaffDashboardProperty | null {
  if (!selectedPropertyId) return null;
  return properties.find((property) => property.id === selectedPropertyId) ?? null;
}
