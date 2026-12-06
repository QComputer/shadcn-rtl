import assert from "node:assert/strict";
import { test } from "node:test";
import type { PrismaClient } from "@prisma/client";
import { BUSINESS_CAPABILITIES } from "@/lib/business-capability-registry";
import { createHotelWebsiteDraftSchema, hotelWebsiteContentSchema } from "@/lib/hotel/content/hotel-website-contract";
import { createHotelWebsiteDraftRevision, createHotelWebsiteRevisionHash } from "@/lib/hotel/content/hotel-website-content.service";
import { organizationCapabilityKeys } from "@/lib/validators/tenant-platform";

const content = {
  title: { fa: "هتل نمونه", en: "Example hotel" },
  hero: { heading: { fa: "اقامت آرام", en: "A quiet stay" } },
  introduction: { body: { fa: "توضیحات", en: "Introduction" } },
  sections: [
    { key: "facilities", kind: "FEATURE_LIST" as const, order: 1, visible: true, heading: { en: "Facilities" }, items: [{ key: "wifi", label: { en: "Wi-Fi" } }] },
    { key: "faq", kind: "FAQ" as const, order: 2, visible: true, heading: { en: "FAQ" }, items: [{ question: { en: "Question?" }, answer: { en: "Answer." } }] },
  ],
  contact: { phone: "+9800000000", address: { fa: "نشانی مورد تایید" } },
};

const media = [
  { imageId: "image-a", scope: "PROPERTY" as const, roomTypeId: null, slot: "GALLERY" as const, sortOrder: 1, altText: { fa: "نمای بیرونی" } },
  { imageId: "image-b", scope: "ROOM_CATEGORY" as const, roomTypeId: "room-a", slot: "GALLERY" as const, sortOrder: 0, altText: { en: "Room" } },
];

const ownerAccommodationCatalog = {
  totalRooms: 20, totalSuites: 11,
  categories: [
    { slug: "single", kind: "ROOM" as const, order: 0, visible: true, count: 3, title: { fa: "اتاق یک‌نفره", en: "Single room", ar: "غرفة مفردة" } },
    { slug: "double", kind: "ROOM" as const, order: 1, visible: true, count: 17, title: { fa: "اتاق دونفره", en: "Double room", ar: "غرفة مزدوجة" } },
    { slug: "suite-3-person", kind: "SUITE" as const, order: 2, visible: true, count: 6, title: { fa: "سوئیت سه‌نفره", en: "Three-person suite", ar: "جناح لثلاثة أشخاص" } },
    { slug: "suite-4-person", kind: "SUITE" as const, order: 3, visible: true, count: 3, title: { fa: "سوئیت چهارنفره", en: "Four-person suite", ar: "جناح لأربعة أشخاص" } },
    { slug: "suite-5-person", kind: "SUITE" as const, order: 4, visible: true, count: 2, title: { fa: "سوئیت پنج‌نفره", en: "Five-person suite", ar: "جناح لخمسة أشخاص" } },
  ],
};

