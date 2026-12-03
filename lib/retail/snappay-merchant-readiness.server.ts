import "server-only";

import { prisma } from "@/lib/db";

const credentialFields = ["client-id", "client-secret", "username", "password"] as const;

export async function getSnappPayMerchantReadiness(organizationId: string) {
  const [{ pricingAvailable, vaultAvailable }] = await prisma.$queryRaw<[{ pricingAvailable: boolean; vaultAvailable: boolean }]>`
    SELECT to_regclass('"RetailInstallmentPricingPolicy"') IS NOT NULL AS "pricingAvailable",
           to_regclass('"OrganizationIntegrationCredential"') IS NOT NULL AS "vaultAvailable"
  `;
  const integration = vaultAvailable && pricingAvailable ? await prisma.organizationIntegration.findUnique({
    where: { organizationId_provider: { organizationId, provider: "SNAPPPAY" } },
    select: { credentials: { select: { credentialKey: true } } },
  }) : null;
  const keys = new Set(integration?.credentials.map(({ credentialKey }) => credentialKey));
  const hasCredentials = (environment: "stage" | "production") =>
    credentialFields.every(field => keys.has(`snapppay.${environment}.${field}`));
  return {
    pricingAvailable,
    stageCredentialsStored: hasCredentials("stage"),
    productionCredentialsStored: hasCredentials("production"),
    available: false as const,
    reason: "SELF_API_AND_STAGE_ACCEPTANCE_REQUIRED" as const,
  };
}
