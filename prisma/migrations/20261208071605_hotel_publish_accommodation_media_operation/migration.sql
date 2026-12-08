ALTER TABLE "HotelWebsiteOperation" DROP CONSTRAINT "HotelWebsiteOperation_operation_check";
ALTER TABLE "HotelWebsiteOperation" ADD CONSTRAINT "HotelWebsiteOperation_operation_check" CHECK ("operation" IN ('CREATE_DRAFT', 'SUBMIT', 'APPROVE', 'REJECT', 'PUBLISH', 'REVOKE', 'PUBLISH_ACCOMMODATION_MEDIA'));