function harness(options: { capability?: boolean; auditFails?: boolean; organizationId?: string; propertyId?: string; actorUserId?: string; organizationSlug?: string; propertySlug?: string } = {}) {
  const organizationId = options.organizationId ?? "org-a";
  const propertyId = options.propertyId ?? "property-a";
  const actorUserId = options.actorUserId ?? "manager-a";
  const state = {
    page: null as null | { id: string },
    revisionCounter: 0,
    revisions: [] as Array<Record<string, unknown>>,
    associations: [] as Array<Record<string, unknown>>,
    publications: [] as Array<Record<string, unknown>>,
    audit: [] as Array<Record<string, unknown>>,
  };
  const imageRows = new Map([
    ["image-a", { id: "image-a", organizationId: "org-a", access: "PUBLIC", filename: "100-asset-a.png", url: "/uploads/100-asset-a.png", mimeType: "image/png" }],
    ["image-b", { id: "image-b", organizationId: "org-a", access: "PUBLIC", filename: "100-asset-b.jpg", url: "https://tenant.public.blob.vercel-storage.com/100-asset-b.jpg", mimeType: "image/jpeg" }],
    ["image-b-owned", { id: "image-b-owned", organizationId: "org-b", access: "PUBLIC", filename: "200-asset-b.png", url: "/uploads/200-asset-b.png", mimeType: "image/png" }],
    ["image-other-tenant", { id: "image-other-tenant", organizationId: "org-b", access: "PUBLIC", filename: "100-other.png", url: "/uploads/100-other.png", mimeType: "image/png" }],
    ["image-private", { id: "image-private", organizationId: "org-a", access: "PRIVATE", filename: "100-private.png", url: "/uploads/100-private.png", mimeType: "image/png" }],
    ["image-arbitrary-url", { id: "image-arbitrary-url", organizationId: "org-a", access: "PUBLIC", filename: "100-external.png", url: "https://images.example/100-external.png", mimeType: "image/png" }],
  ]);
  const db = {
    $transaction: async <T>(callback: (tx: unknown) => Promise<T>) => {
      const snapshot = structuredClone(state);
      try { return await callback(db); }
      catch (error) {
        Object.assign(state, snapshot);
        throw error;
      }
    },
    organization: { findFirst: async ({ where }: { where: { id: string } }) => options.capability === false || where.id !== organizationId ? null : { id: organizationId, slug: options.organizationSlug ?? (organizationId === "org-a" ? "tenant-a" : "tenant-b") } },
    user: { findFirst: async ({ where }: { where: { id: string } }) => ({ id: where.id, role: "MANAGER" }) },
    organizationMember: { findFirst: async ({ where }: { where: { organizationId: string; userId: string } }) => where.organizationId === organizationId && where.userId === actorUserId ? { id: `membership-${organizationId}` } : null },
    hotelProperty: { findFirst: async ({ where }: { where: { id: string; organizationId: string } }) => where.id === propertyId && where.organizationId === organizationId ? { id: propertyId, slug: options.propertySlug ?? "property" } : null },
    image: { findMany: async ({ where }: { where: { id: { in: string[] }; organizationId: string; access: string } }) => where.id.in.flatMap((id) => { const row = imageRows.get(id); return row?.organizationId === where.organizationId && row.access === where.access ? [row] : []; }) },
    hotelRoomType: { findMany: async ({ where }: { where: { id: { in: string[] }; organizationId: string; propertyId: string } }) => where.organizationId === organizationId && where.propertyId === propertyId ? where.id.in.filter((id) => id === "room-a").map((id) => ({ id })) : [] },
    hotelWebsitePage: {
      upsert: async () => { state.page ??= { id: "page-a" }; return state.page; },
      update: async () => ({ revisionCounter: ++state.revisionCounter }),
    },
    hotelWebsiteContentRevision: { create: async ({ data }: { data: Record<string, unknown> }) => { const row = { ...data, id: `revision-${state.revisions.length + 1}`, createdAt: new Date("2026-10-12T00:00:00.000Z") }; state.revisions.push(row); return row; } },
    hotelWebsiteMediaAssociation: { createMany: async ({ data }: { data: Array<Record<string, unknown>> }) => { state.associations.push(...data); return { count: data.length }; } },
    auditLog: { create: async ({ data }: { data: Record<string, unknown> }) => { if (options.auditFails) throw new Error("audit unavailable"); state.audit.push(data); return data; } },
  };
  return { db: db as unknown as PrismaClient, state };
}

function createInput(overrides: Partial<{ organizationId: string; propertyId: string; actorUserId: string; content: unknown; media: unknown }> = {}) {
  return { organizationId: "org-a", propertyId: "property-a", actorUserId: "manager-a", content, media, ...overrides };
}

test("strict localized content schema accepts fa/en/ar and rejects markup, unknown fields, and duplicate ordering", () => {
  assert.equal(hotelWebsiteContentSchema.safeParse(content).success, true);
  assert.equal(hotelWebsiteContentSchema.safeParse({ ...content, unexpected: true }).success, false);
  assert.equal(hotelWebsiteContentSchema.safeParse({ ...content, introduction: { body: { en: "<script>alert(1)</script>" } } }).success, false);
  assert.equal(createHotelWebsiteDraftSchema.safeParse({ content, media: [...media, { ...media[0], imageId: "image-c" }] }).success, false);
});

