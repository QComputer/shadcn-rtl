import { timingSafeEqual } from "node:crypto";
import { normalizeIranianMobile } from "./parser";

/** Normalize candidate owner phones from order/guest/customer records. */
export function normalizeOrderOwnerPhones(values: Array<string | null | undefined>) {
  const phones = new Set<string>();
  for (const value of values) {
    if (!value) continue;
    const normalized = normalizeIranianMobile(value);
    if (normalized) phones.add(normalized);
  }
  return [...phones];
}

export type OrderOwnerPhoneRecord = {
  guestCustomer?: { phone?: string | null } | null;
  customer?: {
    phone?: string | null;
    customerPhoneIdentity?: { phone?: string | null; verifiedAt?: Date | string | null } | null;
  } | null;
};

/**
 * Collect trustworthy owner phones linked to an order. The identity phone is
 * only trusted after verification; a missing or unverified record contributes
 * no candidate instead of a fallback guess.
 */
export function resolveOrderOwnerPhones(record: OrderOwnerPhoneRecord) {
  const identity = record.customer?.customerPhoneIdentity;
  const verifiedIdentityPhone = identity?.verifiedAt ? identity.phone : null;
  return normalizeOrderOwnerPhones([
    record.guestCustomer?.phone,
    verifiedIdentityPhone,
    record.customer?.phone,
  ]);
}

/**
 * Fail closed unless the caller's normalized mobile belongs to one of the
 * stored owner phone candidates. Missing or unparseable phones never match.
 */
export function callerOwnsPhone(values: Array<string | null | undefined>, rawCallerMobile: string) {
  const caller = normalizeIranianMobile(rawCallerMobile);
  if (!caller) return false;
  const callerBytes = Buffer.from(caller);
  let matched = false;
  for (const phone of normalizeOrderOwnerPhones(values)) {
    const candidate = Buffer.from(phone);
    if (candidate.length === callerBytes.length && timingSafeEqual(candidate, callerBytes)) matched = true;
  }
  return matched;
}

/**
 * Return the single record whose owner phone matches the caller. Zero or more
 * than one match fails closed so an ambiguous platform-wide code can never
 * reveal another record's status.
 */
export function selectUniqueOwnedRecord<T>(
  records: readonly T[],
  ownerPhones: (record: T) => Array<string | null | undefined>,
  callerMobile: string,
): T | null {
  let match: T | null = null;
  for (const record of records) {
    if (!callerOwnsPhone(ownerPhones(record), callerMobile)) continue;
    if (match) return null;
    match = record;
  }
  return match;
}
