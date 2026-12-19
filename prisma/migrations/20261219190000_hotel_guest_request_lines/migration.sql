-- AlterTable
ALTER TABLE "HotelGuestBookingRequest" ADD COLUMN     "decisionAt" TIMESTAMP(3),
ADD COLUMN     "internalNote" VARCHAR(2000);

-- CreateTable
CREATE TABLE "HotelGuestBookingRequestLine" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "roomTypeId" TEXT NOT NULL,
    "ratePlanId" TEXT NOT NULL,
    "adults" INTEGER NOT NULL,
    "childAges" INTEGER[],
    "guestNames" TEXT[],
    "totalAmount" BIGINT NOT NULL,
    "currency" TEXT NOT NULL,
    "policySnapshot" JSONB NOT NULL,
    "roomSnapshot" JSONB NOT NULL,
    "reservationId" TEXT,

    CONSTRAINT "HotelGuestBookingRequestLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "HotelGuestBookingRequestLine_reservationId_key" ON "HotelGuestBookingRequestLine"("reservationId");

-- CreateIndex
CREATE INDEX "HotelGuestBookingRequestLine_organizationId_propertyId_requ_idx" ON "HotelGuestBookingRequestLine"("organizationId", "propertyId", "requestId");

-- CreateIndex
CREATE UNIQUE INDEX "HotelGuestBookingRequestLine_reservationId_organizationId_p_key" ON "HotelGuestBookingRequestLine"("reservationId", "organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "HotelGuestBookingRequestLine_requestId_position_key" ON "HotelGuestBookingRequestLine"("requestId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "HotelRatePlan_id_propertyId_organizationId_key" ON "HotelRatePlan"("id", "propertyId", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "HotelGuestBookingRequest_id_organizationId_propertyId_key" ON "HotelGuestBookingRequest"("id", "organizationId", "propertyId");

-- AddForeignKey
ALTER TABLE "HotelGuestBookingRequestLine" ADD CONSTRAINT "HotelGuestBookingRequestLine_requestId_organizationId_prop_fkey" FOREIGN KEY ("requestId", "organizationId", "propertyId") REFERENCES "HotelGuestBookingRequest"("id", "organizationId", "propertyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HotelGuestBookingRequestLine" ADD CONSTRAINT "HotelGuestBookingRequestLine_roomTypeId_propertyId_organiz_fkey" FOREIGN KEY ("roomTypeId", "propertyId", "organizationId") REFERENCES "HotelRoomType"("id", "propertyId", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HotelGuestBookingRequestLine" ADD CONSTRAINT "HotelGuestBookingRequestLine_ratePlanId_propertyId_organiz_fkey" FOREIGN KEY ("ratePlanId", "propertyId", "organizationId") REFERENCES "HotelRatePlan"("id", "propertyId", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HotelGuestBookingRequestLine" ADD CONSTRAINT "HotelGuestBookingRequestLine_reservationId_organizationId__fkey" FOREIGN KEY ("reservationId", "organizationId", "propertyId") REFERENCES "HotelReservation"("id", "organizationId", "propertyId") ON DELETE RESTRICT ON UPDATE CASCADE;
