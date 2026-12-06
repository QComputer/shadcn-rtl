import assert from "node:assert/strict";
import { test } from "node:test";
import type { PrismaClient } from "@prisma/client";
import { HotelManagementService } from "../../lib/hotel/management/hotel-management.service";

const principal = { userId: "manager", role: "MANAGER" as const, organizationId: "org" };
const scope = { organizationId: "org" };

function fixture(options: { active?: boolean; inService?: boolean; reservation?: boolean; maintenance?: boolean; draft?: boolean; missing?: boolean } = {}) {
  let deleted = 0;
  let audited = 0;
  const room = { id: "room", organizationId: "org", propertyId: "property", roomTypeId: "type", code: "101", version: 3, isActive: !!options.active, isOutOfService: !options.inService };
  const tx = {
    $queryRaw: async () => options.missing ? [] : [{ id: room.id }],
    hotelRoom: { findFirstOrThrow: async () => room, delete: async () => { deleted++; } },
    hotelReservationRoom: { findFirst: async () => options.reservation ? { id: "assignment" } : null },
    hotelRoomMaintenanceBlock: { findFirst: async () => options.maintenance ? { id: "maintenance" } : null },
    hotelDraftAccommodation: { findFirst: async () => options.draft ? { id: "draft" } : null },
    auditLog: { create: async () => { audited++; } },
  };
  const db = { $transaction: async (run: (transaction: typeof tx) => Promise<unknown>) => run(tx) } as unknown as PrismaClient;
  const service = new HotelManagementService(db);
  (service as unknown as { authorizeOperations: () => Promise<void> }).authorizeOperations = async () => undefined;
  return { service, counts: () => ({ deleted, audited }) };
}

test("permanently deletes only an eligible scoped unit and writes an audit event", async () => {
  const f = fixture();
  assert.deepEqual(await f.service.deletePhysicalRoom(principal, scope, "property", "room", 3), { count: 1 });
  assert.deepEqual(f.counts(), { deleted: 1, audited: 1 });
});

test("rejects active, in-service, linked, stale and out-of-scope units", async () => {
  for (const options of [{ active: true }, { inService: true }, { reservation: true }, { maintenance: true }, { draft: true }, { missing: true }]) {
    const f = fixture(options);
    await assert.rejects(f.service.deletePhysicalRoom(principal, scope, "property", "room", 3));
    assert.deepEqual(f.counts(), { deleted: 0, audited: 0 });
  }
  const stale = fixture();
  await assert.rejects(stale.service.deletePhysicalRoom(principal, scope, "property", "room", 2));
  assert.deepEqual(stale.counts(), { deleted: 0, audited: 0 });
});