test("owner-selected accommodation catalog validates and persists as revision JSON", async () => {
  const valid = { ...content, accommodationCatalog: ownerAccommodationCatalog };
  assert.equal(hotelWebsiteContentSchema.safeParse(valid).success, true);
  const withTour = structuredClone(ownerAccommodationCatalog) as typeof ownerAccommodationCatalog & { categories: Array<(typeof ownerAccommodationCatalog.categories)[number] & { virtualTourUrl?: string }> };
  withTour.categories[0].virtualTourUrl = "https://andarama.bazarbaaz.ir/t/single";
  assert.equal(hotelWebsiteContentSchema.safeParse({ ...content, accommodationCatalog: withTour }).success, true);
  withTour.categories[0].virtualTourUrl = "https://evil.example/t/single";
  assert.equal(hotelWebsiteContentSchema.safeParse({ ...content, accommodationCatalog: withTour }).success, false);

  const mismatched = { ...valid, accommodationCatalog: { ...ownerAccommodationCatalog, totalRooms: 21 } };
  assert.equal(hotelWebsiteContentSchema.safeParse(mismatched).success, false);
  const incompleteLocale = structuredClone(ownerAccommodationCatalog);
  delete incompleteLocale.categories[0].title.ar;
  assert.equal(hotelWebsiteContentSchema.safeParse({ ...content, accommodationCatalog: incompleteLocale }).success, false);

  const fixture = harness();
  const created = await createHotelWebsiteDraftRevision(createInput({ content: valid }), fixture.db);
  assert.equal(created.status, "DRAFT");
  assert.deepEqual((fixture.state.revisions[0].content as { accommodationCatalog: unknown }).accommodationCatalog, ownerAccommodationCatalog);
  assert.equal(fixture.state.audit.length, 1);
});

test("HOTEL_WEBSITE is a distinct opt-in capability, not a booking or legacy public-surface default", () => {
  assert.equal(organizationCapabilityKeys.includes("HOTEL_WEBSITE"), true);
  assert.equal((BUSINESS_CAPABILITIES as readonly string[]).includes("HOTEL_WEBSITE"), false);
  assert.equal((BUSINESS_CAPABILITIES as readonly string[]).includes("HOTEL_BOOKING"), false);
});

test("revision hash is deterministic and covers content plus tenant-owned media ordering", () => {
  const first = createHotelWebsiteDraftSchema.parse({ content, media });
  const second = createHotelWebsiteDraftSchema.parse({ content, media: [...media].reverse() });
  assert.equal(createHotelWebsiteRevisionHash(first.content, first.media), createHotelWebsiteRevisionHash(second.content, second.media));
  assert.notEqual(createHotelWebsiteRevisionHash(first.content, first.media), createHotelWebsiteRevisionHash({ ...first.content, title: { en: "Changed" } }, first.media));
  assert.notEqual(createHotelWebsiteRevisionHash(first.content, first.media), createHotelWebsiteRevisionHash(first.content, [{ ...first.media[0], sortOrder: 9 }, first.media[1]]));
});

test("two independent Hotel tenants can create isolated drafts", async () => {
  const tenantA = harness();
  const tenantB = harness({ organizationId: "org-b", propertyId: "property-b", actorUserId: "manager-b" });
  const [createdA, createdB] = await Promise.all([
    createHotelWebsiteDraftRevision(createInput(), tenantA.db),
    createHotelWebsiteDraftRevision(createInput({ organizationId: "org-b", propertyId: "property-b", actorUserId: "manager-b", media: [] }), tenantB.db),
  ]);
  assert.equal(createdA.revisionNumber, 1);
  assert.equal(createdB.revisionNumber, 1);
  assert.equal(tenantA.state.revisions.length, 1);
  assert.equal(tenantB.state.revisions.length, 1);
});

