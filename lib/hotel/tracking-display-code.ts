import { randomInt, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const trackingCodeLengthSchema = z.literal(6);
export type TrackingCodeLength = z.infer<typeof trackingCodeLengthSchema>;
/** New public receipts always use six uniformly distributed decimal digits. */
export function createTrackingDisplayCode(_legacyLength?: number): string {
  return String(randomInt(1_000_000)).padStart(6, "0");
}

export function normalizePublicTrackingCode(value: string) {
  const code = value.trim().replace(/[۰-۹٠-٩]/g, digit =>
    String(digit.charCodeAt(0) - (digit >= "۰" ? 0x6f0 : 0x660)));
  return /^[0-9]{6}$/.test(code) ? code : null;
}

export function normalizeTrackingDisplayCode(value: string) {
  const code = value.trim().replace(/[۰-۹٠-٩]/g, digit =>
    String(digit.charCodeAt(0) - (digit >= "۰" ? 0x6f0 : 0x660)));
  return /^[0-9]{6}$/.test(code) ? code : null;
}

export const trackingDisplayCodeInput = z.string().trim().refine(value => normalizeTrackingDisplayCode(value) !== null, "Invalid tracking code");

export function assertTrackingDisplayCode(stored: string | null, supplied?: string) {
  if (supplied === undefined) return true;
  if (!stored) return false;
  const normalized = normalizeTrackingDisplayCode(supplied);
  if (!normalized || normalized.length !== stored.length) return false;
  return timingSafeEqual(Buffer.from(normalized), Buffer.from(stored));
}
