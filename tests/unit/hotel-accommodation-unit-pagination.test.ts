import assert from "node:assert/strict";
import { test } from "node:test";
import type { PrismaClient } from "@prisma/client";
import { HotelManagementService, type HotelManagementPrincipal } from "../../lib/hotel/management/hotel-management.service";

const principal: HotelManagementPrincipal = { userId: "manager", role: "MANAGER", organizationId: "org" };
const scope = { organizationId: "org" };
const options = { kind: "ALL", includeArchived: false, active: "ALL", operationalStatus: "ALL", review: "ALL", limit: 2 } as const;

function fixture(count: number, promotedCount = 0) {
  const rows = Array.from({ length: count }, (_, i) => ({
    id: `room-${i}`, roomTypeId: "type", code: `R${i}`, floor: null, description: null,
    sizeSqmOverride: null, isActive: true, isOutOfService: false, deletedAt: null, version: 1,
    createdAt: new Date(`2026-01-0${i + 1}T00:00:00Z`), updatedAt: new Date("2026-01-01T00:00:00Z"),
    roomType: { id: "type", category: "room", description: null, sizeSqm: null, amenities: [] },
  }));
  let draftWhere: Record<string, unknown> | undefined;
  const db = {
    hotelDraftAccommodation: { findMany: async ({ where, take }: { where: Record<string, unknown>; take?: number }) => {
      if (where.promotedRoomId === null) { draftWhere = where; return []; }
      if (typeof where.promotedRoomId === "object" && where.promotedRoomId !== null) return [];
      return Array.from({ length: Math.min(promotedCount, take ?? promotedCount) }, (_, i) => ({ id: `draft-${i}`, promotedRoomId: `old-room-${i}` }));
    } },
    hotelRoom: { findMany: async ({ where, take }: { where: { OR?: Array<{ createdAt?: { gt?: Date } }> }; take: number }) => {
      const after = where.OR?.[0]?.createdAt?.gt;
      return rows.filter((row) => !after || row.createdAt > after).slice(0, take);
    } },
  } as unknown as PrismaClient;
  const service = new HotelManagementService(db);
  (service as unknown as { authorizeOperations: () => Promise<void> }).authorizeOperations = async () => undefined;
  (service as unknown as { assertProperty: () => Promise<void> }).assertProperty = async () => undefined;
  return { service, getDraftWhere: () => draftWhere };
}

test("unit list ends on its last nonempty page and retains property scope", async () => {
  const f = fixture(2);
  const page = await f.service.listAccommodationUnits(principal, scope, "property", options);
  assert.equal(page.items.length, 2);
  assert.equal(page.nextCursor, null);
  assert.deepEqual(f.getDraftWhere(), { organizationId: "org", propertyId: "property", promotedRoomId: null, archivedAt: null });
});

test("promoted drafts do not consume pages or hide later physical units", async () => {
  const f = fixture(3, 30);
  const first = await f.service.listAccommodationUnits(principal, scope, "property", options);
  assert.ok(first.nextCursor);
  const second = await f.service.listAccommodationUnits(principal, scope, "property", { ...options, cursor: first.nextCursor });
  assert.deepEqual(second.items.map((row) => row.id), ["room-2"]);
  assert.equal(second.nextCursor, null);
});
