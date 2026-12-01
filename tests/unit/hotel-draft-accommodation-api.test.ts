import assert from "node:assert/strict";
import { before, beforeEach, mock, test } from "node:test";
import { Prisma } from "@prisma/client";
import { NextRequest } from "next/server";
import { deriveAccommodationReviewState } from "../../lib/hotel/management/accommodation-review";

const input = { temporaryCode: "A-01", category: "suite" };
const params = { id: "org-a", propertyId: "property-a", draftId: "draft-a" };
const scope = { organizationId: params.id, propertyId: params.propertyId };
const admin = { user: { id: "user-a", role: "ADMIN", organizationId: params.id } };

test("accommodation source review ignores missing max-occupancy evidence but preserves explicit source facts", () => {
  const base = {
    sourceRecordExists: true,
    sourceDigestMatches: true,
    sourceDigest: "digest-1",
    sourceVerificationState: "SOURCE_REVIEWED",
    sourceSnapshot: {},
    sourceFieldReview: {},
    roomTypeId: "type-1",
    draft: { category: "Suite", floor: null, description: null, maxAdults: null, maxChildren: null, maxOccupancy: null },
    roomType: { id: "type-1", maxAdults: 2, maxChildren: 0, maxOccupancy: 2 },
  } as const;

  const missingOccupancyEvidence = deriveAccommodationReviewState(base);
  assert.deepEqual(missingOccupancyEvidence.requiredFields, ["unitType"]);
  assert.deepEqual(missingOccupancyEvidence.pendingFields, ["unitType"]);

  const explicitZeroExtraPersons = deriveAccommodationReviewState({
    ...base,
    sourceSnapshot: { capacity_as_written: { extra_persons: 0 } },
  });
  assert.deepEqual(explicitZeroExtraPersons.requiredFields, ["unitType", "maxOccupancy"]);

  const explicitSourceNote = deriveAccommodationReviewState({
    ...base,
    sourceSnapshot: { capacity_as_written: { note: "occupancy is not listed" } },
  });
  assert.deepEqual(explicitSourceNote.requiredFields, ["unitType", "maxOccupancy"]);

  const reviewedTypeOnly = deriveAccommodationReviewState({
    ...base,
    sourceFieldReview: { accommodationReview: { sourceDigest: "digest-1", roomTypeId: "type-1", confirmedFields: ["unitType"] } },
  });
  assert.equal(reviewedTypeOnly.reviewState, "RESOLVED");
  assert.deepEqual(reviewedTypeOnly.confirmedFields, ["unitType"]);
});

type Draft = Record<string, unknown> & {
  id: string;
  organizationId: string;
  propertyId: string;
  version: number;
  archivedAt: Date | null;
};

let session: typeof admin | null;
let memberActive: boolean;
let capabilityActive: boolean;
let updateConflict: boolean;
let drafts: Draft[];
let writes: number;
let auditRows: Record<string, unknown>[];
let failAudit: boolean;
let sourceFieldReviewColumn: boolean;
let unrelatedDraftColumnError: boolean;
let physicalRooms: Record<string, unknown>[];
let unitImports: Record<string, unknown>[];
let tariffImports: Record<string, unknown>[];

function matches(record: Record<string, unknown>, where: Record<string, unknown>) {
  return Object.entries(where).every(([key, value]) => record[key] === value);
}

