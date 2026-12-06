import assert from "node:assert/strict";
import { test } from "node:test";
import type { PrismaClient } from "@prisma/client";
import { HotelManagementService } from "../../lib/hotel/management/hotel-management.service";

const principal = { userId: "manager", role: "MANAGER" as const, organizationId: "org" };
const scope = { organizationId: "org" };
const tiers = [{ cutoffHours: 24, retentionBasisPoints: 2500, penaltyBasis: "RESERVATION_TOTAL" as const }];

test("policy creation and cutoff updates cannot contradict the free cancellation window", async () => {
  let writes = 0;
  const db = { hotelCancellationPolicy: {
    findFirst: async () => ({ freeCancellationCutoffHours: 24, cancellationTiers: tiers }),
    create: async () => { writes++; return {}; },
    update: async () => { writes++; return {}; },
  } } as unknown as PrismaClient;
  const service = new HotelManagementService(db);
  (service as unknown as { authorize: () => Promise<void> }).authorize = async () => undefined;
  (service as unknown as { assertProperty: () => Promise<void> }).assertProperty = async () => undefined;
  const base = { propertyId: "property", key: "flex", name: "Flexible", freeCancellationCutoffHours: 12, cancellationTiers: tiers };
  await assert.rejects(service.createCancellationPolicy(principal, scope, base));
  await assert.rejects(service.updateCancellationPolicy(principal, scope, "policy", { freeCancellationCutoffHours: 12 }));
  assert.equal(writes, 0);
  await service.createCancellationPolicy(principal, scope, { ...base, freeCancellationCutoffHours: 24 });
  assert.equal(writes, 1);
});
