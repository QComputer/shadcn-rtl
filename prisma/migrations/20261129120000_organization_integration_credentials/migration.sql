-- Tenant-owned provider credentials are encrypted by the application before storage.
CREATE TABLE "OrganizationIntegrationCredential" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "integrationId" TEXT NOT NULL,
  "credentialKey" VARCHAR(80) NOT NULL,
  "ciphertext" TEXT NOT NULL,
  "iv" VARCHAR(32) NOT NULL,
  "authTag" VARCHAR(32) NOT NULL,
  "keyVersion" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "OrganizationIntegrationCredential_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OrganizationIntegrationCredential_key_check" CHECK ("credentialKey" ~ '^[A-Za-z][A-Za-z0-9_.:-]{0,79}$'),
  CONSTRAINT "OrganizationIntegrationCredential_key_version_check" CHECK ("keyVersion" BETWEEN 1 AND 999),
  CONSTRAINT "OrganizationIntegrationCredential_iv_check" CHECK (length("iv") = 16),
  CONSTRAINT "OrganizationIntegrationCredential_tag_check" CHECK (length("authTag") = 24),
  CONSTRAINT "OrganizationIntegrationCredential_integration_fkey" FOREIGN KEY ("integrationId", "organizationId") REFERENCES "OrganizationIntegration"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "OrganizationIntegrationCredential_integration_key_key" ON "OrganizationIntegrationCredential"("integrationId", "credentialKey");
CREATE INDEX "OrganizationIntegrationCredential_organization_integration_idx" ON "OrganizationIntegrationCredential"("organizationId", "integrationId");