const db = {
  $transaction: async <T>(work: (tx: typeof db) => Promise<T>): Promise<T> => {
    const draftSnapshot = structuredClone(drafts);
    const auditSnapshot = [...auditRows];
    const roomSnapshot = [...physicalRooms];
    const writeSnapshot = writes;
    try { return await work(db); }
    catch (error) { drafts = draftSnapshot; auditRows = auditSnapshot; physicalRooms = roomSnapshot; writes = writeSnapshot; throw error; }
  },
  $queryRaw: async (query?: { sql?: string }) => {
    if (query?.sql?.includes("information_schema.columns")) return [{ exists: sourceFieldReviewColumn }];
    if (query?.sql?.includes('FROM "HotelRoomType"')) return [{ id: "room-type-a" }];
    if (query?.sql?.includes('FROM "HotelDraftAccommodation"')) return drafts.filter((draft) => draft.id === params.draftId && draft.organizationId === scope.organizationId && draft.propertyId === scope.propertyId);
    if (query?.sql?.includes("configuredRooms")) return [{ configuredRooms: physicalRooms.length, availableRooms: physicalRooms.filter((room) => room.isOutOfService !== true).length }];
    return [{ maxCommitted: 0 }];
  },
  auditLog: { create: async ({ data }: { data: Record<string, unknown> }) => {
    if (failAudit) throw new Error("audit insert failed");
    auditRows.push(data);
    return data;
  } },
  user: { findFirst: async () => session?.user ?? null },
  organizationMember: {
    findFirst: async ({ where }: { where: unknown }) => {
      assert.deepEqual(where, {
        userId: admin.user.id, organizationId: scope.organizationId, isActive: true,
        role: { in: ["ADMIN", "MANAGER"] },
      });
      return memberActive ? { id: "membership" } : null;
    },
  },
  organizationCapability: { findFirst: async () => capabilityActive ? { id: "hotel-booking" } : null },
  organization: { findFirst: async () => ({ id: params.id }) },
  hotelProperty: {
    findFirst: async ({ where }: { where: Record<string, unknown> }) => [
      { ...scope, id: params.propertyId, isActive: true, deletedAt: null },
      { ...scope, id: "property-a2", isActive: true, deletedAt: null },
      { organizationId: "org-b", id: "property-b", isActive: true, deletedAt: null },
      { ...scope, id: "property-inactive", isActive: false, deletedAt: null },
    ].find((property) => matches(property, where)) ?? null,
  },
  hotelDraftAccommodation: {
    findMany: async ({ where, select }: { where: Record<string, unknown>; select?: Record<string, boolean> }) => {
      if (unrelatedDraftColumnError) throw prismaError("P2022", { column: "HotelDraftAccommodation.layout" });
      if (select?.sourceFieldReview && !sourceFieldReviewColumn) throw prismaError("P2022", { column: "HotelDraftAccommodation.sourceFieldReview" });
      return drafts.filter((draft) => matches(draft, where));
    },
    findFirst: async ({ where, select }: { where: Record<string, unknown>; select?: Record<string, boolean> }) => {
      if (unrelatedDraftColumnError) throw prismaError("P2022", { column: "HotelDraftAccommodation.layout" });
      if (select?.sourceFieldReview && !sourceFieldReviewColumn) throw prismaError("P2022", { column: "HotelDraftAccommodation.sourceFieldReview" });
      return drafts.find((draft) => matches(draft, where)) ?? null;
    },
    create: async ({ data }: { data: Omit<Draft, "id" | "version" | "archivedAt"> }) => {
      const key = { organizationId: data.organizationId, propertyId: data.propertyId, temporaryCode: data.temporaryCode };
      if (drafts.some((draft) => matches(draft, key))) throw prismaError("P2002");
      const row = {
        ...data, ...key, id: drafts.length === 0 ? params.draftId : `draft-${drafts.length + 1}`, version: 1, archivedAt: null,
        promotedRoomId: null, promotedAt: null,
        estimatedMinGuests: data.estimatedMinGuests ?? null,
        estimatedMaxGuests: data.estimatedMaxGuests ?? null,
        maxAdults: data.maxAdults ?? null,
        maxChildren: data.maxChildren ?? null,
        maxOccupancy: data.maxOccupancy ?? null,
        beds: data.beds === Prisma.DbNull ? null : data.beds,
      } as Draft;
      drafts.push(row);
      writes++;
      return row;
    },
    update: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
      const row = drafts.find((draft) => matches(draft, where));
      if (!row || updateConflict) throw prismaError("P2025");
      if (data.version === undefined) assert.deepEqual(where, { id: row.id });
      else {
        assert.deepEqual(where, { ...scope, id: row.id, version: row.version, archivedAt: null });
        assert.deepEqual(data.version, { increment: 1 });
      }
      for (const [key, value] of Object.entries(data)) {
        if (key !== "version" && value !== undefined) row[key] = value === Prisma.DbNull ? null : value;
      }
      if (data.version !== undefined) row.version++;
      writes++;
      return row;
    },
    updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
      const row = drafts.find((draft) => matches(draft, where));
      if (!row || updateConflict) return { count: 0 };
      for (const [key, value] of Object.entries(data)) {
        if (key === "version") row.version++;
        else row[key] = value;
      }
      writes++;
      return { count: 1 };
    },
  },
  hotelDamoonPhysicalUnitImport: {
    findMany: async ({ where }: { where: Record<string, unknown> }) => unitImports.filter((row) => matches(row, where)),
    findFirst: async ({ where }: { where: Record<string, unknown> }) => unitImports.find((row) => matches(row, where)) ?? null,
  },
  hotelDamoonTariffImport: {
    findMany: async ({ where }: { where: Record<string, unknown> }) => tariffImports.filter((row) => matches(row, where)),
  },
  hotelRoom: { create: async ({ data }: { data: Record<string, unknown> }) => {
    if (physicalRooms.some((room) => room.propertyId === data.propertyId && room.code === data.code)) throw prismaError("P2002");
    const room = { ...data, id: `physical-${physicalRooms.length + 1}` };
    physicalRooms.push(room);
    writes++;
    return room;
  } },
  hotelRoomType: { findFirst: async ({ where }: { where: Record<string, unknown> }) => where.id === "room-type-a"
    ? { id: "room-type-a", maxAdults: 2, maxChildren: 0, maxOccupancy: 2, beds: [] }
    : null },
};

function prismaError(code: string, meta?: Record<string, unknown>) {
  return new Prisma.PrismaClientKnownRequestError("synthetic Prisma error", { code, clientVersion: "test", meta });
}

mock.module("@/lib/auth", { namedExports: { auth: async () => session } });
mock.module("@/lib/db", { namedExports: { prisma: db } });
mock.module("@/lib/db-runtime", { namedExports: { prisma: db } });

let routes: {
  list: typeof import("../../app/api/organizations/[id]/hotels/[propertyId]/draft-accommodations/route");
  sourceReview: typeof import("../../app/api/organizations/[id]/hotels/[propertyId]/draft-accommodations/source-review/route");
  item: typeof import("../../app/api/organizations/[id]/hotels/[propertyId]/draft-accommodations/[draftId]/route");
  archive: typeof import("../../app/api/organizations/[id]/hotels/[propertyId]/draft-accommodations/[draftId]/archive/route");
  promote: typeof import("../../app/api/organizations/[id]/hotels/[propertyId]/draft-accommodations/[draftId]/promote/route");
  sourcePrefill: typeof import("../../app/api/organizations/[id]/hotels/[propertyId]/draft-accommodations/[draftId]/source-prefill/route");
  sourceConfirmation: typeof import("../../app/api/organizations/[id]/hotels/[propertyId]/draft-accommodations/[draftId]/source-confirmation/route");
};

