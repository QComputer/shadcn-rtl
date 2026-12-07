import {
  requiredCapabilityForDashboardRoute,
  requiredCapabilityForNavigation,
  type BusinessCapability,
} from "@/lib/business-capability-registry"

export const DASHBOARD_ROLES = ["SUPER_ADMIN", "ADMIN", "MANAGER", "STAFF", "DRIVER", "USER"] as const

export type DashboardRole = (typeof DASHBOARD_ROLES)[number]

export type SidebarRoleContext = {
  role?: string | null
  organizationRole?: string | null
  organizationMembershipRole?: string | null
  membershipRole?: string | null
}

export type DashboardNavigationKey =
  | "overview"
  | "notifications"
  | "notificationOperations"
  | "appointments"
  | "calendar"
  | "orders"
  | "driverOrders"
  | "products"
  | "retailOrders"
  | "retailAnalytics"
  | "retailCatalog"
  | "retailDiscounts"
  | "retailPaymentSettings"
  | "retailPaymentReports"
  | "productCategories"
  | "services"
  | "serviceCategories"
  | "members"
  | "customerClub"
  | "imports"
  | "exports"
  | "creativeStudio"
  | "businessActivation"
  | "reputation"
  | "settings"
  | "organizationSettings"
  | "qrcode"
  | "organizations"
  | "shopDomains"
  | "users"
  | "requestDemoLeads"
  | "tenantProvisioning"
  | "businessAcquisition"
  | "websiteStudio"
  | "hotelWebsite"
  | "hotelOperations"
  | "hotelToday"
  | "hotelGuestRequests"
  | "hotelRequestSettings"
  | "hotelDrafts"
  | "hotelRooms"
  | "hotelReservations"
  | "hotelRoomMedia"
  | "hotelStaffOverview"
  | "pilots"

export type DashboardNavigationGroupKey = "operations" | "hotel" | "catalog" | "teamAndSettings" | "platformAdmin"

export const DASHBOARD_NAVIGATION_ITEMS = {
  overview: "",
  notifications: "/notifications",
  notificationOperations: "/notification-operations",
  appointments: "/appointments",
  calendar: "/calendar",
  orders: "/orders",
  driverOrders: "/driver-orders",
  products: "/products",
  retailOrders: "/retail-orders",
  retailAnalytics: "/retail-analytics",
  retailCatalog: "/retail-catalog",
  retailDiscounts: "/retail-discounts",
  retailPaymentSettings: "/retail-payment-settings",
  retailPaymentReports: "/retail-payment-reports",
  productCategories: "/product-categories",
  services: "/services",
  serviceCategories: "/service-categories",
  members: "/members",
  customerClub: "/customer-club",
  imports: "/imports",
  exports: "/exports",
  creativeStudio: "/creative-studio",
  businessActivation: "/business-activation",
  reputation: "/reputation",
  settings: "/settings",
  organizationSettings: "/settings/organization",
  qrcode: "/qrcode",
  organizations: "/organizations",
  shopDomains: "/shop-domains",
  users: "/users",
  requestDemoLeads: "/request-demo-leads",
  tenantProvisioning: "/tenant-provisioning",
  businessAcquisition: "/business-acquisition",
  websiteStudio: "/website-studio",
  hotelWebsite: "/hotel-website",
  hotelOperations: "/hotel-operations",
  hotelToday: "/hotel-operations",
  hotelGuestRequests: "/hotel-operations",
  hotelRequestSettings: "/hotel-operations",
  hotelDrafts: "/hotel-operations",
  hotelRooms: "/hotel-operations",
  hotelReservations: "/hotel-operations",
  hotelRoomMedia: "/hotel-operations",
  hotelStaffOverview: "/hotel-staff",
  pilots: "/pilots",
} as const satisfies Record<DashboardNavigationKey, string>

