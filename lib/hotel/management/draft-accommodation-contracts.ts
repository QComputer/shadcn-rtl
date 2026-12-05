import { z } from "zod";
import { HotelManagementValidationError } from "./hotel-management.service";

const guestCount = z.number().int().min(1).max(100);
const nullableText = (max: number) => z.string().trim().min(1).max(max).nullable().optional();

const createSchema = z.strictObject({
  temporaryCode: z.string().trim().min(1).max(80),
  roomTypeId: z.string().trim().min(1).max(128).nullable().optional(),
  category: z.string().trim().min(1).max(100).optional(),
  floor: nullableText(80),
  layout: nullableText(500),
  description: nullableText(4000),
  estimatedMinGuests: guestCount.nullable().optional(),
  estimatedMaxGuests: guestCount.nullable().optional(),
  maxAdults: guestCount.nullable().optional(),
  maxChildren: z.number().int().min(0).max(100).nullable().optional(),
  maxOccupancy: guestCount.nullable().optional(),
  beds: z.array(z.strictObject({
    type: z.string().trim().min(1).max(80),
    count: guestCount,
  })).min(1).max(20).nullable().optional(),
});

const archiveSchema = z.strictObject({
  version: z.number().int().min(1).max(2147483646),
});

const sourcePrefillSchema = z.strictObject({
  version: z.number().int().min(1).max(2147483646),
});

const sourceConfirmationSchema = z.strictObject({
  version: z.number().int().min(1).max(2147483646),
  fields: z.array(z.enum(["maxAdults", "maxChildren"])).min(1).max(2)
    .refine((fields) => new Set(fields).size === fields.length),
});

const promoteSchema = z.strictObject({
  expectedVersion: z.number().int().min(1).max(2147483646),
  roomTypeId: z.string().trim().min(1).max(100),
  physicalRoomCode: z.string().trim().min(1).max(64),
  confirmPhysicalRoomCode: z.literal(true),
  confirmFields: z.array(z.enum(["floor", "description", "maxAdults", "maxChildren", "maxOccupancy", "beds"]))
    .max(6).optional()
    .refine((fields) => fields === undefined || new Set(fields).size === fields.length, "Duplicate confirmed field"),
});

const updateSchema = createSchema.partial()
  .extend(archiveSchema.shape)
  .refine((value) => Object.keys(value).some((key) => key !== "version"));

function managementSchema<T>(schema: z.ZodType<T>) {
  return {
    parse(input: unknown) {
      const parsed = schema.safeParse(input);
      if (!parsed.success) throw new HotelManagementValidationError("Invalid draft accommodation input");
      return parsed.data;
    },
  };
}

export const createDraftAccommodationSchema = managementSchema(createSchema);
export const updateDraftAccommodationSchema = managementSchema(updateSchema);
export const archiveDraftAccommodationSchema = managementSchema(archiveSchema);
export const promoteDraftAccommodationSchema = managementSchema(promoteSchema);
export const prefillDraftAccommodationSourceSchema = managementSchema(sourcePrefillSchema);
export const confirmDraftAccommodationSourceSchema = managementSchema(sourceConfirmationSchema);

export type DraftAccommodationInput = z.infer<typeof createSchema>;
export type DraftAccommodationPatch = z.infer<typeof updateSchema>;
export type DraftAccommodationPromotionInput = z.infer<typeof promoteSchema>;
export type DraftAccommodationSourcePrefillInput = z.infer<typeof sourcePrefillSchema>;
export type DraftAccommodationSourceConfirmationInput = z.infer<typeof sourceConfirmationSchema>;

export type DraftAccommodationSourceFieldMapping = {
  sourceValue: number | null;
  draftValue: number | null;
  state:
    | "READY_TO_PREFILL"
    | "SOURCE_CANDIDATE"
    | "SOURCE_VALUE_UNAVAILABLE"
    | "SOURCE_VALUE_REQUIRES_REVIEW"
    | "EXISTING_VALUE_REQUIRES_REVIEW"
    | "EXISTING_VALUE_PRESERVED"
    | "MANAGER_CONFIRMED"
    | "MANAGER_PROVIDED";
  canPrefill: boolean;
  canConfirm: boolean;
};