before(async () => {
  routes = {
    list: await import("../../app/api/organizations/[id]/hotels/[propertyId]/draft-accommodations/route"),
    sourceReview: await import("../../app/api/organizations/[id]/hotels/[propertyId]/draft-accommodations/source-review/route"),
    item: await import("../../app/api/organizations/[id]/hotels/[propertyId]/draft-accommodations/[draftId]/route"),
    archive: await import("../../app/api/organizations/[id]/hotels/[propertyId]/draft-accommodations/[draftId]/archive/route"),
    promote: await import("../../app/api/organizations/[id]/hotels/[propertyId]/draft-accommodations/[draftId]/promote/route"),
    sourcePrefill: await import("../../app/api/organizations/[id]/hotels/[propertyId]/draft-accommodations/[draftId]/source-prefill/route"),
    sourceConfirmation: await import("../../app/api/organizations/[id]/hotels/[propertyId]/draft-accommodations/[draftId]/source-confirmation/route"),
  };
});

beforeEach(() => {
  session = admin;
  memberActive = capabilityActive = true;
  updateConflict = false;
  drafts = [];
  writes = 0;
  auditRows = [];
  failAudit = false;
  sourceFieldReviewColumn = true;
  unrelatedDraftColumnError = false;
  physicalRooms = [];
  unitImports = [];
  tariffImports = [];
});

const origin = "https://hotel.example.test";
function request(method: string, body?: unknown, requestOrigin = origin) {
  return new NextRequest(new URL("/api/drafts", origin), {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { origin: requestOrigin, "content-type": "application/json" },
  });
}
function context(overrides: Partial<typeof params> = {}) {
  return { params: Promise.resolve({ ...params, ...overrides }) };
}

test("source-backed type review uses scoped conditional update for nullable promotion state", async () => {
  const draft = {
    ...scope,
    id: params.draftId,
    temporaryCode: "SOURCE-01",
    category: "Suite",
    floor: null,
    description: null,
    maxAdults: null,
    maxChildren: null,
    maxOccupancy: null,
    beds: null,
    roomTypeId: "room-type-a",
    sourceFieldReview: { sourceImportId: "source-a", sourceDigest: "digest-1", fields: {} },
    version: 2,
    archivedAt: null,
    promotedRoomId: null,
  } as Draft;
  drafts = [draft];
  unitImports = [{
    ...scope,
    id: "source-a",
    sourceCode: draft.temporaryCode,
    sourceDigest: "digest-1",
    verificationState: "SOURCE_REVIEWED",
    sourceSnapshot: {},
  }];

  const { DraftAccommodationService } = await import("../../lib/hotel/management/draft-accommodation.service");
  const service = new DraftAccommodationService(db as never);
  const result = await service.review(
    { userId: admin.user.id, role: "ADMIN", organizationId: scope.organizationId } as never,
    scope,
    draft.id,
    { expectedVersion: 2, roomTypeId: "room-type-a", confirmedFields: [] },
  );

  assert.equal(result.version, 3);
  assert.equal(result.roomTypeId, "room-type-a");
  assert.equal(result.source.reviewState, "RESOLVED");
  assert.deepEqual(result.source.confirmedFields, ["unitType"]);
  assert.equal(writes, 1);
  assert.equal(auditRows.length, 1);
});

test("draft routes reject unauthenticated, cross-origin, cross-tenant and unauthorized requests", async () => {
  session = null;
  assert.equal((await routes.list.GET(request("GET"), context())).status, 401);
  session = admin;
  assert.equal((await routes.list.POST(request("POST", input, "https://other.example.test"), context())).status, 403);
  assert.equal((await routes.list.GET(request("GET"), context({ id: "org-b" }))).status, 403);
  session = { user: { ...admin.user, role: "STAFF" } };
  assert.equal((await routes.list.GET(request("GET"), context())).status, 403);
  session = admin;
  memberActive = false;
  assert.equal((await routes.list.POST(request("POST", input), context())).status, 403);
  memberActive = true;
  capabilityActive = false;
  assert.equal((await routes.list.GET(request("GET"), context())).status, 403);
  assert.equal(writes, 0);
});

test("property and draft scope hide foreign and inactive resources", async () => {
  for (const propertyId of ["property-b", "property-inactive"]) {
    assert.equal((await routes.list.POST(request("POST", input), context({ propertyId }))).status, 404);
  }
  drafts = [
    { ...scope, id: params.draftId, organizationId: "org-b", propertyId: "property-b", version: 1, archivedAt: null },
    { ...scope, id: "draft-a2", propertyId: "property-a2", version: 1, archivedAt: null },
  ];
  assert.deepEqual(await (await routes.list.GET(request("GET"), context())).json(), { drafts: [] });
  assert.equal((await routes.item.PATCH(request("PATCH", { version: 1, description: "change" }), context())).status, 404);
  assert.equal((await routes.archive.POST(request("POST", { version: 1 }), context({ draftId: "draft-a2" }))).status, 404);
  assert.equal(writes, 0);
});

test("unknown occupancy remains null and a numeric zero is preserved for children", async () => {
  const create = await routes.list.POST(request("POST", { ...input, maxChildren: 0 }), context());
  assert.equal(create.status, 201);
  const { draft } = await create.json();
  assert.equal(draft.estimatedMinGuests, null);
  assert.equal(draft.estimatedMaxGuests, null);
  assert.equal(draft.beds, null);
  assert.equal(draft.maxChildren, 0);
  assert.equal(draft.maxAdults, null);
  assert.equal(draft.maxOccupancy, null);
  const update = await routes.item.PATCH(request("PATCH", { version: 1, estimatedMinGuests: 2, estimatedMaxGuests: 4, beds: [{ type: "double", count: 1 }] }), context());
  assert.equal(update.status, 200);
  const clear = await routes.item.PATCH(request("PATCH", { version: 2, estimatedMinGuests: null, estimatedMaxGuests: null, beds: null }), context());
  assert.equal(clear.status, 200);
  const cleared = (await clear.json()).draft;
  assert.equal(cleared.estimatedMinGuests, null);
  assert.equal(cleared.estimatedMaxGuests, null);
  assert.equal(cleared.beds, null);
  assert.equal(cleared.maxChildren, 0);
});

