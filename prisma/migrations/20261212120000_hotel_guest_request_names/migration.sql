ALTER TABLE "HotelGuestBookingRequest" ADD COLUMN "guestNames" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
