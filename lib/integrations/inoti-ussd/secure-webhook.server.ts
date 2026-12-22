import "server-only";
import { createHash, createPrivateKey, createPublicKey } from "node:crypto";
import { compactDecrypt, compactVerify, importPKCS8, importSPKI } from "jose";
import { normalizeIranianMobile } from "./parser";

type Config = { privateKey: string; signingKey: string; audience: string };
type Claims = { jti: string; nonce: string; exp: number; data: { mobile: string; sessionId: string; call: string } };
const identifier = /^[A-Za-z0-9._:-]{1,128}$/;
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

export function secureUssdConfig(): Config | null {
  if (process.env.INOTI_USSD_SECURE_ENABLED !== "1") return null;
  const privateKey = process.env.INOTI_USSD_CUSTOMER_PRIVATE_KEY_PEM?.replace(/\\n/g, "\n");
  const signingKey = process.env.INOTI_USSD_SIGNING_PUBLIC_KEY_PEM?.replace(/\\n/g, "\n");
  const audience = process.env.INOTI_USSD_EXPECTED_AUDIENCE;
  return privateKey && signingKey && audience && /^webhook:[A-Za-z0-9_-]{1,128}$/.test(audience)
    ? { privateKey, signingKey, audience } : null;
}

export async function verifySecureUssdEnvelope(envelope: unknown, config: Config, now = Math.floor(Date.now() / 1000)): Promise<Claims> {
  if (!object(envelope) || envelope.statusCode !== 200 || envelope.message !== "WEBHOOK_REQUEST" || !object(envelope.data) ||
      envelope.data.algorithm !== "RSA-OAEP-256+A256GCM;PS256" || typeof envelope.data.payload !== "string" ||
      envelope.data.payload.length > 48_000 || typeof envelope.data.requestId !== "string" || !identifier.test(envelope.data.requestId) ||
      typeof envelope.data.keyId !== "string" || !identifier.test(envelope.data.keyId)) throw new Error("INVALID_WEBHOOK");
  const privateKey = createPrivateKey(config.privateKey);
  const publicKey = createPublicKey(config.signingKey);
  if (privateKey.asymmetricKeyType !== "rsa" || publicKey.asymmetricKeyType !== "rsa" ||
      (privateKey.asymmetricKeyDetails?.modulusLength ?? 0) < 2048 || (publicKey.asymmetricKeyDetails?.modulusLength ?? 0) < 2048) throw new Error("INVALID_KEY");
  const decryptionKey = await importPKCS8(config.privateKey, "RSA-OAEP-256");
  const { plaintext } = await compactDecrypt(envelope.data.payload, decryptionKey, {
    keyManagementAlgorithms: ["RSA-OAEP-256"], contentEncryptionAlgorithms: ["A256GCM"],
  });
  const verificationKey = await importSPKI(config.signingKey, "PS256");
  const verified = await compactVerify(new TextDecoder("utf-8", { fatal: true }).decode(plaintext), verificationKey, { algorithms: ["PS256"] });
  const claims: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(verified.payload));
  if (!object(claims) || claims.iss !== "webhook-gateway" || claims.aud !== config.audience ||
      claims.sourceSystem !== "USSD" || claims.eventName !== "USSD_REQUEST" ||
      !Number.isSafeInteger(claims.iat) || !Number.isSafeInteger(claims.exp) ||
      Number(claims.iat) > now || Number(claims.exp) <= now || Number(claims.exp) - Number(claims.iat) > 300 ||
      typeof claims.jti !== "string" || !identifier.test(claims.jti) || typeof claims.nonce !== "string" || !identifier.test(claims.nonce) ||
      !object(claims.data) || typeof claims.data.mobile !== "string" || typeof claims.data.sessionId !== "string" ||
      typeof claims.data.call !== "string" || !identifier.test(claims.data.sessionId) ||
      !/^\*?[A-Za-z0-9_-]+(?:\*[A-Za-z0-9_-]+)*#?$/.test(claims.data.call) || claims.data.call.length > 256) throw new Error("INVALID_CLAIMS");
  const mobile = normalizeIranianMobile(claims.data.mobile);
  if (!mobile) throw new Error("INVALID_MOBILE");
  return { jti: claims.jti, nonce: claims.nonce, exp: Number(claims.exp), data: { mobile, sessionId: claims.data.sessionId, call: claims.data.call } };
}

export async function claimSecureUssdReplay(claims: Claims, audience: string) {
  const { prisma } = await import("@/lib/db");
  const digest = (kind: string, value: string) => createHash("sha256").update(JSON.stringify([audience, kind, value])).digest("hex");
  const expiresAt = new Date(claims.exp * 1000);
  try {
    await prisma.$transaction(async tx => {
      await tx.inotiUssdWebhookReplay.deleteMany({ where: { expiresAt: { lte: new Date() } } });
      const inserted = await tx.inotiUssdWebhookReplay.createMany({ data: [
        { key: digest("jti", claims.jti), expiresAt }, { key: digest("nonce", claims.nonce), expiresAt },
      ], skipDuplicates: true });
      if (inserted.count !== 2) throw new Error("REPLAY");
    });
    return true;
  } catch { return false; }
}
