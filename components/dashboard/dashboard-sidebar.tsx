"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { signOut } from "next-auth/react"
import { appPath } from "@/lib/app-base-path"
import { useState } from "react"
import {
  Activity,
  Bell,
  Building2,
  BedDouble,
  Download,
  Globe2,
  Import,
  Inbox,
  CalendarRange,
  ListChecks,
  SlidersHorizontal,
  CalendarDays,
  ClipboardList,
  LayoutDashboard,
  MapPinned,
  Menu,
  Package,
  BadgePercent,
  QrCode,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Store,
  Tags,
  UserRoundCheck,
  Users,
  WandSparkles,
  Wrench,
  Rocket,
  Star,
  BriefcaseBusiness,
  ImageIcon,
  LogOut,
} from "lucide-react"
import { BazarbaazLogo } from "@/components/brand/BazarbaazLogo"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Separator } from "@/components/ui/separator"
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import type { SupportedLocale } from "@/lib/i18n"
import { cn } from "@/lib/utils"
import { useAuth } from "@/hooks/use-auth"
import { hotelWorkspaceSidebarHref, isHotelWorkspaceSidebarItemActive, parseHotelWorkspaceScope } from "@/lib/hotel/dashboard/workspace-navigation"
import {
  DASHBOARD_NAVIGATION_GROUPS,
  DASHBOARD_NAVIGATION_ITEMS,
  ROLE_NAVIGATION_POLICY,
  getDashboardHref,
  getDashboardRoleFromUser,
  isNavigationItemVisibleForOrganizationContext,
  type DashboardNavigationGroupKey,
  type DashboardNavigationKey,
  type DashboardRole,
} from "@/lib/dashboard/navigation-policy"

type DashboardIcon = typeof LayoutDashboard

type NavigationItem = {
  key: DashboardNavigationKey
  href: string
  icon: DashboardIcon
}

type NavigationGroup = {
  key: DashboardNavigationGroupKey
  items: NavigationItem[]
}

interface DashboardSidebarWithDictProps {
  locale: SupportedLocale
  isMobile?: boolean
  isOpen?: boolean
  onOpenChange?: (open: boolean) => void
}

const NAVIGATION_ICONS = {
  overview: LayoutDashboard,
  notifications: Bell,
  notificationOperations: Activity,
  appointments: ClipboardList,
  calendar: CalendarDays,
  orders: ShoppingCart,
  driverOrders: MapPinned,
  products: Package,
  retailOrders: ClipboardList,
  retailAnalytics: Activity,
  retailCatalog: Package,
  retailDiscounts: BadgePercent,
  retailPaymentSettings: Settings,
  retailPaymentReports: ClipboardList,
  productCategories: Tags,
  services: Wrench,
  serviceCategories: Tags,
  members: Users,
  customerClub: UserRoundCheck,
  imports: Import,
  exports: Download,
  creativeStudio: WandSparkles,
  businessActivation: Rocket,
  reputation: Star,
  settings: Settings,
  organizationSettings: Building2,
  qrcode: QrCode,
  organizations: Building2,
  shopDomains: Globe2,
  users: ShieldCheck,
  requestDemoLeads: Inbox,
  tenantProvisioning: ListChecks,
  businessAcquisition: Store,
  websiteStudio: Globe2,
  hotelWebsite: Building2,
  hotelOperations: Building2,
  hotelToday: LayoutDashboard,
  hotelGuestRequests: Inbox,
  hotelRequestSettings: SlidersHorizontal,
  hotelDrafts: ClipboardList,
  hotelRooms: BedDouble,
  hotelReservations: CalendarRange,
  hotelRoomMedia: ImageIcon,
  hotelStaffOverview: LayoutDashboard,
  pilots: BriefcaseBusiness,
} satisfies Record<DashboardNavigationKey, DashboardIcon>

const NAVIGATION_GROUPS: NavigationGroup[] = DASHBOARD_NAVIGATION_GROUPS.map((group) => ({
  key: group.key,
  items: group.items.map((key) => ({
    key,
    href: DASHBOARD_NAVIGATION_ITEMS[key],
    icon: NAVIGATION_ICONS[key],
  })),
}))