test("source review joins exact physical codes, preserves unknowns and separates unmatched drafts without writes", async () => {
  drafts = [
    { ...scope, id: "source-draft-101", temporaryCode: "101", category: "اتاق دو تخته", floor: "1", version: 3, archivedAt: null, promotedRoomId: null },
    { ...scope, id: "legacy-draft", temporaryCode: "LEGACY-1", category: "پیش‌نویس قدیمی", floor: null, version: 2, archivedAt: null, promotedRoomId: null },
  ];
  unitImports = [{
    ...scope,
    sourceCode: "101",
    category: "double",
    sourceDigest: "private-digest-not-returned",
    verificationState: "SOURCE_REVIEWED",
    publicationState: "NOT_PUBLISHED",
    bookable: false,
    sourceSnapshot: {
      unit_code: "101",
      category: "double",
      category_fa: "اتاق دو تخته",
      kind: "room",
      floor: 1,
      capacity_as_written: { adults: 2, children: null, extra_persons: 0, note: "source note not disclosed" },
      bed_configuration_read: { single: null, double: 1, royal_vip: "unresolved", manager_note: "do not disclose" },
      area_m2_read: null,
      area_evidence: "private source note not disclosed",
      window_or_natural_light: null,
      western_toilet: false,
      extra_service_allowed_as_printed: null,
      source_pages: { physical: 2, technical: 8 },
      issues: ["private exception text not disclosed"],
      photo_ref: "private-photo-reference-not-disclosed",
    },
  }];
  tariffImports = [{
    ...scope,
    sourceCategory: "double_or_twin",
    amountIrr: BigInt("12500000"),
    currency: "IRR",
    verificationState: "SOURCE_TRANSCRIBED",
    publicationState: "NOT_PUBLISHED",
    pricingUnitState: "UNCONFIRMED",
    transactionEligible: false,
  }];

  const response = await routes.sourceReview.GET(request("GET"), context());
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const body = await response.json();
  assert.equal(body.review.contractVersion, 1);
  assert.deepEqual(body.review.counts, { sourceUnitRecords: 1, matchedDrafts: 1, unmatchedDrafts: 1, sourceTariffs: 1 });
  assert.deepEqual(body.review.exceptions, {
    categoryMappingConflicts: 0,
    floorMappingConflicts: 0,
    capacityByField: {
      maxAdults: { READY_TO_PREFILL: 1, SOURCE_CANDIDATE: 0, SOURCE_VALUE_UNAVAILABLE: 0, SOURCE_VALUE_REQUIRES_REVIEW: 0, EXISTING_VALUE_REQUIRES_REVIEW: 0, EXISTING_VALUE_PRESERVED: 0, MANAGER_CONFIRMED: 0, MANAGER_PROVIDED: 0 },
      maxChildren: { READY_TO_PREFILL: 0, SOURCE_CANDIDATE: 0, SOURCE_VALUE_UNAVAILABLE: 1, SOURCE_VALUE_REQUIRES_REVIEW: 0, EXISTING_VALUE_REQUIRES_REVIEW: 0, EXISTING_VALUE_PRESERVED: 0, MANAGER_CONFIRMED: 0, MANAGER_PROVIDED: 0 },
    },
    bedsManualReview: 1,
    maxOccupancyWithoutDeterministicSource: 1,
    tariffsWithUnconfirmedPricingUnit: 1,
    tariffsNotTransactionEligible: 1,
  });
  assert.deepEqual(body.review.sourceUnits[0], {
    sourceCode: "101",
    sourceCategoryKey: "double",
    sourceFacts: {
      categoryKey: "double",
      categoryLabelFa: "اتاق دو تخته",
      kindAsWritten: "room",
      floorAsWritten: 1,
      capacityAsWritten: { adults: 2, children: null, extraPersons: 0, notePresent: true },
      bedConfigurationAsRead: { single: null, double: 1, royal_vip: "unresolved" },
      areaSquareMetersAsRead: null,
      windowOrNaturalLightAsWritten: null,
      westernToiletAsWritten: false,
      extraServiceAllowedAsPrinted: null,
      sourcePages: { physical: 2, technical: 8 },
    },
    provenance: { kind: "DAMOON_QUESTIONNAIRE_IMPORT", verificationState: "SOURCE_REVIEWED", operationallyVerified: false },
    activationState: { publicationState: "NOT_PUBLISHED", bookable: false },
    draft: {
      id: "source-draft-101",
      version: 3,
      state: "ACTIVE_DRAFT",
      category: "اتاق دو تخته",
      floor: "1",
      categoryMapping: "MATCH",
      floorMapping: "MATCH",
      sourceFieldMappings: {
        maxAdults: { sourceValue: 2, draftValue: null, state: "READY_TO_PREFILL", canPrefill: true, canConfirm: false },
        maxChildren: { sourceValue: null, draftValue: null, state: "SOURCE_VALUE_UNAVAILABLE", canPrefill: false, canConfirm: false },
        beds: "MANUAL_REVIEW_REQUIRED",
        maxOccupancy: "NO_DETERMINISTIC_SOURCE",
      },
    },
  });
  assert.deepEqual(body.review.unmatchedDrafts, [{
    id: "legacy-draft", temporaryCode: "LEGACY-1", category: "پیش‌نویس قدیمی", floor: null, version: 2,
    state: "ACTIVE", reconciliationState: "NO_SOURCE_IMPORT_MATCH",
  }]);
  assert.deepEqual(body.review.tariffs, [{
    sourceCategory: "double_or_twin", amountIrr: "12500000", currency: "IRR",
    verificationState: "SOURCE_TRANSCRIBED",
    activationState: { publicationState: "NOT_PUBLISHED", pricingUnitState: "UNCONFIRMED", transactionEligible: false },
    operationalUse: "INFORMATIONAL_SOURCE_ONLY",
  }]);
  const serialized = JSON.stringify(body);
  assert.equal(serialized.includes("private source note"), false);
  assert.equal(serialized.includes("private exception text"), false);
  assert.equal(serialized.includes("private-photo-reference"), false);
  assert.equal(serialized.includes("private-digest"), false);
  assert.equal(serialized.includes("do not disclose"), false);
  assert.equal(writes, 0);
  assert.equal(auditRows.length, 0);
});

