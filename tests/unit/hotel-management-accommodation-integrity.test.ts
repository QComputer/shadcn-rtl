import assert from "node:assert/strict";
import { test } from "node:test";
import type { PrismaClient } from "@prisma/client";
import {
  HotelManagementService,
  type HotelManagementPrincipal,
} from "../../lib/hotel/management/hotel-management.service";

const principal: HotelManagementPrincipal = { userId: "manager-1", role: "MANAGER", organizationId: "org-1" };
const scope = { organizationId: "org-1" };
const typeId = "type-1";

function fixture(options: { reviewedDraft?: boolean; activeHold?: boolean; activeReservation?: boolean } = {}) {
  const type = {
    id: typeId,
    organizationId: scope.organizationId,
    propertyId: "property-1",
    version: 3,
    maxAdults: 2,
    maxChildren: 0,
    maxOccupancy: 2,
    beds: [{ kind: "queen", count: 1 }],
    sizeSqm: null,
    category: "Double",
    name: "Double room",
    description: null,
    localizedContent: null,
    isActive: true,
    deletedAt: null,
  };
  const updates: Array<Record<string, unknown>> = [];
  let rawQuery = 0;
  const tx = {
    $queryRaw: async () => {
      rawQuery += 1;
      if (rawQuery === 1) return [{ id: typeId }]; // lock unit type
      return options.reviewedDraft ? [{ id: "source-draft-1" }] : [];
    },
    hotelRoomType: {
      findFirst: async () => type,
      update: async ({ data }: { data: Record<string, unknown> }) => {
        updates.push(data);
        return { ...type, ...data, version: type.version + 1 };
      },
    },
    hotelBookingHold: { findFirst: async () => options.activeHold ? { id: "hold-1" } : null },
    hotelReservation: { findFirst: async () => options.activeReservation ? { id: "reservation-1" } : null },
    auditLog: { create: async () => ({ id: "audit-1" }) },
  };
  const db = { $transaction: async (work: (transaction: typeof tx) => Promise<unknown>) => work(tx) } as unknown as PrismaClient;
  const service = new HotelManagementService(db);
  (service as unknown as { authorizeOperations: () => Promise<void> }).authorizeOperations = async () => undefined;
  return { service, updates };
}

test("unit type capacity, beds, category, inherited area, and deactivation cannot invalidate source-reviewed facts", async () => {
  for (const patch of [
    { maxAdults: 3, maxOccupancy: 3 },
    { beds: [{ kind: "single", count: 2 }] },
    { category: "Suite" },
    { sizeSqm: 40 },
    { isActive: false },
  ]) {
    const { service, updates } = fixture({ reviewedDraft: true });
    await assert.rejects(
      service.updateRoomType(principal, scope, typeId, { expectedVersion: 3, ...patch }),
      /source-reviewed accommodation record/,
    );
    assert.equal(updates.length, 0);
  }
});

test("unit type presentation changes remain available, but active reservations and holds protect canonical facts", async () => {
  const reviewed = fixture({ reviewedDraft: true });
  await reviewed.service.updateRoomType(principal, scope, typeId, { expectedVersion: 3, name: "Renamed type" });
  assert.equal(reviewed.updates.length, 1);

  for (const commitments of [{ activeHold: true }, { activeReservation: true }]) {
    const { service, updates } = fixture(commitments);
    await assert.rejects(
      service.updateRoomType(principal, scope, typeId, { expectedVersion: 3, maxAdults: 3, maxOccupancy: 3 }),
      /Active hotel commitments prevent changing type capacity or beds/,
    );
    assert.equal(updates.length, 0);
  }
});

test("unchanged protected type facts do not block a presentation-only edit", async () => {
  const { service, updates } = fixture({ reviewedDraft: true, activeHold: true, activeReservation: true });
  await service.updateRoomType(principal, scope, typeId, {
    expectedVersion: 3,
    name: "Renamed double room",
    category: "Double",
    maxAdults: 2,
    maxChildren: 0,
    maxOccupancy: 2,
    beds: [{ kind: "queen", count: 1 }],
    sizeSqm: null,
  });
  assert.equal(updates.length, 1);
  assert.deepEqual(updates[0], { name: "Renamed double room", version: { increment: 1 } });
});