const roleAwareNavigationCopy = {
  fa: {
    appName: "بازارباز",
    sectionLabel: "ناوبری داشبورد",
    openMenu: "باز کردن منوی داشبورد",
    closeMenu: "بستن منوی داشبورد",
    signOut: "خروج از حساب",
    signingOut: "در حال خروج…",
    signOutError: "خروج انجام نشد. دوباره تلاش کنید.",
    signedInAs: "سطح دسترسی",
    groups: {
      operations: "عملیات",
      hotel: "هتل",
      catalog: "کاتالوگ",
      teamAndSettings: "تیم و تنظیمات",
      platformAdmin: "مدیریت پلتفرم",
    },
    items: {
      overview: "نمای کلی",
      notifications: "اعلان‌ها",
      notificationOperations: "پایش اعلان‌ها",
      appointments: "نوبت‌ها",
      calendar: "تقویم",
      orders: "سفارش‌ها",
      driverOrders: "رانندگی و تحویل",
      products: "محصولات",
      retailOrders: "عملیات سفارش فروشگاه",
      retailAnalytics: "آمار و گزارش فروشگاه",
      retailCatalog: "کاتالوگ فروشگاه",
      retailDiscounts: "کدهای تخفیف فروشگاه",
      retailPaymentSettings: "روش‌های پرداخت فروشگاه",
      retailPaymentReports: "گزارش‌های پرداخت فروشگاه",
      productCategories: "دسته‌های محصول",
      services: "خدمات",
      serviceCategories: "دسته‌های خدمت",
      members: "اعضا",
      customerClub: "باشگاه مشتریان",
      imports: "مرکز واردسازی",
      exports: "مرکز خروجی",
      creativeStudio: "استودیوی خلاقیت",
      businessActivation: "فعال‌سازی کسب‌وکار",
      reputation: "اعتبار کسب‌وکار",
      settings: "تنظیمات",
      organizationSettings: "تنظیمات سازمان",
      qrcode: "کد QR",
      organizations: "سازمان‌ها",
      shopDomains: "دامنه‌های فروشگاه",
      users: "کاربران",
      requestDemoLeads: "درخواست‌های دمو",
      tenantProvisioning: "آماده‌سازی ایجاد کسب‌وکار",
      businessAcquisition: "جذب کسب‌وکار",
      websiteStudio: "استودیو وب‌سایت",
      hotelWebsite: "استودیو وب‌سایت هتل",
      hotelOperations: "عملیات هتل",
      hotelToday: "وضعیت امروز",
      hotelGuestRequests: "درخواست‌های مهمان",
      hotelRequestSettings: "تنظیم درخواست مهمان",
      hotelDrafts: "واحدهای اقامتی",
      hotelRooms: "انواع واحدهای اقامتی",
      hotelReservations: "مرکز رزروها",
      hotelRoomMedia: "مدیریت رسانه هتل",
      hotelStaffOverview: "نمای روزانه هتل",
      pilots: "عملیات پایلوت",
    },
    roles: {
      SUPER_ADMIN: "مدیر کل",
      ADMIN: "مدیر",
      MANAGER: "مدیر داخلی",
      STAFF: "کارمند",
      DRIVER: "راننده",
      USER: "کاربر",
    },
  },
  en: {
    appName: "Bazarbaaz",
    sectionLabel: "Dashboard navigation",
    openMenu: "Open dashboard menu",
    closeMenu: "Close dashboard menu",
    signOut: "Sign out",
    signingOut: "Signing out…",
    signOutError: "Could not sign out. Please try again.",
    signedInAs: "Access level",
    groups: {
      operations: "Operations",
      hotel: "Hotel",
      catalog: "Catalog",
      teamAndSettings: "Team & settings",
      platformAdmin: "Platform admin",
    },
    items: {
      overview: "Overview",
      notifications: "Notifications",
      notificationOperations: "Notification ops",
      appointments: "Appointments",
      calendar: "Calendar",
      orders: "Orders",
      driverOrders: "Driving & delivery",
      products: "Products",
      retailOrders: "Retail order operations",
      retailAnalytics: "Retail analytics",
      retailCatalog: "Retail catalog",
      retailDiscounts: "Retail discount codes",
      retailPaymentSettings: "Retail payment methods",
      retailPaymentReports: "Retail payment reports",
      productCategories: "Product categories",
      services: "Services",
      serviceCategories: "Service categories",
      members: "Members",
      customerClub: "Customer Club",
      imports: "Import Hub",
      exports: "Export Hub",
      creativeStudio: "Creative Studio",
      businessActivation: "Business activation",
      reputation: "Reputation",
      settings: "Settings",
      organizationSettings: "Organization settings",
      qrcode: "QR code",
      organizations: "Organizations",
      shopDomains: "Shop domains",
      users: "Users",
      requestDemoLeads: "Demo requests",
      tenantProvisioning: "Tenant provisioning",
      businessAcquisition: "Business acquisition",
      websiteStudio: "Website studio",
      hotelWebsite: "Hotel website studio",
      hotelOperations: "Hotel operations",
      hotelToday: "Today’s overview",
      hotelGuestRequests: "Guest requests",
      hotelRequestSettings: "Guest request settings",
      hotelDrafts: "Accommodation Units",
      hotelRooms: "Accommodation Unit Types",
      hotelReservations: "Reservation center",
      hotelRoomMedia: "Hotel media management",
      hotelStaffOverview: "Hotel daily overview",
      pilots: "Pilot operations",
    },
    roles: {
      SUPER_ADMIN: "Super admin",
      ADMIN: "Admin",
      MANAGER: "Manager",
      STAFF: "Staff",
      DRIVER: "Driver",
      USER: "User",
    },
  },
  ar: {
    appName: "بازارباز",
    sectionLabel: "تنقل لوحة التحكم",
    openMenu: "فتح قائمة لوحة التحكم",
    closeMenu: "إغلاق قائمة لوحة التحكم",
    signOut: "تسجيل الخروج",
    signingOut: "جارٍ تسجيل الخروج…",
    signOutError: "تعذر تسجيل الخروج. حاول مرة أخرى.",
    signedInAs: "مستوى الوصول",
    groups: {
      operations: "العمليات",
      hotel: "الفندق",
      catalog: "الفهرس",
      teamAndSettings: "الفريق والإعدادات",
      platformAdmin: "إدارة المنصة",
    },
    items: {
      overview: "نظرة عامة",
      notifications: "الإشعارات",
      notificationOperations: "مراقبة الإشعارات",
      appointments: "المواعيد",
      calendar: "التقويم",
      orders: "الطلبات",
      driverOrders: "القيادة والتوصيل",
      products: "المنتجات",
      retailOrders: "عمليات طلبات المتجر",
      retailAnalytics: "تقارير المتجر",
      retailCatalog: "فهرس المتجر",
      retailDiscounts: "رموز خصم المتجر",
      retailPaymentSettings: "طرق دفع المتجر",
      retailPaymentReports: "تقارير دفع المتجر",
      productCategories: "فئات المنتجات",
      services: "الخدمات",
      serviceCategories: "فئات الخدمات",
      members: "الأعضاء",
      customerClub: "نادي العملاء",
      imports: "مركز الاستيراد",
      exports: "مركز التصدير",
      creativeStudio: "استوديو الإبداع",
      businessActivation: "تفعيل النشاط",
      reputation: "السمعة",
      settings: "الإعدادات",
      organizationSettings: "إعدادات المؤسسة",
      qrcode: "رمز QR",
      organizations: "المؤسسات",
      shopDomains: "نطاقات المتاجر",
      users: "المستخدمون",
      requestDemoLeads: "طلبات العرض التجريبي",
      tenantProvisioning: "إعداد إنشاء النشاط",
      businessAcquisition: "اكتساب الأعمال",
      websiteStudio: "استوديو الموقع",
      hotelWebsite: "استوديو موقع الفندق",
      hotelOperations: "عمليات الفندق",
      hotelToday: "نظرة اليوم",
      hotelGuestRequests: "طلبات الضيوف",
      hotelRequestSettings: "إعدادات طلبات الضيوف",
      hotelDrafts: "وحدات الإقامة",
      hotelRooms: "أنواع وحدات الإقامة",
      hotelReservations: "مركز الحجوزات",
      hotelRoomMedia: "إدارة وسائط الفندق",
      hotelStaffOverview: "نظرة الفندق اليومية",
      pilots: "عمليات التجربة",
    },
    roles: {
      SUPER_ADMIN: "مدير عام",
      ADMIN: "مدير",
      MANAGER: "مدير",
      STAFF: "موظف",
      DRIVER: "سائق",
      USER: "مستخدم",
    },
  },
} satisfies Record<SupportedLocale, {
  appName: string
  sectionLabel: string
  openMenu: string
  closeMenu: string
  signOut: string
  signingOut: string
  signOutError: string
  signedInAs: string
  groups: Record<"operations" | "hotel" | "catalog" | "teamAndSettings" | "platformAdmin", string>
  items: Record<DashboardNavigationKey, string>
  roles: Record<DashboardRole, string>
}>