export const DASHBOARD_NAVIGATION_GROUPS = [
  {
    key: "operations",
    items: ["overview", "notifications", "notificationOperations", "appointments", "calendar", "orders", "retailOrders", "retailAnalytics", "driverOrders"],
  },
  {
    key: "hotel",
    items: ["hotelStaffOverview", "hotelOperations", "hotelWebsite", "hotelToday", "hotelGuestRequests", "hotelRequestSettings", "hotelDrafts", "hotelRooms", "hotelReservations", "hotelRoomMedia"],
  },
  {
    key: "catalog",
    items: ["products", "retailCatalog", "retailDiscounts", "productCategories", "services", "serviceCategories"],
  },
  {
    key: "teamAndSettings",
    items: ["businessActivation", "reputation", "websiteStudio", "retailPaymentSettings", "retailPaymentReports", "members", "customerClub", "imports", "exports", "creativeStudio", "settings", "organizationSettings", "qrcode"],
  },
  {
    key: "platformAdmin",
    items: ["organizations", "shopDomains", "users", "requestDemoLeads", "tenantProvisioning", "businessAcquisition", "pilots"],
  },
] as const satisfies readonly { key: DashboardNavigationGroupKey; items: readonly DashboardNavigationKey[] }[]

const ALL_OPERATIONS_ROLES = ["SUPER_ADMIN", "ADMIN", "MANAGER", "STAFF"] as const satisfies readonly DashboardRole[]
const MANAGEMENT_ROLES = ["SUPER_ADMIN", "ADMIN", "MANAGER"] as const satisfies readonly DashboardRole[]
const ADMIN_MANAGER_ROLES = ["SUPER_ADMIN", "ADMIN", "MANAGER"] as const satisfies readonly DashboardRole[]

export const ROLE_NAVIGATION_POLICY = {
  overview: ["SUPER_ADMIN", "ADMIN", "MANAGER", "STAFF", "DRIVER", "USER"],
  notifications: ["SUPER_ADMIN", "ADMIN", "MANAGER", "STAFF", "DRIVER", "USER"],
  notificationOperations: ALL_OPERATIONS_ROLES,
  appointments: ALL_OPERATIONS_ROLES,
  calendar: ALL_OPERATIONS_ROLES,
  orders: ALL_OPERATIONS_ROLES,
  driverOrders: ["SUPER_ADMIN", "ADMIN", "MANAGER", "DRIVER"],
  products: ALL_OPERATIONS_ROLES,
  retailOrders: ADMIN_MANAGER_ROLES,
  retailAnalytics: ADMIN_MANAGER_ROLES,
  retailCatalog: ADMIN_MANAGER_ROLES,
  retailDiscounts: ADMIN_MANAGER_ROLES,
  retailPaymentSettings: ADMIN_MANAGER_ROLES,
  retailPaymentReports: ADMIN_MANAGER_ROLES,
  productCategories: ADMIN_MANAGER_ROLES,
  services: ALL_OPERATIONS_ROLES,
  serviceCategories: ADMIN_MANAGER_ROLES,
  members: MANAGEMENT_ROLES,
  customerClub: MANAGEMENT_ROLES,
  imports: MANAGEMENT_ROLES,
  exports: MANAGEMENT_ROLES,
  creativeStudio: MANAGEMENT_ROLES,
  businessActivation: MANAGEMENT_ROLES,
  reputation: MANAGEMENT_ROLES,
  settings: MANAGEMENT_ROLES,
  organizationSettings: MANAGEMENT_ROLES,
  qrcode: MANAGEMENT_ROLES,
  organizations: ["SUPER_ADMIN"],
  shopDomains: ["SUPER_ADMIN"],
  users: ["SUPER_ADMIN"],
  requestDemoLeads: ["SUPER_ADMIN"],
  tenantProvisioning: ["SUPER_ADMIN"],
  businessAcquisition: ["SUPER_ADMIN"],
  websiteStudio: MANAGEMENT_ROLES,
  hotelWebsite: MANAGEMENT_ROLES,
  hotelOperations: MANAGEMENT_ROLES,
  hotelToday: MANAGEMENT_ROLES,
  hotelGuestRequests: MANAGEMENT_ROLES,
  hotelRequestSettings: MANAGEMENT_ROLES,
  hotelDrafts: MANAGEMENT_ROLES,
  hotelRooms: MANAGEMENT_ROLES,
  hotelReservations: ["SUPER_ADMIN", "ADMIN", "MANAGER", "STAFF"],
  hotelRoomMedia: MANAGEMENT_ROLES,
  hotelStaffOverview: ["STAFF"],
  pilots: ["SUPER_ADMIN"],
} as const satisfies Record<DashboardNavigationKey, readonly DashboardRole[]>

