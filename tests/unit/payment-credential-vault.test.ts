import test from "node:test";
import assert from "node:assert/strict";
import { decryptCredential, encryptCredential } from "../../lib/integrations/credential-crypto";

const key1 = Buffer.alloc(32, 0x11).toString("base64");
const key2 = Buffer.alloc(32, 0x22).toString("base64");
const context = { organizationId: "tenant-a", integrationId: "payment-a", credentialKey: "merchantToken" };

test("vault encrypts and decrypts synthetic secrets with tenant-bound AAD", () => {
  const env = { PAYMENT_CREDENTIAL_VAULT_ACTIVE_KEY_VERSION: "1", PAYMENT_CREDENTIAL_VAULT_KEY_V1: key1 };
  const secret = "synthetic-payment-token-for-tests";
  const encrypted = encryptCredential(secret, context, env);
  assert.equal(encrypted.keyVersion, 1);
  assert(!encrypted.ciphertext.includes(secret));
  assert.equal(decryptCredential(encrypted, context, env), secret);
  assert.throws(() => decryptCredential(encrypted, { ...context, organizationId: "tenant-b" }, env));
  assert.throws(() => decryptCredential(encrypted, { ...context, integrationId: "payment-b" }, env));
  const tampered = { ...encrypted, ciphertext: `${encrypted.ciphertext.slice(0, -2)}AA` };
  assert.throws(() => decryptCredential(tampered, context, env));
});

test("vault key rotation reads historical versions and fails closed for missing keys", () => {
  const oldEnv = { PAYMENT_CREDENTIAL_VAULT_ACTIVE_KEY_VERSION: "1", PAYMENT_CREDENTIAL_VAULT_KEY_V1: key1 };
  const encrypted = encryptCredential("synthetic-rotation-secret", context, oldEnv);
  const rotatedEnv = { PAYMENT_CREDENTIAL_VAULT_ACTIVE_KEY_VERSION: "2", PAYMENT_CREDENTIAL_VAULT_KEY_V1: key1, PAYMENT_CREDENTIAL_VAULT_KEY_V2: key2 };
  const rotated = encryptCredential(decryptCredential(encrypted, context, rotatedEnv), context, rotatedEnv);
  assert.equal(rotated.keyVersion, 2);
  assert.equal(decryptCredential(rotated, context, rotatedEnv), "synthetic-rotation-secret");
  assert.throws(() => decryptCredential(encrypted, context, { PAYMENT_CREDENTIAL_VAULT_KEY_V2: key2 }), /CREDENTIAL_VAULT_KEY_MISSING/);
});

test("vault rejects malformed key material and unsupported values", () => {
  assert.throws(() => encryptCredential("x", context, { PAYMENT_CREDENTIAL_VAULT_KEY_V1: "short" }), /CREDENTIAL_VAULT_KEY_INVALID/);
  assert.throws(() => encryptCredential("", context, { PAYMENT_CREDENTIAL_VAULT_KEY_V1: key1 }), /CREDENTIAL_VALUE_INVALID/);
});