test("draft creation is scoped, atomic, ordered, and does not mutate booking data or publication pointers", async () => {
  const fixture = harness();
  fixture.state.publications.push({ revisionId: "published-before-edit" });
  const created = await createHotelWebsiteDraftRevision(createInput(), fixture.db);
  assert.equal(created.status, "DRAFT");
  assert.equal(created.revisionNumber, 1);
  assert.equal(created.mediaCount, 2);
  assert.deepEqual(fixture.state.associations.map((row) => row.sortOrder), [1, 0]);
  assert.deepEqual(fixture.state.publications, [{ revisionId: "published-before-edit" }]);
  assert.equal(fixture.state.audit.length, 1);
  assert.equal("hotelInventory" in (fixture.db as unknown as object), false);
  assert.equal("hotelBookingHold" in (fixture.db as unknown as object), false);
});

test("cross-tenant property and image references, private images, and missing/deleted images are rejected", async () => {
  const wrongProperty = harness();
  await assert.rejects(() => createHotelWebsiteDraftRevision(createInput({ propertyId: "property-b" }), wrongProperty.db));
  const wrongImage = harness();
  await assert.rejects(() => createHotelWebsiteDraftRevision(createInput({ media: [{ ...media[0], imageId: "image-other-tenant" }] }), wrongImage.db));
  const privateImage = harness();
  await assert.rejects(() => createHotelWebsiteDraftRevision(createInput({ media: [{ ...media[0], imageId: "image-private" }] }), privateImage.db));
  const arbitraryUrl = harness();
  await assert.rejects(() => createHotelWebsiteDraftRevision(createInput({ media: [{ ...media[0], imageId: "image-arbitrary-url" }] }), arbitraryUrl.db));
  const deletedOrMissing = harness();
  await assert.rejects(() => createHotelWebsiteDraftRevision(createInput({ media: [{ ...media[0], imageId: "deleted-image" }] }), deletedOrMissing.db));
  assert.equal(wrongImage.state.revisions.length, 0);
});

test("room-category associations require an active room in the same organization and property", async () => {
  const fixture = harness();
  const invalidRoom = [{ ...media[1], roomTypeId: "room-from-another-property" }];
  await assert.rejects(() => createHotelWebsiteDraftRevision(createInput({ media: invalidRoom }), fixture.db));
  assert.equal(fixture.state.revisions.length, 0);
});

