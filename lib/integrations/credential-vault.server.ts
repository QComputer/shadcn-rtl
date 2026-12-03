import "server-only";

import { ApiError } from "@/lib/api-guards";
import prisma from "@/lib/db";
import { decryptCredential, encryptCredential, type CredentialContext, type EncryptedCredential } from "@/lib/integrations/credential-crypto";

const MASK = "••••••••";

export async function listCredentialDescriptors(input: { organizationId: string; integrationId: string }) {
  const rows = await prisma.organizationIntegrationCredential.findMany({
    where: input,
    select: { credentialKey: true, keyVersion: true, updatedAt: true },
    orderBy: { credentialKey: "asc" },
  });
  return rows.map((row) => ({ ...row, value: MASK }));
}

type CredentialAuditContext = { actorUserId: string; organizationSlug: string; userAgent: string | null };

export async function saveCredential(input: CredentialContext & { value: string; audit: CredentialAuditContext }) {
  const key = input.credentialKey.trim();
  if (!/^[A-Za-z][A-Za-z0-9_.:-]{0,79}$/.test(key)) throw new ApiError(400, "Credential name is invalid.");
  if (typeof input.value !== "string" || input.value.length === 0 || Buffer.byteLength(input.value, "utf8") > 16_384) throw new ApiError(400, "Credential value is invalid.");
  const integration = await prisma.organizationIntegration.findFirst({ where: { id: input.integrationId, organizationId: input.organizationId }, select: { id: true } });
  if (!integration) throw new ApiError(404, "Integration not found.");
  let encrypted: EncryptedCredential;
  try { encrypted = encryptCredential(input.value, { ...input, credentialKey: key }); }
  catch { throw new ApiError(503, "Credential encryption is not configured."); }
  const result = await prisma.$transaction(async (tx) => {
    const previous = await tx.organizationIntegrationCredential.findUnique({
      where: { integrationId_credentialKey: { integrationId: input.integrationId, credentialKey: key } },
      select: { id: true },
    });
    const row = await tx.organizationIntegrationCredential.upsert({
      where: { integrationId_credentialKey: { integrationId: input.integrationId, credentialKey: key } },
      create: { organizationId: input.organizationId, integrationId: input.integrationId, credentialKey: key, ...encrypted },
      update: { ...encrypted },
      select: { id: true, credentialKey: true, keyVersion: true, updatedAt: true },
    });
    await tx.auditLog.create({ data: {
      action: previous ? "UPDATE" : "CREATE", entityType: "OrganizationIntegrationCredential", entityId: row.id,
      description: previous ? "Rotated a tenant integration credential value." : "Added a tenant integration credential.",
      newValue: { credentialKey: key, keyVersion: row.keyVersion }, userId: input.audit.actorUserId,
      organizationId: input.organizationId, organizationSlug: input.audit.organizationSlug, userAgent: input.audit.userAgent,
    } });
    return row;
  });
  return { credentialKey: result.credentialKey, keyVersion: result.keyVersion, updatedAt: result.updatedAt, value: MASK };
}

/** Server-side provider retrieval. Never call from a client component or serialize its result. */
export async function getCredential(input: CredentialContext, env: NodeJS.ProcessEnv = process.env) {
  const row = await prisma.organizationIntegrationCredential.findFirst({ where: input });
  if (!row) return null;
  return decryptCredential(row, input, env);
}

/** Explicit key rotation for one integration. Missing old keys fail closed and leave stored data untouched. */
export async function rotateCredentials(input: { organizationId: string; integrationId: string; audit: CredentialAuditContext }) {
  const { organizationId, integrationId, audit } = input;
  const scope = { organizationId, integrationId };
  const rows = await prisma.organizationIntegrationCredential.findMany({ where: scope });
  const targetVersion = Number(process.env.PAYMENT_CREDENTIAL_VAULT_ACTIVE_KEY_VERSION ?? "1");
  if (!Number.isSafeInteger(targetVersion) || targetVersion < 1 || targetVersion > 999) throw new ApiError(503, "Credential encryption is not configured.");
  const changes: Array<{ previous: EncryptedCredential & { id: string }; data: EncryptedCredential }> = [];
  try {
    for (const row of rows) {
      if (row.keyVersion === targetVersion) continue;
      const context = { organizationId, integrationId, credentialKey: row.credentialKey };
      const value = decryptCredential(row, context);
      const encrypted = encryptCredential(value, context);
      changes.push({ previous: row, data: encrypted });
    }
  } catch { throw new ApiError(503, "Credential key rotation is not configured."); }
  if (changes.length) await prisma.$transaction(async (tx) => {
    for (const { previous, data } of changes) {
      const updated = await tx.organizationIntegrationCredential.updateMany({
        where: { ...scope, id: previous.id, keyVersion: previous.keyVersion, ciphertext: previous.ciphertext },
        data,
      });
      if (updated.count !== 1) throw new ApiError(409, "Credentials changed during rotation. Reload and retry.");
    }
    await tx.auditLog.create({ data: {
      action: "UPDATE", entityType: "OrganizationIntegration", entityId: input.integrationId,
      description: "Re-encrypted tenant integration credentials with the active key version.",
      newValue: { credentialCount: changes.length, keyVersion: targetVersion }, userId: input.audit.actorUserId,
      organizationId, organizationSlug: audit.organizationSlug, userAgent: audit.userAgent,
    } });
  });
  return listCredentialDescriptors(scope);
}

export async function deleteCredential(input: CredentialContext & { audit: CredentialAuditContext }) {
  const { audit, organizationId, integrationId, credentialKey } = input;
  const scope = { organizationId, integrationId, credentialKey };
  await prisma.$transaction(async (tx) => {
    const rows = await tx.organizationIntegrationCredential.findMany({ where: scope, select: { id: true } });
    if (!rows.length) return;
    await tx.organizationIntegrationCredential.deleteMany({ where: scope });
    await tx.auditLog.create({ data: {
      action: "DELETE", entityType: "OrganizationIntegrationCredential", entityId: rows[0]!.id,
      description: "Removed a tenant integration credential.", newValue: { credentialKey },
      userId: audit.actorUserId, organizationId, organizationSlug: audit.organizationSlug, userAgent: audit.userAgent,
    } });
  });
}
