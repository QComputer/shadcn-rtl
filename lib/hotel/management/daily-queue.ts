export const hotelDailyQueueNames = ["ARRIVALS", "DEPARTURES", "IN_HOUSE"] as const;
export type HotelDailyQueueName = (typeof hotelDailyQueueNames)[number];

export type HotelDailyQueueItem = {
  id: string;
  reference: string;
  status: string;
  checkIn: string;
  checkOut: string;
  checkedInAt: string | null;
  checkedOutAt: string | null;
  primaryGuest: { fullName: string };
  roomType: { id: string; name: string } | null;
  assigned: boolean;
  currentRoom: { id: string; code: string } | null;
};

export type HotelDailyQueuePage = {
  contractVersion: 1;
  queue: HotelDailyQueueName;
  businessDate: string;
  timezone: string;
  items: HotelDailyQueueItem[];
  nextCursor: string | null;
};

function isCivilDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function isItem(value: unknown, queue: HotelDailyQueueName, businessDate: string): value is HotelDailyQueueItem {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<HotelDailyQueueItem>;
  const expectedStatus = queue === "ARRIVALS" ? "CONFIRMED" : "CHECKED_IN";
  const validRoom = (room: unknown) => room === null || (typeof room === "object" && room !== null
    && typeof (room as { id?: unknown }).id === "string"
    && typeof (room as { code?: unknown }).code === "string");
  const validRoomType = (roomType: unknown) => roomType === null || (typeof roomType === "object" && roomType !== null
    && typeof (roomType as { id?: unknown }).id === "string"
    && typeof (roomType as { name?: unknown }).name === "string");
  return typeof item.id === "string" && item.id.length > 0
    && typeof item.reference === "string"
    && item.status === expectedStatus
    && isCivilDate(item.checkIn) && isCivilDate(item.checkOut)
    && (item.checkedInAt === null || (typeof item.checkedInAt === "string" && Number.isFinite(Date.parse(item.checkedInAt))))
    && (item.checkedOutAt === null || (typeof item.checkedOutAt === "string" && Number.isFinite(Date.parse(item.checkedOutAt))))
    && Boolean(item.primaryGuest && typeof item.primaryGuest.fullName === "string")
    && validRoomType(item.roomType)
    && typeof item.assigned === "boolean"
    && validRoom(item.currentRoom)
    && (item.assigned === (item.currentRoom !== null))
    && (queue === "ARRIVALS"
      ? item.checkIn === businessDate
      : queue === "DEPARTURES"
        ? item.checkOut === businessDate
        : item.checkIn <= businessDate && item.checkOut > businessDate);
}

export function isHotelDailyQueuePage(value: unknown, expectedQueue: HotelDailyQueueName): value is HotelDailyQueuePage {
  if (!value || typeof value !== "object") return false;
  const page = value as Partial<HotelDailyQueuePage>;
  if (page.contractVersion !== 1 || page.queue !== expectedQueue || !isCivilDate(page.businessDate)
    || typeof page.timezone !== "string" || !page.timezone
    || !Array.isArray(page.items) || page.items.length > 50
    || !(page.nextCursor === null || (typeof page.nextCursor === "string" && page.nextCursor.length > 0))) return false;
  try { new Intl.DateTimeFormat("en", { timeZone: page.timezone }); }
  catch { return false; }
  return page.items.every(item => isItem(item, expectedQueue, page.businessDate!));
}
