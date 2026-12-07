import type { DashboardNavigationKey } from "@/lib/dashboard/navigation-policy";

export type HotelWorkspaceSection =
  | "operations"
  | "website"
  | "today"
  | "guestRequests"
  | "requestSettings"
  | "drafts"
  | "rooms"
<<<<<<< HEAD
  | "accommodationTypes"
  | "accommodationUnits"
  | "accommodationRates"
  | "accommodationInventory"
=======
  | "media"
>>>>>>> 900891b9 (Fix: add Hotel Operations navigation item for room/suite media management)
  | "reservations"
  | "websiteRequests";

const SECTION_ROUTES: Record<HotelWorkspaceSection, { root: "hotel-operations" | "hotel-website"; suffix: string }> = {
  operations: { root: "hotel-operations", suffix: "" },
  website: { root: "hotel-website", suffix: "" },
  today: { root: "hotel-operations", suffix: "/today" },
  guestRequests: { root: "hotel-operations", suffix: "/guest-requests" },
  requestSettings: { root: "hotel-operations", suffix: "/request-settings" },
<<<<<<< HEAD
  drafts: { root: "hotel-operations", suffix: "/accommodations/units" },
  rooms: { root: "hotel-operations", suffix: "/accommodations/units" },
  accommodationTypes: { root: "hotel-operations", suffix: "/accommodations/types" },
  accommodationUnits: { root: "hotel-operations", suffix: "/accommodations/units" },
  accommodationRates: { root: "hotel-operations", suffix: "/accommodations/rates" },
  accommodationInventory: { root: "hotel-operations", suffix: "/accommodations/inventory" },
=======
  drafts: { root: "hotel-operations", suffix: "/accommodation-drafts" },
  rooms: { root: "hotel-operations", suffix: "/rooms" },
  media: { root: "hotel-operations", suffix: "/media" },
>>>>>>> 900891b9 (Fix: add Hotel Operations navigation item for room/suite media management)
  reservations: { root: "hotel-operations", suffix: "/reservations" },
  websiteRequests: { root: "hotel-website", suffix: "/requests" },
};

const SIDEBAR_SECTIONS: Partial<Record<DashboardNavigationKey, HotelWorkspaceSection>> = {
  hotelOperations: "operations",
  hotelWebsite: "website",
  hotelToday: "today",
  hotelGuestRequests: "guestRequests",
  hotelRequestSettings: "requestSettings",
<<<<<<< HEAD
  hotelDrafts: "accommodationUnits",
  hotelRooms: "accommodationTypes",
=======
  hotelDrafts: "drafts",
  hotelRooms: "rooms",
  hotelRoomMedia: "media",
>>>>>>> 900891b9 (Fix: add Hotel Operations navigation item for room/suite media management)
  hotelReservations: "reservations",
};

export function hotelWorkspaceSectionHref(locale: string, organizationId: string, propertyId: string, section: HotelWorkspaceSection): string {
  const route = SECTION_ROUTES[section];
  return `/${locale}/dashboard/${route.root}/${encodeURIComponent(organizationId)}/${encodeURIComponent(propertyId)}${route.suffix}`;
}

export function parseHotelWorkspaceScope(pathname: string | null, locale: string) {
  const parts = pathname?.split("/").filter(Boolean) ?? [];
  if (parts[0] !== locale || parts[1] !== "dashboard") return null;
  const root = parts[2];
  if ((root !== "hotel-operations" && root !== "hotel-website") || parts.length < 5) return null;
  const decodeSegment = (segment: string) => {
    try { return decodeURIComponent(segment); } catch { return segment; }
  };
  return { root, organizationId: decodeSegment(parts[3]!), propertyId: decodeSegment(parts[4]!) };
}

export function hotelWorkspaceSidebarHref(pathname: string | null, locale: string, key: DashboardNavigationKey, fallbackHref: string): string {
  const scope = parseHotelWorkspaceScope(pathname, locale);
  const targetSection = SIDEBAR_SECTIONS[key];
  if (!scope || !targetSection) return `/${locale}/dashboard${fallbackHref}`;
  return hotelWorkspaceSectionHref(locale, scope.organizationId, scope.propertyId, targetSection);
}

export function isHotelWorkspaceSidebarItemActive(pathname: string | null, locale: string, key: DashboardNavigationKey): boolean {
  const scope = parseHotelWorkspaceScope(pathname, locale);
  const targetSection = SIDEBAR_SECTIONS[key];
  if (!scope || !targetSection) return false;
  const route = SECTION_ROUTES[targetSection];
  const normalizedPath = pathname?.replace(/\/+$/, "") ?? "";
  const base = `/${locale}/dashboard/${scope.root}/${encodeURIComponent(scope.organizationId)}/${encodeURIComponent(scope.propertyId)}`;
  const suffix = normalizedPath.slice(base.length);
  if (key === "hotelGuestRequests") {
    return (scope.root === "hotel-operations" && suffix === "/guest-requests")
      || (scope.root === "hotel-website" && suffix === "/requests");
  }
  if (key === "hotelRooms") return scope.root === "hotel-operations" && suffix === "/accommodations/types";
  if (key === "hotelDrafts") return scope.root === "hotel-operations" && suffix === "/accommodations/units";
  if (key === "hotelOperations") return scope.root === route.root && suffix === "";
  if (key === "hotelWebsite") return scope.root === route.root && (suffix === "" || suffix.startsWith("/preview/"));
  return scope.root === route.root && suffix === route.suffix;
}