test("source review stays organization/property scoped and rejects staff", async () => {
  assert.equal((await routes.sourceReview.GET(request("GET"), context({ id: "org-b" }))).status, 403);
  assert.equal((await routes.sourceReview.GET(request("GET"), context({ propertyId: "property-inactive" }))).status, 404);
  session = { user: { ...admin.user, role: "STAFF" } };
  assert.equal((await routes.sourceReview.GET(request("GET"), context())).status, 403);
  assert.equal(writes, 0);
});

test("source review aggregates mapping conflicts and unresolved capacity states without exposing source internals", async () => {
  drafts = [
    { ...scope, id: "source-draft-101", temporaryCode: "101", category: "عنوان متفاوت", floor: "1", version: 1, archivedAt: null, promotedRoomId: null, maxAdults: null, maxChildren: null },
    { ...scope, id: "source-draft-102", temporaryCode: "102", category: "اتاق", floor: "3", version: 1, archivedAt: null, promotedRoomId: null, maxAdults: 1, maxChildren: 3 },
  ];
  unitImports = [
    { ...scope, id: "source-101", sourceCode: "101", sourceDigest: "private-a", verificationState: "SOURCE_REVIEWED", sourceSnapshot: { category_fa: "اتاق", floor: 2, capacity_as_written: { adults: 0, children: 0 } } },
    { ...scope, id: "source-102", sourceCode: "102", sourceDigest: "private-b", verificationState: "SOURCE_REVIEWED", sourceSnapshot: { category_fa: "اتاق", floor: 3, capacity_as_written: { adults: 1, children: 2 } } },
  ];
  tariffImports = [
    { ...scope, sourceCategory: "one", amountIrr: BigInt("1000000"), currency: "IRR", verificationState: "SOURCE_REVIEWED", publicationState: "NOT_PUBLISHED", pricingUnitState: "UNCONFIRMED", transactionEligible: false },
    { ...scope, sourceCategory: "two", amountIrr: BigInt("2000000"), currency: "IRR", verificationState: "SOURCE_REVIEWED", publicationState: "NOT_PUBLISHED", pricingUnitState: "CONFIRMED", transactionEligible: true },
  ];

  const response = await routes.sourceReview.GET(request("GET"), context());
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.review.exceptions, {
    categoryMappingConflicts: 1,
    floorMappingConflicts: 1,
    capacityByField: {
      maxAdults: { READY_TO_PREFILL: 0, SOURCE_CANDIDATE: 0, SOURCE_VALUE_UNAVAILABLE: 0, SOURCE_VALUE_REQUIRES_REVIEW: 1, EXISTING_VALUE_REQUIRES_REVIEW: 1, EXISTING_VALUE_PRESERVED: 0, MANAGER_CONFIRMED: 0, MANAGER_PROVIDED: 0 },
      maxChildren: { READY_TO_PREFILL: 1, SOURCE_CANDIDATE: 0, SOURCE_VALUE_UNAVAILABLE: 0, SOURCE_VALUE_REQUIRES_REVIEW: 0, EXISTING_VALUE_REQUIRES_REVIEW: 1, EXISTING_VALUE_PRESERVED: 0, MANAGER_CONFIRMED: 0, MANAGER_PROVIDED: 0 },
    },
    bedsManualReview: 2,
    maxOccupancyWithoutDeterministicSource: 2,
    tariffsWithUnconfirmedPricingUnit: 1,
    tariffsNotTransactionEligible: 1,
  });
  const serialized = JSON.stringify(body);
  assert.equal(serialized.includes("private-a"), false);
  assert.equal(serialized.includes("private-b"), false);
  assert.equal(writes, 0);
  assert.equal(auditRows.length, 0);
});

