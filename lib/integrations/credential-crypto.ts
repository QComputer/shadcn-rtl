import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const PURPOSE = "BAZARBAAZ_INTEGRATION_CREDENTIAL_V1";

export type CredentialContext = { organizationId: string; integrationId: string; credentialKey: string };
export type EncryptedCredential = { ciphertext: string; iv: string; authTag: string; keyVersion: number };

type CredentialEnvironment = Readonly<Record<string, string | undefined>>;

function activeVersion(env: CredentialEnvironment) {
  const value = Number(env.PAYMENT_CREDENTIAL_VAULT_ACTIVE_KEY_VERSION ?? "1");
  if (!Number.isSafeInteger(value) || value < 1 || value > 999) throw new Error("CREDENTIAL_VAULT_KEY_VERSION_INVALID");
  return value;
}

function decodeKey(env: CredentialEnvironment, version: number) {
  const encoded = env[`PAYMENT_CREDENTIAL_VAULT_KEY_V${version}`];
  if (!encoded) throw new Error("CREDENTIAL_VAULT_KEY_MISSING");
  const decoded = Buffer.from(encoded, "base64");
  if (decoded.length !== 32 || decoded.toString("base64") !== encoded) throw new Error("CREDENTIAL_VAULT_KEY_INVALID");
  return decoded;
}

function aad(context: CredentialContext) {
  return Buffer.from(`${PURPOSE}\0${context.organizationId}\0${context.integrationId}\0${context.credentialKey}`, "utf8");
}

export function encryptCredential(value: string, context: CredentialContext, env: CredentialEnvironment = process.env): EncryptedCredential {
  if (!value || Buffer.byteLength(value, "utf8") > 16_384) throw new Error("CREDENTIAL_VALUE_INVALID");
  const keyVersion = activeVersion(env);
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, decodeKey(env, keyVersion), iv);
  cipher.setAAD(aad(context));
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return { ciphertext: ciphertext.toString("base64"), iv: iv.toString("base64"), authTag: cipher.getAuthTag().toString("base64"), keyVersion };
}

export function decryptCredential(encrypted: EncryptedCredential, context: CredentialContext, env: CredentialEnvironment = process.env): string {
  if (!Number.isSafeInteger(encrypted.keyVersion) || encrypted.keyVersion < 1 || encrypted.keyVersion > 999) throw new Error("CREDENTIAL_ENVELOPE_INVALID");
  const iv = Buffer.from(encrypted.iv, "base64");
  const tag = Buffer.from(encrypted.authTag, "base64");
  const ciphertext = Buffer.from(encrypted.ciphertext, "base64");
  if (iv.length !== 12 || tag.length !== 16 || ciphertext.length > 16_384 || iv.toString("base64") !== encrypted.iv || tag.toString("base64") !== encrypted.authTag || ciphertext.toString("base64") !== encrypted.ciphertext) throw new Error("CREDENTIAL_ENVELOPE_INVALID");
  const decipher = createDecipheriv(ALGORITHM, decodeKey(env, encrypted.keyVersion), iv);
  decipher.setAAD(aad(context));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}
