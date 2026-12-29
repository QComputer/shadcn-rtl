import type { BusinessVertical } from "@/lib/business-verticals";

export const BUSINESS_ACTIVITIES = ["SHOP", "APPOINTMENT", "RESTAURANT", "HOTEL"] as const;
export type BusinessActivity = (typeof BUSINESS_ACTIVITIES)[number];
type OrganizationType = "SHOP" | "APPOINTMENT";
type BaseCapability = "SHOP" | "APPOINTMENT" | "HOTEL_WEBSITE";

/** UI presets use the existing organization types and explicit capabilities. */
export function businessActivityPreset(activity: BusinessActivity): {
  type: OrganizationType; vertical: BusinessVertical | null; capabilities: BaseCapability[];
} {
  switch (activity) {
    case "RESTAURANT": return { type: "SHOP", vertical: "RESTAURANT", capabilities: ["SHOP"] };
    case "HOTEL": return { type: "SHOP", vertical: "HOTEL", capabilities: ["HOTEL_WEBSITE"] };
    case "APPOINTMENT": return { type: "APPOINTMENT", vertical: null, capabilities: ["APPOINTMENT"] };
    case "SHOP": return { type: "SHOP", vertical: null, capabilities: ["SHOP"] };
  }
}

export function businessActivityFromConfiguration(type: OrganizationType | null, vertical: BusinessVertical | null): BusinessActivity | null {
  if (vertical === "RESTAURANT" || vertical === "HOTEL") return vertical;
  return type;
}
