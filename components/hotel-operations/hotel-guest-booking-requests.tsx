"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MultiRoomRequestReview } from "./multi-room-request-review";
import { HotelRequestPaymentReview } from "./hotel-request-payment-review";

type RequestStatus = "RECEIVED" | "IN_REVIEW" | "OPTION_OFFERED" | "UNAVAILABLE" | "DECLINED" | "CLOSED";
type RequestFilter = RequestStatus | "ALL" | "NEEDS_ACTION";
type GuestRequest = {
  id: string;
  status: RequestStatus;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  childAges: number[];
  guestNames?: string[];
  preferredCategory: string | null;
  trackingCode?: string | null;
  roomTypeSlug: string | null;
  ratePlanCode: string | null;
  availabilityHint: "AVAILABLE" | "UNAVAILABLE" | "UNKNOWN";
  managerMessage: string | null;
  guestName: string;
  guestPhone: string;
  guestEmail: string | null;
  guestNote: string | null;
  version: number;
  createdAt: string;
  internalNote?: string | null;
  lines?: { id: string; roomTypeId: string; ratePlanId: string; roomSnapshot?: { room?: { name?: string }; rate?: { name?: string } }; guestNames: string[]; totalAmount: string; currency: string; reservationId: string | null }[];
};
type AllocationCandidate = { roomId: string; roomCode: string; roomTypeId: string; roomTypeName: string; ratePlanId: string; ratePlanName: string; totalAmount: string };
type AllocationExclusion = { roomCode: string; roomTypeName: string; reason: "OCCUPIED" | "MAINTENANCE" | "RATE_OR_INVENTORY" };
type AllocationResult = { candidates: AllocationCandidate[]; reservation: null | { reservationId: string; reference: string; totalAmount: string }; exclusions?: AllocationExclusion[] };
type AllocationGuest = { fullName: string; isPrimary: boolean; isChild: boolean; age?: number };

const labels = {
  fa: {
    title: "درخواست‌های اقامت", refresh: "به‌روزرسانی", autoRefresh: "درخواست‌های تازه هر ۶۰ ثانیه، تا وقتی این صفحه باز است، بررسی می‌شوند.", all: "همه وضعیت‌ها", searchLabel: "نام یا شماره تماس مهمان", searchPlaceholder: "جست‌وجوی نام یا شماره تماس", searchButton: "جست‌وجو", clearSearch: "پاک‌کردن جست‌وجو", loading: "در حال دریافت درخواست‌ها…", empty: "درخواستی ثبت نشده است.", emptyFiltered: "درخواستی با این وضعیت پیدا نشد.", error: "دریافت درخواست‌ها ناموفق بود.", saveError: "تغییر وضعیت ذخیره نشد. فهرست را تازه کنید.", retry: "تلاش دوباره", guest: "مهمان", receivedAt: "زمان دریافت", dates: "ورود / خروج", party: "مهمانان", room: "ترجیح اتاق", note: "درخواست مهمان", availability: "بررسی هنگام ثبت", status: "وضعیت", update: "تغییر وضعیت", more: "درخواست‌های قدیمی‌تر", received: "دریافت‌شده", review: "در حال بررسی", offered: "پیشنهاد برای بررسی", unavailable: "ناموجود", declined: "ردشده", closed: "بسته‌شده", checkAvailability: "بررسی دوباره موجودی", checking: "در حال بررسی…", available: "موجود در بررسی ثبت درخواست", noAvailability: "ناموجود در بررسی ثبت درخواست", unknown: "بررسی نشده", refreshAvailabilityError: "بررسی موجودی انجام نشد. دوباره تلاش کنید.",
  },
  en: {
    title: "Stay requests", refresh: "Refresh", autoRefresh: "New requests are checked every 60 seconds while this page is open.", all: "All statuses", searchLabel: "Guest name or phone number", searchPlaceholder: "Search name or phone number", searchButton: "Search", clearSearch: "Clear search", loading: "Loading requests…", empty: "No stay requests yet.", emptyFiltered: "No requests match this status.", error: "Could not load stay requests.", saveError: "Status was not saved. Refresh and retry.", retry: "Retry", guest: "Guest", receivedAt: "Received at", dates: "Check-in / check-out", party: "Guests", room: "Room preference", note: "Guest request", availability: "At submission", status: "Status", update: "Change status", more: "Load older requests", received: "Received", review: "Under review", offered: "Option offered", unavailable: "Unavailable", declined: "Declined", closed: "Closed", checkAvailability: "Recheck availability", checking: "Checking…", available: "Available when request was submitted", noAvailability: "Unavailable when request was submitted", unknown: "Not checked", refreshAvailabilityError: "Availability could not be checked. Try again.",
  },
  ar: {
    title: "طلبات الإقامة", refresh: "تحديث", autoRefresh: "يتم التحقق من الطلبات الجديدة كل ٦٠ ثانية ما دامت الصفحة مفتوحة.", all: "كل الحالات", searchLabel: "اسم الضيف أو رقم الهاتف", searchPlaceholder: "ابحث بالاسم أو رقم الهاتف", searchButton: "بحث", clearSearch: "مسح البحث", loading: "جارٍ تحميل الطلبات…", empty: "لا توجد طلبات إقامة بعد.", emptyFiltered: "لا توجد طلبات بهذه الحالة.", error: "تعذر تحميل الطلبات.", saveError: "لم تُحفظ الحالة. حدّث القائمة ثم أعد المحاولة.", retry: "إعادة المحاولة", guest: "الضيف", receivedAt: "وقت الاستلام", dates: "الوصول / المغادرة", party: "الضيوف", room: "تفضيل الغرفة", note: "طلب الضيف", availability: "عند الإرسال", status: "الحالة", update: "تغيير الحالة", more: "تحميل الطلبات الأقدم", received: "تم الاستلام", review: "قيد المراجعة", offered: "تم تقديم خيار", unavailable: "غير متاح", declined: "مرفوض", closed: "مغلق", checkAvailability: "إعادة التحقق من التوفر", checking: "جارٍ التحقق…", available: "كان متاحاً عند إرسال الطلب", noAvailability: "لم يكن متاحاً عند إرسال الطلب", unknown: "لم يتم التحقق", refreshAvailabilityError: "تعذر التحقق من التوفر. حاول مرة أخرى.",
  },
} as const;

