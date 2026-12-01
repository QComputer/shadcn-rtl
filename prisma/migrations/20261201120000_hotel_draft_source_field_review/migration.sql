-- Track source-derived draft candidates separately from manager-confirmed
-- operational values. No source draft is promoted or made bookable here.
ALTER TABLE "HotelDraftAccommodation"
  ADD COLUMN "sourceFieldReview" JSONB;