test("Damoon category media is tenant-bound to a stable category in the same immutable revision", async () => {
  const damoon = { ...ownerAccommodationCatalog, categories: [
    { slug: "single", kind: "ROOM" as const, order: 0, visible: true, count: 3, title: { fa: "اتاق یک‌تخته", en: "Single room", ar: "غرفة مفردة" } },
    { slug: "double", kind: "ROOM" as const, order: 1, visible: true, count: 9, title: { fa: "اتاق دوتخته", en: "Double room", ar: "غرفة مزدوجة" } },
    { slug: "twin", kind: "ROOM" as const, order: 2, visible: true, count: 8, title: { fa: "توئین", en: "Twin room", ar: "توأم" } },
    { slug: "triple_suite", kind: "SUITE" as const, order: 3, visible: true, count: 6, title: { fa: "سه‌نفره", en: "Triple suite", ar: "جناح ثلاثي" } },
    { slug: "quad_suite", kind: "SUITE" as const, order: 4, visible: true, count: 2, title: { fa: "چهارنفره", en: "Quad suite", ar: "جناح رباعي" } },
    { slug: "quint_suite", kind: "SUITE" as const, order: 5, visible: true, count: 1, title: { fa: "پنج‌نفره", en: "Quint suite", ar: "جناح خماسي" } },
    { slug: "royal", kind: "SUITE" as const, order: 6, visible: true, count: 1, title: { fa: "رویال", en: "Royal", ar: "رويال" } },
    { slug: "vip", kind: "SUITE" as const, order: 7, visible: true, count: 1, title: { fa: "وی‌آی‌پی", en: "VIP", ar: "كبار الشخصيات" } },
  ] };
  const sourceMedia = [{ imageId: "image-a", scope: "ROOM_CATEGORY" as const, roomTypeId: null, categorySlug: "single", slot: "GALLERY" as const, sortOrder: 0, altText: { fa: "اتاق یک‌تخته" } }];
  const valid = harness({ organizationSlug: "damoon-hotel", propertySlug: "damoon-hotel" });
  const created = await createHotelWebsiteDraftRevision(createInput({ content: { ...content, accommodationCatalog: damoon }, media: sourceMedia }), valid.db);
  assert.equal(created.mediaCount, 1);
  assert.equal(valid.state.associations[0]?.categorySlug, "single");
  const linked = { ...damoon, categories: damoon.categories.map((category) => category.slug === "single" ? { ...category, operationalRoomTypeId: "room-a" } : category) };
  await createHotelWebsiteDraftRevision(createInput({ content: { ...content, accommodationCatalog: linked }, media: [] }), valid.db);
  const foreign = { ...damoon, categories: damoon.categories.map((category) => category.slug === "single" ? { ...category, operationalRoomTypeId: "foreign-room" } : category) };
  await assert.rejects(() => createHotelWebsiteDraftRevision(createInput({ content: { ...content, accommodationCatalog: foreign }, media: [] }), valid.db), /active/);
  const duplicate = { ...damoon, categories: damoon.categories.map((category) => ["single", "double"].includes(category.slug) ? { ...category, operationalRoomTypeId: "room-a" } : category) };
  assert.equal(hotelWebsiteContentSchema.safeParse({ ...content, accommodationCatalog: duplicate }).success, false);

  const forged = { ...damoon, totalRooms: 21, categories: damoon.categories.map((category) => category.slug === "single" ? { ...category, count: 4 } : category) };
  await assert.rejects(() => createHotelWebsiteDraftRevision(createInput({ content: { ...content, accommodationCatalog: forged }, media: [] }), valid.db), /kind and counts are fixed/);
  await assert.rejects(() => createHotelWebsiteDraftRevision(createInput({ content: { ...content, accommodationCatalog: damoon }, media: [{ ...sourceMedia[0], categorySlug: "unknown" }] }), harness({ organizationSlug: "damoon-hotel", propertySlug: "damoon" }).db));
  await assert.rejects(() => createHotelWebsiteDraftRevision(createInput({ content: { ...content, accommodationCatalog: damoon }, media: sourceMedia }), harness().db));
});

test("disabled HOTEL_WEBSITE blocks writes without deleting earlier revisions", async () => {
  const fixture = harness();
  await createHotelWebsiteDraftRevision(createInput(), fixture.db);
  const before = structuredClone(fixture.state.revisions);
  await assert.rejects(() => createHotelWebsiteDraftRevision(createInput(), harness({ capability: false }).db));
  assert.deepEqual(fixture.state.revisions, before);
});

test("editing creates an appended revision; existing revision snapshot and published pointer remain unchanged", async () => {
  const fixture = harness();
  fixture.state.publications.push({ revisionId: "published-before-edit" });
  const first = await createHotelWebsiteDraftRevision(createInput(), fixture.db);
  const originalSnapshot = structuredClone(fixture.state.revisions[0]);
  const second = await createHotelWebsiteDraftRevision(createInput({ content: { ...content, title: { fa: "نسخه جدید" } } }), fixture.db);
  assert.equal(first.revisionNumber, 1);
  assert.equal(second.revisionNumber, 2);
  assert.notEqual(first.contentSha256, second.contentSha256);
  assert.deepEqual(fixture.state.revisions[0], originalSnapshot);
  assert.deepEqual(fixture.state.publications, [{ revisionId: "published-before-edit" }]);
});

test("audit write failure rolls back revision and association writes", async () => {
  const fixture = harness({ auditFails: true });
  await assert.rejects(() => createHotelWebsiteDraftRevision(createInput(), fixture.db));
  assert.equal(fixture.state.revisions.length, 0);
  assert.equal(fixture.state.associations.length, 0);
  assert.equal(fixture.state.revisionCounter, 0);
});
