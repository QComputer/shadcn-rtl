CREATE UNIQUE INDEX "OrganizationMember_id_organizationId_key"
  ON "OrganizationMember"("id", "organizationId");

CREATE TABLE "HotelStaffPropertyAssignment" (
  "organizationId" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "memberId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HotelStaffPropertyAssignment_pkey" PRIMARY KEY ("organizationId", "propertyId", "memberId"),
  CONSTRAINT "HotelStaffPropertyAssignment_member_fkey" FOREIGN KEY ("memberId", "organizationId")
    REFERENCES "OrganizationMember"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "HotelStaffPropertyAssignment_property_fkey" FOREIGN KEY ("propertyId", "organizationId")
    REFERENCES "HotelProperty"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "HotelStaffPropertyAssignment_memberId_organizationId_idx"
  ON "HotelStaffPropertyAssignment"("memberId", "organizationId");
