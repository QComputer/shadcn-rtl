-- CreateEnum
CREATE TYPE "HotelGuestRequestPaymentPreference" AS ENUM ('PAY_AT_HOTEL', 'BANK_TRANSFER');

-- AlterTable
ALTER TABLE "HotelGuestBookingRequest" ADD COLUMN     "paymentMethod" "HotelGuestRequestPaymentPreference" NOT NULL DEFAULT 'PAY_AT_HOTEL';

-- CreateTable
CREATE TABLE "HotelGuestRequestPayment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "method" "HotelOfflinePaymentMethod" NOT NULL,
    "status" "HotelOfflinePaymentStatus" NOT NULL DEFAULT 'SUBMITTED',
    "amountToman" BIGINT NOT NULL,
    "bankReference" VARCHAR(160),
    "receiptKey" TEXT,
    "verifiedByUserId" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "rejectionReason" VARCHAR(500),
    "idempotencyKey" TEXT NOT NULL,
    "requestFingerprint" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "HotelGuestRequestPayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "HotelGuestRequestPayment_organizationId_idempotencyKey_key" ON "HotelGuestRequestPayment"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "HotelGuestRequestPayment_organizationId_requestId_createdAt_idx" ON "HotelGuestRequestPayment"("organizationId", "requestId", "createdAt");

-- AddForeignKey
ALTER TABLE "HotelGuestRequestPayment" ADD CONSTRAINT "HotelGuestRequestPayment_requestId_organizationId_propertyId_fkey" FOREIGN KEY ("requestId", "organizationId", "propertyId") REFERENCES "HotelGuestBookingRequest"("id", "organizationId", "propertyId") ON DELETE RESTRICT ON UPDATE CASCADE;
