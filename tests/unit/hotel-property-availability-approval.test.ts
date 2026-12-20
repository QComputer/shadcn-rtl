import assert from "node:assert/strict";
import { test } from "node:test";
import { HotelOperationalReservationService } from "@/lib/hotel/services/hotel-operational-reservation.service";

const actor = { userId: "admin", role: "ADMIN", organizationId: "org" };
const input = { mode: "RESERVATION", approveAvailability: true, approveAllEligible: true, checkIn: "2099-01-01", checkOut: "2099-01-03" };

function fixture(failInsert = false) {
  const state = { mode: "REQUEST_ONLY", revision: new Date("2026-01-01T00:00:00Z"), approvals: new Map<string, string>(), writes: [] as string[] };
  const tx = {
    organizationDomain: { findUnique: async () => ({ status: "ACTIVE", organization: { id: "org", isActive: true, deletedAt: null, vertical: "HOTEL", capabilities: [{ key: "HOTEL_BOOKING", status: "ACTIVE" }] } }) },
    user: { findFirst: async () => ({ id: "admin", role: "ADMIN", isTeamMember: true }) },
    organizationMember: { findFirst: async () => ({ id: "member" }) },
    hotelProperty: {
      findFirst: async () => ({ id: "property", organizationId: "org", isActive: true, deletedAt: null, operationalMode: state.mode, updatedAt: state.revision, timezone: "Asia/Tehran", minStayNights: 1, maxStayNights: 30 }),
      update: async () => {
        state.writes.push("mode");
        state.mode = "RESERVATION";
        state.revision = new Date("2026-01-02T00:00:00Z");
        return { manualConfirmationPolicy: "DISABLED", allowedOfflinePaymentMethods: [], minimumVerifiedDepositAmount: null, pendingPaymentMinutes: 15 };
      },
    },
    hotelRatePlan: {
      findMany: async () => [{ id: "rate", roomTypeId: "room", cancellationPolicyId: "policy", roomType: { isActive: true, deletedAt: null }, cancellationPolicy: { isActive: true, organizationId: "org", propertyId: "property" } }],
      findFirst: async () => ({ id: "rate", propertyId: "property", updatedAt: state.revision, isActive: true }),
    },
    hotelRoomType: { findFirst: async () => ({ id: "room", propertyId: "property", updatedAt: state.revision, isActive: true }) },
    hotelCancellationPolicy: { findFirst: async () => ({ id: "policy", propertyId: "property", updatedAt: state.revision, isActive: true }) },
    hotelNightlyRate: { findMany: async () => [] },
    hotelRoom: { count: async () => 3 },
    $queryRaw: async (query: { sql: string; values: unknown[] }) => query.sql.includes("information_schema") ? [{ ready: true }] : state.approvals.get(String(query.values[2]) + ":" + String(query.values[3])) === query.values[4] ? [{ id: "approval" }] : [],
    $executeRaw: async (query: { sql: string; values: unknown[] }) => {
      if (query.sql.includes("INSERT INTO")) {
        state.writes.push("approve:" + String(query.values[3]));
        if (failInsert) throw new Error("approval failed");
        state.approvals.set(String(query.values[3]) + ":" + String(query.values[4]), String(query.values[5]));
      }
      return 1;
    },
  };
  const db = { $transaction: async (work: (client: typeof tx) => Promise<unknown>, options: { isolationLevel: string }) => {
    assert.equal(options.isolationLevel, "Serializable");
    const snapshot = { ...state, writes: [...state.writes], approvals: new Map(state.approvals) };
    try { return await work(tx); } catch (error) { Object.assign(state, snapshot); throw error; }
  } };
  const price = async (_tx: unknown, _property: unknown, _actor: unknown, command: { action: string }) =>
    command.action === "search" ? { remaining: 3 } : { quote: { totalAmount: "100" } };
  return { state, service: new HotelOperationalReservationService(db as never, () => new Date("2026-12-20T00:00:00Z"), price as never) };
}

test("availability opt-in changes mode before approving the new property revision", async () => {
  const { state, service } = fixture();
  await service.configureWithAvailabilityApproval(actor, "org", "property", "hotel.example", input);
  assert.deepEqual(state.writes, ["mode", "approve:PROPERTY", "approve:ROOM_TYPE", "approve:RATE_PLAN", "approve:CANCELLATION_POLICY"]);
  assert.equal(state.approvals.get("PROPERTY:property"), state.revision.toISOString());
});

test("non-admin, mismatched host tenant and unexpected inputs fail before writes", async () => {
  const { state, service } = fixture();
  await assert.rejects(() => service.configureWithAvailabilityApproval({ ...actor, role: "MANAGER" }, "org", "property", "hotel.example", input));
  await assert.rejects(() => service.configureWithAvailabilityApproval(actor, "other-org", "property", "hotel.example", input));
  await assert.rejects(() => service.configureWithAvailabilityApproval(actor, "org", "property", "hotel.example", { ...input, manualConfirmationPolicy: "CASH_ON_ARRIVAL" }));
  assert.deepEqual(state.writes, []);
});

test("approval failure rolls back the mode change", async () => {
  const { state, service } = fixture(true);
  await assert.rejects(() => service.configureWithAvailabilityApproval(actor, "org", "property", "hotel.example", input));
  assert.equal(state.mode, "REQUEST_ONLY");
  assert.equal(state.approvals.size, 0);
  assert.deepEqual(state.writes, []);
});
