-- Operational room-type media, independent of Website Studio pages and revisions.
-- Additive only: no existing row is modified or deleted.
-- Fully transactional: the unique key and the table are created in one transaction,
-- so a failure leaves neither behind.

BEGIN;

-- Step 1: unique key that lets HotelRoomTypeMedia enforce property + tenant scope.
CREATE UNIQUE INDEX "HotelRoomType_id_propertyId_organizationId_key" ON "HotelRoomType"("id", "propertyId", "organizationId");

-- Step 2: the media association table.
CREATE TABLE "HotelRoomTypeMedia" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "organizationId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "roomTypeId" TEXT NOT NULL,
    "imageId" TEXT NOT NULL,
    "slot" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "altText" JSONB NOT NULL,
    CONSTRAINT "HotelRoomTypeMedia_roomTypeId_propertyId_organizationId_fkey" FOREIGN KEY ("roomTypeId", "propertyId", "organizationId") REFERENCES "HotelRoomType"("id", "propertyId", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "HotelRoomTypeMedia_imageId_organizationId_fkey" FOREIGN KEY ("imageId", "organizationId") REFERENCES "Image"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "HotelRoomTypeMedia_slot_check" CHECK ("slot" IN ('GALLERY','HERO_DESKTOP','HERO_MOBILE')),
    CONSTRAINT "HotelRoomTypeMedia_order_check" CHECK ("sortOrder" >= 0 AND ("slot" = 'GALLERY' OR "sortOrder" = 0))
);
CREATE UNIQUE INDEX "HotelRoomTypeMedia_roomTypeId_slot_sortOrder_key" ON "HotelRoomTypeMedia"("roomTypeId", "slot", "sortOrder");
CREATE INDEX "HotelRoomTypeMedia_imageId_organizationId_idx" ON "HotelRoomTypeMedia"("imageId", "organizationId");

COMMIT;
