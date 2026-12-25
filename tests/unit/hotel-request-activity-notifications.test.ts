import assert from "node:assert/strict";
import test from "node:test";
import type { Prisma } from "@prisma/client";
import { hotelRequestStatusMessage, recordHotelRequestActivity } from "@/lib/hotel/guest-request-notifications.server";

test("hotel request activity records one in-app notification per distinct recipient", async () => {
  let written: unknown;
  const tx = {
    organizationMember: { findMany: async () => [{ userId: "one" }, { userId: "one" }, { userId: "two" }] },
    notification: { createMany: async (args: unknown) => { written = args; } },
  } as unknown as Prisma.TransactionClient;
  const message = hotelRequestStatusMessage("IN_REVIEW");
  assert.match(message, /در حال بررسی/);
  assert.deepEqual(await recordHotelRequestActivity(tx, "org", "HOTEL_GUEST_REQUEST_STATUS", message), ["one", "two"]);
  assert.deepEqual(written, { data: ["one", "two"].map(targetUserId => ({ organizationId: "org", targetUserId, context: message, type: "HOTEL_GUEST_REQUEST_STATUS", seen: false })) });
});

test("no notification is written when there are no recipients", async () => {
  const tx = { organizationMember: { findMany: async () => [] }, notification: { createMany: async () => { throw new Error("unexpected write"); } } } as unknown as Prisma.TransactionClient;
  assert.deepEqual(await recordHotelRequestActivity(tx, "org", "HOTEL_RESERVATION_ALLOCATED", "allocated"), []);
});
