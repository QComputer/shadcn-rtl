-- Existing accommodation prices and deposits use integer toman; convert them
-- once while switching each owning currency to IRR. Historical reservations,
-- holds, quotes, and their ledgers retain their original currency snapshots.
UPDATE "HotelNightlyRate" n SET "nightlyRate" = n."nightlyRate" * 10
FROM "HotelRatePlan" p
WHERE n."ratePlanId" = p."id" AND n."organizationId" = p."organizationId"
  AND p."currency" = 'TOMAN' AND n."nightlyRate" IS NOT NULL;

UPDATE "HotelRatePlan" SET "baseNightlyRate" = "baseNightlyRate" * 10, "currency" = 'IRR'
WHERE "currency" = 'TOMAN';

UPDATE "HotelProperty" SET "minimumVerifiedDepositAmount" = "minimumVerifiedDepositAmount" * 10, "currency" = 'IRR'
WHERE "currency" = 'TOMAN';

ALTER TABLE "HotelProperty" ALTER COLUMN "currency" SET DEFAULT 'IRR';
ALTER TABLE "HotelRatePlan" ALTER COLUMN "currency" SET DEFAULT 'IRR';
ALTER TABLE "HotelBookingHold" ALTER COLUMN "currency" SET DEFAULT 'IRR';
ALTER TABLE "HotelReservation" ALTER COLUMN "currency" SET DEFAULT 'IRR';
