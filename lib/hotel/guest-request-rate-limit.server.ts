import { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { getClientIp } from "@/lib/rate-limit";

export type HotelGuestRequestEndpoint = "create" | "status" | "payment";
type Db = { $queryRaw(query: Prisma.Sql): Promise<unknown> };
export type HotelGuestRequestRate = { allowed: boolean; remaining: number; resetAt: number; retryAfterSeconds: number; storeUnavailable: boolean };

const budgets: Record<HotelGuestRequestEndpoint, { limit: number; windowMs: number }> = {
  // Tenant aggregates (60 create/min, 240 status/min), not per-guest fairness:
  // one guest can affect others; each fixed window lasts 60s, and sustained
  // abuse can exhaust consecutive windows.
  // Tune using operational traffic evidence. Client IP headers remain untrusted.
  create: { limit: 60, windowMs: 60_000 },
  status: { limit: 240, windowMs: 60_000 },
  payment: { limit: 30, windowMs: 60_000 },
};

/**
 * Atomically enforce one durable, shared fixed window per verified tenant and
 * endpoint. The database clock is authoritative; failures deny with 503.
 */
export async function checkHotelGuestRequestRateLimit(input: {
  organizationId: string;
  endpoint: HotelGuestRequestEndpoint;
  db?: Db;
}): Promise<HotelGuestRequestRate> {
  const { limit, windowMs } = budgets[input.endpoint];
  return checkPersistentHotelRate(input.organizationId, input.endpoint, limit, windowMs, input.db);
}

async function checkPersistentHotelRate(
  organizationId: string, endpoint: string, limit: number, windowMs: number, database?: Db,
): Promise<HotelGuestRequestRate> {
  try {
    const db = database ?? (await import("@/lib/db-runtime")).prisma;
    const rows = await db.$queryRaw(Prisma.sql`
      INSERT INTO "HotelGuestRequestRateLimit" ("organizationId", "endpoint", "count", "windowStartedAt")
      VALUES (${organizationId}, ${endpoint}, 1, CURRENT_TIMESTAMP)
      ON CONFLICT ("organizationId", "endpoint") DO UPDATE SET
        "count" = CASE
          WHEN "HotelGuestRequestRateLimit"."windowStartedAt" + (${windowMs}::double precision * INTERVAL '1 millisecond') <= CURRENT_TIMESTAMP THEN 1
          ELSE LEAST("HotelGuestRequestRateLimit"."count" + 1, ${limit + 1})
        END,
        "windowStartedAt" = CASE
          WHEN "HotelGuestRequestRateLimit"."windowStartedAt" + (${windowMs}::double precision * INTERVAL '1 millisecond') <= CURRENT_TIMESTAMP THEN CURRENT_TIMESTAMP
          ELSE "HotelGuestRequestRateLimit"."windowStartedAt"
        END
      RETURNING "count", "windowStartedAt", CURRENT_TIMESTAMP AS "dbNow"
    `) as Array<{ count: number; windowStartedAt: Date; dbNow: Date }>;
    const row = rows[0];
    if (!row) throw new Error("rate limit upsert returned no row");
    const resetAt = row.windowStartedAt.getTime() + windowMs;
    const allowed = row.count <= limit;
    return {
      allowed,
      remaining: Math.max(0, limit - row.count),
      resetAt,
      retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil((resetAt - row.dbNow.getTime()) / 1000)),
      storeUnavailable: false,
    };
  } catch {
    const now = Date.now();
    return { allowed: false, remaining: 0, resetAt: now + 1000, retryAfterSeconds: 1, storeUnavailable: true };
  }
}

/** Six-digit lookups have a separate, tighter budget. Fixed buckets bound row growth.
 * Forwarded IP headers may be spoofed, so the tenant-wide limit is also enforced.
 */
export async function checkHotelPublicCodeRateLimit(input: {
  organizationId: string; headers: Headers; db?: Db;
}): Promise<HotelGuestRequestRate> {
  const shared = await checkPersistentHotelRate(input.organizationId, "public-code-status", 30, 60_000, input.db);
  if (!shared.allowed) return shared;
  const bucket = createHash("sha256").update(getClientIp(input.headers).slice(0, 128)).digest().readUInt16BE(0) % 1024;
  return checkPersistentHotelRate(input.organizationId, `public-code-status-ip-${bucket}`, 5, 60_000, input.db);
}

/** Per-reference budget for multi-room tracking attempts. Hashes the reference so
 * one guest cannot affect another's budget, while still bounding brute-force. */
export async function checkHotelMultiRoomTrackRateLimit(input: {
  organizationId: string; reference: string; db?: Db;
}): Promise<HotelGuestRequestRate> {
  const referenceBucket = createHash("sha256").update(input.reference).digest().readUInt16BE(0) % 1024;
  return checkPersistentHotelRate(input.organizationId, `multi-track-ref-${referenceBucket}`, 20, 60_000, input.db);
}