test("pre-PR255 database schema keeps legacy draft workflows available and disables source writes explicitly", async () => {
  sourceFieldReviewColumn = false;
  drafts = [{
    ...scope, id: params.draftId, temporaryCode: "101", category: "اتاق دو تخته", floor: null,
    layout: null, description: null, estimatedMinGuests: null, estimatedMaxGuests: null,
    maxAdults: null, maxChildren: null, maxOccupancy: null, beds: null,
    version: 1, archivedAt: null, promotedRoomId: null,
  }];
  unitImports = [{
    ...scope, id: "source-101", sourceCode: "101", sourceDigest: "private-source-digest",
    verificationState: "SOURCE_REVIEWED", sourceSnapshot: { capacity_as_written: { adults: 2, children: 0 } },
  }];

  const listed = await routes.list.GET(request("GET"), context());
  assert.equal(listed.status, 200);
  assert.equal((await listed.json()).drafts[0].temporaryCode, "101");

  const edited = await routes.item.PATCH(request("PATCH", { version: 1, maxAdults: 2 }), context());
  assert.equal(edited.status, 200);
  assert.equal((await edited.json()).draft.maxAdults, 2);

  const review = await routes.sourceReview.GET(request("GET"), context());
  assert.equal(review.status, 200);
  const reviewBody = (await review.json()).review;
  assert.equal(reviewBody.sourceFieldReviewStorage, "MIGRATION_REQUIRED");
  assert.equal(reviewBody.sourceUnits[0].draft.sourceFieldMappings.maxAdults.canPrefill, false);

  const created = await routes.list.POST(request("POST", { temporaryCode: "pre-migration-create", category: "synthetic" }), context());
  assert.equal(created.status, 201);
  const createdBody = await created.json();
  assert.equal("sourceFieldReview" in createdBody.draft, false);
  const editedCreated = await routes.item.PATCH(request("PATCH", { version: createdBody.draft.version, description: "legacy update" }), context({ draftId: createdBody.draft.id }));
  assert.equal(editedCreated.status, 200);
  const archived = await routes.archive.POST(request("POST", { version: (await editedCreated.json()).draft.version }), context({ draftId: createdBody.draft.id }));
  assert.equal(archived.status, 200);
  assert.equal("sourceFieldReview" in (await archived.json()).draft, false);

  const prefill = await routes.sourcePrefill.POST(request("POST", { version: 2 }), context());
  assert.equal(prefill.status, 503);
  assert.deepEqual(await prefill.json(), {
    error: "Draft source review storage is unavailable until pending Hotel migrations are applied",
    code: "HOTEL_DRAFT_SOURCE_REVIEW_MIGRATION_REQUIRED",
  });
  const confirmation = await routes.sourceConfirmation.POST(request("POST", { version: 2, fields: ["maxAdults"] }), context());
  assert.equal(confirmation.status, 503);
  assert.equal((await confirmation.json()).code, "HOTEL_DRAFT_SOURCE_REVIEW_MIGRATION_REQUIRED");
  assert.equal(writes, 4, "only the legacy manager edit, create, update and archive may write before migration");
});

test("pre-PR255 compatibility does not mask unrelated missing-column failures", async () => {
  sourceFieldReviewColumn = false;
  unrelatedDraftColumnError = true;
  const response = await routes.list.GET(request("GET"), context());
  assert.equal(response.status, 500);
  assert.notEqual((await response.json()).code, "HOTEL_DRAFT_SOURCE_REVIEW_MIGRATION_REQUIRED");
});

test("source-backed capacity prefill is scoped, versioned, audited and preserves child dashes, beds and occupancy", async () => {
  drafts = [{
    ...scope, id: params.draftId, temporaryCode: "101", category: "اتاق دو تخته", floor: null,
    version: 3, archivedAt: null, promotedRoomId: null, maxAdults: null, maxChildren: null,
    maxOccupancy: null, beds: null, sourceFieldReview: null,
  }];
  unitImports = [{
    ...scope, id: "source-101", sourceCode: "101", sourceDigest: "private-source-digest",
    verificationState: "SOURCE_REVIEWED", sourceSnapshot: {
      capacity_as_written: { adults: 2, children: null, extra_persons: 1 },
      bed_configuration_read: { double: 1 },
    },
  }];

  assert.equal((await routes.sourcePrefill.POST(request("POST", { version: 3 }), context({ id: "org-b" }))).status, 403);
  assert.equal((await routes.sourcePrefill.POST(request("POST", { version: 3 }), context({ propertyId: "property-inactive" }))).status, 404);
  session = { user: { ...admin.user, role: "STAFF" } };
  assert.equal((await routes.sourcePrefill.POST(request("POST", { version: 3 }), context())).status, 403);
  session = admin;
  assert.equal((await routes.sourcePrefill.POST(request("POST", { version: 3, maxOccupancy: 3 }), context())).status, 422);
  const response = await routes.sourcePrefill.POST(request("POST", { version: 3 }), context());
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.draft.maxAdults, 2);
  assert.equal(body.draft.maxChildren, null);
  assert.equal(body.draft.maxOccupancy, null);
  assert.equal(body.draft.beds, null);
  assert.equal("sourceFieldReview" in body.draft, false);
  assert.equal(body.draft.version, 4);
  assert.deepEqual(auditRows.at(-1)?.newValue, {
    propertyId: params.propertyId, version: 4, sourceCode: "101",
    sourceCandidateFields: ["maxAdults"], maxOccupancyMapped: false, bedsMapped: false,
  });

  const review = await (await routes.sourceReview.GET(request("GET"), context())).json();
  assert.equal(review.review.exceptions.capacityByField.maxAdults.SOURCE_CANDIDATE, 1);
  assert.equal(review.review.exceptions.capacityByField.maxAdults.READY_TO_PREFILL, 0);
  assert.deepEqual(review.review.sourceUnits[0].draft.sourceFieldMappings, {
    maxAdults: { sourceValue: 2, draftValue: 2, state: "SOURCE_CANDIDATE", canPrefill: false, canConfirm: true },
    maxChildren: { sourceValue: null, draftValue: null, state: "SOURCE_VALUE_UNAVAILABLE", canPrefill: false, canConfirm: false },
    beds: "MANUAL_REVIEW_REQUIRED",
    maxOccupancy: "NO_DETERMINISTIC_SOURCE",
  });
  assert.equal(JSON.stringify(review).includes("private-source-digest"), false);

  const confirmed = await routes.sourceConfirmation.POST(request("POST", { version: 4, fields: ["maxAdults"] }), context());
  assert.equal(confirmed.status, 200);
  const confirmedBody = await confirmed.json();
  assert.equal(confirmedBody.draft.version, 5);
  assert.equal("sourceFieldReview" in confirmedBody.draft, false);
  assert.equal(auditRows.at(-1)?.userId, admin.user.id);
  const confirmedReview = await (await routes.sourceReview.GET(request("GET"), context())).json();
  assert.equal(confirmedReview.review.exceptions.capacityByField.maxAdults.MANAGER_CONFIRMED, 1);
  assert.equal(confirmedReview.review.sourceUnits[0].draft.sourceFieldMappings.maxAdults.state, "MANAGER_CONFIRMED");
  assert.equal(confirmedReview.review.sourceUnits[0].draft.sourceFieldMappings.maxAdults.canConfirm, false);
  const listed = await (await routes.list.GET(request("GET"), context())).json();
  assert.equal("sourceFieldReview" in listed.drafts[0], false);
  const archived = await routes.archive.POST(request("POST", { version: 5 }), context());
  assert.equal(archived.status, 200);
  assert.equal("sourceFieldReview" in (await archived.json()).draft, false);
});

