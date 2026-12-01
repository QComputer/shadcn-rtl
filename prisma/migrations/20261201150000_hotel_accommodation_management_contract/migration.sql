-- Add versioned management metadata and an optional explicit draft/type link.
-- No existing category is inferred and no draft is finalized or activated.
ALTER TABLE "HotelRoomType"
  ADD COLUMN "category" VARCHAR(100),
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "HotelRoom"
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "sizeSqmOverride" INTEGER;

ALTER TABLE "HotelDraftAccommodation"
  ADD COLUMN "roomTypeId" TEXT;

CREATE INDEX "HotelDraftAccommodation_scope_room_type_idx"
  ON "HotelDraftAccommodation"("organizationId", "propertyId", "roomTypeId");

ALTER TABLE "HotelDraftAccommodation"
  ADD CONSTRAINT "HotelDraftAccommodation_room_type_property_fkey"
  FOREIGN KEY ("roomTypeId", "propertyId")
  REFERENCES "HotelRoomType"("id", "propertyId")
  ON DELETE RESTRICT ON UPDATE CASCADE;
