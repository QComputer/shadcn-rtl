import { test } from "node:test";
import assert from "node:assert/strict";
import { replaceRoomTypeMediaSchema } from "../../lib/hotel/management/room-type-media-contract";
import { isEligiblePublicMediaUrl } from "../../lib/storage/media-url-validator";
const version = "a".repeat(64);
const item = { imageId: "image1", slot: "GALLERY", sortOrder: 0, altText: { fa: "اتاق" } };
test("empty replacement is valid", () => assert.equal(replaceRoomTypeMediaSchema.safeParse({expectedVersion: version, items: []}).success, true));
test("duplicate order rejected", () => assert.equal(replaceRoomTypeMediaSchema.safeParse({expectedVersion: version, items: [item,item]}).success, false));
test("hero must have order zero", () => assert.equal(replaceRoomTypeMediaSchema.safeParse({expectedVersion: version, items: [{...item,slot:"HERO_DESKTOP",sortOrder:1}]}).success, false));
test("caller cannot supply tenant fields", () => assert.equal(replaceRoomTypeMediaSchema.safeParse({expectedVersion: version, items: [{...item,organizationId:"other"}]}).success, false));
test("canonical Runflare URL and ownership", () => {
 const image = { organizationId:"org1", filename:"a.webp", mimeType:"image/webp", url:"/api/media/org1/tenants/org1/uploads/a.webp" };
 assert.equal(isEligiblePublicMediaUrl(image,"org1"),true);
 assert.equal(isEligiblePublicMediaUrl(image,"org2"),false);
 assert.equal(isEligiblePublicMediaUrl({...image,url:"/uploads/a.webp"},"org2"),false);
 assert.equal(isEligiblePublicMediaUrl({...image,url:image.url+"?x=1"},"org1"),false);
});
