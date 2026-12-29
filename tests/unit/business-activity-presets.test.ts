import assert from "node:assert/strict";
import test from "node:test";
import { BUSINESS_ACTIVITIES, businessActivityFromConfiguration, businessActivityPreset } from "@/lib/organization-onboarding/business-activity-presets";

test("activity presets retain existing organization types and required capabilities", () => {
  assert.deepEqual(businessActivityPreset("RESTAURANT"), { type: "SHOP", vertical: "RESTAURANT", capabilities: ["SHOP"] });
  assert.deepEqual(businessActivityPreset("HOTEL"), { type: "SHOP", vertical: "HOTEL", capabilities: ["HOTEL_WEBSITE"] });
  assert.deepEqual(businessActivityPreset("APPOINTMENT"), { type: "APPOINTMENT", vertical: null, capabilities: ["APPOINTMENT"] });
  for (const activity of BUSINESS_ACTIVITIES) {
    const preset = businessActivityPreset(activity);
    assert.equal(businessActivityFromConfiguration(preset.type, preset.vertical), activity);
  }
});

test("existing shop verticals and unclassified plans remain recognizable", () => {
  assert.equal(businessActivityFromConfiguration("SHOP", "ELECTRONICS_STORE"), "SHOP");
  assert.equal(businessActivityFromConfiguration("SHOP", "HOTEL"), "HOTEL");
  assert.equal(businessActivityFromConfiguration(null, null), null);
});