const allocationText = {
  fa: { open: "تخصیص اتاق و نرخ", view: "مشاهده نتیجه تخصیص", loading: "در حال دریافت گزینه‌ها…", error: "دریافت گزینه‌های تخصیص ناموفق بود.", empty: "اتاق و نرخ سازگاری برای این درخواست پیدا نشد.", room: "اتاق فیزیکی", rate: "نرخ", guests: "نام همه مهمانان", adult: "بزرگسال", child: "کودک", name: "نام کامل", select: "انتخاب اتاق و نرخ", confirm: "تأیید رزرو قطعی پرداخت‌نشده", notice: "این اقدام یک رزرو قطعیِ پرداخت‌نشده ایجاد و به‌صورت پایدار ثبت می‌کند.", saving: "در حال ایجاد رزرو…", saveError: "نتیجه ثبت رزرو مشخص نیست؛ برای بررسی وضعیت، نتیجه تخصیص را دوباره باز کنید.", assigned: "رزرو برای این درخواست ایجاد شد", reference: "شماره رزرو", primary: "مهمان اصلی", total: "مبلغ کل", rial: "ریال", exclusions: "اتاق‌های پیشنهادداده‌نشده", occupied: "اتاق در این بازه اشغال است", maintenance: "اتاق در تعمیرات برنامه‌ریزی‌شده است", rateInventory: "نرخ یا موجودی برای این بازه در دسترس نیست" },
  en: { open: "Assign room and rate", view: "View allocation result", loading: "Loading candidates…", error: "Could not load allocation candidates.", empty: "No compatible room and rate candidates were found.", room: "Physical room", rate: "Rate", guests: "Names of all guests", adult: "Adult", child: "Child", name: "Full name", select: "Select room and rate", confirm: "Confirm unpaid reservation", notice: "This creates a confirmed, unpaid reservation and saves the result permanently.", saving: "Creating reservation…", saveError: "Reservation status is unclear. Reopen the allocation result to check its status.", assigned: "Reservation created for this request", reference: "Reservation reference", primary: "Primary guest", total: "Total", rial: "rial", exclusions: "Rooms excluded from suggestions", occupied: "Room is occupied for these dates", maintenance: "Room has scheduled maintenance", rateInventory: "Rate or inventory is unavailable for these dates" },
  ar: { open: "تخصيص الغرفة والسعر", view: "عرض نتيجة التخصيص", loading: "جارٍ تحميل الخيارات…", error: "تعذر تحميل خيارات التخصيص.", empty: "لم يتم العثور على غرفة وسعر مناسبين لهذا الطلب.", room: "الغرفة الفعلية", rate: "السعر", guests: "أسماء جميع الضيوف", adult: "بالغ", child: "طفل", name: "الاسم الكامل", select: "اختيار الغرفة والسعر", confirm: "تأكيد حجز نهائي غير مدفوع", notice: "ينشئ هذا الإجراء حجزاً نهائياً غير مدفوع ويحفظ النتيجة بشكل دائم.", saving: "جارٍ إنشاء الحجز…", saveError: "حالة الحجز غير واضحة. أعد فتح نتيجة التخصيص للتحقق من الحالة.", assigned: "تم إنشاء الحجز لهذا الطلب", reference: "مرجع الحجز", primary: "الضيف الرئيسي", total: "الإجمالي", rial: "ريال إيراني", exclusions: "الغرف المستبعدة من الاقتراحات", occupied: "الغرفة مشغولة خلال هذه التواريخ", maintenance: "توجد صيانة مجدولة للغرفة", rateInventory: "السعر أو المخزون غير متاح خلال هذه التواريخ" },
} as const;

const statuses: RequestStatus[] = ["RECEIVED", "IN_REVIEW", "OPTION_OFFERED", "UNAVAILABLE", "DECLINED", "CLOSED"];
const statusLabelKey: Record<RequestStatus, keyof typeof labels.en> = {
  RECEIVED: "received", IN_REVIEW: "review", OPTION_OFFERED: "offered", UNAVAILABLE: "unavailable", DECLINED: "declined", CLOSED: "closed",
};
const transitions: Record<RequestStatus, RequestStatus[]> = {
  RECEIVED: ["IN_REVIEW", "OPTION_OFFERED", "UNAVAILABLE", "DECLINED", "CLOSED"],
  IN_REVIEW: ["OPTION_OFFERED", "UNAVAILABLE", "DECLINED", "CLOSED"],
  OPTION_OFFERED: ["IN_REVIEW", "CLOSED"],
  UNAVAILABLE: ["IN_REVIEW", "CLOSED"],
  DECLINED: ["CLOSED"],
  CLOSED: [],
};