function getNavigationCopy(locale: SupportedLocale) {
  return roleAwareNavigationCopy[locale] ?? roleAwareNavigationCopy.fa
}

function isVisibleForRole(item: NavigationItem, role: DashboardRole, capabilities: readonly string[], organizationVertical?: string | null) {
  return isNavigationItemVisibleForOrganizationContext(item.key, role, capabilities, organizationVertical)
}

function getVisibleNavGroups(role: DashboardRole, capabilities: readonly string[], organizationVertical?: string | null, hasHotelPropertyScope = false) {
  return NAVIGATION_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => {
      if (hasHotelPropertyScope && (item.key === "hotelOperations" || item.key === "hotelWebsite")) return false
      const propertyDestination = ["hotelToday", "hotelGuestRequests", "hotelRequestSettings", "hotelDrafts", "hotelRooms", "hotelReservations", "hotelRoomMedia"].includes(item.key)
      return (!propertyDestination || hasHotelPropertyScope) && isVisibleForRole(item, role, capabilities, organizationVertical)
    }),
  })).filter((group) => group.items.length > 0)
}

function isActivePath(pathname: string | null, locale: SupportedLocale, itemHref: string) {
  const href = getDashboardHref(locale, itemHref)
  if (!pathname) return false
  if (itemHref === "") {
    return pathname === href || pathname === `${href}/`
  }
  return pathname === href || pathname.startsWith(`${href}/`)
}

