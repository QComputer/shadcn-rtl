import { randomInt } from "node:crypto";
import { z } from "zod";

export const trackingCodeLengthSchema = z.union([z.literal(6), z.literal(8), z.literal(10), z.literal(12)]);
export type TrackingCodeLength = z.infer<typeof trackingCodeLengthSchema>;
/** New public receipts always use six uniformly distributed decimal digits. */
export function createTrackingDisplayCode(_legacyLength?: number): string {
  return String(randomInt(1_000_000)).padStart(6, "0");
}

export function normalizePublicTrackingCode(value: string) {
  const code = value.trim().replace(/[۰-۹٠-٩]/g, digit =>
    String(digit.charCodeAt(0) - (digit >= "۰" ? 0x6f0 : 0x660)));
  return /^\d{6}$/.test(code) ? code : null;
}

export function normalizeTrackingDisplayCode(value: string) {
  const code = value.trim().toUpperCase();
  return /^(?:[A-Z0-9]{6}|[A-Z0-9]{8}|[A-Z0-9]{10}|[A-Z0-9]{12})$/.test(code) ? code : null;
}

export const trackingDisplayCodeInput = z.string().trim().transform(value => value.toUpperCase())
  .refine(value => normalizeTrackingDisplayCode(value) !== null, "Invalid tracking code");

export function assertTrackingDisplayCode(stored: string | null, supplied?: string) {
  if (supplied !== undefined && (!stored || normalizeTrackingDisplayCode(supplied) !== stored)) return false;
  return true;
}