function RequestActivity({ base, request, language }: { base: string; request: GuestRequest; language: "fa" | "en" | "ar" }) {
  const [history, setHistory] = useState<{ timezone: string; limited: boolean; events: { id: string; type: "status" | "note"; createdAt: string; from: RequestStatus | null; to: RequestStatus | null }[] } | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const text = language === "fa" ? { title: "سابقه فعالیت", loading: "در حال دریافت…", error: "دریافت سابقه ناموفق بود.", empty: "فعالیتی ثبت نشده است.", note: "یادداشت ویرایش شد", status: "تغییر وضعیت", limited: "حداکثر ۵۰ رویداد اخیر بررسی شد." } : language === "ar" ? { title: "سجل النشاط", loading: "جارٍ التحميل…", error: "تعذر تحميل السجل.", empty: "لا يوجد نشاط مسجل.", note: "تم تعديل الملاحظة", status: "تغيير الحالة", limited: "تم فحص أحدث ٥٠ حدثاً كحد أقصى." } : { title: "Activity history", loading: "Loading…", error: "Could not load activity.", empty: "No recorded activity.", note: "Note edited", status: "Status changed", limited: "At most the latest 50 events were checked." };
  const open = async () => {
    setState("loading");
    try {
      const response = await fetch(`${base}/${encodeURIComponent(request.id)}/activity`, { credentials: "same-origin", cache: "no-store" });
      if (!response.ok) throw new Error();
      setHistory(await response.json()); setState("idle");
    } catch { setState("error"); }
  };
  return <details className="rounded-md border p-3 text-sm" onToggle={(event) => { if (event.currentTarget.open) void open(); }}>
    <summary className="cursor-pointer font-medium">{text.title}</summary>
    {state === "loading" ? <p role="status">{text.loading}</p> : state === "error" ? <p role="alert">{text.error}</p> : history && <div className="mt-2 space-y-2">{history.events.length === 0 ? <p>{text.empty}</p> : <ol className="space-y-2">{history.events.map((event) => <li key={event.id}><time dateTime={event.createdAt}>{new Intl.DateTimeFormat(language === "fa" ? "fa-IR" : language, { dateStyle: "medium", timeStyle: "short", timeZone: history.timezone }).format(new Date(event.createdAt))}</time>{" — "}{event.type === "note" ? text.note : <>{text.status}: {event.from && labels[language][statusLabelKey[event.from]]} → {event.to && labels[language][statusLabelKey[event.to]]}</>}</li>)}</ol>}{history.limited && <p>{text.limited}</p>}</div>}
  </details>;
}

