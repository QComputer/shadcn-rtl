-- Operational homepage media, independent of Website Studio pages, revisions and
-- publications. Additive only: no existing row is modified or deleted.
-- Fully transactional: a failure leaves neither table behind.

BEGIN;

-- Hero/gallery images for the property homepage. Slot and order are constrained in
-- the database so a partial write can never leave two heroes or a negative order.
CREATE TABLE "HotelPropertyHomepageMedia" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "organizationId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "imageId" TEXT NOT NULL,
    "slot" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "altText" JSONB NOT NULL,
    CONSTRAINT "HotelPropertyHomepageMedia_propertyId_organizationId_fkey" FOREIGN KEY ("propertyId", "organizationId") REFERENCES "HotelProperty"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "HotelPropertyHomepageMedia_imageId_organizationId_fkey" FOREIGN KEY ("imageId", "organizationId") REFERENCES "Image"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "HotelPropertyHomepageMedia_slot_check" CHECK ("slot" IN ('GALLERY','HERO_DESKTOP','HERO_MOBILE')),
    CONSTRAINT "HotelPropertyHomepageMedia_order_check" CHECK ("sortOrder" >= 0 AND ("slot" = 'GALLERY' OR "sortOrder" = 0))
);
CREATE UNIQUE INDEX "HotelPropertyHomepageMedia_propertyId_slot_sortOrder_key" ON "HotelPropertyHomepageMedia"("propertyId", "slot", "sortOrder");
CREATE INDEX "HotelPropertyHomepageMedia_imageId_organizationId_idx" ON "HotelPropertyHomepageMedia"("imageId", "organizationId");
CREATE INDEX "HotelPropertyHomepageMedia_organizationId_propertyId_idx" ON "HotelPropertyHomepageMedia"("organizationId", "propertyId");

-- Tour and rotation settings, plus the "explicitly configured" marker.
CREATE TABLE "HotelPropertyHomepageMediaSettings" (
    "propertyId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "heroTourUrls" JSONB NOT NULL DEFAULT '[]',
    "middleTourUrl" VARCHAR(2048),
    "heroIntervalSeconds" INTEGER NOT NULL DEFAULT 10,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "HotelPropertyHomepageMediaSettings_pkey" PRIMARY KEY ("propertyId","organizationId"),
    CONSTRAINT "HotelPropertyHomepageMediaSettings_propertyId_organizationId_fkey" FOREIGN KEY ("propertyId", "organizationId") REFERENCES "HotelProperty"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "HotelPropertyHomepageMediaSettings_interval_check" CHECK ("heroIntervalSeconds" BETWEEN 2 AND 60)
);
CREATE INDEX "HotelPropertyHomepageMediaSettings_organizationId_idx" ON "HotelPropertyHomepageMediaSettings"("organizationId");

COMMIT;
