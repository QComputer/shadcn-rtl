import { Prisma, type PrismaClient } from "@prisma/client";
import { ApiError } from "@/lib/api-guards";
import { prisma as defaultPrisma } from "@/lib/db-runtime";
import {
  assertDraftAccommodationOccupancy,
  type DraftAccommodationInput,
  type DraftAccommodationPatch,
  type DraftAccommodationPromotionInput,
  type DraftAccommodationSourceReviewResponse,
} from "./draft-accommodation-contracts";
import {
  HotelManagementConflictError,
  HotelManagementValidationError,
  type HotelManagementPrincipal,
  HotelManagementService,
} from "./hotel-management.service";

type DraftScope = { organizationId: string; propertyId: string };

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

function sourceBoolean(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

function sourceText(value: unknown, maximum: number): string | null {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maximum ? value : null;
}

function sourcePage(value: unknown): number | null {
  const page = sourceInteger(value);
  return page !== null && page > 0 ? page : null;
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
    });
    if (!draft) throw new ApiError(404, "Draft accommodation not found");
    if (draft.promotedRoomId) throw new HotelManagementConflictError("Promoted drafts cannot be modified or archived");
    if (draft.version !== version) throw new HotelManagementConflictError("Draft version changed");
    return draft;
  }

  async list(principal: HotelManagementPrincipal, scope: DraftScope) {
    await this.authorizeDraftProperty(principal, scope);
    return this.draftsDb.hotelDraftAccommodation.findMany({
      where: { ...scope, archivedAt: null },
      orderBy: { temporaryCode: "asc" },
    });
  }

  /**
   * Read-only join of questionnaire imports to drafts by exact physical code.
   * Source observations are explicitly not operational verification.
   */
  async sourceReview(principal: HotelManagementPrincipal, scope: DraftScope): Promise<DraftAccommodationSourceReviewResponse> {
    await this.authorizeDraftProperty(principal, scope);
    const [drafts, unitImports, tariffImports] = await Promise.all([
      this.draftsDb.hotelDraftAccommodation.findMany({
        where: scope,
        orderBy: { temporaryCode: "asc" },
        select: {
          id: true,
          temporaryCode: true,
          category: true,
          floor: true,
          version: true,
          archivedAt: true,
          promotedRoomId: true,
        },
      }),
      this.draftsDb.hotelDamoonPhysicalUnitImport.findMany({
        where: scope,
        orderBy: { sourceCode: "asc" },
        select: {
          sourceCode: true,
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

    return {
      contractVersion: 1 as const,
      scope: { organizationId: scope.organizationId, propertyId: scope.propertyId },
      counts: {
        sourceUnitRecords: sourceUnits.length,
        matchedDrafts: sourceUnits.filter((unit) => unit.draft !== null).length,
        unmatchedDrafts: unmatchedDrafts.length,
        sourceTariffs: tariffs.length,
      },
      sourceUnits,
      unmatchedDrafts,
      tariffs,
    };
  }

  async create(principal: HotelManagementPrincipal, scope: DraftScope, input: DraftAccommodationInput) {
    await this.authorizeDraftProperty(principal, scope);
    assertDraftAccommodationOccupancy(input);
    const { beds, ...fields } = input;
    return this.draftsDb.$transaction(async (tx) => {
      const draft = await tx.hotelDraftAccommodation.create({
        data: { ...scope, ...fields, beds: beds ?? Prisma.DbNull },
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
      return draft;
    });
  }

  async update(principal: HotelManagementPrincipal, scope: DraftScope, draftId: string, input: DraftAccommodationPatch) {
    await this.authorizeDraftProperty(principal, scope);
    const { version, beds, ...fields } = input;
    const draft = await this.getActiveDraft(scope, draftId, version);
    assertDraftAccommodationOccupancy({ ...draft, ...fields });
    const data = { ...fields, beds: beds === null ? Prisma.DbNull : beds };
    return this.draftsDb.$transaction(async (tx) => {
      const changed = await tx.hotelDraftAccommodation.update({
        where: { ...scope, id: draftId, version, archivedAt: null, promotedRoomId: null },
        data: { ...data, version: { increment: 1 } },
      }).catch((error: unknown) => this.rethrowVersionConflict(error));
      await tx.auditLog.create({ data: {
        action: "UPDATE",
        entityType: "HotelDraftAccommodation",
        entityId: draftId,
        userId: principal.userId,
        organizationId: scope.organizationId,
        description: "Updated draft hotel accommodation",
        previousValue: { propertyId: scope.propertyId, version },
        newValue: { propertyId: scope.propertyId, version: changed.version, changedFields: Object.keys(fields).concat(beds !== undefined ? ["beds"] : []) },
      } });
      return changed;
    });
  }

  async archive(principal: HotelManagementPrincipal, scope: DraftScope, draftId: string, version: number) {
    await this.authorizeDraftProperty(principal, scope);
    await this.getActiveDraft(scope, draftId, version);
    return this.draftsDb.$transaction(async (tx) => {
      const archived = await tx.hotelDraftAccommodation.update({
        where: { ...scope, id: draftId, version, archivedAt: null, promotedRoomId: null },
        data: { archivedAt: new Date(), version: { increment: 1 } },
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
      return archived;
    });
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
      const locked = await tx.$queryRaw<Array<{
        id: string;
        version: number;
        archivedAt: Date | null;
        promotedRoomId: string | null;
        temporaryCode: string;
        category: string;
      }>>(Prisma.sql`SELECT "id","version","archivedAt","promotedRoomId","temporaryCode","category" FROM "HotelDraftAccommodation" WHERE "id"=${input.draftId} AND "organizationId"=${scope.organizationId} AND "propertyId"=${scope.propertyId} FOR UPDATE`);
      const draft = locked[0];
      if (!draft) throw new ApiError(404, "Draft accommodation not found");
      if (draft.archivedAt) throw new HotelManagementConflictError("Archived drafts cannot be promoted");
      if (draft.promotedRoomId) throw new HotelManagementConflictError("Draft accommodation has already been promoted");
      if (draft.version !== input.expectedVersion) throw new HotelManagementConflictError("Draft version changed");
      if (!draft.temporaryCode.trim() || !draft.category.trim()) throw new HotelManagementValidationError("Draft accommodation is incomplete");

      // Only the explicitly confirmed operational code and selected active room type cross
      // the draft boundary. Provisional beds, occupancy, floor and descriptions are not copied.
      const room = await this.createPhysicalRoomInTransaction(tx, scope, {
        propertyId: scope.propertyId,
        roomTypeId: input.roomTypeId,
        code: input.physicalRoomCode,
        isOutOfService: true,
      });
      const promotedAt = new Date();
      const marked = await tx.hotelDraftAccommodation.updateMany({
        where: { id: draft.id, organizationId: scope.organizationId, propertyId: scope.propertyId, version: input.expectedVersion, archivedAt: null, promotedRoomId: null },
        data: { promotedRoomId: room.id, promotedAt, version: { increment: 1 } },
      });
      if (marked.count !== 1) throw new HotelManagementConflictError("Draft version changed or was already promoted");
      const promotedDraft = await tx.hotelDraftAccommodation.findFirst({
        where: { id: draft.id, organizationId: scope.organizationId, propertyId: scope.propertyId },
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
        newValue: { propertyId: scope.propertyId, version: promotedDraft.version, promotedRoomId: room.id, promotedAt: promotedAt.toISOString(), roomTypeId: input.roomTypeId, physicalRoomCode: room.code },
      } });
      return { draft: promotedDraft, room };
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
      where: { ...scope, id: draftId, version, archivedAt: null, promotedRoomId: null },
      data: { ...data, version: { increment: 1 } },
    }).catch((error: unknown) => this.rethrowVersionConflict(error));
  }
}
