import "server-only";

import type { PrismaClient } from "@prisma/client";
import prisma from "@/lib/db";
import { ApiError } from "@/lib/api-guards";
import { propertyCalendarDate } from "@/lib/hotel/domain/property-calendar";
import { currentReceptionRoom } from "@/lib/hotel/domain/reception-professional";
import { authorizeHotelBookingActor, type HotelBookingActor } from "@/lib/hotel/services/booking-context";

export const hotelReceptionDailyQueues = ["ARRIVALS", "DEPARTURES", "IN_HOUSE"] as const;
export type HotelReceptionDailyQueue = (typeof hotelReceptionDailyQueues)[number];

type QueueCursor = {
  version: 1;
  organizationId: string;
  propertyId: string;
  businessDate: string;
  queue: HotelReceptionDailyQueue;
  createdAt: string;
  id: string;
};

export type HotelReceptionDailyQueueItem = {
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

function parseCursor(value: string | null, expected: Omit<QueueCursor, "createdAt" | "id">): Pick<QueueCursor, "createdAt" | "id"> | null {
  if (value === null) return null;
  if (value.length > 2048 || !/^[A-Za-z0-9_-]+$/.test(value)) throw new ApiError(400, "Invalid queue cursor");
  try {
    const bytes = Buffer.from(value, "base64url");
    if (!bytes.length || bytes.toString("base64url") !== value) throw new Error("Non-canonical cursor");
    const parsed = JSON.parse(bytes.toString("utf8")) as Partial<QueueCursor>;
    const createdAt = typeof parsed.createdAt === "string" ? new Date(parsed.createdAt) : null;
    if (
      parsed.version !== 1 || parsed.organizationId !== expected.organizationId || parsed.propertyId !== expected.propertyId
      || parsed.businessDate !== expected.businessDate || parsed.queue !== expected.queue
      || !createdAt || !Number.isFinite(createdAt.getTime()) || createdAt.toISOString() !== parsed.createdAt
      || typeof parsed.id !== "string" || parsed.id.length < 1 || parsed.id.length > 128
    ) throw new Error("Cursor scope mismatch");
    return { createdAt: createdAt.toISOString(), id: parsed.id };
  } catch {
    throw new ApiError(400, "Invalid queue cursor");
  }
}

function encodeCursor(value: QueueCursor): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

function queueWhere(queue: HotelReceptionDailyQueue, date: Date) {
  if (queue === "ARRIVALS") return { status: "CONFIRMED", checkIn: date };
  if (queue === "DEPARTURES") return { status: "CHECKED_IN", checkOut: date };
  return { status: "CHECKED_IN", checkIn: { lte: date }, checkOut: { gt: date } };
}

export class HotelReceptionDailyQueueService {
  constructor(private readonly db: PrismaClient = prisma) {}

  async get(input: {
    actor: HotelBookingActor;
    organizationId: string;
    propertyId: string;
    queue: HotelReceptionDailyQueue;
    cursor?: string | null;
    limit?: number;
    now?: Date;
  }) {
    if (!["SUPER_ADMIN", "ADMIN", "MANAGER", "STAFF"].includes(input.actor.role)) throw new ApiError(403, "Forbidden");
    if (!hotelReceptionDailyQueues.includes(input.queue)) throw new ApiError(400, "Invalid reception queue");
    const limit = input.limit ?? 25;
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new ApiError(400, "Invalid queue limit");

    const property = await authorizeHotelBookingActor(this.db, input.actor, input.organizationId, input.propertyId);
    const observedAt = input.now ?? new Date();
    const businessDate = propertyCalendarDate(property.timezone, observedAt);
    const date = new Date(`${businessDate}T00:00:00.000Z`);
    const expectedCursorScope = {
      version: 1 as const,
      organizationId: input.organizationId,
      propertyId: input.propertyId,
      businessDate,
      queue: input.queue,
    };
    const cursor = parseCursor(input.cursor ?? null, expectedCursorScope);
    const where = {
      organizationId: input.organizationId,
      propertyId: input.propertyId,
      ...queueWhere(input.queue, date),
      ...(cursor ? {
        OR: [
          { createdAt: { lt: new Date(cursor.createdAt) } },
          { createdAt: new Date(cursor.createdAt), id: { lt: cursor.id } },
        ],
      } : {}),
    };

    const fetched = await this.db.hotelReservation.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      select: {
        id: true,
        reference: true,
        status: true,
        checkIn: true,
        checkOut: true,
        checkedInAt: true,
        checkedOutAt: true,
        createdAt: true,
        roomType: { select: { id: true, name: true } },
        guests: { where: { isPrimary: true }, orderBy: { createdAt: "asc" }, take: 1, select: { fullName: true } },
        nights: { where: { date: { lte: date } }, select: { date: true, roomId: true } },
      },
    });

    const hasMore = fetched.length > limit;
    const page = fetched.slice(0, limit);
    const roomIds = [...new Set(page.flatMap((reservation) => {
      const roomId = currentReceptionRoom(reservation.nights, businessDate);
      return roomId ? [roomId] : [];
    }))];
    const rooms = roomIds.length
      ? await this.db.hotelRoom.findMany({
        where: { organizationId: input.organizationId, propertyId: input.propertyId, id: { in: roomIds } },
        select: { id: true, code: true },
      })
      : [];
    const roomById = new Map(rooms.map((room) => [room.id, { id: room.id, code: room.code }]));
    const items: HotelReceptionDailyQueueItem[] = page.map((reservation) => {
      const roomId = currentReceptionRoom(reservation.nights, businessDate);
      return {
        id: reservation.id,
        reference: reservation.reference,
        status: reservation.status,
        checkIn: reservation.checkIn.toISOString().slice(0, 10),
        checkOut: reservation.checkOut.toISOString().slice(0, 10),
        checkedInAt: reservation.checkedInAt?.toISOString() ?? null,
        checkedOutAt: reservation.checkedOutAt?.toISOString() ?? null,
        primaryGuest: { fullName: reservation.guests[0]?.fullName ?? "" },
        roomType: reservation.roomType ? { id: reservation.roomType.id, name: reservation.roomType.name } : null,
        assigned: roomId !== null,
        currentRoom: roomId ? roomById.get(roomId) ?? null : null,
      };
    });
    const last = page.at(-1);
    const nextCursor = hasMore && last
      ? encodeCursor({ ...expectedCursorScope, createdAt: last.createdAt.toISOString(), id: last.id })
      : null;

    return {
      contractVersion: 1 as const,
      queue: input.queue,
      businessDate,
      timezone: property.timezone,
      items,
      nextCursor,
    };
  }
}
