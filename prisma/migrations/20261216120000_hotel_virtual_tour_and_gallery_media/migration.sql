-- Operational virtual-tour hero media and unified hotel gallery, independent of Website Studio.
-- Additive only: no existing row is modified or deleted.
-- Fully transactional: a failure leaves neither table behind.

BEGIN;

-- Hero images for the virtual-tour page hero. One image per slot (desktop/mobile),
-- plus ordered tour URLs and rotation interval stored in settings.
CREATE TABLE "HotelVirtualTourHeroMedia" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "organizationId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "imageId" TEXT NOT NULL,
    "slot" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "altText" JSONB NOT NULL,
    CONSTRAINT "HotelVirtualTourHeroMedia_propertyId_organizationId_fkey" FOREIGN KEY ("propertyId", "organizationId") REFERENCES "HotelProperty"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "HotelVirtualTourHeroMedia_imageId_organizationId_fkey" FOREIGN KEY ("imageId", "organizationId") REFERENCES "Image"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "HotelVirtualTourHeroMedia_slot_check" CHECK ("slot" IN ('HERO_DESKTOP','HERO_MOBILE')),
    CONSTRAINT "HotelVirtualTourHeroMedia_order_check" CHECK ("sortOrder" = 0)
);
CREATE UNIQUE INDEX "HotelVirtualTourHeroMedia_propertyId_slot_sortOrder_key" ON "HotelVirtualTourHeroMedia"("propertyId", "slot", "sortOrder");
CREATE INDEX "HotelVirtualTourHeroMedia_imageId_organizationId_idx" ON "HotelVirtualTourHeroMedia"("imageId", "organizationId");
CREATE INDEX "HotelVirtualTourHeroMedia_organizationId_propertyId_idx" ON "HotelVirtualTourHeroMedia"("organizationId", "propertyId");

-- Virtual-tour hero tour URLs and rotation interval.
CREATE TABLE "HotelVirtualTourHeroMediaSettings" (
    "propertyId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "virtualTourUrls" JSONB NOT NULL DEFAULT '[]',
    "intervalSeconds" INTEGER NOT NULL DEFAULT 10,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "HotelVirtualTourHeroMediaSettings_pkey" PRIMARY KEY ("propertyId","organizationId"),
    CONSTRAINT "HotelVirtualTourHeroMediaSettings_propertyId_organizationId_fkey" FOREIGN KEY ("propertyId", "organizationId") REFERENCES "HotelProperty"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "HotelVirtualTourHeroMediaSettings_interval_check" CHECK ("intervalSeconds" BETWEEN 2 AND 60)
);
CREATE INDEX "HotelVirtualTourHeroMediaSettings_organizationId_idx" ON "HotelVirtualTourHeroMediaSettings"("organizationId");

-- Unified hotel gallery: single authoritative source for gallery images across the
-- landing-page middle carousel, landing-page four gallery items and dedicated gallery page.
CREATE TABLE "HotelPropertyGallery" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "organizationId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "imageId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "title" JSONB,
    "description" JSONB,
    "linkUrl" VARCHAR(2048),
    "linkLabel" JSONB,
    "altText" JSONB,
    CONSTRAINT "HotelPropertyGallery_propertyId_organizationId_fkey" FOREIGN KEY ("propertyId", "organizationId") REFERENCES "HotelProperty"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "HotelPropertyGallery_imageId_organizationId_fkey" FOREIGN KEY ("imageId", "organizationId") REFERENCES "Image"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "HotelPropertyGallery_propertyId_sortOrder_key" ON "HotelPropertyGallery"("propertyId", "sortOrder");
CREATE INDEX "HotelPropertyGallery_imageId_organizationId_idx" ON "HotelPropertyGallery"("imageId", "organizationId");
CREATE INDEX "HotelPropertyGallery_organizationId_propertyId_idx" ON "HotelPropertyGallery"("organizationId", "propertyId");

COMMIT;
