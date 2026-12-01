import test from "node:test";
import assert from "node:assert/strict";
import { readHotelWorkspaceSelectorResponse } from "@/lib/hotel/dashboard/workspace-properties";

const expected = {
  organizationId: "org-authorized",
  organizationName: "Damoon",
  propertyId: "property-training",
  role: "MANAGER",
  capability: "HOTEL_BOOKING" as const,
};

const validPayload = {
  contractVersion: 1,
  scope: {
    organization: {
      id: "org-authorized",
      name: "Damoon",
      vertical: "HOTEL",
      effectiveRole: "MANAGER",
      activeCapabilities: ["HOTEL_BOOKING", "HOTEL_WEBSITE"],
    },
    properties: [
      { id: "property-live", name: "هتل دامون", slug: "damoon-hotel", timezone: "Asia/Tehran", environment: "OPERATIONS", environmentSource: "ACTIVE_PROPERTY_DEFAULT" },
      { id: "property-training", name: "Synthetic property name", slug: "damoon-training", timezone: "Asia/Tehran", environment: "TRAINING", environmentSource: "EXISTING_DEMO_MARKER" },
    ],
  },
};

test("accepts a matching server-authorized selector scope including the training discriminator", () => {
  const result = readHotelWorkspaceSelectorResponse(validPayload, expected);
  assert.ok(result);
  assert.equal(result.scope.properties[1]?.environment, "TRAINING");
  assert.equal(result.scope.properties[1]?.environmentSource, "EXISTING_DEMO_MARKER");
});

test("rejects an org, role, or capability mismatch rather than trusting client selection", () => {
  assert.equal(readHotelWorkspaceSelectorResponse(validPayload, { ...expected, organizationId: "other-org" }), null);
  assert.equal(readHotelWorkspaceSelectorResponse(validPayload, { ...expected, role: "STAFF" }), null);
  const missingCapability = structuredClone(validPayload);
  missingCapability.scope.organization.activeCapabilities = ["HOTEL_WEBSITE"];
  assert.equal(readHotelWorkspaceSelectorResponse(missingCapability, expected), null);
});

test("rejects a selected property missing from the authorized list", () => {
  assert.equal(readHotelWorkspaceSelectorResponse(validPayload, { ...expected, propertyId: "not-authorized" }), null);
});

test("rejects invalid environment provenance and duplicate property identifiers", () => {
  const invalidEnvironment = structuredClone(validPayload);
  (invalidEnvironment.scope.properties[1] as { environmentSource: string }).environmentSource = "DISPLAY_NAME_GUESS";
  assert.equal(readHotelWorkspaceSelectorResponse(invalidEnvironment, expected), null);

  const duplicateProperties = structuredClone(validPayload);
  duplicateProperties.scope.properties.push({ ...duplicateProperties.scope.properties[0]! });
  assert.equal(readHotelWorkspaceSelectorResponse(duplicateProperties, expected), null);
});
