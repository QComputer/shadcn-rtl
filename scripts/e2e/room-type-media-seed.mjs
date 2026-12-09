/**
 * Seeds the disposable acceptance tenant. B03: fail closed — it refuses to run unless the
 * target is the expected loopback host, port and a database whose name starts with
 * `bazarbaaz_` and is NOT a production name. Every destructive step happens only after that.
 */
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";

const EXPECTED_HOST = "127.0.0.1";
const EXPECTED_PORT = "55439";
const DISPOSABLE_DATABASE = /^bazarbaaz_[a-z0-9_]+$/;
const FORBIDDEN = /prod|production|live|main|master/i;

export function assertDisposableTarget(raw) {
  if (!raw) throw new Error("RTM_DATABASE_URL is required");
  const url = new URL(raw);
  if (url.protocol !== "postgresql:" && url.protocol !== "postgres:") throw new Error("only postgresql is allowed");
  if (url.hostname !== EXPECTED_HOST) throw new Error(`host must be ${EXPECTED_HOST}, got ${url.hostname}`);
  if (url.port !== EXPECTED_PORT) throw new Error(`port must be ${EXPECTED_PORT}, got ${url.port}`);
  const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!DISPOSABLE_DATABASE.test(database)) throw new Error(`database must match ${DISPOSABLE_DATABASE}, got ${database}`);
  if (FORBIDDEN.test(database)) throw new Error(`refusing a production-looking database: ${database}`);
  if (url.searchParams.size > 0) throw new Error("no query parameters are allowed on the acceptance database");
  return url;
}

const ORG = "rtm-acceptance-org";
const PROP = "rtm-acceptance-prop";
const HOST = "rtm-acceptance.localhost";
const ROOM_TYPES = [
  ["single-room", "Single room", 1], ["double-room", "Double room", 2], ["twin-room", "Twin room", 2],
  ["triple-suite", "Triple suite", 3], ["quadruple-suite", "Quadruple suite", 4], ["quintuple-suite", "Quintuple suite", 5],
  ["royal-apartment", "Royal apartment", 2], ["special-one-bedroom-suite", "Special one-bedroom suite", 2],
];

async function main() {
  const url = assertDisposableTarget(process.env.RTM_DATABASE_URL);
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.toString(), max: 2 }), log: [] });
  try {
    // The tenant is reused rather than recreated: its rooms, media and drafts reference it, and
    // deleting it would violate those foreign keys. Only the acceptance-owned rows are reset.
    await db.hotelRoomTypeMedia.deleteMany({ where: { organizationId: ORG } });
    await db.hotelProperty.deleteMany({ where: { organizationId: ORG } });
    await db.organizationMember.deleteMany({ where: { organizationId: ORG } });
    await db.organizationDomain.deleteMany({ where: { normalizedDomain: HOST } });
    await db.user.deleteMany({ where: { name: { in: ["rtm-manager"] } } });

    const org = await db.organization.upsert({
      where: { id: ORG },
      update: { name: "RTM Acceptance", vertical: "HOTEL", isActive: true, deletedAt: null, capabilitiesInitializedAt: new Date() },
      create: {
        id: ORG, name: "RTM Acceptance", slug: "rtm-acceptance", vertical: "HOTEL", type: "SHOP", isActive: true,
        // Capability rows require their own line id; the database has no default for it.
        capabilities: { create: [
          // An ACTIVE capability must carry enabledAt and no disabledAt (database check constraint).
          { id: randomUUID(), key: "SHOP", status: "ACTIVE", enabledAt: new Date(), disabledAt: null },
          { id: randomUUID(), key: "HOTEL_BOOKING", status: "ACTIVE", enabledAt: new Date(), disabledAt: null },
        ] },
        // Booking capability is only effective once capabilities have been initialised.
        capabilitiesInitializedAt: new Date(),
        timezone: "Asia/Tehran", locale: "fa",
      },
    });
    // A domain is only treated as live once its activation fields are set, not merely status ACTIVE.
    await db.organizationDomain.create({
      data: {
        organizationId: org.id, domain: HOST, normalizedDomain: HOST, kind: "SUBDOMAIN", provider: "VERCEL", type: "CUSTOM",
        status: "ACTIVE", isPrimary: true, providerVerified: true, dnsConfigured: true,
        verifiedAt: new Date(), activatedAt: new Date(), lastCheckedAt: new Date(),
      },
    });

    const user = await db.user.create({
      data: {
        name: "rtm-manager", email: "rtm-manager@example.invalid", role: "ADMIN", isActive: true,
        // The sign-in picks the active tenant from the team membership, so the seeded user must be one.
        isTeamMember: true,
        password: await bcrypt.hash("Rtm-Acceptance-1", 10),
      },
    });
    await db.organizationMember.create({ data: { organizationId: org.id, organizationSlug: "rtm-acceptance", userId: user.id, role: "ADMIN", isActive: true } });

    const property = await db.hotelProperty.create({
      data: { id: PROP, organizationId: org.id, organizationSlug: "rtm-acceptance", slug: "rtm-hotel", name: "RTM Hotel", isActive: true },
    });
    for (const [index, [slug, name, occupancy]] of ROOM_TYPES.entries()) {
      await db.hotelRoomType.create({
        data: {
          organizationId: org.id, propertyId: property.id, slug, name, maxAdults: occupancy, maxOccupancy: occupancy,
          beds: [{ kind: "queen", count: 1 }], sortOrder: index,
        },
      });
    }
    const room = await db.hotelRoomType.findFirst({ where: { organizationId: org.id, propertyId: property.id, slug: "single-room" } });
    console.log(JSON.stringify({ organizationId: org.id, propertyId: property.id, host: HOST, roomTypeId: room.id, manager: "rtm-manager" }));
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => { console.error(`REFUSED: ${error.message}`); console.error(error.meta ? JSON.stringify(error.meta) : ""); process.exit(1); });
