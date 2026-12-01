import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError } from "../../lib/api-guards";
import { requireAccommodationManagementSchema } from "../../lib/hotel/management/accommodation-management-route-support";

function client(available: boolean) {
  let queries = 0;
  return {
    queries: () => queries,
    $queryRaw: async <T>() => {
      queries += 1;
      return [{ available }] as T;
    },
  };
}

test("unified accommodation management requires both pending Hotel migration schemas", async () => {
  const ready = client(true);
  await requireAccommodationManagementSchema(ready);
  assert.equal(ready.queries(), 1);

  const missing = client(false);
  let error: unknown;
  try {
    await requireAccommodationManagementSchema(missing);
  } catch (caught) {
    error = caught;
  }
  assert.ok(error instanceof ApiError);
  assert.equal(error.status, 503);
  assert.equal(error.code, "HOTEL_ACCOMMODATION_MANAGEMENT_MIGRATION_REQUIRED");
  assert.equal(missing.queries(), 1);
});