export function HotelGuestBookingRequests({ organizationId, propertyId, locale }: { organizationId: string; propertyId: string; locale: string }) {
  const language = locale === "en" || locale === "ar" ? locale : "fa";
  const text = labels[language];
  const base = useMemo(() => `/api/organizations/${encodeURIComponent(organizationId)}/hotels/${encodeURIComponent(propertyId)}/booking-requests`, [organizationId, propertyId]);
  const [requests, setRequests] = useState<GuestRequest[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [filter, setFilter] = useState<RequestFilter>("ALL");
  const [oldestFirst, setOldestFirst] = useState(false);
  const [now, setNow] = useState(0);
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusUpdatingId, setStatusUpdatingId] = useState<string | null>(null);
  const [statusFeedback, setStatusFeedback] = useState<{ id: string; status: RequestStatus } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copyFeedback, setCopyFeedback] = useState<{ id: string; ok: boolean } | null>(null);
  const [messages, setMessages] = useState<Record<string, string>>({});
  const [noteFeedback, setNoteFeedback] = useState<Record<string, "saved" | "error" | "conflict">>({});
  const [allocationData, setAllocationData] = useState<Record<string, AllocationResult>>({});
  const [allocationLoading, setAllocationLoading] = useState<string | null>(null);
  const [allocationError, setAllocationError] = useState<Record<string, string>>({});
  const [allocationSelection, setAllocationSelection] = useState<Record<string, string>>({});
  const [allocationGuests, setAllocationGuests] = useState<Record<string, AllocationGuest[]>>({});
  const [allocationSaving, setAllocationSaving] = useState<string | null>(null);
  const [allocationCreated, setAllocationCreated] = useState<Record<string, { reservationId: string; reference: string; totalAmount: string }>>({});
  const statusActionText = language === "fa" ? { saving: "در حال ذخیره وضعیت…", updated: "وضعیت درخواست به {status} تغییر کرد." } : language === "ar" ? { saving: "جارٍ حفظ الحالة…", updated: "تم تحديث حالة الطلب إلى {status}." } : { saving: "Saving status…", updated: "Request status updated to {status}." };
  const noteText = language === "fa" ? { save: "ذخیره یادداشت", saving: "در حال ذخیره…", saved: "ذخیره شد", unsaved: "تغییرات ذخیره‌نشده", error: "ذخیره ناموفق بود؛ متن حفظ شد.", conflict: "درخواست تغییر کرده است؛ پس از نگهداری متن، فهرست را تازه کنید." } : language === "ar" ? { save: "حفظ الملاحظة", saving: "جارٍ الحفظ…", saved: "تم الحفظ", unsaved: "تغييرات غير محفوظة", error: "تعذر الحفظ؛ تم الاحتفاظ بالنص.", conflict: "تغير الطلب؛ احتفظ بالنص ثم حدّث القائمة." } : { save: "Save note", saving: "Saving…", saved: "Saved", unsaved: "Unsaved changes", error: "Could not save; your text is preserved.", conflict: "This request changed; keep your text and refresh the list." };
  const latestLoadId = useRef(0);
  const selectedFilter = useRef<RequestFilter>("ALL");
  const selectedSearch = useRef("");
  const loadInFlight = useRef(false);
  const loadedOlderPages = useRef(false);
  const dirtyMessages = useRef(new Set<string>());
  const [draftWarning, setDraftWarning] = useState(false);
  const guardNavigation = () => {
    if (dirtyMessages.current.size === 0) return true;
    setDraftWarning(true);
    return false;
  };

  const load = useCallback(async (nextCursor?: string | null, append = false, statusFilter: RequestFilter = filter, searchFilter = selectedSearch.current) => {
    loadInFlight.current = true;
    if (!append) loadedOlderPages.current = false;
    const loadId = ++latestLoadId.current;
    setLoading(true); setError("");
    try {
      const url = new URL(base, window.location.origin);
      if (nextCursor) url.searchParams.set("cursor", nextCursor);
      if (statusFilter !== "ALL") url.searchParams.set("status", statusFilter);
      if (searchFilter) url.searchParams.set("search", searchFilter);
      if (oldestFirst) url.searchParams.set("sort", "oldest");
      const response = await fetch(url, { credentials: "same-origin", cache: "no-store" });
      const data = await response.json().catch(() => null) as { requests?: GuestRequest[]; nextCursor?: string | null } | null;
      if (!response.ok || !Array.isArray(data?.requests)) throw new Error(text.error);
      if (loadId !== latestLoadId.current || dirtyMessages.current.size > 0) return;
      setRequests((current) => {
        if (!append) return data.requests!;
        loadedOlderPages.current = true;
        return [...current, ...data.requests!];
      });
      setCursor(data.nextCursor || null);
    } catch (cause) {
      if (loadId === latestLoadId.current) setError(cause instanceof Error ? cause.message : text.error);
    } finally {
      loadInFlight.current = false;
      if (loadId === latestLoadId.current) setLoading(false);
    }
  }, [base, filter, oldestFirst, text.error]);

  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 60_000); setNow(Date.now()); return () => window.clearInterval(timer); }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible" || loadInFlight.current || loadedOlderPages.current || busyId || dirtyMessages.current.size > 0 || document.activeElement instanceof HTMLTextAreaElement) return;
      void load(null, false, selectedFilter.current);
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [busyId, load]);

  const update = async (request: GuestRequest, status: RequestStatus) => {
    if ([...dirtyMessages.current].some((id) => id !== request.id)) { setDraftWarning(true); return; }
    latestLoadId.current += 1; setLoading(false);
    const filterAtStart = selectedFilter.current;
    setBusyId(request.id); setStatusUpdatingId(request.id); setStatusFeedback(null); setError("");
    try {
      const response = await fetch(`${base}/${encodeURIComponent(request.id)}`, {
        method: "PATCH", credentials: "same-origin", headers: { "content-type": "application/json" },
        body: JSON.stringify({ status, expectedVersion: request.version, managerMessage: messages[request.id] || "" }),
      });
      if (!response.ok) throw new Error(text.saveError);
      const updated = await response.json() as Pick<GuestRequest, "id" | "status" | "managerMessage" | "version">;
      setStatusFeedback({ id: request.id, status: updated.status });
      const activeFilter = selectedFilter.current;
      if (activeFilter !== filterAtStart || (activeFilter !== "ALL" && (activeFilter === "NEEDS_ACTION" ? !["RECEIVED", "IN_REVIEW"].includes(updated.status) : updated.status !== activeFilter))) {
        setRequests((current) => current.filter((item) => item.id !== updated.id));
        setCursor(null);
        void load(null, false, activeFilter);
      } else {
        setRequests((current) => current.map((item) => item.id === updated.id ? { ...item, status: updated.status, managerMessage: updated.managerMessage, version: updated.version } : item));
      }
      dirtyMessages.current.delete(request.id);
      setMessages((current) => ({ ...current, [request.id]: updated.managerMessage || "" }));
    } catch { setError(text.saveError); }
    finally { setBusyId(null); setStatusUpdatingId(null); }
  };

  const saveNote = async (request: GuestRequest) => {
    latestLoadId.current += 1; setLoading(false);
    const submitted = messages[request.id] ?? request.managerMessage ?? "";
    setBusyId(request.id);
    setNoteFeedback((current) => { const next = { ...current }; delete next[request.id]; return next; });
    try {
      const response = await fetch(`${base}/${encodeURIComponent(request.id)}`, {
        method: "PATCH", credentials: "same-origin", headers: { "content-type": "application/json" },
        body: JSON.stringify({ expectedVersion: request.version, managerMessage: submitted }),
      });
      if (!response.ok) { setNoteFeedback((current) => ({ ...current, [request.id]: response.status === 409 ? "conflict" : "error" })); return; }
      const updated = await response.json() as Pick<GuestRequest, "id" | "status" | "managerMessage" | "version">;
      setRequests((current) => current.map((item) => item.id === updated.id ? { ...item, managerMessage: updated.managerMessage, version: updated.version } : item));
      setMessages((current) => ({ ...current, [request.id]: updated.managerMessage || "" }));
      dirtyMessages.current.delete(request.id);
      setNoteFeedback((current) => ({ ...current, [request.id]: "saved" }));
    } catch { setNoteFeedback((current) => ({ ...current, [request.id]: "error" })); }
    finally { setBusyId(null); }
  };

  const recheckAvailability = async (request: GuestRequest) => {
    if (!guardNavigation()) return;
    latestLoadId.current += 1; setLoading(false);
    setBusyId(request.id); setError("");
    try {
      const response = await fetch(`${base}/${encodeURIComponent(request.id)}/availability`, { method: "POST", credentials: "same-origin" });
      const result = await response.json().catch(() => null) as { availabilityHint?: GuestRequest["availabilityHint"]; version?: number } | null;
      if (!response.ok || !result?.availabilityHint || typeof result.version !== "number") throw new Error(text.refreshAvailabilityError);
      if (!dirtyMessages.current.has(request.id)) setRequests((current) => current.map((item) => item.id === request.id ? { ...item, availabilityHint: result.availabilityHint!, version: result.version! } : item));
    } catch { setError(text.refreshAvailabilityError); }
    finally { setBusyId(null); }
  };

  const loadAllocation = async (request: GuestRequest) => {
    if (!guardNavigation()) return;
    setAllocationLoading(request.id); setAllocationError((current) => ({ ...current, [request.id]: "" }));
    try {
      const response = await fetch(`${base}/${encodeURIComponent(request.id)}/allocation`, { credentials: "same-origin", cache: "no-store" });
      const result = await response.json().catch(() => null) as AllocationResult | null;
      if (!response.ok || !Array.isArray(result?.candidates)) throw new Error();
      setAllocationData((current) => ({ ...current, [request.id]: result! }));
      setAllocationSelection((current) => current[request.id] ? current : ({ ...current, [request.id]: result!.candidates[0] ? `${result!.candidates[0].roomId}:${result!.candidates[0].ratePlanId}` : "" }));
      if (!allocationGuests[request.id]) {
        const submittedNames = request.guestNames?.length ? request.guestNames : null;
        const guests: AllocationGuest[] = [
          ...Array.from({ length: request.adults }, (_, index) => ({ fullName: submittedNames?.[index] || (index === 0 ? request.guestName : ""), isPrimary: index === 0, isChild: false })),
          ...Array.from({ length: request.children }, (_, index) => ({ fullName: submittedNames?.[request.adults + index] || "", isPrimary: false, isChild: true, ...(request.childAges[index] !== undefined ? { age: request.childAges[index] } : {}) })),
        ];
        setAllocationGuests((current) => ({ ...current, [request.id]: guests }));
      }
    } catch { setAllocationError((current) => ({ ...current, [request.id]: allocationText[language].error })); }
    finally { setAllocationLoading(null); }
  };

  const confirmAllocation = async (request: GuestRequest) => {
    const state = allocationData[request.id];
    const guests = allocationGuests[request.id] || [];
    const candidate = state?.candidates.find((item) => `${item.roomId}:${item.ratePlanId}` === allocationSelection[request.id]);
    if (!candidate || guests.length !== request.adults + request.children || guests.some((guest) => !guest.fullName.trim()) || !guests.some((guest) => guest.isPrimary)) return;
    if (!guardNavigation()) return;
    setAllocationSaving(request.id); setAllocationError((current) => ({ ...current, [request.id]: "" }));
    try {
      const response = await fetch(`${base}/${encodeURIComponent(request.id)}/allocation`, {
        method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
        body: JSON.stringify({ roomId: candidate.roomId, ratePlanId: candidate.ratePlanId, expectedVersion: request.version, expectedTotal: candidate.totalAmount, guests: guests.map((guest) => ({ ...guest, fullName: guest.fullName.trim() })) }),
      });
      const result = await response.json().catch(() => null) as { reservationId?: string; reference?: string; totalAmount?: string } | null;
      if (!response.ok || !result?.reservationId || !result.reference || typeof result.totalAmount !== "string") throw new Error();
      const created = { reservationId: result.reservationId, reference: result.reference, totalAmount: result.totalAmount };
      setAllocationCreated((current) => ({ ...current, [request.id]: created }));
      setAllocationData((current) => ({ ...current, [request.id]: { ...(current[request.id] || { candidates: [], reservation: null }), reservation: created } }));
      setRequests((current) => current.map((item) => item.id === request.id ? { ...item, status: "CLOSED" } : item));
    } catch { setAllocationError((current) => ({ ...current, [request.id]: allocationText[language].saveError })); }
    finally { setAllocationSaving(null); }
  };

  const date = (value: string) => {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? value : new Intl.DateTimeFormat(language === "fa" ? "fa-IR" : language === "ar" ? "ar" : "en", { dateStyle: "medium", timeZone: "UTC" }).format(parsed);
  };
  const receivedAt = (value: string) => {
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return value;
    return new Intl.DateTimeFormat(language === "fa" ? "fa-IR" : language === "ar" ? "ar" : "en", {
      dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Tehran",
    }).format(parsed);
  };
  const shown = requests;
  const needsAction = (status: RequestStatus) => status === "RECEIVED" || status === "IN_REVIEW";
  const newCount = shown.filter((request) => request.status === "RECEIVED").length;
  const actionCount = shown.filter((request) => needsAction(request.status)).length;
  const indicators = language === "fa"
    ? { scope: "درخواست‌های بارگذاری‌شده", fresh: "جدید و بررسی‌نشده", action: "نیازمند اقدام پذیرش" }
    : language === "ar"
      ? { scope: "الطلبات المحمّلة", fresh: "جديد ولم يُراجع", action: "يتطلب إجراء الاستقبال" }
      : { scope: "Loaded requests", fresh: "New and unreviewed", action: "Reception action needed" };
  const changeFilter = (nextFilter: RequestFilter) => {
    if (!guardNavigation()) return;
    if (nextFilter === selectedFilter.current) return;
    selectedFilter.current = nextFilter; loadedOlderPages.current = false; latestLoadId.current += 1;
    setCursor(null); setRequests([]); setFilter(nextFilter);
  };
  const copyPhone = async (request: GuestRequest) => {
    try { await navigator.clipboard.writeText(request.guestPhone); setCopyFeedback({ id: request.id, ok: true }); }
    catch { setCopyFeedback({ id: request.id, ok: false }); }
  };
  const copyLabels = language === "fa" ? { copy: "کپی شماره", copied: "شماره کپی شد", failed: "کپی انجام نشد؛ شماره را دستی انتخاب کنید" } : language === "ar" ? { copy: "نسخ الرقم", copied: "تم نسخ الرقم", failed: "تعذر النسخ؛ حدد الرقم يدوياً" } : { copy: "Copy number", copied: "Number copied", failed: "Could not copy; select the number manually" };
  const applySearch = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!guardNavigation()) return;
    const nextSearch = searchInput.trim();
    selectedSearch.current = nextSearch;
    setAppliedSearch(nextSearch);
    loadedOlderPages.current = false;
    latestLoadId.current += 1;
    setCursor(null);
    void load(null, false, selectedFilter.current, nextSearch);
  };
  const clearSearch = () => {
    if (!guardNavigation()) return;
    setSearchInput("");
    selectedSearch.current = "";
    setAppliedSearch("");
    loadedOlderPages.current = false;
    latestLoadId.current += 1;
    setCursor(null);
    void load(null, false, selectedFilter.current, "");
  };

  return <section id="hotel-stay-requests" className="mt-8 scroll-mt-24 space-y-4 rounded-xl border bg-card p-4 sm:p-6" dir={language === "fa" || language === "ar" ? "rtl" : "ltr"} aria-labelledby="hotel-stay-requests-title">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h2 id="hotel-stay-requests-title" className="text-xl font-semibold">{text.title}</h2>
      <div className="flex flex-wrap gap-2">
        <label className="sr-only" htmlFor="hotel-request-status-filter">{text.status}</label>
        <select id="hotel-request-status-filter" className="rounded-md border bg-background px-3 py-2 text-sm" value={filter} onChange={(event) => changeFilter(event.target.value as RequestFilter)}>
          <option value="ALL">{text.all}</option>
          <option value="NEEDS_ACTION">{indicators.action}</option>
          {statuses.map((status) => <option key={status} value={status}>{text[statusLabelKey[status]]}</option>)}
        </select>
        <button type="button" className="rounded-md border px-3 py-2 text-sm" onClick={() => { if (guardNavigation()) void load(); }} disabled={loading}>{text.refresh}</button>
      </div>
    </header>
    <button type="button" className="rounded-md border border-amber-600 px-4 py-2 font-medium" aria-pressed={filter === "NEEDS_ACTION"} onClick={() => changeFilter(filter === "NEEDS_ACTION" ? "ALL" : "NEEDS_ACTION")}>{indicators.action}</button>
    <button type="button" className="min-h-11 rounded-md border px-4 py-2 text-sm" aria-pressed={oldestFirst} disabled={Boolean(busyId)} onClick={() => { if (guardNavigation()) setOldestFirst((value) => !value); }}>{language === "fa" ? "قدیمی‌ترین درخواست‌ها ابتدا" : language === "ar" ? "الطلبات الأقدم أولاً" : "Oldest requests first"}</button>
    <form className="flex flex-wrap gap-2" onSubmit={applySearch}>
      <label className="sr-only" htmlFor="hotel-request-search">{text.searchLabel}</label>
      <input id="hotel-request-search" className="min-w-56 flex-1 rounded-md border bg-background px-3 py-2 text-sm" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder={text.searchPlaceholder} minLength={2} maxLength={80} />
      <button type="submit" className="rounded-md border px-3 py-2 text-sm" disabled={loading}>{text.searchButton}</button>
      {appliedSearch && <button type="button" className="rounded-md border px-3 py-2 text-sm" onClick={clearSearch} disabled={loading}>{text.clearSearch}</button>}
    </form>
    <p className="text-xs text-muted-foreground">{text.autoRefresh}</p>
    <div className="flex flex-wrap gap-2 text-sm" aria-live="polite"><span>{indicators.scope}:</span><span>{indicators.fresh}: {newCount}</span><span>{indicators.action}: {actionCount}</span></div>
    {draftWarning && <div className="rounded-md border border-amber-600 p-3 text-sm" role="alert"><p>{language === "fa" ? "یادداشت ذخیره‌نشده دارید. برای ادامه، آن را ذخیره کنید یا به مقدار قبلی برگردانید." : language === "ar" ? "لديك ملاحظة غير محفوظة. احفظها أو أعدها إلى قيمتها السابقة للمتابعة." : "You have an unsaved note. Save it or restore its previous value before continuing."}</p><button type="button" className="mt-2 min-h-11 underline" onClick={() => setDraftWarning(false)}>{language === "fa" ? "ادامه ویرایش" : language === "ar" ? "متابعة التحرير" : "Continue editing"}</button></div>}
    {error && <p className="rounded-md border border-destructive/40 p-3 text-sm text-destructive" role="alert">{error} <button className="underline" onClick={() => { if (guardNavigation()) void load(); }}>{text.retry}</button></p>}
    {loading && <p className="text-sm text-muted-foreground" role="status">{text.loading}</p>}
    {!loading && !shown.length && !error && <p className="rounded-lg border p-4 text-sm text-muted-foreground">{filter === "ALL" ? text.empty : text.emptyFiltered}</p>}
    <div className="grid gap-3">
      {shown.map((request) => {
        const multi = Boolean(request.lines?.length);
        const coordination = !multi && request.roomTypeSlug === null && request.ratePlanCode === null;
        const nextStatuses = transitions[request.status].filter((status) => (!multi || status !== "CLOSED") && (!coordination || (status !== "OPTION_OFFERED" && status !== "UNAVAILABLE")));
        const categoryLabels: Record<string, Record<string, string>> = {
          "vip-suite": { fa: "سوئیت VIP دو اتاقه", en: "VIP Two-Room Suite", ar: "جناح VIP بغرفتين" },
          "standard-room": { fa: "اتاق استاندارد", en: "Standard Room", ar: "غرفة قياسية" },
          "studio-suite": { fa: "سوئیت استودیو", en: "Studio Suite", ar: "جناح استوديو" },
        };
        const category = request.preferredCategory ? categoryLabels[request.preferredCategory]?.[language] ?? request.preferredCategory : null;
        const noPreference = language === "fa" ? "ترجیح اتاق ثبت نشده" : language === "ar" ? "لم يُسجّل تفضيل للغرفة" : "No room preference recorded";
        const availabilityText = request.availabilityHint === "AVAILABLE" ? text.available : request.availabilityHint === "UNAVAILABLE" ? text.noAvailability : text.unknown;
        const allocationOpen = needsAction(request.status) || request.status === "OPTION_OFFERED";
        return <article key={request.id} className={`space-y-3 rounded-lg border p-4 ${needsAction(request.status) ? "border-amber-500 bg-amber-50/40 dark:bg-amber-950/20" : ""}`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><h3 className="font-semibold">{request.guestName}</h3><a className="text-sm underline" href={`tel:${encodeURIComponent(request.guestPhone)}`} dir="ltr">{request.guestPhone}</a> <button type="button" className="min-h-11 rounded-md border px-3 text-sm" onClick={() => void copyPhone(request)}>{copyLabels.copy}</button>{copyFeedback?.id === request.id && <span className="ms-2 text-sm" role="status">{copyFeedback.ok ? copyLabels.copied : copyLabels.failed}</span>}{request.guestEmail && <p className="text-sm" dir="ltr">{request.guestEmail}</p>}<p className="mt-1 text-xs text-muted-foreground"><span>{text.receivedAt}: </span><time dateTime={request.createdAt}>{receivedAt(request.createdAt)}</time></p></div>
            <div className="flex flex-wrap gap-2"><span className="rounded-full border px-3 py-1 text-sm">{text[statusLabelKey[request.status]]}</span>{needsAction(request.status) && <span className="rounded-full border border-amber-600 px-3 py-1 text-sm font-medium">{request.status === "RECEIVED" ? indicators.fresh : indicators.action}</span>}</div>
          </div>
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div><dt className="font-medium">{text.dates}</dt><dd>{date(request.checkIn)} – {date(request.checkOut)}</dd></div>
            <div><dt className="font-medium">{text.party}</dt><dd>{request.adults} + {request.children}{request.childAges.length ? ` (${request.childAges.join(", ")})` : ""}</dd>{request.guestNames?.some((name) => name.trim()) && <ul className="mt-1 list-inside list-disc">{request.guestNames.map((name, index) => name.trim() && <li key={`${request.id}-guest-name-${index}`}>{name} <span className="text-muted-foreground">({index < request.adults ? (language === "fa" ? "بزرگسال" : language === "ar" ? "بالغ" : "Adult") : (language === "fa" ? "کودک" : language === "ar" ? "طفل" : "Child")})</span></li>)}</ul>}</div>
            <div><dt className="font-medium">{text.room}</dt><dd>{multi ? <ul>{request.lines!.map(line => <li key={line.id}>{line.roomSnapshot?.room?.name || line.roomTypeId} · {line.roomSnapshot?.rate?.name || line.ratePlanId} · {line.totalAmount} {line.currency} · {line.guestNames.join(", ")}</li>)}</ul> : coordination ? category || noPreference : [request.roomTypeSlug, request.ratePlanCode].filter(Boolean).join(" · ") || "—"}</dd></div>
            {!coordination && !multi && <div><dt className="font-medium">{text.availability}</dt><dd>{availabilityText} <button type="button" className="ms-2 underline" disabled={busyId === request.id} onClick={() => void recheckAvailability(request)}>{busyId === request.id ? text.checking : text.checkAvailability}</button></dd></div>}
          </dl>
          {request.trackingCode && <p className="text-sm">{language === "fa" ? "کد پیگیری" : language === "ar" ? "رمز التتبع" : "Tracking code"} <bdi dir="ltr" className="font-mono">{request.trackingCode}</bdi></p>}
          {multi && <MultiRoomRequestReview base={base} request={request} language={language} open={allocationOpen} message={messages[request.id] ?? request.managerMessage ?? ""}
            onVersion={(version, internalNote) => setRequests(current => current.map(item => item.id === request.id ? { ...item, version, internalNote } : item))}
            onComplete={() => { dirtyMessages.current.delete(request.id); void load(); }} />}
          {!multi && (allocationOpen || request.status === "CLOSED" || allocationCreated[request.id] || allocationData[request.id]?.reservation) && <div className="space-y-3 rounded-md border p-3">
            {(allocationOpen || request.status === "CLOSED") && <button type="button" className="min-h-11 rounded-md border px-3 text-sm" disabled={Boolean(busyId) || allocationLoading === request.id || allocationSaving === request.id} onClick={() => void loadAllocation(request)}>{allocationLoading === request.id ? allocationText[language].loading : allocationOpen ? allocationText[language].open : allocationText[language].view}</button>}
            {allocationLoading === request.id && <p role="status" className="text-sm">{allocationText[language].loading}</p>}
            {(allocationError[request.id] || allocationData[request.id]?.reservation || allocationCreated[request.id]) && <div role={allocationError[request.id] ? "alert" : "status"} className="text-sm">
              {allocationError[request.id] || ((allocationData[request.id]?.reservation || allocationCreated[request.id]) && <>{allocationText[language].assigned}: <strong>{allocationText[language].reference}: {(allocationCreated[request.id] || allocationData[request.id]?.reservation)?.reference}</strong> · {allocationText[language].total}: <strong>{(allocationCreated[request.id] || allocationData[request.id]?.reservation)?.totalAmount} {allocationText[language].rial}</strong></>)}
            </div>}
            {allocationData[request.id] && !allocationData[request.id].reservation && allocationOpen && <>
              {!!allocationData[request.id].exclusions?.length && <div className="space-y-1 text-sm"><p className="font-medium">{allocationText[language].exclusions}</p><ul className="list-inside list-disc">{allocationData[request.id].exclusions!.map((excluded, index) => <li key={`${excluded.roomCode}-${index}`}>{excluded.roomCode} · {excluded.roomTypeName}: {excluded.reason === "OCCUPIED" ? allocationText[language].occupied : excluded.reason === "MAINTENANCE" ? allocationText[language].maintenance : allocationText[language].rateInventory}</li>)}</ul></div>}
              {allocationData[request.id].candidates.length === 0 ? <p className="text-sm text-muted-foreground">{allocationText[language].empty}</p> : <>
                <label className="grid gap-1 text-sm"><span className="font-medium">{allocationText[language].select}</span><select className="min-h-11 rounded-md border bg-background px-3 py-2" value={allocationSelection[request.id] || ""} disabled={Boolean(busyId) || allocationSaving === request.id} onChange={(event) => setAllocationSelection((current) => ({ ...current, [request.id]: event.target.value }))}>
                  {allocationData[request.id].candidates.map((candidate) => <option key={`${candidate.roomId}:${candidate.ratePlanId}`} value={`${candidate.roomId}:${candidate.ratePlanId}`}>{allocationText[language].room}: {candidate.roomCode} · {candidate.roomTypeName} — {allocationText[language].rate}: {candidate.ratePlanName} — {allocationText[language].total}: {candidate.totalAmount} {allocationText[language].rial}</option>)}
                </select></label>
                {(() => { const selected = allocationData[request.id].candidates.find((item) => `${item.roomId}:${item.ratePlanId}` === allocationSelection[request.id]); return selected && <p className="text-sm font-medium">{allocationText[language].total}: {selected.totalAmount} {allocationText[language].rial}</p>; })()}
                <fieldset className="space-y-2"><legend className="text-sm font-medium">{allocationText[language].guests}</legend>
                  {(allocationGuests[request.id] || []).map((guest, index) => <label key={`${request.id}-guest-${index}`} className="grid gap-1 text-sm"><span>{guest.isChild ? `${allocationText[language].child}${guest.age === undefined ? "" : ` (${guest.age})`}` : allocationText[language].adult}{guest.isPrimary ? ` — ${allocationText[language].primary}` : ""} · {allocationText[language].name}</span><input className="min-h-11 rounded-md border bg-background px-3 py-2" required maxLength={160} value={guest.fullName} disabled={Boolean(busyId) || allocationSaving === request.id} onChange={(event) => setAllocationGuests((current) => ({ ...current, [request.id]: (current[request.id] || []).map((item, itemIndex) => itemIndex === index ? { ...item, fullName: event.target.value } : item) }))} /></label>)}
                </fieldset>
                <p className="text-sm text-muted-foreground">{allocationText[language].notice}</p>
                <button type="button" className="min-h-11 rounded-md border border-primary px-3 text-sm font-medium" disabled={Boolean(busyId) || allocationSaving === request.id || !allocationData[request.id].candidates.some((item) => `${item.roomId}:${item.ratePlanId}` === allocationSelection[request.id]) || !(allocationGuests[request.id] || []).length || (allocationGuests[request.id] || []).some((guest) => !guest.fullName.trim())} onClick={() => void confirmAllocation(request)}>{allocationSaving === request.id ? allocationText[language].saving : allocationText[language].confirm}</button>
              </>}
            </>}
          </div>}
          {request.guestNote && <p className="rounded-md bg-muted p-3 text-sm"><strong>{text.note}: </strong>{request.guestNote}</p>}
          {needsAction(request.status) && <p className="text-sm font-medium">{language === "fa" ? "در انتظار پیگیری — زمان از دریافت" : language === "ar" ? "بانتظار المتابعة — الوقت منذ الاستلام" : "Awaiting attention — time since received"}: {(() => { if (!now) return "—"; const minutes = Math.max(0, Math.floor((now - new Date(request.createdAt).getTime()) / 60_000)); const unit = minutes >= 1440 ? "day" : minutes >= 60 ? "hour" : "minute"; const amount = unit === "day" ? Math.floor(minutes / 1440) : unit === "hour" ? Math.floor(minutes / 60) : minutes; return Number.isFinite(amount) ? new Intl.RelativeTimeFormat(language === "fa" ? "fa-IR" : language, { numeric: "always" }).format(-amount, unit) : "—"; })()}</p>}
          <label className="grid gap-1 text-sm"><span className="font-medium">{coordination ? (language === "fa" ? "یادداشت داخلی پذیرش (برای مهمان نمایش داده نمی‌شود)" : language === "ar" ? "ملاحظة داخلية للاستقبال (لا تظهر للضيف)" : "Internal reception note (not shown to guest)") : (language === "fa" ? "پیام پذیرش برای مهمان" : language === "ar" ? "رسالة الاستقبال إلى الضيف" : "Reception message to guest")}</span><textarea className="min-h-20 rounded-md border bg-background p-3" maxLength={500} disabled={busyId === request.id} value={messages[request.id] ?? request.managerMessage ?? ""} onChange={(event) => { const value = event.target.value; if (value === (request.managerMessage ?? "")) dirtyMessages.current.delete(request.id); else dirtyMessages.current.add(request.id); setMessages((current) => ({ ...current, [request.id]: value })); }} /></label>
          <div className="flex flex-wrap items-center gap-2"><button type="button" className="min-h-11 rounded-md border px-3 text-sm" disabled={Boolean(busyId) || (messages[request.id] ?? request.managerMessage ?? "") === (request.managerMessage ?? "")} onClick={() => void saveNote(request)}>{busyId === request.id ? noteText.saving : noteText.save}</button>{(noteFeedback[request.id] || (messages[request.id] ?? request.managerMessage ?? "") !== (request.managerMessage ?? "")) && <span role="status" className="text-sm">{noteFeedback[request.id] === "conflict" ? noteText.conflict : noteFeedback[request.id] === "error" ? noteText.error : (messages[request.id] ?? request.managerMessage ?? "") !== (request.managerMessage ?? "") ? noteText.unsaved : noteFeedback[request.id] === "saved" ? noteText.saved : ""}</span>}</div>
          {nextStatuses.length > 0 && <div className="flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor={`request-status-${request.id}`}>{text.update}</label>
            <select id={`request-status-${request.id}`} className="min-h-11 rounded-md border bg-background px-3 py-2 text-sm" value="" disabled={busyId === request.id} onChange={(event) => { const value = event.target.value as RequestStatus; if (value) void update(request, value); }}>
              <option value="" disabled>{text.update}</option>
              {nextStatuses.map((status) => <option key={status} value={status}>{text[statusLabelKey[status]]}</option>)}
            </select>
            <p data-status-update-feedback role="status" aria-live="polite" aria-atomic="true" className="text-sm text-muted-foreground">{statusUpdatingId === request.id ? statusActionText.saving : statusFeedback?.id === request.id ? statusActionText.updated.replace("{status}", text[statusLabelKey[statusFeedback.status]]) : ""}</p>
          </div>}
          <HotelRequestPaymentReview url={`${base}/${encodeURIComponent(request.id)}/payments`} language={language} />
          <RequestActivity key={`${request.id}-${request.version}`} base={base} request={request} language={language} />
        </article>;
      })}
    </div>
    {cursor && <button type="button" className="w-full rounded-md border px-3 py-2 text-sm" disabled={loading} onClick={() => { if (guardNavigation()) void load(cursor, true); }}>{text.more}</button>}
  </section>;
}
