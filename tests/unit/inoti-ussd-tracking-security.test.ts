import assert from "node:assert/strict";
import { test } from "node:test";
import {
  callerOwnsPhone,
  normalizeOrderOwnerPhones,
  resolveOrderOwnerPhones,
  selectUniqueOwnedRecord,
} from "../../lib/integrations/inoti-ussd/order-owner-phone";
import { buildHotelTrackingPropertyWhere } from "../../lib/integrations/inoti-ussd/hotel-tracking-scope";
import { resolvePublicTrackingStatusForLoadedRequest } from "../../lib/hotel/public-tracking-status.server";

test("order owner phone resolution fails closed and rejects unverified identity phones", () => {
  assert.deepEqual(resolveOrderOwnerPhones({}), []);
  assert.equal(callerOwnsPhone([], "09123456789"), false);

  assert.deepEqual(normalizeOrderOwnerPhones(["+98 912 345 6789", "۰۹۱۲۳۴۵۶۷۸۹", "not-a-phone", null]), ["09123456789"]);
  assert.equal(callerOwnsPhone(["09123456789"], "09123456789"), true);
  assert.equal(callerOwnsPhone(["+989123456789"], "+989123456789"), true);
  assert.equal(callerOwnsPhone(["09123456789"], "09123456788"), false);
  assert.equal(callerOwnsPhone(["09123456789"], ""), false);
  assert.equal(callerOwnsPhone(["invalid"], "09123456789"), false);

  assert.deepEqual(resolveOrderOwnerPhones({
    customer: { customerPhoneIdentity: { phone: "09121111111", verifiedAt: null } },
  }), []);
  assert.equal(callerOwnsPhone(resolveOrderOwnerPhones({
    customer: { customerPhoneIdentity: { phone: "09121111111", verifiedAt: null } },
  }), "09121111111"), false);

  assert.deepEqual(resolveOrderOwnerPhones({
    customer: { customerPhoneIdentity: { phone: "09121111111", verifiedAt: new Date("2026-12-01T00:00:00Z") } },
  }), ["09121111111"]);
  assert.equal(callerOwnsPhone(resolveOrderOwnerPhones({
    customer: { customerPhoneIdentity: { phone: "09121111111", verifiedAt: new Date("2026-12-01T00:00:00Z") } },
  }), "09121111111"), true);

  assert.deepEqual(resolveOrderOwnerPhones({
    guestCustomer: { phone: "09122222222" },
    customer: { phone: "09123333333" },
  }), ["09122222222", "09123333333"]);
});

test("unique owned record selection fails closed on no match or platform-wide ambiguity", () => {
  const records = [
    { id: "a", phone: "09121111111" },
    { id: "b", phone: "+98 912 222 2222" },
  ];
  assert.equal(selectUniqueOwnedRecord(records, (record) => [record.phone], "09121111111")?.id, "a");
  assert.equal(selectUniqueOwnedRecord(records, (record) => [record.phone], "۰۹۱۲۲۲۲۲۲۲۲")?.id, "b");
  assert.equal(selectUniqueOwnedRecord(records, (record) => [record.phone], "09120000000"), null);
  assert.equal(selectUniqueOwnedRecord([
    { id: "a", phone: "09121111111" },
    { id: "b", phone: "09121111111" },
  ], (record) => [record.phone], "09121111111"), null);
});

test("hotel tracking scope covers platform tenants, stays tenant-scoped otherwise, and fails closed on malformed slugs", () => {
  assert.deepEqual(buildHotelTrackingPropertyWhere("org-one", ""), {
    organizationId: "org-one", isActive: true, deletedAt: null,
  });
  assert.deepEqual(buildHotelTrackingPropertyWhere("org-one", "damoon-hotel"), {
    organizationId: "org-one", slug: "damoon-hotel", isActive: true, deletedAt: null,
  });
  assert.equal(buildHotelTrackingPropertyWhere("org-one", "../bad"), null);

  assert.deepEqual(buildHotelTrackingPropertyWhere({
    organizationId: "platform-org", isPlatformOwner: true,
  }, ""), {
    isActive: true,
    deletedAt: null,
    organization: { isActive: true, deletedAt: null, isPlatformOwner: false },
  });
  assert.deepEqual(buildHotelTrackingPropertyWhere({
    organizationId: "platform-org", isPlatformOwner: true,
  }, "damoon-hotel"), {
    slug: "damoon-hotel",
    isActive: true,
    deletedAt: null,
    organization: { isActive: true, deletedAt: null, isPlatformOwner: false },
  });
  assert.equal(buildHotelTrackingPropertyWhere({
    organizationId: "platform-org", isPlatformOwner: true,
  }, "bad slug"), null);
});

test("public hotel tracking status only maps closed requests with active confirmations", async () => {
  const db = { hotelReservation: { findFirst: async () => ({ status: "CHECKED_IN" }) } } as never;
  assert.equal(await resolvePublicTrackingStatusForLoadedRequest(db, "org", {
    id: "request-a", propertyId: "property-a", status: "RECEIVED", lines: [],
  }), "RECEIVED");
  assert.equal(await resolvePublicTrackingStatusForLoadedRequest(db, "org", {
    id: "request-a", propertyId: "property-a", status: "CLOSED",
    lines: [{ reservation: { status: "CONFIRMED" } }, { reservation: { status: "CHECKED_IN" } }],
  }), "CONFIRMED");
  assert.equal(await resolvePublicTrackingStatusForLoadedRequest(db, "org", {
    id: "request-a", propertyId: "property-a", status: "CLOSED",
    lines: [{ reservation: { status: "CONFIRMED" } }, { reservation: { status: "CANCELLED" } }],
  }), "CLOSED");
  assert.equal(await resolvePublicTrackingStatusForLoadedRequest(db, "org", {
    id: "request-a", propertyId: "property-a", status: "CLOSED", lines: [],
  }), "CONFIRMED");
  assert.equal(await resolvePublicTrackingStatusForLoadedRequest(db, "org", {
    id: "request-a", propertyId: "property-a", status: "CONFIRMED", lines: [],
  }), null);
});
