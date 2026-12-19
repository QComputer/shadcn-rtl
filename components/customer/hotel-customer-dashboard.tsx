"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { ArrowLeft, ArrowRight, BedDouble, CalendarDays, CircleAlert, ClipboardList, Clock3, History, LoaderCircle, RefreshCw, UserRound } from "lucide-react";
import { appFetch } from "@/lib/app-base-path";
import type { CustomerHotelDashboardDTO, CustomerHotelDashboardRequestProperty } from "@/lib/hotel/domain/customer-hotel-dashboard";
import { readableTextOnHexColor } from "@/lib/color-contrast";
import { buttonVariants } from "@/components/ui/button";
import { Button } from "@/components/ui/button";
import { GuestClaimPanel } from "@/components/customer/guest-claim-panel";
import { HotelDocumentActions } from "@/components/customer/hotel-document-actions";

const propertySchema = z.object({
  id: z.string().min(1), slug: z.string().min(1), name: z.string().min(1),
  timezone: z.string().min(1), businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

const requestPropertySchema = z.object({
  id: z.string().min(1), slug: z.string().min(1), name: z.string().min(1), timezone: z.string().min(1),
});

const requestSchema = z.object({
  id: z.string().min(1), status: z.string().min(1), guestName: z.string(), message: z.string().nullable(),
  checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(), checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  createdAt: z.string().datetime(), updatedAt: z.string().datetime(), property: propertySchema,
  permittedActions: z.array(z.enum(["VIEW", "CANCEL"])),
}).transform(request => ({
  ...request,
  message: request.message ?? null,
  checkIn: request.checkIn ?? null,
  checkOut: request.checkOut ?? null,
}));

const staySchema = z.object({
  id: z.string().min(1), reference: z.string().min(1), status: z.string().min(1),
  phase: z.enum(["UPCOMING", "AWAITING_CHECK_IN", "CURRENT", "COMPLETED", "NO_SHOW", "CANCELLED", "OTHER"]),
  checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  checkedInAt: z.string().datetime().nullable(), checkedOutAt: z.string().datetime().nullable(),
  roomTypeName: z.string(), property: propertySchema,
  permittedActions: z.array(z.enum(["VIEW", "CONTACT_RECEPTION"])),
}).transform(stay => ({
  ...stay,
  checkedInAt: stay.checkedInAt ?? null,
  checkedOutAt: stay.checkedOutAt ?? null,
}));

type DashboardStayPhase = CustomerHotelDashboardDTO["stays"][number]["phase"] | "AWAITING_CHECK_IN" | "NO_SHOW";
type DashboardData = Omit<CustomerHotelDashboardDTO, "stays"> & {
  stays: Array<Omit<CustomerHotelDashboardDTO["stays"][number], "phase"> & { phase: DashboardStayPhase }>;
};

const dashboardSchema: z.ZodType<DashboardData> = z.object({
  asOf: z.string().datetime(), organizationId: z.string().min(1), requests: z.array(requestSchema), stays: z.array(staySchema),
  requestProperties: z.array(requestPropertySchema),
  limited: z.object({ requests: z.boolean(), stays: z.boolean(), requestProperties: z.boolean() }),
});

type RequestProperty = CustomerHotelDashboardRequestProperty;
type RequestItem = DashboardData["requests"][number];
type StayItem = DashboardData["stays"][number];
type LoadState = "loading" | "ready" | "unavailable" | "error";
type DashboardCopy = (typeof copy)[keyof typeof copy];

const copy = {
  fa: {
    title: "اقامت شما", intro: "درخواست‌ها و اقامت‌های متصل به حساب خود را از یک جا پیگیری کنید.",
    next: "گام بعدی شما", start: "برای برنامه‌ریزی اقامت آماده‌اید؟", currentIntro: "اقامت شما در جریان است.", awaitingIntro: "زمان ورود برنامه‌ریزی‌شده رسیده است؛ برای هماهنگی با پذیرش در تماس باشید.", paymentPendingIntro: "وضعیت پرداخت رزرو شما در انتظار به‌روزرسانی هتل است.", requestIntro: "درخواست شما در حال پیگیری است.", upcomingIntro: "اقامت پیش‌روی شما آمادهٔ برنامه‌ریزی است.", pastIntro: "سوابق اقامت شما در دسترس است.",
    overview: "نمای کلی", requests: "درخواست‌های من", paymentPending: "در انتظار پرداخت", paymentPendingInfo: "وضعیت رزرو تا ثبت پرداخت از سوی هتل در انتظار است. پرداخت از این صفحه انجام نمی‌شود.", upcoming: "اقامت‌های پیش‌رو", awaitingCheckIn: "در انتظار ثبت ورود", current: "اقامت فعلی", previous: "تاریخچهٔ اقامت‌ها", noShows: "عدم مراجعه",
    requestAction: "ثبت یا پیگیری درخواست", chooseProperty: "برای ثبت درخواست با حساب خود، اقامتگاه را انتخاب کنید:", account: "حساب مشتری", accountInfo: "برای ورود به حساب دیگری از این گزینه استفاده کنید. عضویت باشگاه لازم نیست.", signInAgain: "ورود با حساب دیگر",
    emptyRequests: "هنوز درخواستی به این حساب متصل نشده است.", emptyStays: "اقامتی در این بخش ندارید.", loading: "در حال دریافت اطلاعات…", unavailable: "نمایش اطلاعات اقامت در حال حاضر در دسترس نیست.", error: "دریافت اطلاعات با خطا روبه‌رو شد.", retry: "تلاش دوباره", refresh: "به‌روزرسانی وضعیت", refreshing: "در حال به‌روزرسانی…", updated: "آخرین به‌روزرسانی", limited: "فقط جدیدترین موارد نمایش داده شده‌اند.",
    created: "ثبت درخواست", status: "وضعیت", property: "اقامتگاه", dates: "تاریخ اقامت", reference: "شمارهٔ رزرو", room: "نوع اتاق", contact: "هماهنگی با پذیرش", view: "جزئیات", hide: "بستن جزئیات", cancel: "لغو درخواست", confirmCancel: "از لغو این درخواست مطمئن هستید؟", confirm: "بله، لغو شود", keep: "بازگشت", cancelError: "لغو درخواست انجام نشد. دوباره تلاش کنید.", cancelDone: "درخواست لغو شد.",
    statuses: { NEW: "دریافت شد", CONTACTED: "پذیرش با شما تماس گرفته است", DECLINED: "پذیرفته نشد", CANCELLED: "لغوشده", RECEIVED: "دریافت شد", IN_REVIEW: "در حال بررسی", OPTION_OFFERED: "پیشنهاد ارائه شد", UNAVAILABLE: "ظرفیت موجود نیست", CLOSED: "بسته‌شده", CONFIRMED: "تأییدشده", CHECKED_IN: "اقامت آغاز شده", CHECKED_OUT: "تسویه‌شده", PENDING_PAYMENT: "در انتظار پرداخت", NO_SHOW: "عدم مراجعه", EXPIRED: "منقضی‌شده", REFUNDED: "بازپرداخت‌شده", HELD: "موقتاً نگه‌داشته‌شده" },
    guestClaim: "اتصال جداگانهٔ اقامت مهمان", journey: "سفر شما", unnamedRoom: "اقامتگاه",
  },
  en: {
    title: "Your stay", intro: "Keep the requests and stays linked to your account together in one place.",
    next: "Your next step", start: "Ready to plan a stay?", currentIntro: "Your stay is in progress.", awaitingIntro: "Your scheduled arrival is here. Contact reception to coordinate check-in.", paymentPendingIntro: "Your reservation is awaiting a payment status update from the hotel.", requestIntro: "Your request is being handled.", upcomingIntro: "Your upcoming stay is ready for planning.", pastIntro: "Your stay history is available.",
    overview: "Overview", requests: "My requests", paymentPending: "Payment pending", paymentPendingInfo: "The reservation remains pending until the hotel records a payment update. This page does not process payment.", upcoming: "Upcoming stays", awaitingCheckIn: "Awaiting check-in", current: "Current stay", previous: "Stay history", noShows: "No-show",
    requestAction: "Create or track a request", chooseProperty: "Choose a property to send a request linked to your account:", account: "Customer account", accountInfo: "Use this option to sign in to a different account. Club membership is not required.", signInAgain: "Sign in with another account",
    emptyRequests: "No requests are linked to this account yet.", emptyStays: "There are no stays in this section.", loading: "Loading your information…", unavailable: "Stay information is currently unavailable.", error: "We could not load your information.", retry: "Try again", refresh: "Refresh status", refreshing: "Refreshing…", updated: "Last updated", limited: "Only the latest items are shown.",
    created: "Request created", status: "Status", property: "Property", dates: "Stay dates", reference: "Reservation reference", room: "Room type", contact: "Coordinate with reception", view: "Details", hide: "Hide details", cancel: "Cancel request", confirmCancel: "Are you sure you want to cancel this request?", confirm: "Yes, cancel", keep: "Keep request", cancelError: "The request could not be cancelled. Please try again.", cancelDone: "Request cancelled.",
    statuses: { NEW: "Received", CONTACTED: "Reception contacted you", DECLINED: "Declined", CANCELLED: "Cancelled", RECEIVED: "Received", IN_REVIEW: "In review", OPTION_OFFERED: "Option offered", UNAVAILABLE: "Unavailable", CLOSED: "Closed", CONFIRMED: "Confirmed", CHECKED_IN: "Checked in", CHECKED_OUT: "Checked out", PENDING_PAYMENT: "Payment pending", NO_SHOW: "No show", EXPIRED: "Expired", REFUNDED: "Refunded", HELD: "Temporarily held" },
    guestClaim: "Link a guest stay separately", journey: "Your journey", unnamedRoom: "Stay",
  },
  ar: {
    title: "إقامتك", intro: "تابع الطلبات والإقامات المرتبطة بحسابك من مكان واحد.",
    next: "خطوتك التالية", start: "هل أنت مستعد لتخطيط إقامة؟", currentIntro: "إقامتك جارية الآن.", awaitingIntro: "وصل موعد الوصول المحدد. تواصل مع الاستقبال لتنسيق تسجيل الوصول.", paymentPendingIntro: "حالة دفع الحجز بانتظار تحديث من الفندق.", requestIntro: "يجري التعامل مع طلبك.", upcomingIntro: "إقامتك القادمة جاهزة للتخطيط.", pastIntro: "سجل إقاماتك متاح.",
    overview: "نظرة عامة", requests: "طلباتي", paymentPending: "بانتظار الدفع", paymentPendingInfo: "يبقى الحجز قيد الانتظار حتى يسجل الفندق تحديثاً للدفع. لا تتم معالجة الدفع من هذه الصفحة.", upcoming: "الإقامات القادمة", awaitingCheckIn: "بانتظار تسجيل الوصول", current: "الإقامة الحالية", previous: "سجل الإقامات", noShows: "عدم الحضور",
    requestAction: "إنشاء طلب أو متابعته", chooseProperty: "اختر المنشأة لإرسال طلب مرتبط بحسابك:", account: "حساب العملاء", accountInfo: "استخدم هذا الخيار لتسجيل الدخول بحساب آخر. لا تلزم عضوية النادي.", signInAgain: "تسجيل الدخول بحساب آخر",
    emptyRequests: "لا توجد طلبات مرتبطة بهذا الحساب بعد.", emptyStays: "لا توجد إقامات في هذا القسم.", loading: "جارٍ تحميل معلوماتك…", unavailable: "معلومات الإقامة غير متاحة حالياً.", error: "تعذر تحميل معلوماتك.", retry: "حاول مرة أخرى", refresh: "تحديث الحالة", refreshing: "جارٍ التحديث…", updated: "آخر تحديث", limited: "تظهر أحدث العناصر فقط.",
    created: "تاريخ الطلب", status: "الحالة", property: "المنشأة", dates: "تواريخ الإقامة", reference: "رقم الحجز", room: "نوع الغرفة", contact: "التنسيق مع الاستقبال", view: "التفاصيل", hide: "إخفاء التفاصيل", cancel: "إلغاء الطلب", confirmCancel: "هل أنت متأكد من إلغاء هذا الطلب؟", confirm: "نعم، ألغِ الطلب", keep: "الاحتفاظ بالطلب", cancelError: "تعذر إلغاء الطلب. حاول مرة أخرى.", cancelDone: "تم إلغاء الطلب.",
    statuses: { NEW: "تم الاستلام", CONTACTED: "تواصل الاستقبال معك", DECLINED: "مرفوض", CANCELLED: "ملغى", RECEIVED: "تم الاستلام", IN_REVIEW: "قيد المراجعة", OPTION_OFFERED: "تم تقديم خيار", UNAVAILABLE: "غير متاح", CLOSED: "مغلق", CONFIRMED: "مؤكد", CHECKED_IN: "تم تسجيل الوصول", CHECKED_OUT: "تم تسجيل المغادرة", PENDING_PAYMENT: "بانتظار الدفع", NO_SHOW: "لم يحضر", EXPIRED: "منتهي", REFUNDED: "تم رد المبلغ", HELD: "محجوز مؤقتاً" },
    guestClaim: "ربط إقامة ضيف بشكل منفصل", journey: "رحلتك", unnamedRoom: "الإقامة",
  },
} as const;

function safeDate(value: string | null, locale: string) {
  if (!value) return null;
  const date = new Date(`${value}T12:00:00.000Z`);
  if (!Number.isFinite(date.getTime())) return null;
  return new Intl.DateTimeFormat(locale === "fa" ? "fa-IR" : locale === "ar" ? "ar" : "en", { dateStyle: "medium", timeZone: "UTC" }).format(date);
}

function statusLabel(status: string, text: DashboardCopy) {
  return (text.statuses as Record<string, string>)[status] ?? status.replaceAll("_", " ");
}

function formattedTimestamp(value: string, locale: string) {
  return new Intl.DateTimeFormat(locale === "fa" ? "fa-IR" : locale === "ar" ? "ar" : "en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function StatusMessage({ state, text, retry }: { state: LoadState; text: DashboardCopy; retry: () => void }) {
  if (state === "ready") return null;
  const message = state === "loading" ? text.loading : state === "unavailable" ? text.unavailable : text.error;
  const Icon = state === "loading" ? LoaderCircle : CircleAlert;
  return <div role={state === "error" ? "alert" : "status"} aria-live="polite" aria-busy={state === "loading"} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted/60 p-4 text-sm leading-6 text-muted-foreground">
    <span className="flex items-center gap-2"><Icon className={`size-4 ${state === "loading" ? "animate-spin" : ""}`} aria-hidden="true" />{message}</span>
    {(state === "error" || state === "unavailable") && <Button type="button" variant="outline" size="sm" onClick={retry}><RefreshCw className="me-2 size-4" aria-hidden="true" />{text.retry}</Button>}
  </div>;
}

function SectionPlaceholder({ state }: { state: LoadState }) {
  return state === "loading" ? <div aria-hidden="true" className="h-24 animate-pulse rounded-xl bg-muted/50" /> : null;
}

function Dates({ checkIn, checkOut, locale, text }: { checkIn: string | null; checkOut: string | null; locale: string; text: DashboardCopy }) {
  const first = safeDate(checkIn, locale), last = safeDate(checkOut, locale);
  if (!first && !last) return null;
  return <p className="text-sm text-muted-foreground"><span className="font-medium text-foreground">{text.dates}: </span>{first ?? "—"}{last ? ` – ${last}` : ""}</p>;
}

function RequestCard({ item, locale, text, onCancel, pendingCancel, cancelError, cancelComplete }: {
  item: RequestItem; locale: string; text: DashboardCopy;
  onCancel: (item: RequestItem) => void; pendingCancel: string | null; cancelError: string | null; cancelComplete: boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  return <article className="space-y-3 rounded-xl border p-4" data-testid="customer-hotel-request">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0"><h3 className="font-semibold">{item.property.name}</h3><p className="mt-1 text-sm text-muted-foreground">{text.created}: {safeDate(item.createdAt.slice(0, 10), locale)}</p></div>
      <span className="rounded-full bg-muted px-3 py-1 text-xs font-medium">{statusLabel(item.status, text)}</span>
    </div>
    <Dates checkIn={item.checkIn} checkOut={item.checkOut} locale={locale} text={text} />
    {item.message && <details className="text-sm"><summary className="cursor-pointer font-medium">{text.view}</summary><p className="mt-2 whitespace-pre-wrap text-muted-foreground">{item.message}</p></details>}
    {item.permittedActions.includes("CANCEL") && <div className="space-y-2">
      {!confirming ? <Button type="button" variant="outline" size="sm" disabled={pendingCancel === item.id} onClick={() => setConfirming(true)}>{text.cancel}</Button> : <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3">
        <p className="text-sm">{text.confirmCancel}</p><div className="mt-3 flex flex-wrap gap-2"><Button type="button" variant="destructive" size="sm" disabled={pendingCancel === item.id} onClick={() => { onCancel(item); setConfirming(false); }}>{pendingCancel === item.id ? text.loading : text.confirm}</Button><Button type="button" variant="outline" size="sm" disabled={pendingCancel === item.id} onClick={() => setConfirming(false)}>{text.keep}</Button></div>
      </div>}
      {cancelError === item.id && <p role="alert" className="text-sm text-destructive">{text.cancelError}</p>}
      {cancelComplete && <p role="status" className="text-sm text-muted-foreground">{text.cancelDone}</p>}
    </div>}
    {cancelComplete && !item.permittedActions.includes("CANCEL") && <p role="status" className="text-sm text-muted-foreground">{text.cancelDone}</p>}
  </article>;
}

function StayCard({ item, locale, organizationId, text }: { item: StayItem; locale: string; organizationId: string; text: DashboardCopy }) {
  const Arrow = locale === "en" ? ArrowRight : ArrowLeft;
  const dates = <Dates checkIn={item.checkIn} checkOut={item.checkOut} locale={locale} text={text} />;
  return <article className="space-y-3 rounded-xl border p-4" data-testid={`customer-hotel-stay-${item.phase.toLowerCase()}`}>
    <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><h3 className="font-semibold">{item.property.name}</h3><p className="mt-1 text-sm text-muted-foreground">{item.roomTypeName || text.unnamedRoom}</p></div><span className="rounded-full bg-muted px-3 py-1 text-xs font-medium">{statusLabel(item.status, text)}</span></div>
    {dates}
    <HotelDocumentActions reservationId={item.id} locale={locale} />
    <details className="text-sm"><summary className="cursor-pointer font-medium">{text.view}</summary><dl className="mt-2 grid gap-2 text-muted-foreground sm:grid-cols-2"><div><dt className="inline font-medium text-foreground">{text.reference}: </dt><dd className="inline" dir="ltr">{item.reference}</dd></div><div><dt className="inline font-medium text-foreground">{text.property}: </dt><dd className="inline">{item.property.name}</dd></div></dl></details>
    {item.permittedActions.includes("CONTACT_RECEPTION") && <Link href={`/${locale}/hotel/${encodeURIComponent(organizationId)}/${encodeURIComponent(item.property.id)}`} className={`${buttonVariants({ variant: "outline" })} min-h-10`}>{text.contact}<Arrow className="ms-2 size-4" aria-hidden="true" /></Link>}
  </article>;
}

export function HotelCustomerDashboard({ locale, customerSlug, claimEnabled, signInUrl, brandColor, brandName, brandDirection }: {
  locale: string; customerSlug: string; claimEnabled: boolean; signInUrl: string; brandColor?: string | null; brandName?: string | null; brandDirection: "A" | "D" | null;
}) {
  const language = locale === "en" || locale === "ar" ? locale : "fa";
  const text = copy[language];
  const dir = language === "en" ? "ltr" : "rtl";
  const Arrow = dir === "rtl" ? ArrowLeft : ArrowRight;
  const publicHomeHref = language === "fa" ? "/" : `/${language}`;
  const [state, setState] = useState<LoadState>("loading");
  const [data, setData] = useState<DashboardData | null>(null);
  const [pendingCancel, setPendingCancel] = useState<string | null>(null);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelledRequestId, setCancelledRequestId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (signal?: AbortSignal, showLoading = true) => {
    if (showLoading) setState("loading");
    try {
      const response = await appFetch("/api/hotel/v1/customer/dashboard", { cache: "no-store", credentials: "same-origin", signal });
      if (response.status === 401 || response.status === 403 || response.status === 404 || response.status === 503) {
        if (!signal?.aborted) setState("unavailable");
        return;
      }
      if (!response.ok) throw new Error("dashboard request failed");
      const parsed = dashboardSchema.safeParse(await response.json());
      if (!parsed.success) throw new Error("dashboard response invalid");
      if (!signal?.aborted) { setData(parsed.data); setState("ready"); }
    } catch {
      if (!signal?.aborted) setState("error");
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => load(controller.signal, false));
    return () => controller.abort();
  }, [load]);

  const currentStays = useMemo(() => data?.stays.filter(item => item.phase === "CURRENT") ?? [], [data]);
  const upcomingStays = useMemo(() => data?.stays.filter(item => item.phase === "UPCOMING") ?? [], [data]);
  const awaitingCheckInStays = useMemo(() => data?.stays.filter(item => item.phase === "AWAITING_CHECK_IN") ?? [], [data]);
  const noShowStays = useMemo(() => data?.stays.filter(item => item.phase === "NO_SHOW") ?? [], [data]);
  const paymentPendingStays = useMemo(() => data?.stays.filter(item => item.status === "PENDING_PAYMENT") ?? [], [data]);
  const previousStays = useMemo(() => data?.stays.filter(item => ["COMPLETED", "CANCELLED", "OTHER"].includes(item.phase) && item.status !== "PENDING_PAYMENT") ?? [], [data]);
  const activeRequests = useMemo(() => data?.requests.filter(item => !["DECLINED", "CANCELLED"].includes(item.status)) ?? [], [data]);
  const leadStay = currentStays[0] ?? awaitingCheckInStays[0] ?? paymentPendingStays[0] ?? upcomingStays[0] ?? previousStays[0] ?? noShowStays[0];
  const leadRequest = activeRequests[0];
  const heroCopy = currentStays.length ? text.currentIntro : awaitingCheckInStays.length ? text.awaitingIntro : paymentPendingStays.length ? text.paymentPendingIntro : leadRequest ? text.requestIntro : upcomingStays.length ? text.upcomingIntro : previousStays.length || noShowStays.length ? text.pastIntro : text.start;
  const requestHref = data?.requestProperties?.[0]
    ? `/${locale}/hotel/${encodeURIComponent(data.organizationId)}/${encodeURIComponent(data.requestProperties[0].id)}`
    : publicHomeHref;
  const requestHrefFor = (property: Pick<RequestProperty, "id">) => `/${locale}/hotel/${encodeURIComponent(data?.organizationId ?? "")}/${encodeURIComponent(property.id)}`;

  async function cancelRequest(item: RequestItem) {
    if (!item.permittedActions.includes("CANCEL") || pendingCancel || !data?.organizationId) return;
    setPendingCancel(item.id); setCancelError(null); setCancelledRequestId(null);
    try {
      const response = await appFetch(`/api/organizations/${encodeURIComponent(data.organizationId)}/hotels/${encodeURIComponent(item.property.id)}/stay-requests`, {
        method: "POST", cache: "no-store", credentials: "same-origin",
        headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({ action: "cancel-request", requestId: item.id }),
      });
      if (!response.ok) throw new Error("cancellation failed");
      setCancelledRequestId(item.id);
      await load();
    } catch { setCancelError(item.id); } finally { setPendingCancel(null); }
  }

  async function refreshDashboard() {
    if (refreshing || state !== "ready") return;
    setRefreshing(true);
    try { await load(undefined, false); } finally { setRefreshing(false); }
  }

  const sectionNav = [
    { href: "#overview", label: text.overview, icon: BedDouble },
    { href: "#requests", label: text.requests, icon: ClipboardList },
    { href: "#payment-pending", label: text.paymentPending, icon: Clock3 },
    { href: "#arrival", label: text.awaitingCheckIn, icon: Clock3 },
    { href: "#upcoming", label: text.upcoming, icon: CalendarDays },
    { href: "#current", label: text.current, icon: Clock3 },
    { href: "#previous", label: text.previous, icon: History },
    { href: "#no-show", label: text.noShows, icon: History },
  ];
  const accent = /^#[\da-f]{6}$/i.test(brandColor ?? "") ? brandColor! : null;
  const accentText = readableTextOnHexColor(accent);
  const panelFrame = brandDirection === "D" ? "rounded-3xl border shadow-md" : "rounded-2xl border shadow-sm";

  return <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-10" dir={dir} data-hotel-guest-dashboard data-brand-direction={brandDirection ?? undefined} style={accent ? { borderTopColor: accent, borderTopWidth: 3 } : undefined}>
    <header id="overview" className={`mb-6 ${panelFrame} bg-card p-5 sm:p-8`}>
      <p className="mb-2 flex items-center gap-2 text-sm font-medium text-muted-foreground"><span className="size-2 rounded-full bg-primary" style={accent ? { backgroundColor: accent } : undefined} aria-hidden="true" />{brandName ? `${brandName} · ` : ""}{text.journey}</p>
      <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
        <div className="max-w-3xl space-y-3"><h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{text.title}</h1><p className="text-base leading-7 text-muted-foreground">{heroCopy}</p></div>
        <div className="flex w-full flex-col gap-2 sm:flex-row md:w-auto">
          <Button type="button" variant="outline" className="min-h-11 w-full md:w-auto" aria-busy={refreshing} disabled={state !== "ready" || refreshing} onClick={() => void refreshDashboard()}><RefreshCw className={`me-2 size-4 ${refreshing ? "animate-spin" : ""}`} aria-hidden="true" />{refreshing ? text.refreshing : text.refresh}</Button>
          <Link href={requestHref} className={`${buttonVariants({ variant: "default" })} min-h-11 w-full justify-between md:w-auto`} style={accent ? { backgroundColor: accent, borderColor: accent, color: accentText } : undefined}><span>{text.requestAction}</span><Arrow className="size-4" aria-hidden="true" /></Link>
        </div>
      </div>
      {state === "ready" && data && <p className="mt-4 text-xs text-muted-foreground" aria-live="polite"><span>{text.updated}: </span><time dateTime={data.asOf} data-testid="customer-hotel-dashboard-updated-at">{formattedTimestamp(data.asOf, locale)}</time></p>}
      {state === "ready" && data && <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className="rounded-xl bg-muted/60 p-3"><span className="block text-xs text-muted-foreground">{text.requests}</span><strong className="mt-1 block text-xl">{data.requests.length}</strong></div>
        <div className="rounded-xl bg-muted/60 p-3"><span className="block text-xs text-muted-foreground">{text.paymentPending}</span><strong className="mt-1 block text-xl">{paymentPendingStays.length}</strong></div>
        <div className="rounded-xl bg-muted/60 p-3"><span className="block text-xs text-muted-foreground">{text.upcoming}</span><strong className="mt-1 block text-xl">{upcomingStays.length}</strong></div>
        <div className="rounded-xl bg-muted/60 p-3"><span className="block text-xs text-muted-foreground">{text.awaitingCheckIn}</span><strong className="mt-1 block text-xl">{awaitingCheckInStays.length}</strong></div>
        <div className="rounded-xl bg-muted/60 p-3"><span className="block text-xs text-muted-foreground">{text.current}</span><strong className="mt-1 block text-xl">{currentStays.length}</strong></div>
      </div>}
      {state !== "ready" && <div className="mt-5"><StatusMessage state={state} text={text} retry={() => void load()} /></div>}
      {state === "ready" && leadStay && <div className="mt-5 rounded-xl border border-primary/20 bg-primary/5 p-4" style={accent ? { borderColor: `${accent}55`, backgroundColor: `${accent}10` } : undefined}>
        <p className="text-sm font-medium">{text.next}</p><div className="mt-2 flex flex-wrap items-center justify-between gap-3"><div><strong>{leadStay.property.name}</strong><p className="mt-1 text-sm text-muted-foreground">{statusLabel(leadStay.status, text)} · {safeDate(leadStay.checkIn, locale)} – {safeDate(leadStay.checkOut, locale)}</p></div><Link href={leadStay.permittedActions.includes("CONTACT_RECEPTION") ? requestHrefFor(leadStay.property) : leadStay.status === "PENDING_PAYMENT" ? "#payment-pending" : leadStay.phase === "COMPLETED" || leadStay.phase === "CANCELLED" || leadStay.phase === "OTHER" ? "#previous" : leadStay.phase === "NO_SHOW" ? "#no-show" : "#upcoming"} className="inline-flex min-h-10 items-center gap-2 rounded-lg border bg-background px-3 text-sm font-medium hover:bg-muted"><span>{leadStay.permittedActions.includes("CONTACT_RECEPTION") ? text.contact : text.view}</span><Arrow className="size-4" aria-hidden="true" /></Link></div>
      </div>}
      {state === "ready" && !leadStay && leadRequest && <div className="mt-5 rounded-xl border p-4"><p className="font-medium">{text.next}</p><p className="mt-1 text-sm text-muted-foreground">{leadRequest.property.name} · {statusLabel(leadRequest.status, text)}</p></div>}
      {state === "ready" && data?.limited.requests && <p className="mt-4 text-xs text-muted-foreground">{text.limited}</p>}
    </header>

    <div className="grid gap-5 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <nav aria-label={text.journey} className="sticky top-2 z-10 -mx-4 flex gap-2 overflow-x-auto border-y bg-background/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6 lg:static lg:mx-0 lg:block lg:self-start lg:rounded-2xl lg:border lg:bg-card lg:p-3">
        {sectionNav.map(({ href, label, icon: Icon }) => <a key={href} href={href} className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl px-3 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:flex lg:w-full"><Icon className="size-4" aria-hidden="true" /><span>{label}</span></a>)}
        <Link href={signInUrl} className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl px-3 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:mt-3 lg:flex lg:w-full"><UserRound className="size-4" aria-hidden="true" /><span>{text.signInAgain}</span></Link>
      </nav>

      <div className="min-w-0 space-y-5">
        <section id="requests" aria-labelledby="requests-title" className={`scroll-mt-24 ${panelFrame} bg-card p-5 sm:p-7`}>
          <div className="mb-4 flex items-center gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted" aria-hidden="true"><ClipboardList className="size-5" /></span><h2 id="requests-title" className="text-lg font-semibold">{text.requests}</h2></div>
          {state === "ready" ? data?.requests.length ? <div className="space-y-3">{data.requests.map(item => <RequestCard key={item.id} item={item} locale={locale} text={text} onCancel={request => void cancelRequest(request)} pendingCancel={pendingCancel} cancelError={cancelError} cancelComplete={cancelledRequestId === item.id} />)}</div> : <div className="space-y-4"><p role="status" className="rounded-xl bg-muted/60 p-4 text-sm leading-6 text-muted-foreground">{text.emptyRequests}</p>{data?.requestProperties?.length ? <div className="space-y-2"><p className="text-sm font-medium">{text.chooseProperty}</p><div className="grid gap-2 sm:grid-cols-2">{data.requestProperties.map(property => <Link key={property.id} href={requestHrefFor(property)} className={`${buttonVariants({ variant: "outline" })} min-h-11 justify-between`}><span>{property.name}</span><Arrow className="size-4" aria-hidden="true" /></Link>)}</div></div> : <Link href={publicHomeHref} className={`${buttonVariants({ variant: "outline" })} min-h-10`}>{text.requestAction}<Arrow className="ms-2 size-4" aria-hidden="true" /></Link>}</div> : <SectionPlaceholder state={state} />}
          {state === "ready" && data?.limited.requests && <p className="mt-3 text-xs text-muted-foreground">{text.limited}</p>}
          {claimEnabled && <details className="mt-5 rounded-xl border p-4"><summary className="cursor-pointer font-medium">{text.guestClaim}</summary><div className="mt-4"><GuestClaimPanel locale={locale} slug={customerSlug} kind="HOTEL" /></div></details>}
        </section>

        <section id="payment-pending" aria-labelledby="payment-pending-title" data-testid="customer-hotel-pending-payment" className={`scroll-mt-24 ${panelFrame} bg-card p-5 sm:p-7`}><div className="mb-4 flex items-center gap-3"><span className="grid size-10 place-items-center rounded-xl bg-muted" aria-hidden="true"><Clock3 className="size-5" /></span><h2 id="payment-pending-title" className="text-lg font-semibold">{text.paymentPending}</h2></div>{state === "ready" ? paymentPendingStays.length ? <div className="space-y-3"><p className="rounded-xl bg-muted/60 p-4 text-sm leading-6 text-muted-foreground">{text.paymentPendingInfo}</p>{paymentPendingStays.map(item => <StayCard key={item.id} item={item} locale={locale} organizationId={data!.organizationId} text={text} />)}</div> : <p role="status" className="rounded-xl bg-muted/60 p-4 text-sm leading-6 text-muted-foreground">{text.emptyStays}</p> : <SectionPlaceholder state={state} />}</section>

        <section id="arrival" aria-labelledby="arrival-title" className={`scroll-mt-24 ${panelFrame} bg-card p-5 sm:p-7`}><div className="mb-4 flex items-center gap-3"><span className="grid size-10 place-items-center rounded-xl bg-muted" aria-hidden="true"><Clock3 className="size-5" /></span><h2 id="arrival-title" className="text-lg font-semibold">{text.awaitingCheckIn}</h2></div>{state === "ready" ? awaitingCheckInStays.length ? <div className="space-y-3">{awaitingCheckInStays.map(item => <StayCard key={item.id} item={item} locale={locale} organizationId={data!.organizationId} text={text} />)}</div> : <p role="status" className="rounded-xl bg-muted/60 p-4 text-sm leading-6 text-muted-foreground">{text.emptyStays}</p> : <SectionPlaceholder state={state} />}</section>

        <div className="grid gap-5 xl:grid-cols-2">
          <section id="upcoming" aria-labelledby="upcoming-title" className={`scroll-mt-24 ${panelFrame} bg-card p-5 sm:p-7`}><div className="mb-4 flex items-center gap-3"><span className="grid size-10 place-items-center rounded-xl bg-muted" aria-hidden="true"><CalendarDays className="size-5" /></span><h2 id="upcoming-title" className="text-lg font-semibold">{text.upcoming}</h2></div>{state === "ready" ? upcomingStays.length ? <div className="space-y-3">{upcomingStays.map(item => <StayCard key={item.id} item={item} locale={locale} organizationId={data!.organizationId} text={text} />)}</div> : <p role="status" className="rounded-xl bg-muted/60 p-4 text-sm leading-6 text-muted-foreground">{text.emptyStays}</p> : <SectionPlaceholder state={state} />}</section>
          <section id="current" aria-labelledby="current-title" className={`scroll-mt-24 ${panelFrame} bg-card p-5 sm:p-7`}><div className="mb-4 flex items-center gap-3"><span className="grid size-10 place-items-center rounded-xl bg-muted" aria-hidden="true"><Clock3 className="size-5" /></span><h2 id="current-title" className="text-lg font-semibold">{text.current}</h2></div>{state === "ready" ? currentStays.length ? <div className="space-y-3">{currentStays.map(item => <StayCard key={item.id} item={item} locale={locale} organizationId={data!.organizationId} text={text} />)}</div> : <p role="status" className="rounded-xl bg-muted/60 p-4 text-sm leading-6 text-muted-foreground">{text.emptyStays}</p> : <SectionPlaceholder state={state} />}</section>
        </div>

        <section id="previous" aria-labelledby="previous-title" className={`scroll-mt-24 ${panelFrame} bg-card p-5 sm:p-7`}><div className="mb-4 flex items-center gap-3"><span className="grid size-10 place-items-center rounded-xl bg-muted" aria-hidden="true"><History className="size-5" /></span><h2 id="previous-title" className="text-lg font-semibold">{text.previous}</h2></div>{state === "ready" ? previousStays.length ? <div className="space-y-3">{previousStays.map(item => <StayCard key={item.id} item={item} locale={locale} organizationId={data!.organizationId} text={text} />)}</div> : <p role="status" className="rounded-xl bg-muted/60 p-4 text-sm leading-6 text-muted-foreground">{text.emptyStays}</p> : <SectionPlaceholder state={state} />}</section>

        <section id="no-show" aria-labelledby="no-show-title" className={`scroll-mt-24 ${panelFrame} bg-card p-5 sm:p-7`}><div className="mb-4 flex items-center gap-3"><span className="grid size-10 place-items-center rounded-xl bg-muted" aria-hidden="true"><History className="size-5" /></span><h2 id="no-show-title" className="text-lg font-semibold">{text.noShows}</h2></div>{state === "ready" ? noShowStays.length ? <div className="space-y-3">{noShowStays.map(item => <StayCard key={item.id} item={item} locale={locale} organizationId={data!.organizationId} text={text} />)}</div> : <p role="status" className="rounded-xl bg-muted/60 p-4 text-sm leading-6 text-muted-foreground">{text.emptyStays}</p> : <SectionPlaceholder state={state} />}</section>

        <section aria-labelledby="account-title" className={`${panelFrame} bg-card p-5 sm:p-7`}><div className="flex items-start gap-4"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted" aria-hidden="true"><UserRound className="size-5" /></span><div className="min-w-0 flex-1 space-y-3"><h2 id="account-title" className="text-lg font-semibold">{text.account}</h2><p className="max-w-2xl text-sm leading-6 text-muted-foreground">{text.accountInfo}</p><Link href={signInUrl} className={`${buttonVariants({ variant: "outline" })} min-h-11 w-full sm:w-auto`}>{text.signInAgain}</Link></div></div></section>
      </div>
    </div>
  </main>;
}
