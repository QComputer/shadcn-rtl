import test from "node:test";
import assert from "node:assert/strict";
import { CompactEncrypt, CompactSign, exportPKCS8, exportSPKI, generateKeyPair } from "jose";
import { verifySecureUssdEnvelope } from "../../lib/integrations/inoti-ussd/secure-webhook.server";

test("verifies only signed, encrypted, audience-bound and current USSD requests", async () => {
  const encryption = await generateKeyPair("RSA-OAEP-256", { extractable: true });
  const signing = await generateKeyPair("PS256");
  const config = { privateKey: await exportPKCS8(encryption.privateKey), signingKey: await exportSPKI(signing.publicKey), audience: "webhook:test" };
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: "webhook-gateway", aud: config.audience, iat: now, exp: now + 60, jti: "request-1", nonce: "nonce-1",
    sourceSystem: "USSD", eventName: "USSD_REQUEST", data: { mobile: "09123456789", sessionId: "12345", call: "*6655*123*1#" } };
  async function envelope(payload: object, key = signing.privateKey) {
    const signed = await new CompactSign(new TextEncoder().encode(JSON.stringify(payload))).setProtectedHeader({ alg: "PS256" }).sign(key);
    const encrypted = await new CompactEncrypt(new TextEncoder().encode(signed)).setProtectedHeader({ alg: "RSA-OAEP-256", enc: "A256GCM" }).encrypt(encryption.publicKey);
    return { statusCode: 200, message: "WEBHOOK_REQUEST", data: { requestId: "request-1", keyId: "key-1", algorithm: "RSA-OAEP-256+A256GCM;PS256", payload: encrypted } };
  }
  const valid = await envelope(claims);
  assert.deepEqual((await verifySecureUssdEnvelope(valid, config, now)).data, claims.data);
  for (const invalid of [{ aud: "webhook:other" }, { iss: "other" }, { exp: now }, { iat: now + 1 }, { nonce: "" }, { sourceSystem: "SMS" }]) {
    await assert.rejects(verifySecureUssdEnvelope(await envelope({ ...claims, ...invalid }), config, now));
  }
  const attacker = await generateKeyPair("PS256");
  await assert.rejects(verifySecureUssdEnvelope(await envelope(claims, attacker.privateKey), config, now));
  await assert.rejects(verifySecureUssdEnvelope({ ...valid, data: { ...valid.data, algorithm: "none" } }, config, now));
});