export const DASHBOARD_ROUTE_POLICY = {
  "": ROLE_NAVIGATION_POLICY.overview,
  "/notifications": ROLE_NAVIGATION_POLICY.notifications,
  "/notification-operations": ROLE_NAVIGATION_POLICY.notificationOperations,
  "/appointments": ROLE_NAVIGATION_POLICY.appointments,
  "/appointments/[id]": ROLE_NAVIGATION_POLICY.appointments,
  "/appointments/[id]/edit": ROLE_NAVIGATION_POLICY.appointments,
  "/calendar": ROLE_NAVIGATION_POLICY.calendar,
  "/orders": ROLE_NAVIGATION_POLICY.orders,
  "/driver-orders": ROLE_NAVIGATION_POLICY.driverOrders,
  "/products": ROLE_NAVIGATION_POLICY.products,
  "/products/new": ROLE_NAVIGATION_POLICY.products,
  "/products/[id]": ROLE_NAVIGATION_POLICY.products,
  "/retail-orders": ROLE_NAVIGATION_POLICY.retailOrders,
  "/retail-analytics": ROLE_NAVIGATION_POLICY.retailAnalytics,
  "/retail-catalog": ROLE_NAVIGATION_POLICY.retailCatalog,
  "/retail-catalog/new": ROLE_NAVIGATION_POLICY.retailCatalog,
  "/retail-catalog/[productId]": ROLE_NAVIGATION_POLICY.retailCatalog,
  "/retail-discounts": ROLE_NAVIGATION_POLICY.retailDiscounts,
  "/retail-payment-settings": ROLE_NAVIGATION_POLICY.retailPaymentSettings,
  "/retail-payment-reports": ROLE_NAVIGATION_POLICY.retailPaymentReports,
  "/product-categories": ROLE_NAVIGATION_POLICY.productCategories,
  "/services": ROLE_NAVIGATION_POLICY.services,
  "/services/new": ROLE_NAVIGATION_POLICY.services,
  "/services/[id]": ROLE_NAVIGATION_POLICY.services,
  "/service-categories": ROLE_NAVIGATION_POLICY.serviceCategories,
  "/members": ROLE_NAVIGATION_POLICY.members,
  "/customer-club": ROLE_NAVIGATION_POLICY.customerClub,
  "/customer-club/members": ROLE_NAVIGATION_POLICY.customerClub,
  "/customer-club/segments": ROLE_NAVIGATION_POLICY.customerClub,
  "/customer-club/campaigns": ROLE_NAVIGATION_POLICY.customerClub,
  "/customer-club/campaigns/new": ROLE_NAVIGATION_POLICY.customerClub,
  "/customer-club/campaigns/[id]": ROLE_NAVIGATION_POLICY.customerClub,
  "/customer-club/loyalty": ROLE_NAVIGATION_POLICY.customerClub,
  "/customer-club/coupons": ROLE_NAVIGATION_POLICY.customerClub,
  "/customer-club/push": ROLE_NAVIGATION_POLICY.customerClub,
  "/imports": ROLE_NAVIGATION_POLICY.imports,
  "/exports": ROLE_NAVIGATION_POLICY.exports,
  "/creative-studio": ROLE_NAVIGATION_POLICY.creativeStudio,
  "/business-activation": ROLE_NAVIGATION_POLICY.businessActivation,
  "/reputation": ROLE_NAVIGATION_POLICY.reputation,
  "/settings": ROLE_NAVIGATION_POLICY.settings,
  "/settings/domains": ROLE_NAVIGATION_POLICY.settings,
  "/settings/organization": ROLE_NAVIGATION_POLICY.organizationSettings,
  "/qrcode": ROLE_NAVIGATION_POLICY.qrcode,
  "/organizations": ROLE_NAVIGATION_POLICY.organizations,
  "/organizations/new": ROLE_NAVIGATION_POLICY.organizations,
  "/organizations/[id]": ROLE_NAVIGATION_POLICY.organizations,
  "/organizations/[id]/integrations": ROLE_NAVIGATION_POLICY.organizations,
  "/organizations/[id]/integrations/inoti": ROLE_NAVIGATION_POLICY.organizations,
  "/platform": ROLE_NAVIGATION_POLICY.organizations,
  "/platform/inoti": ROLE_NAVIGATION_POLICY.organizations,
  "/shop-domains": ROLE_NAVIGATION_POLICY.shopDomains,
  "/users": ROLE_NAVIGATION_POLICY.users,
  "/request-demo-leads": ROLE_NAVIGATION_POLICY.requestDemoLeads,
  "/request-demo-leads/[leadId]/provisioning": ROLE_NAVIGATION_POLICY.tenantProvisioning,
  "/tenant-provisioning": ROLE_NAVIGATION_POLICY.tenantProvisioning,
  "/tenant-provisioning/[planId]": ROLE_NAVIGATION_POLICY.tenantProvisioning,
  "/business-acquisition": ROLE_NAVIGATION_POLICY.businessAcquisition,
  "/website-studio": ROLE_NAVIGATION_POLICY.websiteStudio,
  "/website-studio/[organizationId]": ROLE_NAVIGATION_POLICY.websiteStudio,
  "/website-studio/[organizationId]/preview/[revisionId]": ROLE_NAVIGATION_POLICY.websiteStudio,
  "/hotel-website": ROLE_NAVIGATION_POLICY.hotelWebsite,
  "/hotel-website/[organizationId]/[propertyId]": ROLE_NAVIGATION_POLICY.hotelWebsite,
  "/hotel-website/[organizationId]/[propertyId]/requests": ROLE_NAVIGATION_POLICY.hotelWebsite,
  "/hotel-website/[organizationId]/[propertyId]/preview/[revisionId]": ROLE_NAVIGATION_POLICY.hotelWebsite,
  "/hotel-operations": ROLE_NAVIGATION_POLICY.hotelOperations,
  "/hotel-operations/[organizationId]/[propertyId]": ROLE_NAVIGATION_POLICY.hotelOperations,
  "/hotel-operations/[organizationId]/[propertyId]/today": ROLE_NAVIGATION_POLICY.hotelToday,
  "/hotel-operations/[organizationId]/[propertyId]/guest-requests": ROLE_NAVIGATION_POLICY.hotelGuestRequests,
  "/hotel-operations/[organizationId]/[propertyId]/request-settings": ROLE_NAVIGATION_POLICY.hotelRequestSettings,
  "/hotel-operations/[organizationId]/[propertyId]/accommodation-drafts": ROLE_NAVIGATION_POLICY.hotelDrafts,
  "/hotel-operations/[organizationId]/[propertyId]/rooms": ROLE_NAVIGATION_POLICY.hotelRooms,
<<<<<<< HEAD
  "/hotel-operations/[organizationId]/[propertyId]/accommodations/types": ROLE_NAVIGATION_POLICY.hotelRooms,
  "/hotel-operations/[organizationId]/[propertyId]/accommodations/units": ROLE_NAVIGATION_POLICY.hotelDrafts,
  "/hotel-operations/[organizationId]/[propertyId]/accommodations/rates": ROLE_NAVIGATION_POLICY.hotelRooms,
  "/hotel-operations/[organizationId]/[propertyId]/accommodations/inventory": ROLE_NAVIGATION_POLICY.hotelRooms,
=======
"/hotel-operations/[organizationId]/[propertyId]/media": ROLE_NAVIGATION_POLICY.hotelRoomMedia,
>>>>>>> 900891b9 (Fix: add Hotel Operations navigation item for room/suite media management)
  "/hotel-operations/[organizationId]/[propertyId]/reservations": ["SUPER_ADMIN", "ADMIN", "MANAGER", "STAFF"],
  "/hotel-staff": ROLE_NAVIGATION_POLICY.hotelStaffOverview,
  "/pilots": ROLE_NAVIGATION_POLICY.pilots,
  "/pilots/[organizationId]": ROLE_NAVIGATION_POLICY.pilots,
} as const satisfies Record<string, readonly DashboardRole[]>

