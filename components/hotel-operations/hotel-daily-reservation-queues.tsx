"use client";

import { useEffect, useRef, useState } from "react";
import { HotelReceptionLifecycle, type ReceptionSchedule } from "@/components/hotel-operations/hotel-reception-lifecycle";
import { HotelStayActions } from "@/components/hotel-operations/hotel-stay-actions";
import { Button } from "@/components/ui/button";
import { refreshMatches, reservationCenterRefreshEvent } from "@/lib/hotel/management/reservation-center-feedback";
import { isHotelDailyQueuePage, hotelDailyQueueNames, type HotelDailyQueueItem, type HotelDailyQueueName, type HotelDailyQueuePage } from "@/lib/hotel/management/daily-queue";

const copy = {
  fa: {
    title: "صف‌های پذیرش امروز", arrivals: "ورودهای امروز", departures: "خروج‌های امروز", inHouse: "مهمانان حاضر",
    refresh: "به‌روزرسانی صف", loading: "در حال بارگذاری…", loadingMore: "در حال بارگذاری موارد بعدی…", more: "نمایش موارد بعدی",
    empty: "موردی در این صف نیست.", unavailable: "صف امروز در دسترس نیست؛ بعداً دوباره تلاش کنید.", changed: "صف هنگام صفحه‌بندی تغییر کرده است؛ صف را تازه‌سازی کنید.",
    businessDate: "تاریخ کاری", reference: "کد رزرو", dates: "اقامت", guest: "مهمان اصلی", roomType: "نوع اتاق", room: "اتاق فعلی", unassigned: "اتاق تخصیص نیافته", schedule: "برنامه پذیرش در دسترس نیست.", assign: "تخصیص اتاق", noRooms: "اتاق فعالی برای این نوع اتاق موجود نیست.",
    statuses: { CONFIRMED: "تأییدشده", CHECKED_IN: "ورود ثبت‌شده" },
  },
  en: {
    title: "Today’s reception queues", arrivals: "Arrivals today", departures: "Departures today", inHouse: "In-house guests",
    refresh: "Refresh queue", loading: "Loading…", loadingMore: "Loading more…", more: "Load more",
    empty: "There are no reservations in this queue.", unavailable: "Today’s queue is unavailable. Try again later.", changed: "The queue changed while paging. Refresh the queue.",
    businessDate: "Business date", reference: "Reference", dates: "Stay", guest: "Primary guest", roomType: "Room type", room: "Current room", unassigned: "Room not assigned", schedule: "The reception schedule is unavailable.", assign: "Assign room", noRooms: "No active room is available for this room type.",
    statuses: { CONFIRMED: "Confirmed", CHECKED_IN: "Checked in" },
  },
  ar: {
    title: "قوائم الاستقبال اليوم", arrivals: "وصول اليوم", departures: "مغادرة اليوم", inHouse: "الضيوف المقيمون",
    refresh: "تحديث القائمة", loading: "جارٍ التحميل…", loadingMore: "جارٍ تحميل المزيد…", more: "تحميل المزيد",
    empty: "لا توجد حجوزات في هذه القائمة.", unavailable: "قائمة اليوم غير متاحة. حاول مرة أخرى لاحقاً.", changed: "تغيرت القائمة أثناء التصفح. حدّث القائمة.",
    businessDate: "تاريخ العمل", reference: "المرجع", dates: "الإقامة", guest: "الضيف الرئيسي", roomType: "نوع الغرفة", room: "الغرفة الحالية", unassigned: "لم تُخصص غرفة", schedule: "جدول الاستقبال غير متاح.", assign: "تخصيص الغرفة", noRooms: "لا توجد غرفة نشطة متاحة لهذا النوع.",
    statuses: { CONFIRMED: "مؤكد", CHECKED_IN: "تم تسجيل الوصول" },
  },
} as const;

const queueLabels = {
  tabs: { ARRIVALS: "arrivals", DEPARTURES: "departures", IN_HOUSE: "inHouse" },
} as const;

