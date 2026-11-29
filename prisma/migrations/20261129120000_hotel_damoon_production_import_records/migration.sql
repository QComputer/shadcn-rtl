CREATE TABLE "HotelDamoonPhysicalUnitImport" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "sourceCode" VARCHAR(80) NOT NULL,
    "sourceDigest" CHAR(64) NOT NULL,
    "category" VARCHAR(100) NOT NULL,
    "sourceSnapshot" JSONB NOT NULL,
    "verificationState" VARCHAR(40) NOT NULL DEFAULT 'SOURCE_REVIEWED',
    "publicationState" VARCHAR(40) NOT NULL DEFAULT 'NOT_PUBLISHED',
    "bookable" BOOLEAN NOT NULL DEFAULT false,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "HotelDamoonPhysicalUnitImport_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HotelDamoonTariffImport" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "sourceCategory" VARCHAR(100) NOT NULL,
    "amountIrr" BIGINT NOT NULL,
    "currency" VARCHAR(8) NOT NULL DEFAULT 'IRR',
    "sourceDigest" CHAR(64) NOT NULL,
    "sourceSnapshot" JSONB NOT NULL,
    "verificationState" VARCHAR(40) NOT NULL DEFAULT 'SOURCE_TRANSCRIBED',
    "publicationState" VARCHAR(40) NOT NULL DEFAULT 'NOT_PUBLISHED',
    "pricingUnitState" VARCHAR(40) NOT NULL DEFAULT 'UNCONFIRMED',
    "transactionEligible" BOOLEAN NOT NULL DEFAULT false,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "HotelDamoonTariffImport_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "HotelDamoonPhysicalUnitImport_propertyId_sourceCode_key" ON "HotelDamoonPhysicalUnitImport"("propertyId", "sourceCode");
CREATE UNIQUE INDEX "HotelDamoonPhysicalUnitImport_id_organizationId_key" ON "HotelDamoonPhysicalUnitImport"("id", "organizationId");
CREATE INDEX "HotelDamoonPhysicalUnitImport_scope_category_idx" ON "HotelDamoonPhysicalUnitImport"("organizationId", "propertyId", "category");
CREATE UNIQUE INDEX "HotelDamoonTariffImport_propertyId_sourceCategory_key" ON "HotelDamoonTariffImport"("propertyId", "sourceCategory");
CREATE UNIQUE INDEX "HotelDamoonTariffImport_id_organizationId_key" ON "HotelDamoonTariffImport"("id", "organizationId");
CREATE INDEX "HotelDamoonTariffImport_scope_verification_idx" ON "HotelDamoonTariffImport"("organizationId", "propertyId", "verificationState");

ALTER TABLE "HotelDamoonPhysicalUnitImport" ADD CONSTRAINT "HotelDamoonPhysicalUnitImport_property_scope_fkey"
  FOREIGN KEY ("propertyId", "organizationId") REFERENCES "HotelProperty"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HotelDamoonTariffImport" ADD CONSTRAINT "HotelDamoonTariffImport_property_scope_fkey"
  FOREIGN KEY ("propertyId", "organizationId") REFERENCES "HotelProperty"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