export function normalizeDashboardRole(role: string | null | undefined): DashboardRole | null {
  if (!role) return null
  return DASHBOARD_ROLES.includes(role as DashboardRole) ? (role as DashboardRole) : null
}

export function getDashboardRoleFromUser(user: SidebarRoleContext | null | undefined): DashboardRole {
  const globalRole = normalizeDashboardRole(user?.role)
  if (globalRole === "SUPER_ADMIN") return "SUPER_ADMIN"

  return (
    normalizeDashboardRole(user?.organizationMembershipRole) ??
    normalizeDashboardRole(user?.organizationRole) ??
    normalizeDashboardRole(user?.membershipRole) ??
    globalRole ??
    "USER"
  )
}

export function isDashboardNavigationItemVisible(
  key: DashboardNavigationKey,
  role: DashboardRole,
  capabilities: readonly string[] = [],
): boolean {
  const allowedRoles: readonly DashboardRole[] = ROLE_NAVIGATION_POLICY[key]
  if (key === "hotelStaffOverview") return role === "STAFF" && capabilities.includes("HOTEL_BOOKING")
  if (!allowedRoles.includes(role) && role !== "SUPER_ADMIN") return false
  if (role === "SUPER_ADMIN") return true

  if (key === "hotelWebsite") return capabilities.includes("HOTEL_WEBSITE")
  if (["hotelOperations", "hotelToday", "hotelGuestRequests", "hotelRequestSettings", "hotelDrafts", "hotelRooms", "hotelReservations", "hotelRoomMedia"].includes(key)) {
    return capabilities.includes("HOTEL_BOOKING")
  }

  const requiredCapability = requiredCapabilityForNavigation(key)
  return !requiredCapability || capabilities.includes(requiredCapability)
}

