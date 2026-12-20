-- Short display codes supplement the existing private tracking capabilities.
ALTER TABLE "HotelProperty" ADD COLUMN "trackingCodeLength" INTEGER NOT NULL DEFAULT 6;
ALTER TABLE "HotelProperty" ADD CONSTRAINT "HotelProperty_trackingCodeLength_check" CHECK ("trackingCodeLength" IN (6, 8, 10, 12));
ALTER TABLE "HotelGuestBookingRequest" ADD COLUMN "trackingCode" VARCHAR(12);
ALTER TABLE "HotelGuestBookingRequest" ADD CONSTRAINT "HotelGuestBookingRequest_trackingCode_format_check" CHECK ("trackingCode" IS NULL OR "trackingCode" ~ '^([A-Z0-9]{6}|[A-Z0-9]{8}|[A-Z0-9]{10}|[A-Z0-9]{12})$');
CREATE UNIQUE INDEX "HotelGuestBookingRequest_org_property_trackingCode_key" ON "HotelGuestBookingRequest"("organizationId", "propertyId", "trackingCode");
