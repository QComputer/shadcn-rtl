import test from "node:test";
import assert from "node:assert/strict";
import { resolveCustomerCapabilities } from "../../lib/customer-auth/capabilities.server";

function db(overrides: Record<string, unknown> = {}) {
  return {
    userPhoneIdentity: { findUnique: async () => null },
    customerClubMembership: { findFirst: async () => null },
    order: { findFirst: async () => null },
    ...overrides,
  } as never;
}

const cases = [
  { name: "phone identity", identity: { id: "id-1", verifiedAt: new Date() }, membership: null, order: null, expected: true },
  { name: "active membership", identity: null, membership: { id: "membership-1" }, order: null, expected: true },
  { name: "scoped order", identity: null, membership: null, order: { id: "order-1" }, expected: true },
  { name: "no capability", identity: null, membership: null, order: null, expected: false },
];

for (const testCase of cases) {
  test(`customer capability is true for ${testCase.name}`, async () => {
    const capabilities = await resolveCustomerCapabilities({
      userId: "user-1",
      organizationId: "org-1",
      organizationSlug: "shop",
      db: db({
        userPhoneIdentity: { findUnique: async () => testCase.identity },
        customerClubMembership: { findFirst: async () => testCase.membership },
        order: { findFirst: async () => testCase.order },
      }),
    });

    assert.equal(capabilities.isCustomer, testCase.expected, testCase.name);
    assert.equal(capabilities.hasPhoneIdentity, Boolean(testCase.identity?.verifiedAt), testCase.name);
    assert.equal(capabilities.hasActiveClubMembership, Boolean(testCase.membership), testCase.name);
    assert.equal(capabilities.hasCustomerOrder, Boolean(testCase.order), testCase.name);
  });
}

test("staff with a verified customer profile has customer capability", async () => {
  const capabilities = await resolveCustomerCapabilities({
    userId: "staff-1",
    organizationId: "org-1",
    organizationSlug: "shop",
    db: db({
      userPhoneIdentity: { findUnique: async () => ({ id: "id-1", verifiedAt: new Date() }) },
    }),
  });

  assert.equal(capabilities.isCustomer, true);
  assert.equal(capabilities.hasPhoneIdentity, true);
  assert.equal(capabilities.hasActiveClubMembership, false);
  assert.equal(capabilities.hasCustomerOrder, false);
});

test("staff without a customer profile has no customer capability", async () => {
  const capabilities = await resolveCustomerCapabilities({
    userId: "staff-2",
    organizationId: "org-1",
    organizationSlug: "shop",
    db: db(),
  });

  assert.equal(capabilities.isCustomer, false);
});