function businessDateLabel(value: string, locale: string) {
  const language = locale === "fa" ? "fa-IR-u-ca-persian" : locale === "ar" ? "ar-u-ca-gregory" : "en-GB";
  return new Intl.DateTimeFormat(language, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${value}T12:00:00Z`));
}

function requestUrl(organizationId: string, propertyId: string, queue: HotelDailyQueueName, cursor?: string) {
  const query = new URLSearchParams({ queue, limit: "50" });
  if (cursor) query.set("cursor", cursor);
  return `/api/organizations/${encodeURIComponent(organizationId)}/hotels/${encodeURIComponent(propertyId)}/reservations/daily-queue?${query.toString()}`;
}

export function HotelDailyReservationQueues({ organizationId, propertyId, locale, schedule, today, rooms, canManage, canCheckIn, canCheckOut, canAssignRooms, canMoveRooms, busy, onArrival, onDeparture, onAssignRoom, onMoveRoom }: {
  organizationId: string;
  propertyId: string;
  locale: string;
  schedule?: ReceptionSchedule;
  today: string;
  rooms: Array<{ id: string; code: string; roomTypeId: string }>;
  canManage: boolean;
  canCheckIn: boolean;
  canCheckOut: boolean;
  canAssignRooms: boolean;
  canMoveRooms: boolean;
  busy: boolean;
  onArrival: (reservationId: string, allowEarlyArrival: boolean) => void;
  onDeparture: (reservationId: string, retainBookedNights: boolean) => void;
  onAssignRoom: (reservationId: string, roomId: string) => void;
  onMoveRoom: (reservationId: string, roomId: string, expectedRoomId: string) => void;
}) {
  const language = locale === "en" || locale === "ar" ? locale : "fa";
  const t = copy[language];
  const [queue, setQueue] = useState<HotelDailyQueueName>("ARRIVALS");
  const [pageState, setPageState] = useState<{ requestKey: string; page: HotelDailyQueuePage } | null>(null);
  const [failedRequestKey, setFailedRequestKey] = useState<string | null>(null);
  const [loadingMoreRequestKey, setLoadingMoreRequestKey] = useState<string | null>(null);
  const [moreFailedRequestKey, setMoreFailedRequestKey] = useState<string | null>(null);
  const [selectedRooms, setSelectedRooms] = useState<Record<string, string>>({});
  const [refreshVersion, setRefreshVersion] = useState(0);
  const requestId = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const requestKey = `${organizationId}\u0000${propertyId}\u0000${queue}\u0000${refreshVersion}`;
  const page = pageState?.requestKey === requestKey ? pageState.page : null;
  const failed = failedRequestKey === requestKey;
  const loading = page === null && !failed;
  const loadingMore = loadingMoreRequestKey === requestKey;
  const moreFailed = moreFailedRequestKey === requestKey;

  function refresh() {
    setRefreshVersion((current) => current + 1);
  }

  useEffect(() => {
    const listener = (event: Event) => {
      if (refreshMatches((event as CustomEvent<unknown>).detail, { organizationId, propertyId })) refresh();
    };
    window.addEventListener(reservationCenterRefreshEvent, listener);
    return () => window.removeEventListener(reservationCenterRefreshEvent, listener);
  }, [organizationId, propertyId]);

  useEffect(() => {
    const currentRequestId = ++requestId.current;
    const abortController = new AbortController();
    controller.current?.abort();
    controller.current = abortController;

    fetch(requestUrl(organizationId, propertyId, queue), {
      credentials: "same-origin", cache: "no-store", signal: abortController.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("Daily queue request failed");
        return response.json() as Promise<unknown>;
      })
      .then((body) => {
        if (currentRequestId !== requestId.current) return;
        if (!isHotelDailyQueuePage(body, queue)) throw new Error("Daily queue response is invalid");
        setFailedRequestKey(null);
        setPageState({ requestKey, page: body });
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        if (currentRequestId === requestId.current) setFailedRequestKey(requestKey);
      });

    return () => {
      abortController.abort();
      if (currentRequestId === requestId.current) requestId.current += 1;
    };
  }, [organizationId, propertyId, queue, refreshVersion, requestKey]);

  async function loadMore() {
    if (!page?.nextCursor || loadingMore || busy) return;
    const previousPage = page;
    const currentRequestId = ++requestId.current;
    const abortController = new AbortController();
    controller.current?.abort();
    controller.current = abortController;
    setLoadingMoreRequestKey(requestKey);
    setMoreFailedRequestKey(null);
    try {
      const response = await fetch(requestUrl(organizationId, propertyId, queue, previousPage.nextCursor), {
        credentials: "same-origin", cache: "no-store", signal: abortController.signal,
      });
      if (!response.ok) throw new Error("Daily queue page request failed");
      const body: unknown = await response.json();
      if (!isHotelDailyQueuePage(body, queue)) throw new Error("Daily queue page response is invalid");
      if (body.businessDate !== previousPage.businessDate || body.timezone !== previousPage.timezone || body.nextCursor === previousPage.nextCursor) {
        setMoreFailedRequestKey(requestKey);
        return;
      }
      if (currentRequestId !== requestId.current) return;
      setPageState({ requestKey, page: { ...body, items: mergeItems(previousPage.items, body.items) } });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError") && currentRequestId === requestId.current) setMoreFailedRequestKey(requestKey);
    } finally {
      if (currentRequestId === requestId.current) setLoadingMoreRequestKey(null);
    }
  }

  const statusLabel = (status: string) => t.statuses[status as keyof typeof t.statuses] ?? status;
  const formatStayDate = (value: string) => businessDateLabel(value, locale);

  return <section className="space-y-3 rounded-xl border p-4" aria-label={t.title} dir={language === "en" ? "ltr" : "rtl"}>
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-lg font-semibold">{t.title}</h2>
      <button type="button" className="inline-flex min-h-11 items-center rounded-md border bg-background px-3 text-sm font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60" disabled={loading || busy} onClick={refresh}>{loading ? t.loading : t.refresh}</button>
    </header>
    <div role="tablist" aria-label={t.title} className="flex flex-wrap gap-2">
      {hotelDailyQueueNames.map((name) => <button key={name} type="button" role="tab" id={`hotel-daily-queue-tab-${name.toLowerCase()}`} aria-selected={queue === name} aria-controls="hotel-daily-queue-panel" className={`min-h-11 rounded-md border px-3 text-sm font-medium ${queue === name ? "bg-primary text-primary-foreground" : "bg-background hover:bg-muted"}`} onClick={() => setQueue(name)}>{t[queueLabels.tabs[name]]}</button>)}
    </div>
    <div role="tabpanel" id="hotel-daily-queue-panel" aria-labelledby={`hotel-daily-queue-tab-${queue.toLowerCase()}`} aria-busy={loading || loadingMore} className="space-y-3">
      {page ? <p className="text-sm text-muted-foreground"><bdi>{t.businessDate}: {formatStayDate(page.businessDate)}</bdi> · <bdi>{page.timezone}</bdi></p> : null}
      {loading ? <p className="rounded-md border bg-muted/30 p-4 text-sm" role="status">{t.loading}</p> : null}
      {failed ? <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/40 p-4 text-sm"><p>{t.unavailable}</p><button type="button" className="min-h-10 rounded-md border px-3 hover:bg-muted" onClick={refresh}>{t.refresh}</button></div> : null}
      {page && !loading && page.items.length === 0 ? <p className="rounded-md border p-4 text-sm text-muted-foreground">{t.empty}</p> : null}
      {page?.items.length ? <ul className="grid gap-3 lg:grid-cols-2">{page.items.map((item) => <li key={item.id} className="min-w-0 space-y-3 rounded-lg border p-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0"><p className="font-medium">{t.reference}: <bdi dir="ltr">{item.reference}</bdi> · {statusLabel(item.status)}</p><p className="text-sm"><bdi>{item.primaryGuest.fullName}</bdi></p></div>
          <p className="text-sm"><time dateTime={item.checkIn} dir="auto">{formatStayDate(item.checkIn)}</time> – <time dateTime={item.checkOut} dir="auto">{formatStayDate(item.checkOut)}</time></p>
        </div>
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <div><dt className="text-muted-foreground">{t.roomType}</dt><dd>{item.roomType?.name ?? "—"}</dd></div>
          <div><dt className="text-muted-foreground">{t.room}</dt><dd><bdi dir="ltr">{item.currentRoom?.code ?? t.unassigned}</bdi></dd></div>
        </dl>
        {canAssignRooms && item.status === "CONFIRMED" ? <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-0 space-y-1 text-sm"><span>{t.room}</span><select className="h-10 min-w-48 rounded-md border bg-background px-2" value={selectedRooms[item.id] ?? item.currentRoom?.id ?? ""} disabled={busy || !item.roomType} onChange={(event) => setSelectedRooms((current) => ({ ...current, [item.id]: event.target.value }))}>
            <option value="" />{rooms.filter((room) => room.roomTypeId === item.roomType?.id).map((room) => <option key={room.id} value={room.id}>{room.code}</option>)}
          </select></label>
          <Button type="button" size="sm" variant="outline" disabled={busy || !item.roomType || !rooms.some((room) => room.roomTypeId === item.roomType?.id) || !(selectedRooms[item.id] ?? item.currentRoom?.id) || (selectedRooms[item.id] ?? item.currentRoom?.id) === item.currentRoom?.id} onClick={() => { const roomId = selectedRooms[item.id] ?? item.currentRoom?.id; if (roomId) onAssignRoom(item.id, roomId); }}>{t.assign}</Button>
          {item.roomType && !rooms.some((room) => room.roomTypeId === item.roomType?.id) ? <p role="status" className="text-xs text-muted-foreground">{t.noRooms}</p> : null}
        </div> : null}
        {schedule ? <HotelReceptionLifecycle
          key={`${item.id}:${item.status}:${item.checkIn}:${item.checkOut}:${item.assigned}`}
          locale={locale} schedule={schedule} status={item.status} checkIn={item.checkIn} checkOut={item.checkOut}
          checkedInAt={item.checkedInAt} checkedOutAt={item.checkedOutAt} assigned={item.assigned} busy={busy || !canManage} canCheckIn={canCheckIn} canCheckOut={canCheckOut} canPreview={false}
          onArrival={(allowEarlyArrival) => onArrival(item.id, allowEarlyArrival)}
          onDeparture={(retainBookedNights) => onDeparture(item.id, retainBookedNights)}
          onPreview={() => undefined} onEarlyDeparture={() => undefined}
        /> : <p className="text-sm text-muted-foreground">{t.schedule}</p>}
        {canMoveRooms && item.status === "CHECKED_IN" && item.currentRoom ? <HotelStayActions
          key={`${item.id}:${item.checkIn}:${item.checkOut}:${item.currentRoom.id}`}
          locale={locale} busy={busy} status={item.status} today={today} checkIn={item.checkIn} checkOut={item.checkOut}
          currentRoomId={item.currentRoom.id} roomTypeId={item.roomType?.id} rooms={rooms} canAmend={false} canMoveAllowed={canMoveRooms}
          onPreview={() => undefined} onApply={() => undefined}
          onMove={(roomId, expectedRoomId) => onMoveRoom(item.id, roomId, expectedRoomId)}
        /> : null}
      </li>)}</ul> : null}
      {moreFailed ? <p role="status" className="text-sm text-destructive">{t.changed}</p> : null}
      {page?.nextCursor && !loading ? <div className="flex justify-center"><button type="button" className="min-h-11 rounded-md border px-4 text-sm font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60" disabled={loadingMore || busy} onClick={() => void loadMore()}>{loadingMore ? t.loadingMore : t.more}</button></div> : null}
    </div>
  </section>;
}

function mergeItems(existing: HotelDailyQueueItem[], incoming: HotelDailyQueueItem[]) {
  const unique = new Map<string, HotelDailyQueueItem>();
  [...existing, ...incoming].forEach((item) => unique.set(item.id, item));
  return [...unique.values()];
}
