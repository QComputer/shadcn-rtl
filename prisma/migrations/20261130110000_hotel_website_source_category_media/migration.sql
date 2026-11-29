-- Allow approved editorial media to target a stable Damoon source category
-- without creating or depending on a bookable HotelRoomType.
BEGIN;

ALTER TABLE "HotelWebsiteMediaAssociation"
  ADD COLUMN "categorySlug" TEXT;

ALTER TABLE "HotelWebsiteMediaAssociation"
  DROP CONSTRAINT "HotelWebsiteMediaAssociation_scope_target_check";

ALTER TABLE "HotelWebsiteMediaAssociation"
  ADD CONSTRAINT "HotelWebsiteMediaAssociation_scope_target_check"
  CHECK (
    ("scope" = 'PROPERTY' AND "roomTypeId" IS NULL AND "categorySlug" IS NULL)
    OR
    ("scope" = 'ROOM_CATEGORY' AND (
      ("roomTypeId" IS NOT NULL AND "categorySlug" IS NULL)
      OR ("roomTypeId" IS NULL AND "categorySlug" IS NOT NULL)
    ))
  );

CREATE UNIQUE INDEX "HotelWebsiteMediaAssociation_category_order_key"
  ON "HotelWebsiteMediaAssociation"("revisionId", "categorySlug", "slot", "sortOrder")
  WHERE "categorySlug" IS NOT NULL;

CREATE INDEX "HotelWebsiteMediaAssociation_category_scope_idx"
  ON "HotelWebsiteMediaAssociation"("organizationId", "propertyId", "revisionId", "scope", "categorySlug", "sortOrder");

COMMIT;
