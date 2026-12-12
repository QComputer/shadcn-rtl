-- Public Andarama virtual tour per room type. Additive and nullable: existing rows keep NULL.
BEGIN;
ALTER TABLE "HotelRoomType" ADD COLUMN "virtualTourUrl" VARCHAR(2048);
COMMIT;
