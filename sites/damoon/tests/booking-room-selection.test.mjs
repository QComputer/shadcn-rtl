import assert from "node:assert/strict";
import { test } from "node:test";
import { uniqueRoomOptions, roomGuestLimit, validateRoomSelection } from "../booking-room-selection.js";

const option = (id, count, beds, capacity = { maxAdults: 2, maxChildren: 1, maxOccupancy: 3 }) => ({
  roomType: { id, beds, capacity }, availableRoomCount: count, totalRate: "100",
});
const a = option("a", 8, [{ kind: "queen", count: 1 }]);
const b = option("b", 2, [{ kind: "single", count: 1 }]);

test("one card per type preserves server rate order", () => {
  const cheaper = { ...a, totalRate: "90" };
  assert.deepEqual(uniqueRoomOptions([a, b, cheaper]), [a, b]);
});

test("validates inventory, eight-unit limit, and each room's bed and occupancy limits", () => {
  assert.equal(roomGuestLimit(a.roomType), 2);
  assert.equal(validateRoomSelection([a, b], { a: 1, b: 1 }, [{ adults: 2, children: 0 }, { adults: 1, children: 0 }], 3, 0), true);
  assert.equal(validateRoomSelection([a, b], { a: 1, b: 1 }, [{ adults: 2, children: 1 }, { adults: 1, children: 0 }], 3, 1), false);
  assert.equal(validateRoomSelection([a], { a: 8 }, Array.from({ length: 8 }, () => ({ adults: 1, children: 0 })), 8, 0), true);
  for (const quantities of [{ a: 9 }, { a: -1 }, { a: 1.5 }, { a: 1000000000 }, { unknown: 1 }]) {
    assert.equal(validateRoomSelection([a], quantities, [], 1, 0), false);
  }
  assert.equal(validateRoomSelection([b], { b: 3 }, [], 3, 0), false);
  assert.equal(validateRoomSelection([a], { a: 1 }, [{ adults: 1, children: 0 }], 2, 0), false);
  assert.equal(validateRoomSelection([a], { a: 1 }, [{ adults: 0, children: 1 }], 0, 1), false);
});

test("multi-room-only selection requires two units while standard selection remains available", () => {
  assert.equal(validateRoomSelection([a], { a: 1 }, [{ adults: 1, children: 0 }], 1, 0), true);
  assert.equal(validateRoomSelection([a], { a: 1 }, [{ adults: 1, children: 0 }], 1, 0, 2), false);
  assert.equal(validateRoomSelection([a, b], { a: 1, b: 1 }, [{ adults: 1, children: 0 }, { adults: 1, children: 0 }], 2, 0, 2), true);
});