test("source prefill treats explicit child zero as data and rejects unreviewed sources and stale confirmations", async () => {
  drafts = [{
    ...scope, id: params.draftId, temporaryCode: "101", category: "اتاق دو تخته", floor: null,
    version: 1, archivedAt: null, promotedRoomId: null, maxAdults: null, maxChildren: null,
    maxOccupancy: null, beds: null, sourceFieldReview: null,
  }];
  unitImports = [{
    ...scope, id: "source-101", sourceCode: "101", sourceDigest: "digest-1",
    verificationState: "SOURCE_IDENTIFIERS_VERIFIED", sourceSnapshot: { capacity_as_written: { adults: 2, children: 0 } },
  }];
  const response = await routes.sourcePrefill.POST(request("POST", { version: 1 }), context());
  assert.equal(response.status, 200);
  assert.equal((await response.json()).draft.maxChildren, 0);

  assert.equal((await routes.item.PATCH(request("PATCH", { version: 2, maxAdults: 3 }), context())).status, 200);
  assert.equal((await routes.sourceConfirmation.POST(request("POST", { version: 3, fields: ["maxAdults"] }), context())).status, 409);

  unitImports[0].verificationState = "SOURCE_TRANSCRIBED";
  assert.equal((await routes.sourcePrefill.POST(request("POST", { version: 3 }), context())).status, 409);

  unitImports[0].verificationState = "SOURCE_REVIEWED";
  unitImports[0].sourceDigest = "digest-2";
  assert.equal((await routes.sourceConfirmation.POST(request("POST", { version: 3, fields: ["maxAdults"] }), context())).status, 409);
  assert.equal((await routes.sourceConfirmation.POST(request("POST", { version: 3, fields: ["maxAdults", "maxAdults"] }), context())).status, 422);
});

test("invalid input and merged occupancy constraints reject writes", async () => {
  for (const patch of [
    { organizationId: "org-b" },
    { estimatedMinGuests: 2 },
    { estimatedMinGuests: 4, estimatedMaxGuests: 2 },
    { maxChildren: -1 },
    { beds: [{ type: "double", count: 1, roomId: "physical-room" }] },
  ]) {
    assert.equal((await routes.list.POST(request("POST", { ...input, ...patch }), context())).status, 422);
  }
  assert.equal(writes, 0);
  assert.equal((await routes.list.POST(request("POST", { ...input, maxAdults: 4 }), context())).status, 201);
  assert.equal((await routes.item.PATCH(request("PATCH", { version: 1, maxOccupancy: 3 }), context())).status, 422);
  assert.equal((await routes.item.PATCH(request("PATCH", { version: 1 }), context())).status, 422);
  assert.equal(writes, 1);
});

test("duplicate codes, stale versions and a concurrent update produce sanitized conflicts", async () => {
  assert.equal((await routes.list.POST(request("POST", input), context())).status, 201);
  const duplicate = await routes.list.POST(request("POST", input), context());
  assert.equal(duplicate.status, 409);
  assert.deepEqual(await duplicate.json(), { error: "Resource conflict" });
  const stale = await routes.item.PATCH(request("PATCH", { version: 2, description: "stale" }), context());
  assert.equal(stale.status, 409);
  updateConflict = true;
  const raced = await routes.item.PATCH(request("PATCH", { version: 1, description: "raced" }), context());
  assert.equal(raced.status, 409);
  assert.deepEqual(await raced.json(), { error: "Request conflict" });
  assert.equal(writes, 1);
  const otherProperty = await routes.list.POST(request("POST", input), context({ propertyId: "property-a2" }));
  assert.equal(otherProperty.status, 201);
  assert.equal((await otherProperty.json()).draft.propertyId, "property-a2");
});