const HOTEL_ONLY_HIDDEN_NAVIGATION_ITEMS = new Set<DashboardNavigationKey>([
  "businessActivation",
  "reputation",
  "websiteStudio",
  "imports",
  "exports",
  "creativeStudio",
  "qrcode",
])

export function isHotelOnlyOrganizationContext(input: {
  vertical?: string | null
  capabilities?: readonly string[]
}): boolean {
  if (input.vertical !== "HOTEL") return false
  const nonHotelCapabilities = (input.capabilities ?? []).filter((capability) => capability === "SHOP" || capability === "APPOINTMENT")
  return nonHotelCapabilities.length === 0
}

export function isNavigationItemVisibleForOrganizationContext(
  key: DashboardNavigationKey,
  role: DashboardRole,
  capabilities: readonly string[],
  organizationVertical?: string | null,
): boolean {
  if (isHotelOnlyOrganizationContext({ vertical: organizationVertical, capabilities })
    && HOTEL_ONLY_HIDDEN_NAVIGATION_ITEMS.has(key)) return false
  return isDashboardNavigationItemVisible(key, role, capabilities)
}

export type DashboardRouteKey = keyof typeof DASHBOARD_ROUTE_POLICY

export type DashboardRouteAccessDecision = {
  isDashboardPath: boolean
  isKnownRoute: boolean
  isAllowed: boolean
  routePath: string | null
  routeKey: DashboardRouteKey | null
  role: DashboardRole
  requiredCapability: BusinessCapability | null
}

