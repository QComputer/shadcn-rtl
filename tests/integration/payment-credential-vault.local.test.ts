import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

const enabled = process.env.PAYMENT_CREDENTIAL_VAULT_PG_ACCEPTANCE === "1";

function assertGuardedDatabase() {
  assert.equal(process.env.DATABASE_RUNTIME_ADAPTER, "postgresql");
  assert.equal(process.env.LOCAL_PRISMA_EXPECTED_PORT, "55434");
  assert.equal(process.env.DATABASE_URL, process.env.DIRECT_URL);
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(url.protocol, "postgresql:");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.port, "55434");
  assert.equal(url.pathname, "/payment_credential_vault_acceptance");
}

test("payment credential vault scopes, masks, updates, deletes, retrieves, and rotates tenant credentials", {
  skip: !enabled,
  concurrency: false,
}, async () => {
  assertGuardedDatabase();
  const [{ PrismaClient }, vault, dbModule, { getSnappPayMerchantReadiness }] = await Promise.all([
    import("@prisma/client"),
    import("@/lib/integrations/credential-vault.server"),
    import("@/lib/db"),
    import("@/lib/retail/snappay-merchant-readiness.server"),
  ]);
  const db = new PrismaClient({ log: ["error"] });
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const organizationIds: string[] = [];
  const userIds: string[] = [];
  const previousEnv = {
    active: process.env.PAYMENT_CREDENTIAL_VAULT_ACTIVE_KEY_VERSION,
    key1: process.env.PAYMENT_CREDENTIAL_VAULT_KEY_V1,
    key2: process.env.PAYMENT_CREDENTIAL_VAULT_KEY_V2,
  };
  const key1 = Buffer.alloc(32, 0x31).toString("base64");
  const key2 = Buffer.alloc(32, 0x42).toString("base64");
  const audit = { actorUserId: "", organizationSlug: "", userAgent: "vault-acceptance" };
  try {
    process.env.PAYMENT_CREDENTIAL_VAULT_ACTIVE_KEY_VERSION = "1";
    process.env.PAYMENT_CREDENTIAL_VAULT_KEY_V1 = key1;
    const tenants = await Promise.all(["alpha", "beta"].map(async (label) => {
      const organization = await db.organization.create({ data: {
        name: `Vault ${label} ${suffix}`, slug: `vault-${label}-${suffix}`, type: "SHOP",
      } });
      organizationIds.push(organization.id);
      const integration = await db.organizationIntegration.create({ data: {
        organizationId: organization.id, provider: "SNAPPPAY", type: "PAYMENT", codeName: `V${label.toUpperCase()}${suffix.slice(0, 5)}`,
      } });
      return { organization, integration };
    }));
    const [alpha, beta] = tenants as [typeof tenants[number], typeof tenants[number]];
    const actor = await db.user.create({ data: { name: `vault-actor-${suffix}`, password: "synthetic-only-password" } });
    userIds.push(actor.id);
    audit.actorUserId = actor.id;
    audit.organizationSlug = alpha.organization.slug;
    const syntheticSecret = `synthetic-${suffix}-merchant-secret`;

    const created = await vault.saveCredential({
      organizationId: alpha.organization.id, integrationId: alpha.integration.id,
      credentialKey: "merchantToken", value: syntheticSecret, audit,
    });
    assert.equal(created.value, "••••••••");
    assert.equal(created.keyVersion, 1);
    assert.deepEqual(await vault.listCredentialDescriptors({ organizationId: alpha.organization.id, integrationId: alpha.integration.id }), [
      { credentialKey: "merchantToken", keyVersion: 1, updatedAt: created.updatedAt, value: "••••••••" },
    ]);
    assert.equal(await vault.getCredential({ organizationId: alpha.organization.id, integrationId: alpha.integration.id, credentialKey: "merchantToken" }), syntheticSecret);
    assert.equal(await vault.getCredential({ organizationId: beta.organization.id, integrationId: alpha.integration.id, credentialKey: "merchantToken" }), null);

    const stored = await db.organizationIntegrationCredential.findUniqueOrThrow({
      where: { integrationId_credentialKey: { integrationId: alpha.integration.id, credentialKey: "merchantToken" } },
    });
    assert(!stored.ciphertext.includes(syntheticSecret));
    assert.notEqual(stored.ciphertext, syntheticSecret);
    await assert.rejects(() => vault.saveCredential({
      organizationId: beta.organization.id, integrationId: alpha.integration.id,
      credentialKey: "merchantToken", value: "synthetic-cross-tenant-attempt", audit: { ...audit, organizationSlug: beta.organization.slug },
    }), /Integration not found/);

    const updated = await vault.saveCredential({
      organizationId: alpha.organization.id, integrationId: alpha.integration.id,
      credentialKey: "merchantToken", value: `updated-${syntheticSecret}`, audit,
    });
    assert.equal(updated.value, "••••••••");
    assert.equal(await vault.getCredential({ organizationId: alpha.organization.id, integrationId: alpha.integration.id, credentialKey: "merchantToken" }), `updated-${syntheticSecret}`);

    process.env.PAYMENT_CREDENTIAL_VAULT_ACTIVE_KEY_VERSION = "2";
    process.env.PAYMENT_CREDENTIAL_VAULT_KEY_V2 = key2;
    const rotated = await vault.rotateCredentials({ organizationId: alpha.organization.id, integrationId: alpha.integration.id, audit });
    assert.equal(rotated.length, 1);
    assert.equal(rotated[0]!.keyVersion, 2);
    assert.equal(rotated[0]!.value, "••••••••");
    assert.equal(await vault.getCredential({ organizationId: alpha.organization.id, integrationId: alpha.integration.id, credentialKey: "merchantToken" }), `updated-${syntheticSecret}`);

    const auditRows = await db.auditLog.findMany({ where: { organizationId: alpha.organization.id, entityType: { in: ["OrganizationIntegrationCredential", "OrganizationIntegration"] } } });
    assert(auditRows.length >= 3);
    assert(auditRows.every((row) => !JSON.stringify(row.newValue).includes(syntheticSecret)));

    await vault.deleteCredential({ organizationId: alpha.organization.id, integrationId: alpha.integration.id, credentialKey: "merchantToken", audit });
    assert.equal(await vault.getCredential({ organizationId: alpha.organization.id, integrationId: alpha.integration.id, credentialKey: "merchantToken" }), null);
    assert.deepEqual(await vault.listCredentialDescriptors({ organizationId: alpha.organization.id, integrationId: alpha.integration.id }), []);
    for (const field of ["client-id", "client-secret", "username", "password"]) {
      await vault.saveCredential({
        organizationId: alpha.organization.id,
        integrationId: alpha.integration.id,
        credentialKey: "snapppay.stage." + field,
        value: syntheticSecret,
        audit,
      });
    }
    await vault.saveCredential({
      organizationId: alpha.organization.id,
      integrationId: alpha.integration.id,
      credentialKey: "snapppay.production.client-id",
      value: syntheticSecret,
      audit,
    });
    assert.deepEqual(await getSnappPayMerchantReadiness(alpha.organization.id), {
      pricingAvailable: true,
      stageCredentialsStored: true,
      productionCredentialsStored: false,
      available: false,
      reason: "SELF_API_AND_STAGE_ACCEPTANCE_REQUIRED",
    });
    assert.equal((await getSnappPayMerchantReadiness(beta.organization.id)).stageCredentialsStored, false);
  } finally {
    for (const [name, value] of Object.entries({
      PAYMENT_CREDENTIAL_VAULT_ACTIVE_KEY_VERSION: previousEnv.active,
      PAYMENT_CREDENTIAL_VAULT_KEY_V1: previousEnv.key1,
      PAYMENT_CREDENTIAL_VAULT_KEY_V2: previousEnv.key2,
    })) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    if (organizationIds.length) {
      await db.auditLog.deleteMany({ where: { organizationId: { in: organizationIds } } });
      await db.organizationIntegrationCredential.deleteMany({ where: { organizationId: { in: organizationIds } } });
      await db.organizationIntegration.deleteMany({ where: { organizationId: { in: organizationIds } } });
      await db.organization.deleteMany({ where: { id: { in: organizationIds } } });
    }
    if (userIds.length) await db.user.deleteMany({ where: { id: { in: userIds } } });
    await db.$disconnect();
    await dbModule.prisma.$disconnect();
  }
});