test("archive increments the version and hides the draft using only management and draft delegates", async () => {
  assert.equal((await routes.list.POST(request("POST", input), context())).status, 201);
  assert.equal((await routes.archive.POST(request("POST", { version: 2 }), context())).status, 409);
  const response = await routes.archive.POST(request("POST", { version: 1 }), context());
  assert.equal(response.status, 200);
  const { draft } = await response.json();
  assert.equal(draft.version, 2);
  assert.ok(Number.isFinite(Date.parse(draft.archivedAt)));
  assert.deepEqual(await (await routes.list.GET(request("GET"), context())).json(), { drafts: [] });
  assert.equal((await routes.item.PATCH(request("PATCH", { version: 2, description: "archived" }), context())).status, 404);
  assert.equal((await routes.archive.POST(request("POST", { version: 2 }), context())).status, 404);
  assert.equal(writes, 2);
});

test("create, update and archive write actor and tenant-scoped audit entries", async () => {
  const created = await routes.list.POST(request("POST", input), context());
  assert.equal(created.status, 201);
  assert.deepEqual(auditRows[0], {
    action: "CREATE", entityType: "HotelDraftAccommodation", entityId: params.draftId,
    userId: admin.user.id, organizationId: scope.organizationId,
    description: "Created draft hotel accommodation",
    newValue: { propertyId: params.propertyId, temporaryCode: input.temporaryCode, category: input.category, version: 1 },
  });
  const updated = await routes.item.PATCH(request("PATCH", { version: 1, description: "updated" }), context());
  assert.equal(updated.status, 200);
  assert.deepEqual(auditRows[1].previousValue, { propertyId: params.propertyId, version: 1 });
  assert.deepEqual(auditRows[1].newValue, { propertyId: params.propertyId, version: 2, changedFields: ["description"] });
  assert.equal(auditRows[1].userId, admin.user.id);
  const archived = await routes.archive.POST(request("POST", { version: 2 }), context());
  assert.equal(archived.status, 200);
  assert.deepEqual(auditRows[2].newValue, { propertyId: params.propertyId, version: 3, archived: true });
  assert.equal(auditRows.length, 3);
});

test("conflicting mutations and failed audit insertion leave no committed audit or draft mutation", async () => {
  failAudit = true;
  assert.equal((await routes.list.POST(request("POST", input), context())).status, 500);
  assert.equal(drafts.length, 0);
  assert.equal(auditRows.length, 0);
  failAudit = false;
  assert.equal((await routes.list.POST(request("POST", input), context())).status, 201);
  assert.equal(auditRows.length, 1);
  updateConflict = true;
  assert.equal((await routes.item.PATCH(request("PATCH", { version: 1, description: "raced" }), context())).status, 409);
  assert.equal(auditRows.length, 1);
  assert.equal((await routes.archive.POST(request("POST", { version: 2 }), context())).status, 409);
  assert.equal(auditRows.length, 1);
});

test("promotion API validates strictly, enforces scoped authorization and returns the promoted draft and room", async () => {
  const created = await routes.list.POST(request("POST", input), context());
  assert.equal(created.status, 201);
  const promoteInput = { expectedVersion: 1, roomTypeId: "room-type-a", physicalRoomCode: "101", confirmPhysicalRoomCode: true };

  assert.equal((await routes.promote.POST(request("POST", { ...promoteInput, organizationId: "org-b" }), context())).status, 422);
  assert.equal((await routes.promote.POST(request("POST", { ...promoteInput, confirmPhysicalRoomCode: false }), context())).status, 422);
  assert.equal((await routes.promote.POST(request("POST", { ...promoteInput, physicalRoomCode: " " }), context())).status, 422);
  assert.equal((await routes.promote.POST(request("POST", { ...promoteInput, expectedVersion: 1.5 }), context())).status, 422);
  assert.equal((await routes.promote.POST(request("POST", promoteInput), context({ id: "org-b" }))).status, 403);
  session = { user: { ...admin.user, role: "STAFF" } };
  assert.equal((await routes.promote.POST(request("POST", promoteInput), context())).status, 403);
  session = admin;
  memberActive = false;
  assert.equal((await routes.promote.POST(request("POST", promoteInput), context())).status, 403);
  memberActive = true;
  capabilityActive = false;
  assert.equal((await routes.promote.POST(request("POST", promoteInput), context())).status, 403);
  capabilityActive = true;
  assert.equal((await routes.promote.POST(request("POST", promoteInput), context({ propertyId: "property-inactive" }))).status, 404);
  assert.equal(writes, 1);

  const response = await routes.promote.POST(request("POST", promoteInput), context());
  assert.equal(response.status, 200, await response.clone().text());
  const result = await response.json();
  assert.equal(result.draft.id, params.draftId);
  assert.equal(result.draft.promotedRoomId, result.room.id);
  assert.equal(result.room.code, "101");
  assert.equal(result.room.isOutOfService, true);
  assert.equal(result.room.floor, undefined);
  assert.equal(auditRows.at(-1)?.organizationId, scope.organizationId);
  assert.equal(auditRows.at(-1)?.userId, admin.user.id);

  assert.equal((await routes.promote.POST(request("POST", promoteInput), context())).status, 409);
  assert.equal((await routes.promote.POST(request("POST", { ...promoteInput, expectedVersion: 2 }), context())).status, 409);
});

test("promoted drafts cannot be patched or archived through ordinary draft routes", async () => {
  drafts = [{
    ...scope, id: params.draftId, version: 2, archivedAt: null,
    promotedRoomId: "physical-1", promotedAt: new Date(),
  }];
  const beforeWrites = writes;
  assert.equal((await routes.item.PATCH(request("PATCH", { version: 2, description: "must not change" }), context())).status, 409);
  assert.equal((await routes.archive.POST(request("POST", { version: 2 }), context())).status, 409);
  assert.equal(writes, beforeWrites);
  assert.equal(drafts[0].archivedAt, null);
  assert.equal(drafts[0].version, 2);
});