export function isDashboardRouteAllowed(route: DashboardRouteKey, role: DashboardRole): boolean {
  const allowedRoles: readonly DashboardRole[] = DASHBOARD_ROUTE_POLICY[route]
  return allowedRoles.includes(role) || role === "SUPER_ADMIN"
}

export function getDashboardHref(locale: string, itemHref: string): string {
  return `/${locale}/dashboard${itemHref}`
}

export function getDashboardRoutePathFromPathname(locale: string, pathname: string | null | undefined): string | null {
  if (!pathname) return null

  const [pathOnly = ""] = pathname.split(/[?#]/, 1)
  const normalizedPath = pathOnly.length > 1 ? pathOnly.replace(/\/+$/, "") : pathOnly
  const dashboardRoot = getDashboardHref(locale, "")

  if (normalizedPath === dashboardRoot) return ""
  if (!normalizedPath.startsWith(`${dashboardRoot}/`)) return null

  return normalizedPath.slice(dashboardRoot.length) || ""
}

function splitRouteSegments(route: string): string[] {
  return route.split("/").filter(Boolean)
}

export function routePatternMatches(pattern: DashboardRouteKey, route: string): boolean {
  if (pattern === route) return true

  const patternSegments = splitRouteSegments(pattern)
  const routeSegments = splitRouteSegments(route)

  if (patternSegments.length !== routeSegments.length) return false

  return patternSegments.every((segment, index) => {
    const routeSegment = routeSegments[index]
    return (segment.startsWith("[") && segment.endsWith("]")) || segment === routeSegment
  })
}

export function getDashboardRouteKey(routePath: string | null | undefined): DashboardRouteKey | null {
  if (routePath === null || typeof routePath === "undefined") return null

  const normalizedRoute = routePath === "/" ? "" : routePath.replace(/\/+$/, "")
  const directRoute = normalizedRoute as DashboardRouteKey

  if (directRoute in DASHBOARD_ROUTE_POLICY) return directRoute

  return (Object.keys(DASHBOARD_ROUTE_POLICY) as DashboardRouteKey[]).find((candidate) =>
    routePatternMatches(candidate, normalizedRoute),
  ) ?? null
}

export function getDashboardRouteKeyFromPathname(locale: string, pathname: string | null | undefined): DashboardRouteKey | null {
  return getDashboardRouteKey(getDashboardRoutePathFromPathname(locale, pathname))
}

export function getDashboardRouteAccessDecision({
  locale,
  pathname,
  role,
  capabilities = [],
}: {
  locale: string
  pathname: string | null | undefined
  role: DashboardRole
  capabilities?: readonly string[]
}): DashboardRouteAccessDecision {
  const routePath = getDashboardRoutePathFromPathname(locale, pathname)

  if (routePath === null) {
    return {
      isDashboardPath: false,
      isKnownRoute: false,
      isAllowed: true,
      routePath: null,
      routeKey: null,
      role,
      requiredCapability: null,
    }
  }

  const routeKey = getDashboardRouteKey(routePath)
  const isHotelStaffRoute = routePath === "/hotel-staff"
  const requiredCapability = requiredCapabilityForDashboardRoute(routePath)
  const roleAllowed = isHotelStaffRoute
    ? role === "STAFF"
    : routeKey !== null ? isDashboardRouteAllowed(routeKey, role) : false
  const isHotelOperationsRoute = routePath === "/hotel-operations" || routePath.startsWith("/hotel-operations/")
  const capabilityAllowed = isHotelStaffRoute
    ? capabilities.includes("HOTEL_BOOKING")
    : role === "SUPER_ADMIN" || (isHotelOperationsRoute
    ? capabilities.includes("HOTEL_BOOKING")
    : !requiredCapability || capabilities.includes(requiredCapability))

  return {
    isDashboardPath: true,
    isKnownRoute: routeKey !== null,
    isAllowed: roleAllowed && capabilityAllowed,
    routePath,
    routeKey,
    role,
    requiredCapability,
  }
}

