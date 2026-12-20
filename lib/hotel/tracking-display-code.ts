import { randomInt } from "node:crypto";
import { z } from "zod";

export const trackingCodeLengthSchema = z.union([z.literal(6), z.literal(8), z.literal(10), z.literal(12)]);
export type TrackingCodeLength = z.infer<typeof trackingCodeLengthSchema>;
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

/** A human display identifier only. Private capabilities still authorize access. */
export function createTrackingDisplayCode(length: number): string {
  const size = trackingCodeLengthSchema.parse(length);
  return Array.from({ length: size }, () => alphabet[randomInt(alphabet.length)]).join("");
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
