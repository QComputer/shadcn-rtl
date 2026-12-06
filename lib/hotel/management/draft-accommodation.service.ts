import { Prisma, type PrismaClient } from "@prisma/client";
import { ApiError } from "@/lib/api-guards";
import { BED_CAPACITY, type BedConfiguration } from "@/lib/hotel/domain/types";
import { deriveAccommodationReviewState } from "./accommodation-review";
import { prisma as defaultPrisma } from "@/lib/db-runtime";
import {
  assertDraftAccommodationOccupancy,
  type DraftAccommodationInput,
  type DraftAccommodationPatch,
  type DraftAccommodationPromotionInput,
  type DraftAccommodationSourceConfirmationInput,
  type DraftAccommodationSourceFieldMapping,
  type DraftAccommodationSourcePrefillInput,
  type DraftAccommodationSourceReviewResponse,
} from "./draft-accommodation-contracts";
import type { z } from "zod";
import { reviewAccommodationDraftSchema } from "./unified-accommodation-contracts";
import {
  HotelManagementConflictError,
  HotelManagementAuthorizationError,
  HotelManagementValidationError,
  type HotelManagementPrincipal,
  HotelManagementService,
} from "./hotel-management.service";

type DraftScope = { organizationId: string; propertyId: string };
type ReviewInput = z.infer<typeof reviewAccommodationDraftSchema>;

type JsonRecord = Record<string, unknown>;

function jsonRecord(value: unknown): JsonRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : {};
}

function sourceInteger(value: unknown): number | null {
  return Number.isSafeInteger(value) ? value as number : null;
}

