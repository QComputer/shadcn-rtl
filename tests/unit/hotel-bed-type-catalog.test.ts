import assert from "node:assert/strict";
import { test } from "node:test";
import { createHotelBedTypeSchema, readHotelBedTypes } from "../../lib/hotel/management/bed-type-catalog";
import { HotelManagementService } from "../../lib/hotel/management/hotel-management.service";
import type { PrismaClient } from "@prisma/client";

const bed = { id: "f9bf16b1-67ba-4f2b-af2a-0c1e49e1a31e", name: "تخت سفارشی", kind: "double" };

test("bed catalog is property scoped and preserves a standard capacity kind", () => {
  const settings = { hotelBedTypesByProperty: { a: [bed] } };
  assert.deepEqual(readHotelBedTypes(settings, "a"), [bed]);
  assert.deepEqual(readHotelBedTypes(settings, "b"), []);
  assert.equal(createHotelBedTypeSchema.safeParse({ name: "تخت سفارشی", kind: "double" }).success, true);
  assert.equal(createHotelBedTypeSchema.safeParse({ name: "تخت سفارشی", kind: "unknown" }).success, false);
});

test("malformed bed catalogs fail closed", () => {
  assert.throws(() => readHotelBedTypes({ hotelBedTypesByProperty: { a: [{ ...bed, kind: "unknown" }] } }, "a"));
  assert.throws(() => readHotelBedTypes({ hotelBedTypesByProperty: [] }, "a"));
});

test("managed bed references must match the property catalog and its capacity kind", async () => {
  let created = 0;
  const tx = {
    hotelProperty: { findFirst: async () => ({ organization: { slug: "tenant" } }) },
    organizationSettings: { findUnique: async () => ({ settings: { hotelBedTypesByProperty: { property: [bed] } } }) },
    hotelRoomType: { create: async ({ data }: { data: Record<string, unknown> }) => { created++; return { ...data, id: "type", version: 1 }; } },
    auditLog: { create: async () => ({}) },
  };
  const db = { hotelProperty: tx.hotelProperty, $transaction: async (run: (transaction: typeof tx) => Promise<unknown>) => run(tx) } as unknown as PrismaClient;
  const service = new HotelManagementService(db);
  (service as unknown as { authorizeOperations: () => Promise<void> }).authorizeOperations = async () => undefined;
  const input = { propertyId: "property", slug: "room", name: "Room", maxAdults: 2, maxChildren: 0, maxOccupancy: 2, beds: [{ kind: "double", count: 1, bedTypeId: bed.id, bedTypeName: bed.name }] };
  await service.createRoomType({ userId: "manager", role: "MANAGER", organizationId: "org" }, { organizationId: "org" }, input);
  assert.equal(created, 1);
  await assert.rejects(service.createRoomType({ userId: "manager", role: "MANAGER", organizationId: "org" }, { organizationId: "org" }, { ...input, propertyId: "other" }));
  await assert.rejects(service.createRoomType({ userId: "manager", role: "MANAGER", organizationId: "org" }, { organizationId: "org" }, { ...input, beds: [{ ...input.beds[0], kind: "single" }] }));
  assert.equal(created, 1);
});

test("creating a bed type preserves unrelated settings and rejects duplicate names", async () => {
  let settings: Record<string, unknown> = { theme: "dark", hotelBedTypesByProperty: { other: [bed] } };
  let auditCount = 0;
  const tx = {
    $queryRaw: async () => [],
    organizationSettings: {
      upsert: async () => ({}),
      findUniqueOrThrow: async () => ({ settings }),
      update: async ({ data }: { data: { settings: Record<string, unknown> } }) => { settings = data.settings; },
    },
    auditLog: { create: async () => { auditCount++; } },
  };
  const db = { hotelProperty: { findFirst: async () => ({ organization: { slug: "tenant" } }) }, $transaction: async (run: (transaction: typeof tx) => Promise<unknown>) => run(tx) } as unknown as PrismaClient;
  const service = new HotelManagementService(db);
  (service as unknown as { authorizeOperations: () => Promise<void> }).authorizeOperations = async () => undefined;
  const principal = { userId: "manager", role: "MANAGER" as const, organizationId: "org" };
  const created = await service.createBedType(principal, { organizationId: "org" }, "property", { name: "Custom", kind: "double" });
  assert.equal(created.name, "Custom");
  assert.equal(settings.theme, "dark");
  assert.deepEqual(readHotelBedTypes(settings, "other"), [bed]);
  assert.equal(readHotelBedTypes(settings, "property").length, 1);
  await assert.rejects(service.createBedType(principal, { organizationId: "org" }, "property", { name: "custom", kind: "single" }));
  assert.equal(auditCount, 1);
});