export type DraftAccommodationSourceReviewResponse = {
  contractVersion: 1;
  scope: { organizationId: string; propertyId: string };
  sourceFieldReviewStorage: "AVAILABLE" | "MIGRATION_REQUIRED";
  counts: { sourceUnitRecords: number; matchedDrafts: number; unmatchedDrafts: number; sourceTariffs: number };
  exceptions: {
    categoryMappingConflicts: number;
    floorMappingConflicts: number;
    capacityByField: Record<"maxAdults" | "maxChildren", Record<DraftAccommodationSourceFieldMapping["state"], number>>;
    bedsManualReview: number;
    maxOccupancyWithoutDeterministicSource: number;
    tariffsWithUnconfirmedPricingUnit: number;
    tariffsNotTransactionEligible: number;
  };
  sourceUnits: Array<{
    sourceCode: string;
    sourceCategoryKey: string | null;
    sourceFacts: {
      categoryKey: string | null;
      categoryLabelFa: string | null;
      kindAsWritten: "room" | "suite" | null;
      floorAsWritten: number | null;
      capacityAsWritten: { adults: number | null; children: number | null; extraPersons: number | null; notePresent: boolean };
      bedConfigurationAsRead: Record<string, number | string | boolean | null>;
      areaSquareMetersAsRead: number | null;
      windowOrNaturalLightAsWritten: boolean | null;
      westernToiletAsWritten: boolean | null;
      extraServiceAllowedAsPrinted: boolean | null;
      sourcePages: { physical: number | null; technical: number | null };
    };
    provenance: { kind: "DAMOON_QUESTIONNAIRE_IMPORT"; verificationState: "SOURCE_REVIEWED" | "SOURCE_IDENTIFIERS_VERIFIED" | "UNKNOWN"; operationallyVerified: false };
    activationState: { publicationState: "NOT_PUBLISHED" | "PUBLISHED" | "UNKNOWN"; bookable: boolean };
    draft: null | {
      id: string;
      version: number;
      state: "PROMOTED_DRAFT" | "ARCHIVED_DRAFT" | "ACTIVE_DRAFT";
      category: string;
      floor: string | null;
      categoryMapping: "SOURCE_VALUE_UNAVAILABLE" | "MATCH" | "CONFLICT";
      floorMapping: "SOURCE_VALUE_UNAVAILABLE" | "MATCH" | "CONFLICT";
      sourceFieldMappings: {
        maxAdults: DraftAccommodationSourceFieldMapping;
        maxChildren: DraftAccommodationSourceFieldMapping;
        beds: "MANUAL_REVIEW_REQUIRED";
        maxOccupancy: "NO_DETERMINISTIC_SOURCE";
      };
    };
  }>;
  unmatchedDrafts: Array<{
    id: string;
    temporaryCode: string;
    category: string;
    floor: string | null;
    version: number;
    state: "PROMOTED" | "ARCHIVED" | "ACTIVE";
    reconciliationState: "NO_SOURCE_IMPORT_MATCH";
  }>;
  tariffs: Array<{
    sourceCategory: string;
    amountIrr: string;
    currency: string;
    verificationState: "SOURCE_TRANSCRIBED" | "SOURCE_REVIEWED" | "UNKNOWN";
    activationState: {
      publicationState: "NOT_PUBLISHED" | "PUBLISHED" | "UNKNOWN";
      pricingUnitState: "UNCONFIRMED" | "CONFIRMED" | "UNKNOWN";
      transactionEligible: boolean;
    };
    operationalUse: "INFORMATIONAL_SOURCE_ONLY";
  }>;
};

export function assertDraftAccommodationOccupancy(
  input: Pick<DraftAccommodationInput, "estimatedMinGuests" | "estimatedMaxGuests" | "maxAdults" | "maxChildren" | "maxOccupancy">,
) {
  const { estimatedMinGuests, estimatedMaxGuests, maxAdults, maxChildren, maxOccupancy } = input;
  if (estimatedMinGuests == null ? estimatedMaxGuests != null : estimatedMaxGuests == null || estimatedMinGuests > estimatedMaxGuests) {
    throw new HotelManagementValidationError("Estimated occupancy requires both bounds in ascending order");
  }
  if (maxOccupancy != null && (maxOccupancy < (maxAdults ?? 0) || maxOccupancy < (maxChildren ?? 0))) {
    throw new HotelManagementValidationError("Verified occupancy is below the verified adult or child limit");
  }
}