function sourceMeasurement(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function sourceCapacityCandidates(snapshot: unknown) {
  const capacity = jsonRecord(jsonRecord(snapshot).capacity_as_written);
  return {
    adults: sourceInteger(capacity.adults),
    children: sourceInteger(capacity.children),
  };
}

function sourceBoolean(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

function sourceText(value: unknown, maximum: number): string | null {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maximum ? value : null;
}

const draftBedAliases: Record<string, BedConfiguration["kind"]> = {
  single: "single", singlebed: "single", twin: "single",
  double: "double", doublebed: "double",
  queen: "queen", queenbed: "queen",
  king: "king", kingbed: "king",
  sofa: "sofa", sofabed: "sofa",
  bunk: "bunk", bunkbed: "bunk",
  crib: "crib", cot: "crib",
};

function mapDraftBeds(value: unknown): Array<{ kind: BedConfiguration["kind"]; count: number }> | null {
  if (!Array.isArray(value)) return null;
  const mapped: Array<{ kind: BedConfiguration["kind"]; count: number }> = [];
  for (const entry of value) {
    const raw = jsonRecord(entry);
    if (typeof raw.type !== "string" || !Number.isSafeInteger(raw.count) || (raw.count as number) < 1) return null;
    const key = raw.type.toLowerCase().replace(/[\s_-]/g, "");
    const kind = draftBedAliases[key];
    if (!kind || !(kind in BED_CAPACITY)) return null;
    mapped.push({ kind, count: raw.count as number });
  }
  return mapped;
}

function sameCanonicalBeds(left: unknown, right: unknown) {
  const canonical = (value: unknown) => Array.isArray(value)
    ? value.map((entry) => { const raw = jsonRecord(entry); return `${String(raw.kind)}:${String(raw.count)}`; }).sort().join("|")
    : "";
  return canonical(left) === canonical(right);
}

function sourcePage(value: unknown): number | null {
  const page = sourceInteger(value);
  return page !== null && page > 0 ? page : null;
}

type SourceCandidateState = DraftAccommodationSourceFieldMapping["state"];
type SourceCandidate = {
  state: SourceCandidateState;
  sourceValue: number | null;
  confirmedAt?: string;
  confirmedBy?: string;
};
type SourceFieldReviewState = {
  contractVersion: 1;
  sourceImportId: string;
  sourceDigest: string;
  fields: { maxAdults: SourceCandidate; maxChildren: SourceCandidate };
};
type DraftSourceReviewRow = {
  id: string;
  temporaryCode: string;
  category: string;
  floor: string | null;
  maxAdults: number | null;
  maxChildren: number | null;
  version: number;
  archivedAt: Date | null;
  promotedRoomId: string | null;
  sourceFieldReview?: Prisma.JsonValue | null;
};

const sourceCandidateStates = new Set<SourceCandidateState>([
  "READY_TO_PREFILL", "SOURCE_CANDIDATE", "SOURCE_VALUE_UNAVAILABLE", "SOURCE_VALUE_REQUIRES_REVIEW",
  "EXISTING_VALUE_REQUIRES_REVIEW", "EXISTING_VALUE_PRESERVED", "MANAGER_CONFIRMED", "MANAGER_PROVIDED",
]);

function parseSourceFieldReviewState(value: unknown): SourceFieldReviewState | null {
  const state = jsonRecord(value);
  const fields = jsonRecord(state.fields);
  const readCandidate = (candidate: unknown): SourceCandidate | null => {
    const raw = jsonRecord(candidate);
    if (typeof raw.state !== "string" || !sourceCandidateStates.has(raw.state as SourceCandidateState)) return null;
    if (raw.sourceValue !== null && !Number.isSafeInteger(raw.sourceValue)) return null;
    return {
      state: raw.state as SourceCandidateState,
      sourceValue: raw.sourceValue as number | null,
      ...(typeof raw.confirmedAt === "string" ? { confirmedAt: raw.confirmedAt } : {}),
      ...(typeof raw.confirmedBy === "string" ? { confirmedBy: raw.confirmedBy } : {}),
    };
  };
  const maxAdults = readCandidate(fields.maxAdults);
  const maxChildren = readCandidate(fields.maxChildren);
  if (state.contractVersion !== 1 || typeof state.sourceImportId !== "string" || typeof state.sourceDigest !== "string" || !maxAdults || !maxChildren) return null;
  return { contractVersion: 1, sourceImportId: state.sourceImportId, sourceDigest: state.sourceDigest, fields: { maxAdults, maxChildren } };
}

function publicDraft<T extends object>(draft: T) {
  const safeDraft = { ...draft } as Record<string, unknown>;
  delete safeDraft.sourceFieldReview;
  return safeDraft as Omit<T, "sourceFieldReview">;
}

const draftWithoutSourceReviewSelect = {
  id: true,
  organizationId: true,
  propertyId: true,
  temporaryCode: true,
  roomTypeId: true,
  category: true,
  floor: true,
  layout: true,
  description: true,
  estimatedMinGuests: true,
  estimatedMaxGuests: true,
  maxAdults: true,
  maxChildren: true,
  maxOccupancy: true,
  beds: true,
  promotedRoomId: true,
  promotedAt: true,
  version: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.HotelDraftAccommodationSelect;

function candidateMapping(sourceValue: number | null, draftValue: number | null, stored: SourceCandidate | null, minimum = 1): DraftAccommodationSourceFieldMapping {
  if (stored) {
    if (stored.state === "SOURCE_CANDIDATE" && sourceValue === stored.sourceValue && draftValue === stored.sourceValue) {
      return { sourceValue, draftValue, state: stored.state, canPrefill: false, canConfirm: true };
    }
    if (stored.state === "MANAGER_CONFIRMED" || stored.state === "MANAGER_PROVIDED") {
      return { sourceValue, draftValue, state: stored.state, canPrefill: false, canConfirm: false };
    }
    if (stored.state === "SOURCE_VALUE_UNAVAILABLE" || stored.state === "SOURCE_VALUE_REQUIRES_REVIEW") {
      return { sourceValue, draftValue, state: stored.state, canPrefill: false, canConfirm: false };
    }
  }
  if (sourceValue === null) return { sourceValue, draftValue, state: "SOURCE_VALUE_UNAVAILABLE", canPrefill: false, canConfirm: false };
  if (draftValue === null) return { sourceValue, draftValue, state: sourceValue >= minimum ? "READY_TO_PREFILL" : "SOURCE_VALUE_REQUIRES_REVIEW", canPrefill: sourceValue >= minimum, canConfirm: false };
  return { sourceValue, draftValue, state: "EXISTING_VALUE_REQUIRES_REVIEW", canPrefill: false, canConfirm: false };
}

const sourceMappingStates: readonly DraftAccommodationSourceFieldMapping["state"][] = [
  "READY_TO_PREFILL", "SOURCE_CANDIDATE", "SOURCE_VALUE_UNAVAILABLE", "SOURCE_VALUE_REQUIRES_REVIEW",
  "EXISTING_VALUE_REQUIRES_REVIEW", "EXISTING_VALUE_PRESERVED", "MANAGER_CONFIRMED", "MANAGER_PROVIDED",
];

function mappingStateCounts(mappings: Array<DraftAccommodationSourceFieldMapping | undefined>) {
  const counts = Object.fromEntries(sourceMappingStates.map((state) => [state, 0])) as Record<DraftAccommodationSourceFieldMapping["state"], number>;
  for (const mapping of mappings) if (mapping) counts[mapping.state]++;
  return counts;
}

function sourceBedConfiguration(value: unknown): Record<string, number | string | boolean | null> {
  const beds = jsonRecord(value);
  const result: Record<string, number | string | boolean | null> = {};
  for (const [key, raw] of Object.entries(beds)) {
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(key) || /(note|comment|photo|image|ref|source|contact|phone|email|address|issue|evidence)/i.test(key)) continue;
    if (raw === null || typeof raw === "boolean" || Number.isSafeInteger(raw)) {
      result[key] = raw as number | boolean | null;
    } else if (typeof raw === "string" && raw.length <= 100 && !/[\u0000-\u001f\u007f]/.test(raw)) {
      result[key] = raw;
    }
  }
  return result;
}

function damoonSourceFacts(snapshot: unknown) {
  const source = jsonRecord(snapshot);
  const capacity = jsonRecord(source.capacity_as_written);
  const beds = jsonRecord(source.bed_configuration_read);
  const pages = jsonRecord(source.source_pages);
  const category = sourceText(source.category, 40);
  const kind = (source.kind === "room" || source.kind === "suite" ? source.kind : null) as "room" | "suite" | null;

  return {
    categoryKey: category,
    categoryLabelFa: sourceText(source.category_fa, 100),
    kindAsWritten: kind,
    floorAsWritten: sourceInteger(source.floor),
    capacityAsWritten: {
      adults: sourceInteger(capacity.adults),
      children: sourceInteger(capacity.children),
      extraPersons: sourceInteger(capacity.extra_persons),
      notePresent: typeof capacity.note === "string" && capacity.note.trim().length > 0,
    },
    bedConfigurationAsRead: sourceBedConfiguration(beds),
    areaSquareMetersAsRead: sourceMeasurement(source.area_m2_read),
    windowOrNaturalLightAsWritten: sourceBoolean(source.window_or_natural_light),
    westernToiletAsWritten: sourceBoolean(source.western_toilet),
    extraServiceAllowedAsPrinted: sourceBoolean(source.extra_service_allowed_as_printed),
    sourcePages: {
      physical: sourcePage(pages.physical),
      technical: sourcePage(pages.technical),
    },
  };
}

function allowedSourceStatus<const T extends readonly string[]>(value: unknown, allowed: T): T[number] | "UNKNOWN" {
  return typeof value === "string" && allowed.includes(value) ? value as T[number] : "UNKNOWN";
}

export class DraftAccommodationService extends HotelManagementService {
  constructor(private readonly draftsDb: PrismaClient = defaultPrisma) {
    super(draftsDb);
  }

  private async authorizeDraftProperty(principal: HotelManagementPrincipal, scope: DraftScope) {
    await this.authorizeOperations(principal, scope);
    const property = await this.draftsDb.hotelProperty.findFirst({
      where: { id: scope.propertyId, organizationId: scope.organizationId, isActive: true, deletedAt: null },
      select: { id: true },
    });
    if (!property) throw new ApiError(404, "Property not found");
  }

  private async getActiveDraft(scope: DraftScope, draftId: string, version: number) {
    const draft = await this.draftsDb.hotelDraftAccommodation.findFirst({
      where: { ...scope, id: draftId, archivedAt: null },
      select: draftWithoutSourceReviewSelect,
    });
    if (!draft) throw new ApiError(404, "Draft accommodation not found");
    if (draft.promotedRoomId) throw new HotelManagementConflictError("Promoted drafts cannot be modified or archived");
    if (draft.version !== version) throw new HotelManagementConflictError("Draft version changed");
    return draft;
  }

  private async readSourceFieldReview(scope: DraftScope, draftId: string) {
    if (!await this.sourceFieldReviewColumnExists()) return { available: false as const, value: null };
    const draft = await this.draftsDb.hotelDraftAccommodation.findFirst({
      where: { ...scope, id: draftId, archivedAt: null },
      select: { sourceFieldReview: true },
    });
    return { available: true as const, value: draft?.sourceFieldReview ?? null };
  }

  private async sourceFieldReviewColumnExists() {
    const rows = await this.draftsDb.$queryRaw<Array<{ exists: boolean }>>(Prisma.sql`
      SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'HotelDraftAccommodation'
          AND column_name = 'sourceFieldReview'
      ) AS "exists"
    `);
    return rows[0]?.exists === true;
  }

  private requireSourceFieldReviewStorage(available: boolean): asserts available {
    if (!available) throw new ApiError(503, "Draft source review storage is unavailable until pending Hotel migrations are applied", undefined, "HOTEL_DRAFT_SOURCE_REVIEW_MIGRATION_REQUIRED");
  }

  async list(principal: HotelManagementPrincipal, scope: DraftScope) {
    await this.authorizeDraftProperty(principal, scope);
    const drafts = await this.draftsDb.hotelDraftAccommodation.findMany({
      where: { ...scope, archivedAt: null },
      orderBy: { temporaryCode: "asc" },
      select: draftWithoutSourceReviewSelect,
    });
    // The internal state binds source confirmations to an import digest. It is
    // returned only through the sanitized source-review projection below.
    return drafts.map(publicDraft);
  }

  /**
   * Read-only join of questionnaire imports to drafts by exact physical code.
   * Source observations are explicitly not operational verification.
   */
  async sourceReview(principal: HotelManagementPrincipal, scope: DraftScope): Promise<DraftAccommodationSourceReviewResponse> {
    await this.authorizeDraftProperty(principal, scope);
    const sourceFieldReviewAvailable = await this.sourceFieldReviewColumnExists();
    let drafts: DraftSourceReviewRow[];
    if (sourceFieldReviewAvailable) {
      drafts = await this.draftsDb.hotelDraftAccommodation.findMany({
        where: scope,
        orderBy: { temporaryCode: "asc" },
        select: {
          id: true,
          temporaryCode: true,
          category: true,
          floor: true,
          maxAdults: true,
          maxChildren: true,
          version: true,
          archivedAt: true,
          promotedRoomId: true,
          sourceFieldReview: true,
        },
      }) as DraftSourceReviewRow[];
    } else {
      drafts = await this.draftsDb.hotelDraftAccommodation.findMany({
        where: scope,
        orderBy: { temporaryCode: "asc" },
        select: {
          id: true,
          temporaryCode: true,
          category: true,
          floor: true,
          maxAdults: true,
          maxChildren: true,
          version: true,
          archivedAt: true,
          promotedRoomId: true,
        },
      }) as DraftSourceReviewRow[];
    }
    const [unitImports, tariffImports] = await Promise.all([
      this.draftsDb.hotelDamoonPhysicalUnitImport.findMany({
        where: scope,
        orderBy: { sourceCode: "asc" },
        select: {
          sourceCode: true,
          id: true,
          sourceDigest: true,
          category: true,
          sourceSnapshot: true,
          verificationState: true,
          publicationState: true,
          bookable: true,
        },
      }),
      this.draftsDb.hotelDamoonTariffImport.findMany({
        where: scope,
        orderBy: { sourceCategory: "asc" },
        select: {
          sourceCategory: true,
          amountIrr: true,
          currency: true,
          verificationState: true,
          publicationState: true,
          pricingUnitState: true,
          transactionEligible: true,
        },
      }),
    ]);

    const draftsByCode = new Map(drafts.map((draft) => [draft.temporaryCode, draft]));
    const sourceCodes = new Set(unitImports.map((unit) => unit.sourceCode));
    const sourceUnits = unitImports.map((unit) => {
      const sourceFacts = damoonSourceFacts(unit.sourceSnapshot);
      const draft = draftsByCode.get(unit.sourceCode);
      const draftState: "PROMOTED_DRAFT" | "ARCHIVED_DRAFT" | "ACTIVE_DRAFT" | null = draft
        ? draft.promotedRoomId
          ? "PROMOTED_DRAFT"
          : draft.archivedAt
            ? "ARCHIVED_DRAFT"
            : "ACTIVE_DRAFT"
        : null;
      const categoryMapping: "SOURCE_VALUE_UNAVAILABLE" | "MATCH" | "CONFLICT" = sourceFacts.categoryLabelFa === null
        ? "SOURCE_VALUE_UNAVAILABLE"
        : sourceFacts.categoryLabelFa === draft?.category ? "MATCH" : "CONFLICT";
      const floorMapping: "SOURCE_VALUE_UNAVAILABLE" | "MATCH" | "CONFLICT" = sourceFacts.floorAsWritten === null
        ? "SOURCE_VALUE_UNAVAILABLE"
        : String(sourceFacts.floorAsWritten) === draft?.floor ? "MATCH" : "CONFLICT";
      const savedFieldReview = draft ? parseSourceFieldReviewState(draft.sourceFieldReview) : null;
      const matchingFieldReview = savedFieldReview !== null && savedFieldReview.sourceImportId === unit.id && savedFieldReview.sourceDigest === unit.sourceDigest
        ? savedFieldReview : null;

      return {
        sourceCode: unit.sourceCode,
        sourceCategoryKey: sourceText(unit.category, 40),
        sourceFacts,
        provenance: {
          kind: "DAMOON_QUESTIONNAIRE_IMPORT" as const,
          verificationState: allowedSourceStatus(unit.verificationState, ["SOURCE_REVIEWED", "SOURCE_IDENTIFIERS_VERIFIED"]),
          operationallyVerified: false as const,
        },
        activationState: {
          publicationState: allowedSourceStatus(unit.publicationState, ["NOT_PUBLISHED", "PUBLISHED"]),
          bookable: unit.bookable,
        },
        draft: draft ? {
          id: draft.id,
          version: draft.version,
          state: draftState,
          category: draft.category,
          floor: draft.floor,
          categoryMapping,
          floorMapping,
          sourceFieldMappings: {
            maxAdults: this.sourceFieldReviewMapping(candidateMapping(sourceFacts.capacityAsWritten.adults, sourceInteger(draft.maxAdults), matchingFieldReview?.fields.maxAdults ?? null), sourceFieldReviewAvailable),
            maxChildren: this.sourceFieldReviewMapping(candidateMapping(sourceFacts.capacityAsWritten.children, sourceInteger(draft.maxChildren), matchingFieldReview?.fields.maxChildren ?? null, 0), sourceFieldReviewAvailable),
            beds: "MANUAL_REVIEW_REQUIRED" as const,
            maxOccupancy: "NO_DETERMINISTIC_SOURCE" as const,
          },
        } : null,
      };
    });

    const unmatchedDrafts = drafts
      .filter((draft) => !sourceCodes.has(draft.temporaryCode))
      .map((draft) => ({
        id: draft.id,
        temporaryCode: draft.temporaryCode,
        category: draft.category,
        floor: draft.floor,
        version: draft.version,
        state: (draft.promotedRoomId ? "PROMOTED" : draft.archivedAt ? "ARCHIVED" : "ACTIVE") as "PROMOTED" | "ARCHIVED" | "ACTIVE",
        reconciliationState: "NO_SOURCE_IMPORT_MATCH" as const,
      }));

    const tariffs = tariffImports.map((tariff) => ({
      sourceCategory: tariff.sourceCategory,
      amountIrr: tariff.amountIrr.toString(),
      currency: tariff.currency,
      verificationState: allowedSourceStatus(tariff.verificationState, ["SOURCE_TRANSCRIBED", "SOURCE_REVIEWED"]),
      activationState: {
        publicationState: allowedSourceStatus(tariff.publicationState, ["NOT_PUBLISHED", "PUBLISHED"]),
        pricingUnitState: allowedSourceStatus(tariff.pricingUnitState, ["UNCONFIRMED", "CONFIRMED"]),
        transactionEligible: tariff.transactionEligible,
      },
      operationalUse: "INFORMATIONAL_SOURCE_ONLY" as const,
    }));

    const matchedUnits = sourceUnits.filter((unit) => unit.draft !== null);

    return {
      contractVersion: 1 as const,
      scope: { organizationId: scope.organizationId, propertyId: scope.propertyId },
      sourceFieldReviewStorage: sourceFieldReviewAvailable ? "AVAILABLE" as const : "MIGRATION_REQUIRED" as const,
      counts: {
        sourceUnitRecords: sourceUnits.length,
        matchedDrafts: matchedUnits.length,
        unmatchedDrafts: unmatchedDrafts.length,
        sourceTariffs: tariffs.length,
      },
      exceptions: {
        categoryMappingConflicts: matchedUnits.filter((unit) => unit.draft?.categoryMapping === "CONFLICT").length,
        floorMappingConflicts: matchedUnits.filter((unit) => unit.draft?.floorMapping === "CONFLICT").length,
        capacityByField: {
          maxAdults: mappingStateCounts(matchedUnits.map((unit) => unit.draft?.sourceFieldMappings.maxAdults)),
          maxChildren: mappingStateCounts(matchedUnits.map((unit) => unit.draft?.sourceFieldMappings.maxChildren)),
        },
        bedsManualReview: matchedUnits.length,
        maxOccupancyWithoutDeterministicSource: matchedUnits.length,
        tariffsWithUnconfirmedPricingUnit: tariffs.filter((tariff) => tariff.activationState.pricingUnitState !== "CONFIRMED").length,
        tariffsNotTransactionEligible: tariffs.filter((tariff) => !tariff.activationState.transactionEligible).length,
      },
      sourceUnits,
      unmatchedDrafts,
      tariffs,
    };
  }

  private sourceFieldReviewMapping(mapping: DraftAccommodationSourceFieldMapping, available: boolean): DraftAccommodationSourceFieldMapping {
    return available ? mapping : { ...mapping, canPrefill: false, canConfirm: false };
  }

  async prefillFromSource(
    principal: HotelManagementPrincipal,
    scope: DraftScope,
    draftId: string,
    input: DraftAccommodationSourcePrefillInput,
  ) {
    await this.authorizeDraftProperty(principal, scope);
    const draft = await this.getActiveDraft(scope, draftId, input.version);
    const storedReview = await this.readSourceFieldReview(scope, draftId);
    this.requireSourceFieldReviewStorage(storedReview.available);
    const source = await this.draftsDb.hotelDamoonPhysicalUnitImport.findFirst({
      where: { ...scope, sourceCode: draft.temporaryCode },
      select: { id: true, sourceDigest: true, sourceSnapshot: true, verificationState: true },
    });
    if (!source) throw new ApiError(404, "Source-backed accommodation not found");
    if (!(["SOURCE_REVIEWED", "SOURCE_IDENTIFIERS_VERIFIED"] as string[]).includes(source.verificationState)) {
      throw new HotelManagementConflictError("Source identity must be reviewed before draft prefill");
    }

    const previousState = parseSourceFieldReviewState(storedReview.value);
    if (previousState) {
      if (previousState.sourceImportId !== source.id || previousState.sourceDigest !== source.sourceDigest) {
        throw new HotelManagementConflictError("Source import changed; reconcile the draft before applying candidates");
      }
    return publicDraft({ ...draft, sourceFieldReview: storedReview.value });
    }

    const { adults, children } = sourceCapacityCandidates(source.sourceSnapshot);
    const fields: SourceFieldReviewState["fields"] = {
      maxAdults: {
        state: adults === null ? "SOURCE_VALUE_UNAVAILABLE" : adults < 1 ? "SOURCE_VALUE_REQUIRES_REVIEW" : draft.maxAdults === null ? "SOURCE_CANDIDATE" : "EXISTING_VALUE_REQUIRES_REVIEW",
        sourceValue: adults,
      },
      maxChildren: {
        state: children === null ? "SOURCE_VALUE_UNAVAILABLE" : children < 0 ? "SOURCE_VALUE_REQUIRES_REVIEW" : draft.maxChildren === null ? "SOURCE_CANDIDATE" : "EXISTING_VALUE_REQUIRES_REVIEW",
        sourceValue: children,
      },
    };
    const sourceFieldReview: SourceFieldReviewState = {
      contractVersion: 1,
      sourceImportId: source.id,
      sourceDigest: source.sourceDigest,
      fields,
    };
    const data: Prisma.HotelDraftAccommodationUpdateInput = {
      ...(fields.maxAdults.state === "SOURCE_CANDIDATE" ? { maxAdults: adults! } : {}),
      ...(fields.maxChildren.state === "SOURCE_CANDIDATE" ? { maxChildren: children! } : {}),
      sourceFieldReview: sourceFieldReview as Prisma.InputJsonValue,
    };
    const changedFields = [
      ...(fields.maxAdults.state === "SOURCE_CANDIDATE" ? ["maxAdults"] : []),
      ...(fields.maxChildren.state === "SOURCE_CANDIDATE" ? ["maxChildren"] : []),
    ];

    return this.draftsDb.$transaction(async (tx) => {
      const changed = await tx.hotelDraftAccommodation.update({
        where: { ...scope, id: draftId, version: input.version, archivedAt: null },
        data: { ...data, version: { increment: 1 } },
        select: draftWithoutSourceReviewSelect,
      }).catch((error: unknown) => this.rethrowVersionConflict(error));
      await tx.auditLog.create({ data: {
        action: "UPDATE",
        entityType: "HotelDraftAccommodation",
        entityId: draftId,
        userId: principal.userId,
        organizationId: scope.organizationId,
        description: "Applied B003 source candidates to draft accommodation",
        previousValue: { propertyId: scope.propertyId, version: input.version },
        newValue: { propertyId: scope.propertyId, version: changed.version, sourceCode: draft.temporaryCode, sourceCandidateFields: changedFields, maxOccupancyMapped: false, bedsMapped: false },
      } });
      return publicDraft(changed);
    });
  }

  async confirmSourceFields(
    principal: HotelManagementPrincipal,
    scope: DraftScope,
    draftId: string,
    input: DraftAccommodationSourceConfirmationInput,
  ) {
    await this.authorizeDraftProperty(principal, scope);
    const draft = await this.getActiveDraft(scope, draftId, input.version);
    const storedReview = await this.readSourceFieldReview(scope, draftId);
    this.requireSourceFieldReviewStorage(storedReview.available);
    const state = parseSourceFieldReviewState(storedReview.value);
    if (!state) throw new HotelManagementConflictError("Apply source candidates before confirming them");
    const source = await this.draftsDb.hotelDamoonPhysicalUnitImport.findFirst({
      where: { ...scope, id: state.sourceImportId, sourceCode: draft.temporaryCode },
      select: { id: true, sourceDigest: true, sourceSnapshot: true },
    });
    if (!source || source.sourceDigest !== state.sourceDigest) throw new HotelManagementConflictError("Source import changed; reconcile the draft before confirming candidates");

    const candidates = sourceCapacityCandidates(source.sourceSnapshot);
    const now = new Date();
    for (const field of input.fields) {
      const candidate = state.fields[field];
      const currentValue = field === "maxAdults" ? draft.maxAdults : draft.maxChildren;
      const sourceValue = candidates[field === "maxAdults" ? "adults" : "children"];
      if (candidate.state !== "SOURCE_CANDIDATE" || candidate.sourceValue === null || sourceValue !== candidate.sourceValue || currentValue !== candidate.sourceValue) {
        throw new HotelManagementConflictError("Only unchanged, available source candidates can be confirmed");
      }
      candidate.state = "MANAGER_CONFIRMED";
      candidate.confirmedAt = now.toISOString();
      candidate.confirmedBy = principal.userId;
    }
    const sourceFieldReview: SourceFieldReviewState = { ...state, fields: state.fields };

    return this.draftsDb.$transaction(async (tx) => {
      const changed = await tx.hotelDraftAccommodation.update({
        where: { ...scope, id: draftId, version: input.version, archivedAt: null },
        data: { sourceFieldReview: sourceFieldReview as Prisma.InputJsonValue, version: { increment: 1 } },
        select: draftWithoutSourceReviewSelect,
      }).catch((error: unknown) => this.rethrowVersionConflict(error));
      await tx.auditLog.create({ data: {
        action: "UPDATE",
        entityType: "HotelDraftAccommodation",
        entityId: draftId,
        userId: principal.userId,
        organizationId: scope.organizationId,
        description: "Confirmed B003 source candidate fields for draft accommodation",
        previousValue: { propertyId: scope.propertyId, version: input.version },
        newValue: { propertyId: scope.propertyId, version: changed.version, sourceCode: draft.temporaryCode, confirmedSourceFields: input.fields },
      } });
      return publicDraft(changed);
    });
  }

  async create(principal: HotelManagementPrincipal, scope: DraftScope, input: DraftAccommodationInput) {
    await this.authorizeDraftProperty(principal, scope);
    assertDraftAccommodationOccupancy(input);
    const type = input.roomTypeId ? await this.draftsDb.hotelRoomType.findFirst({ where: { id: input.roomTypeId, organizationId: scope.organizationId, propertyId: scope.propertyId, isActive: true, deletedAt: null }, select: { id: true, category: true, name: true } }) : null;
    if (input.roomTypeId && !type) throw new HotelManagementAuthorizationError("Unit type is outside the property scope");
    if (!type && !input.category) throw new HotelManagementValidationError("A unit type or category is required");
    const { beds, ...fields } = input;
    return this.draftsDb.$transaction(async (tx) => {
      const draft = await tx.hotelDraftAccommodation.create({
        data: { ...scope, ...fields, category: type ? (type.category || type.name) : input.category!, beds: beds ?? Prisma.DbNull },
        select: draftWithoutSourceReviewSelect,
      });
      await tx.auditLog.create({ data: {
        action: "CREATE",
        entityType: "HotelDraftAccommodation",
        entityId: draft.id,
        userId: principal.userId,
        organizationId: scope.organizationId,
        description: "Created draft hotel accommodation",
        newValue: { propertyId: scope.propertyId, temporaryCode: draft.temporaryCode, category: draft.category, version: draft.version },
      } });
      return publicDraft(draft);
    });
  }

  async update(principal: HotelManagementPrincipal, scope: DraftScope, draftId: string, input: DraftAccommodationPatch) {
    await this.authorizeDraftProperty(principal, scope);
    const { version, beds, ...fields } = input;
    const draft = await this.getActiveDraft(scope, draftId, version);
    if (fields.roomTypeId && !await this.draftsDb.hotelRoomType.findFirst({ where: { id: fields.roomTypeId, organizationId: scope.organizationId, propertyId: scope.propertyId }, select: { id: true } })) throw new HotelManagementAuthorizationError("Unit type is outside the property scope");
    assertDraftAccommodationOccupancy({ ...draft, ...fields });
    const sourceFieldReview = fields.maxAdults === undefined && fields.maxChildren === undefined
      ? null
      : parseSourceFieldReviewState((await this.readSourceFieldReview(scope, draftId)).value);
    const confirmedAt = new Date().toISOString();
    const managerProvidedSourceFields: string[] = [];
    if (sourceFieldReview) {
      for (const field of ["maxAdults", "maxChildren"] as const) {
        if (fields[field] === undefined) continue;
        const candidate = sourceFieldReview.fields[field];
        const wasSourceCandidate = candidate.state === "SOURCE_CANDIDATE";
        candidate.state = wasSourceCandidate && fields[field] === candidate.sourceValue ? "MANAGER_CONFIRMED" : "MANAGER_PROVIDED";
        candidate.confirmedAt = confirmedAt;
        candidate.confirmedBy = principal.userId;
        managerProvidedSourceFields.push(field);
      }
    }
    const data = {
      ...fields,
      beds: beds === null ? Prisma.DbNull : beds,
      ...(sourceFieldReview && managerProvidedSourceFields.length ? { sourceFieldReview: sourceFieldReview as Prisma.InputJsonValue } : {}),
    };
    const storedSourceReview = await this.readSourceFieldReview(scope, draftId);
    const rawSourceReview = jsonRecord(storedSourceReview.value);
    const accommodationReview = jsonRecord(rawSourceReview.accommodationReview);
    const reviewedTypeId = typeof accommodationReview.roomTypeId === "string" ? accommodationReview.roomTypeId : null;
    const reviewInvalidated = Object.keys(fields).some((field) => ["category", "floor", "description", "maxAdults", "maxChildren", "maxOccupancy"].includes(field)) || beds !== undefined || (fields.roomTypeId !== undefined && fields.roomTypeId !== reviewedTypeId);
    if (reviewInvalidated) {
      if (Object.keys(rawSourceReview).length) {
        const preserved = { ...rawSourceReview };
        delete preserved.accommodationReview;
        data.sourceFieldReview = preserved as Prisma.InputJsonValue;
      }
    }
    return this.draftsDb.$transaction(async (tx) => {
      const changed = await tx.hotelDraftAccommodation.update({
        where: { ...scope, id: draftId, version, archivedAt: null },
        data: { ...data, version: { increment: 1 } },
        select: draftWithoutSourceReviewSelect,
      }).catch((error: unknown) => this.rethrowVersionConflict(error));
      await tx.auditLog.create({ data: {
        action: "UPDATE",
        entityType: "HotelDraftAccommodation",
        entityId: draftId,
        userId: principal.userId,
        organizationId: scope.organizationId,
        description: "Updated draft hotel accommodation",
        previousValue: { propertyId: scope.propertyId, version },
        newValue: {
          propertyId: scope.propertyId,
          version: changed.version,
          changedFields: Object.keys(fields).concat(beds !== undefined ? ["beds"] : []),
          ...(managerProvidedSourceFields.length ? { sourceFieldConfirmationFields: managerProvidedSourceFields } : {}),
        },
      } });
      return publicDraft(changed);
    });
  }

  async archive(principal: HotelManagementPrincipal, scope: DraftScope, draftId: string, version: number) {
    await this.authorizeDraftProperty(principal, scope);
    await this.getActiveDraft(scope, draftId, version);
    return this.draftsDb.$transaction(async (tx) => {
      const archived = await tx.hotelDraftAccommodation.update({
        where: { ...scope, id: draftId, version, archivedAt: null },
        data: { archivedAt: new Date(), version: { increment: 1 } },
        select: draftWithoutSourceReviewSelect,
      }).catch((error: unknown) => this.rethrowVersionConflict(error));
      await tx.auditLog.create({ data: {
        action: "UPDATE",
        entityType: "HotelDraftAccommodation",
        entityId: draftId,
        userId: principal.userId,
        organizationId: scope.organizationId,
        description: "Archived draft hotel accommodation",
        previousValue: { propertyId: scope.propertyId, version },
        newValue: { propertyId: scope.propertyId, version: archived.version, archived: true },
      } });
      return publicDraft(archived);
    });
  }

  async review(principal: HotelManagementPrincipal, scope: DraftScope, draftId: string, input: ReviewInput) {
    await this.authorizeDraftProperty(principal, scope);
    this.requireSourceFieldReviewStorage(await this.sourceFieldReviewColumnExists());
    return this.draftsDb.$transaction(async (tx) => {
      const typeLock = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT "id" FROM "HotelRoomType" WHERE "id"=${input.roomTypeId} AND "organizationId"=${scope.organizationId} AND "propertyId"=${scope.propertyId} AND "isActive"=true AND "deletedAt" IS NULL FOR UPDATE`);
      if (!typeLock.length) throw new HotelManagementValidationError("Select an active unit type in this property");
      const rows = await tx.$queryRaw<Array<{
        id: string; version: number; archivedAt: Date | null; promotedRoomId: string | null;
        temporaryCode: string; category: string; floor: string | null; description: string | null;
        maxAdults: number | null; maxChildren: number | null; maxOccupancy: number | null;
        beds: Prisma.JsonValue | null; roomTypeId: string | null; sourceFieldReview: Prisma.JsonValue | null;
      }>>(Prisma.sql`SELECT "id","version","archivedAt","promotedRoomId","temporaryCode","category","floor","description","maxAdults","maxChildren","maxOccupancy","beds","roomTypeId","sourceFieldReview" FROM "HotelDraftAccommodation" WHERE "id"=${draftId} AND "organizationId"=${scope.organizationId} AND "propertyId"=${scope.propertyId} FOR UPDATE`);
      const draft = rows[0];
      if (!draft) throw new ApiError(404, "Draft accommodation not found");
      if (draft.archivedAt || draft.promotedRoomId) throw new HotelManagementConflictError("Only active, unfinalized drafts can be reviewed");
      if (draft.version !== input.expectedVersion) throw new HotelManagementConflictError("Draft version changed; reload and retry");
      const source = await tx.hotelDamoonPhysicalUnitImport.findFirst({
        where: { organizationId: scope.organizationId, propertyId: scope.propertyId, sourceCode: draft.temporaryCode },
        select: { id: true, sourceCode: true, sourceDigest: true, verificationState: true, sourceSnapshot: true },
      });
      if (!source) throw new HotelManagementValidationError("This draft has no verified source record to review");
      if (!["SOURCE_REVIEWED", "SOURCE_IDENTIFIERS_VERIFIED"].includes(source.verificationState)) throw new HotelManagementConflictError("Source evidence is not in a reviewable state");
      const type = await tx.hotelRoomType.findFirst({
        where: { id: input.roomTypeId, organizationId: scope.organizationId, propertyId: scope.propertyId, isActive: true, deletedAt: null },
        select: { id: true, maxAdults: true, maxChildren: true, maxOccupancy: true, beds: true },
      });
      if (!type) throw new HotelManagementValidationError("Select an active unit type in this property");
      const sourceFields = jsonRecord(jsonRecord(draft.sourceFieldReview).fields);
      for (const field of ["maxAdults", "maxChildren"] as const) {
        const value = draft[field];
        if (value !== null && value !== type[field]) throw new HotelManagementValidationError(`Draft ${field} must match the selected unit type`);
        if (input.confirmedFields.includes(field) && (value === null || !["MANAGER_CONFIRMED", "MANAGER_PROVIDED"].includes(String(jsonRecord(sourceFields[field]).state)))) {
          throw new HotelManagementValidationError(`Confirm ${field} through the B003 source-confirmation action first`);
        }
      }
      if (draft.maxOccupancy !== null && draft.maxOccupancy !== type.maxOccupancy) throw new HotelManagementValidationError("Draft maxOccupancy must match the selected unit type");
      if (input.confirmedFields.includes("category") && !draft.category.trim()) throw new HotelManagementValidationError("A category value is required");
      if (input.confirmedFields.includes("floor") && !draft.floor?.trim()) throw new HotelManagementValidationError("A floor value is required");
      if (input.confirmedFields.includes("description") && !draft.description?.trim()) throw new HotelManagementValidationError("A description value is required");
      if (input.confirmedFields.includes("maxOccupancy") && draft.maxOccupancy === null) throw new HotelManagementValidationError("A maxOccupancy value is required");
      if (draft.beds !== null) {
        const mappedBeds = mapDraftBeds(draft.beds);
        if (!mappedBeds) throw new HotelManagementValidationError("Draft bed configuration contains unsupported values");
        if (!sameCanonicalBeds(mappedBeds, type.beds)) throw new HotelManagementValidationError("Draft beds must match the selected unit type");
      }
      if (input.confirmedFields.includes("beds") && draft.beds === null) throw new HotelManagementValidationError("A bed configuration is required");

      const previousReview = jsonRecord(draft.sourceFieldReview);
      const priorAccommodationReview = jsonRecord(previousReview.accommodationReview);
      const previousConfirmed = priorAccommodationReview.roomTypeId === type.id && priorAccommodationReview.sourceDigest === source.sourceDigest
        ? Array.isArray(priorAccommodationReview.confirmedFields) ? priorAccommodationReview.confirmedFields.filter((field): field is string => typeof field === "string") : []
        : [];
      const confirmedFields = [...new Set(["unitType", ...previousConfirmed, ...input.confirmedFields])];
      const sourceFieldReview = {
        ...previousReview,
        contractVersion: 1,
        sourceImportId: source.id,
        sourceDigest: source.sourceDigest,
        fields: jsonRecord(previousReview.fields),
        accommodationReview: { sourceDigest: source.sourceDigest, roomTypeId: type.id, confirmedFields, confirmedAt: new Date().toISOString(), confirmedBy: principal.userId },
      } as Prisma.InputJsonValue;
      const updated = await tx.hotelDraftAccommodation.updateMany({
        where: { ...scope, id: draftId, version: input.expectedVersion, archivedAt: null, promotedRoomId: null },
        data: { roomTypeId: type.id, sourceFieldReview, version: { increment: 1 } },
      });
      if (updated.count !== 1) throw new HotelManagementConflictError("Draft version changed or is no longer reviewable");
      const changed = await tx.hotelDraftAccommodation.findFirst({
        where: { ...scope, id: draftId },
        select: draftWithoutSourceReviewSelect,
      });
      if (!changed) throw new HotelManagementConflictError("Draft accommodation changed during review");
      const reviewState = deriveAccommodationReviewState({
        sourceRecordExists: true, sourceDigestMatches: true, sourceDigest: source.sourceDigest,
        sourceVerificationState: source.verificationState, sourceSnapshot: source.sourceSnapshot, sourceFieldReview,
        roomTypeId: type.id, draft, roomType: type,
      });
      await tx.auditLog.create({ data: {
        action: "UPDATE", entityType: "HotelDraftAccommodation", entityId: draftId, userId: principal.userId,
        organizationId: scope.organizationId, description: "Reviewed source-backed accommodation draft",
        previousValue: { propertyId: scope.propertyId, version: input.expectedVersion },
        newValue: { propertyId: scope.propertyId, version: changed.version, roomTypeId: type.id, confirmedFields: reviewState.confirmedFields, pendingFields: reviewState.pendingFields, sourceCode: draft.temporaryCode },
      } });
      return { ...publicDraft(changed), source: { sourceCode: source.sourceCode, verificationState: source.verificationState, ...reviewState } };
    }, { maxWait: 5000, timeout: 10000 });
  }

  async promote(
    principal: HotelManagementPrincipal,
    scope: DraftScope,
    input: Omit<DraftAccommodationPromotionInput, "confirmPhysicalRoomCode"> & { draftId: string; confirmPhysicalRoomCode: boolean },
  ) {
    await this.authorizeDraftProperty(principal, scope);
    if (!input.draftId || !input.roomTypeId) throw new HotelManagementValidationError("Draft and room type are required");
    if (!Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 1) throw new HotelManagementValidationError("Expected draft version must be a positive safe integer");
    if (input.confirmPhysicalRoomCode !== true) throw new HotelManagementValidationError("Confirm the real physical room code before promotion");

    return this.draftsDb.$transaction(async (tx) => {
      // Lock the canonical type before the draft so type edits, source reviews,
      // and finalization all observe one capacity/bed configuration.
      const typeLock = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT "id" FROM "HotelRoomType" WHERE "id"=${input.roomTypeId} AND "organizationId"=${scope.organizationId} AND "propertyId"=${scope.propertyId} AND "isActive"=true AND "deletedAt" IS NULL FOR UPDATE`);
      if (!typeLock.length) throw new HotelManagementValidationError("Select an active unit type in this property");
      const locked = await tx.$queryRaw<Array<{
        id: string;
        version: number;
        archivedAt: Date | null;
        promotedRoomId: string | null;
        temporaryCode: string;
        category: string;
        floor: string | null;
        description: string | null;
        maxAdults: number | null;
        maxChildren: number | null;
        maxOccupancy: number | null;
        beds: Prisma.JsonValue | null;
        sourceFieldReview: Prisma.JsonValue | null;
      }>>(Prisma.sql`SELECT "id","version","archivedAt","promotedRoomId","temporaryCode","category","floor","description","maxAdults","maxChildren","maxOccupancy","beds","sourceFieldReview" FROM "HotelDraftAccommodation" WHERE "id"=${input.draftId} AND "organizationId"=${scope.organizationId} AND "propertyId"=${scope.propertyId} FOR UPDATE`);
      const draft = locked[0];
      if (!draft) throw new ApiError(404, "Draft accommodation not found");
      if (draft.archivedAt) throw new HotelManagementConflictError("Archived drafts cannot be promoted");
      if (draft.promotedRoomId) throw new HotelManagementConflictError("Draft accommodation has already been promoted");
      if (draft.version !== input.expectedVersion) throw new HotelManagementConflictError("Draft version changed");
      if (!draft.temporaryCode.trim() || !draft.category.trim()) throw new HotelManagementValidationError("Draft accommodation is incomplete");

      const selectedType = await tx.hotelRoomType.findFirst({
        where: { id: input.roomTypeId, organizationId: scope.organizationId, propertyId: scope.propertyId, isActive: true, deletedAt: null },
        select: { id: true, maxAdults: true, maxChildren: true, maxOccupancy: true, beds: true },
      });
      if (!selectedType) throw new HotelManagementValidationError("Select an active unit type in this property");
      const sourceImport = await tx.hotelDamoonPhysicalUnitImport.findFirst({
        where: { organizationId: scope.organizationId, propertyId: scope.propertyId, sourceCode: draft.temporaryCode },
        select: { id: true, sourceCode: true, sourceDigest: true, verificationState: true, sourceSnapshot: true },
      });
      const sourceReview = jsonRecord(draft.sourceFieldReview);
      if (typeof sourceReview.sourceImportId === "string" && !sourceImport) throw new HotelManagementConflictError("Linked source evidence is unavailable; reconcile the draft before finalizing");
      if (sourceImport) {
        const reviewState = deriveAccommodationReviewState({
          sourceRecordExists: true,
          sourceDigestMatches: sourceReview.sourceImportId === sourceImport.id && sourceReview.sourceDigest === sourceImport.sourceDigest,
          sourceDigest: sourceImport.sourceDigest,
          sourceVerificationState: sourceImport.verificationState,
          sourceSnapshot: sourceImport.sourceSnapshot,
          sourceFieldReview: draft.sourceFieldReview,
          roomTypeId: input.roomTypeId,
          draft,
          roomType: selectedType,
        });
        if (reviewState.reviewState !== "RESOLVED") throw new HotelManagementConflictError("Complete the source review before finalizing this accommodation draft");
      }
      const confirmFields = input.confirmFields ?? [];
      for (const [field, value] of [["floor", draft.floor], ["description", draft.description], ["beds", draft.beds], ["maxOccupancy", draft.maxOccupancy]] as const) {
        if (value !== null && value !== undefined && !confirmFields.includes(field)) throw new HotelManagementValidationError(`Confirm the ${field} value before finalizing this draft`);
      }
      if (confirmFields.includes("floor") && !draft.floor?.trim()) throw new HotelManagementValidationError("A confirmed floor value is required");
      if (confirmFields.includes("description") && !draft.description?.trim()) throw new HotelManagementValidationError("A confirmed description value is required");
      const review = jsonRecord(draft.sourceFieldReview);
      const reviewFields = jsonRecord(review.fields);
      for (const field of ["maxAdults", "maxChildren"] as const) {
        const value = draft[field];
        if (value !== null && value !== selectedType[field]) throw new HotelManagementValidationError(`Draft ${field} must match the selected unit type`);
        const hasSourceRecord = sourceImport !== null;
        const sourceConfirmed = ["MANAGER_CONFIRMED", "MANAGER_PROVIDED"].includes(String(jsonRecord(reviewFields[field]).state));
        if (value !== null && hasSourceRecord && !sourceConfirmed) throw new HotelManagementValidationError(`Draft ${field} requires source-review confirmation before finalization`);
        if (value !== null && !hasSourceRecord && !confirmFields.includes(field)) throw new HotelManagementValidationError(`Confirm the manual ${field} value before finalizing this draft`);
        if (confirmFields.includes(field)) {
          if (value === null) throw new HotelManagementValidationError(`A confirmed ${field} value is required`);
          if (hasSourceRecord && !sourceConfirmed) throw new HotelManagementValidationError(`Draft ${field} requires an explicit source-review confirmation`);
        }
      }
      if (draft.maxOccupancy !== null && draft.maxOccupancy !== selectedType.maxOccupancy) throw new HotelManagementValidationError("Draft maxOccupancy must match the selected unit type");
      if (confirmFields.includes("maxOccupancy") && draft.maxOccupancy === null) throw new HotelManagementValidationError("A confirmed maxOccupancy value is required");
      if (draft.beds !== null) {
        const mappedBeds = mapDraftBeds(draft.beds);
        if (!mappedBeds) throw new HotelManagementValidationError("Draft bed configuration contains unsupported values; review it against a supported unit type");
        if (!sameCanonicalBeds(mappedBeds, selectedType.beds)) throw new HotelManagementValidationError("Draft beds must match the selected unit type; use a separate type for different configurations");
      }
      if (confirmFields.includes("beds") && draft.beds === null) throw new HotelManagementValidationError("A confirmed bed configuration is required");

      // Only operationally supported details cross the boundary, and only after
      // explicit confirmation. Capacity and bed facts remain canonical on type.
      const room = await this.createPhysicalRoomInTransaction(tx, scope, {
        propertyId: scope.propertyId,
        roomTypeId: input.roomTypeId,
        code: input.physicalRoomCode,
        ...(confirmFields.includes("floor") && draft.floor ? { floor: draft.floor } : {}),
        ...(confirmFields.includes("description") && draft.description ? { description: draft.description } : {}),
        isOutOfService: true,
      });
      const sourceFieldReview = {
        ...jsonRecord(draft.sourceFieldReview),
        accommodationFinalization: {
          roomTypeId: input.roomTypeId,
          confirmedFields: confirmFields,
          transferredFields: confirmFields.filter((field) => field === "floor" || field === "description"),
          confirmedAt: new Date().toISOString(),
          confirmedBy: principal.userId,
        },
      } as Prisma.InputJsonValue;
      await tx.hotelDraftAccommodation.update({
        where: { id: draft.id },
        data: { roomTypeId: input.roomTypeId, sourceFieldReview },
      });
      const promotedAt = new Date();
      const marked = await tx.hotelDraftAccommodation.updateMany({
        where: { id: draft.id, organizationId: scope.organizationId, propertyId: scope.propertyId, version: input.expectedVersion, archivedAt: null, promotedRoomId: null },
        data: { promotedRoomId: room.id, promotedAt, version: { increment: 1 } },
      });
      if (marked.count !== 1) throw new HotelManagementConflictError("Draft version changed or was already promoted");
      const promotedDraft = await tx.hotelDraftAccommodation.findFirst({
        where: { id: draft.id, organizationId: scope.organizationId, propertyId: scope.propertyId },
        select: draftWithoutSourceReviewSelect,
      });
      if (!promotedDraft) throw new HotelManagementConflictError("Draft accommodation changed during promotion");
      await tx.auditLog.create({ data: {
        action: "UPDATE",
        entityType: "HotelDraftAccommodation",
        entityId: draft.id,
        userId: principal.userId,
        organizationId: scope.organizationId,
        description: "Promoted draft accommodation to a physical room",
        previousValue: { propertyId: scope.propertyId, version: draft.version, promotedRoomId: null },
        newValue: { propertyId: scope.propertyId, version: promotedDraft.version, promotedRoomId: room.id, promotedAt: promotedAt.toISOString(), roomTypeId: input.roomTypeId, physicalRoomCode: room.code, confirmedFields: confirmFields, transferredFields: confirmFields.filter((field) => field === "floor" || field === "description"), operationalStatus: "OUT_OF_SERVICE" },
      } });
      return { draft: publicDraft(promotedDraft), room };
    }, { maxWait: 5000, timeout: 10000 });
  }

  private rethrowVersionConflict(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      throw new HotelManagementConflictError("Draft version changed");
    }
    throw error;
  }

  private async updateAtVersion(
    scope: DraftScope,
    draftId: string,
    version: number,
    data: Prisma.HotelDraftAccommodationUpdateInput,
  ) {
    return this.draftsDb.hotelDraftAccommodation.update({
      where: { ...scope, id: draftId, version, archivedAt: null },
      data: { ...data, version: { increment: 1 } },
      select: draftWithoutSourceReviewSelect,
    }).catch((error: unknown) => this.rethrowVersionConflict(error));
  }
}