function SidebarContent({
  locale,
  role,
  capabilities,
  organizationVertical,
  onNavigate,
}: {
  locale: SupportedLocale
  role: DashboardRole
  capabilities: readonly string[]
  organizationVertical?: string | null
  onNavigate?: () => void
}) {
  const pathname = usePathname()
  const copy = getNavigationCopy(locale)
  const hotelScope = parseHotelWorkspaceScope(pathname, locale)
  const visibleGroups = getVisibleNavGroups(role, capabilities, organizationVertical, Boolean(hotelScope))
  const [isSigningOut, setIsSigningOut] = useState(false)
  const [signOutError, setSignOutError] = useState(false)

  const handleSignOut = async () => {
    if (isSigningOut) return
    setIsSigningOut(true)
    setSignOutError(false)
    try {
      await signOut({ callbackUrl: appPath(`/${locale}`) })
      onNavigate?.()
    } catch {
      setSignOutError(true)
      setIsSigningOut(false)
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-background text-foreground" dir={locale === "fa" || locale === "ar" ? "rtl" : "ltr"}>
      <div className="border-b px-4 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 p-2 text-primary">
            <BazarbaazLogo variant="mark" theme="mono" className="h-full w-full" decorative />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{copy.appName}</p>
            <p className="truncate text-xs text-muted-foreground">{copy.signedInAs}: {copy.roles[role]}</p>
          </div>
        </div>
      </div>

      <ScrollArea dir={locale === "fa" || locale === "ar" ? "rtl" : "ltr"} className="min-h-0 flex-1 px-3 py-3">
        <nav aria-label={copy.sectionLabel} className="space-y-5">
          {visibleGroups.map((group) => (
            <section key={group.key} className="space-y-2">
              <h2 className="px-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {copy.groups[group.key]}
              </h2>
              <div className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon
                  const isHotelItem = item.key.startsWith("hotel") && item.key !== "hotelStaffOverview"
                  const isHotelOverview = item.href === "" && Boolean(hotelScope) && role !== "STAFF"
                  const href = isHotelOverview ? hotelWorkspaceSidebarHref(pathname, locale, "hotelOperations", "/hotel-operations") : isHotelItem ? hotelWorkspaceSidebarHref(pathname, locale, item.key, item.href) : getDashboardHref(locale, item.href)
                  const isActive = isHotelOverview ? isHotelWorkspaceSidebarItemActive(pathname, locale, "hotelOperations") : isHotelItem ? isHotelWorkspaceSidebarItemActive(pathname, locale, item.key) : isActivePath(pathname, locale, item.href)

                  return (
                    <Link
                      key={item.key}
                      href={href}
                      onClick={onNavigate}
                      aria-current={isActive ? "page" : undefined}
                      className={cn(
                        "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                        "hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        isActive
                          ? "bg-primary text-primary-foreground shadow-sm hover:bg-primary/90 hover:text-primary-foreground"
                          : "text-muted-foreground",
                      )}
                    >
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{item.key === "products" && organizationVertical === "RESTAURANT" ? (locale === "fa" ? "منوی رستوران" : locale === "ar" ? "قائمة المطعم" : "Restaurant menu") : copy.items[item.key]}</span>
                    </Link>
                  )
                })}
              </div>
            </section>
          ))}
        </nav>
      </ScrollArea>
      <div className="border-t px-3 py-3">
        <Button type="button" variant="ghost" className="w-full justify-start text-muted-foreground hover:text-destructive" onClick={handleSignOut} disabled={isSigningOut}>
          <LogOut className="me-3 h-4 w-4" aria-hidden="true" />
          <span>{isSigningOut ? copy.signingOut : copy.signOut}</span>
        </Button>
        {signOutError && <p role="alert" className="px-3 pt-2 text-xs text-destructive">{copy.signOutError}</p>}
      </div>
    </div>
  )
}

