CREATE TABLE "HotelOfflineTransferInstructions" (
  "organizationId" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "instructions" VARCHAR(1500) NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HotelOfflineTransferInstructions_pkey" PRIMARY KEY ("organizationId", "propertyId"),
  CONSTRAINT "HotelOfflineTransferInstructions_property_fkey"
    FOREIGN KEY ("propertyId", "organizationId") REFERENCES "HotelProperty" ("id", "organizationId")
    ON DELETE CASCADE ON UPDATE CASCADE
);
