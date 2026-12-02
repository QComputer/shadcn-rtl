CREATE TYPE "HotelAccommodationCategoryKind" AS ENUM ('STANDARD', 'CUSTOM');

CREATE TABLE "HotelAccommodationCategory" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "key" TEXT,
  "kind" "HotelAccommodationCategoryKind" NOT NULL,
  "labels" JSONB NOT NULL,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "isActive" BOOLEAN NOT NULL DEFAULT TRUE,
  "archivedAt" TIMESTAMP(3),
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "HotelAccommodationCategory_pkey" PRIMARY KEY ("id", "organizationId"),
  CONSTRAINT "HotelAccommodationCategory_organizationId_key_key" UNIQUE ("organizationId", "key"),
  CONSTRAINT "HotelAccommodationCategory_organizationId_fkey" FOREIGN KEY ("organizationId")
    REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "HotelAccommodationCategory_scope_active_order_idx"
  ON "HotelAccommodationCategory"("organizationId", "isActive", "sortOrder", "id");

ALTER TABLE "HotelRoomType" ADD COLUMN "categoryId" TEXT;

CREATE INDEX "HotelRoomType_organizationId_categoryId_idx"
  ON "HotelRoomType"("organizationId", "categoryId");

ALTER TABLE "HotelRoomType" ADD CONSTRAINT "HotelRoomType_categoryId_organizationId_fkey"
  FOREIGN KEY ("categoryId", "organizationId")
  REFERENCES "HotelAccommodationCategory"("id", "organizationId")
  ON DELETE NO ACTION ON UPDATE CASCADE DEFERRABLE INITIALLY DEFERRED;

-- Standard records use deterministic identifiers inside each tenant composite
-- key. Existing free-text categories are intentionally not mapped or rewritten.
INSERT INTO "HotelAccommodationCategory" ("id", "organizationId", "key", "kind", "labels", "sortOrder", "updatedAt")
SELECT standard."id", organization."id", standard."key", 'STANDARD'::"HotelAccommodationCategoryKind", standard."labels", standard."sortOrder", CURRENT_TIMESTAMP
FROM "Organization" AS organization
CROSS JOIN (VALUES
  ('hotel-standard-room', 'ROOM', '{"fa":"اتاق","en":"Room","ar":"غرفة"}'::jsonb, 10),
  ('hotel-standard-suite', 'SUITE', '{"fa":"سوئیت","en":"Suite","ar":"جناح"}'::jsonb, 20),
  ('hotel-standard-apartment', 'APARTMENT', '{"fa":"آپارتمان","en":"Apartment","ar":"شقة"}'::jsonb, 30),
  ('hotel-standard-villa', 'VILLA', '{"fa":"ویلا","en":"Villa","ar":"فيلا"}'::jsonb, 40),
  ('hotel-standard-cottage', 'COTTAGE', '{"fa":"کلبه","en":"Cottage","ar":"كوخ"}'::jsonb, 50),
  ('hotel-standard-dormitory', 'DORMITORY', '{"fa":"خوابگاه","en":"Dormitory","ar":"سكن مشترك"}'::jsonb, 60),
  ('hotel-standard-other', 'OTHER', '{"fa":"سایر","en":"Other","ar":"أخرى"}'::jsonb, 70)
) AS standard("id", "key", "labels", "sortOrder")
WHERE organization."deletedAt" IS NULL;