export function DashboardSidebarWithDict({
  locale,
  isMobile = false,
  isOpen,
  onOpenChange,
}: DashboardSidebarWithDictProps) {
  const { user, organizationMembership } = useAuth()
  const copy = getNavigationCopy(locale)
  const role = getDashboardRoleFromUser({
    role: user?.role,
    organizationMembershipRole: organizationMembership?.role,
  })
  const capabilities = organizationMembership?.organizationCapabilities ?? []
  const organizationVertical = organizationMembership?.organizationVertical ?? null
  const isRtl = locale === "fa" || locale === "ar"

  if (isMobile) {
    return (
      <Sheet open={isOpen} onOpenChange={onOpenChange}>
        <SheetTrigger asChild>
          <Button type="button" variant="outline" size="icon" aria-label={copy.openMenu}>
            <Menu className="h-4 w-4" aria-hidden="true" />
          </Button>
        </SheetTrigger>
        <SheetContent side={isRtl ? "right" : "left"} className={`w-80 max-w-[85vw] p-0 [&>button]:top-4 [&>button]:z-10 ${isRtl ? "[&>button]:left-4" : "[&>button]:right-4"}`}>
          <SheetHeader className="sr-only">
            <SheetTitle>{copy.sectionLabel}</SheetTitle>
          </SheetHeader>
          <SidebarContent locale={locale} role={role} capabilities={capabilities} organizationVertical={organizationVertical} onNavigate={() => onOpenChange?.(false)} />
        </SheetContent>
      </Sheet>
    )
  }

  return (
    <aside className="sticky top-0 h-screen w-72 border-e" aria-label={copy.sectionLabel}>
      <SidebarContent locale={locale} role={role} capabilities={capabilities} organizationVertical={organizationVertical} />
      <Separator className="sr-only" />
    </aside>
  )
}

export { ROLE_NAVIGATION_POLICY }
