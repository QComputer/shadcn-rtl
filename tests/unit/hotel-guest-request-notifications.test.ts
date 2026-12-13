import assert from "node:assert/strict";
import { test } from "node:test";
import type { Prisma } from "@prisma/client";
import { recordGuestRequestNotifications } from "../../lib/hotel/guest-request-notifications.server";

test("guest request records tenant-scoped manager notifications without guest details", async () => {
  let where: unknown;
  let data: Array<Record<string, unknown>> = [];
  const tx = {
    organizationMember: { findMany: async (query: { where: unknown }) => { where = query.where; return [{ userId: "manager" }, { userId: "admin" }, { userId: "manager" }]; } },
    notification: { createMany: async (input: { data: Array<Record<string, unknown>> }) => { data = input.data; } },
  } as unknown as Prisma.TransactionClient;
  assert.deepEqual(await recordGuestRequestNotifications(tx, "org"), ["manager", "admin"]);
  assert.deepEqual(where, { organizationId: "org", isActive: true, role: { in: ["ADMIN", "MANAGER"] }, user: { isActive: true, deletedAt: null } });
  assert.deepEqual(data.map((row) => row.targetUserId), ["manager", "admin"]);
  assert.ok(data.every((row) => row.organizationId === "org" && row.type === "HOTEL_GUEST_REQUEST" && !String(row.context).includes("guest")));
});

test("guest request notification writes no rows without recipients and propagates transaction failure", async () => {
  const empty = { organizationMember: { findMany: async () => [] }, notification: { createMany: async () => { throw new Error("unexpected"); } } } as unknown as Prisma.TransactionClient;
  assert.deepEqual(await recordGuestRequestNotifications(empty, "org"), []);
  const broken = { organizationMember: { findMany: async () => [{ userId: "manager" }] }, notification: { createMany: async () => { throw new Error("db failure"); } } } as unknown as Prisma.TransactionClient;
  await assert.rejects(recordGuestRequestNotifications(broken, "org"), /db failure/);
});
