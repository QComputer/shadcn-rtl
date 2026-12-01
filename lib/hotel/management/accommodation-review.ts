type JsonRecord = Record<string, unknown>;
function record(value: unknown): JsonRecord { return value !== null && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : {}; }
function confirmedByReview(value: unknown) {
  const raw = record(value).confirmedFields;
  return Array.isArray(raw) ? raw.filter((field): field is string => typeof field === "string") : [];
}

export type AccommodationReviewState = {
  reviewState: "REQUIRED" | "RESOLVED" | "NOT_APPLICABLE";
  requiredFields: string[];
  confirmedFields: string[];
  pendingFields: string[];
};

/** Source review only: operational activation and commercial publication are separate gates. */
export function deriveAccommodationReviewState(input: {
  sourceRecordExists: boolean;
  sourceDigestMatches: boolean;
  sourceDigest: string | null;
  sourceVerificationState: string | null;
  sourceSnapshot: unknown;
  sourceFieldReview: unknown;
  roomTypeId: string | null;
  draft: {
    category: string;
    floor: string | null;
    description: string | null;
    maxAdults: number | null;
    maxChildren: number | null;
    maxOccupancy: number | null;
  };
  roomType: { id: string; maxAdults: number; maxChildren: number; maxOccupancy: number } | null;
}): AccommodationReviewState {
  if (!input.sourceRecordExists) return { reviewState: "NOT_APPLICABLE", requiredFields: [], confirmedFields: [], pendingFields: [] };
  const needs = new Set<string>();
  const confirmed = new Set<string>();
  if (!input.sourceDigestMatches || !["SOURCE_REVIEWED", "SOURCE_IDENTIFIERS_VERIFIED"].includes(input.sourceVerificationState ?? "")) {
    needs.add("source");
    return { reviewState: "REQUIRED", requiredFields: ["source"], confirmedFields: [], pendingFields: ["source"] };
  }
  const source = record(input.sourceSnapshot);
  const capacity = record(source.capacity_as_written);
  const categoryLabel = typeof source.category_fa === "string" ? source.category_fa : null;
  const sourceFloor = Number.isSafeInteger(source.floor) ? String(source.floor) : null;
  const review = record(input.sourceFieldReview);
  const reviewFields = record(review.fields);
  const accommodationReview = record(review.accommodationReview);
  const savedFields = confirmedByReview(accommodationReview);
  const validSavedReview = Boolean(input.roomTypeId && accommodationReview.roomTypeId === input.roomTypeId && accommodationReview.sourceDigest === input.sourceDigest && Array.isArray(accommodationReview.confirmedFields));
  needs.add("unitType");
  if (validSavedReview && savedFields.includes("unitType")) confirmed.add("unitType");
  if (categoryLabel !== null && categoryLabel !== input.draft.category) {
    needs.add("category");
    if (validSavedReview && savedFields.includes("category")) confirmed.add("category");
  }
  if (sourceFloor !== null || input.draft.floor !== null) {
    needs.add("floor");
    if (validSavedReview && savedFields.includes("floor")) confirmed.add("floor");
  }
  if (input.draft.description !== null) {
    needs.add("description");
    if (validSavedReview && savedFields.includes("description")) confirmed.add("description");
  }
  for (const field of ["maxAdults", "maxChildren"] as const) {
    const sourceValue = capacity[field === "maxAdults" ? "adults" : "children"];
    const draftValue = input.draft[field];
    if ((sourceValue === null || sourceValue === undefined) && draftValue === null) continue;
    needs.add(field);
    const state = record(reviewFields[field]).state;
    const managerConfirmed = state === "MANAGER_CONFIRMED" || state === "MANAGER_PROVIDED";
    const typeValue = input.roomType?.[field];
    if (managerConfirmed && draftValue !== null && draftValue === typeValue && (sourceValue === null || sourceValue === draftValue)) confirmed.add(field);
  }
  if (
    input.draft.maxOccupancy !== null ||
    (capacity.extra_persons !== null && capacity.extra_persons !== undefined) ||
    (typeof capacity.note === "string" && capacity.note.trim().length > 0)
  ) {
    needs.add("maxOccupancy");
    if (validSavedReview && savedFields.includes("maxOccupancy") && input.draft.maxOccupancy === input.roomType?.maxOccupancy) confirmed.add("maxOccupancy");
  }
  const bedFacts = record(source.bed_configuration_read);
  const sourceHasBeds = Object.keys(bedFacts).length > 0;
  if (sourceHasBeds) {
    needs.add("beds");
    if (validSavedReview && savedFields.includes("beds")) confirmed.add("beds");
  }
  const requiredFields = [...needs];
  const confirmedFields = [...confirmed];
  const pendingFields = requiredFields.filter((field) => !confirmed.has(field));
  return {
    reviewState: pendingFields.length === 0 ? "RESOLVED" : "REQUIRED",
    requiredFields,
    confirmedFields,
    pendingFields,
  };
}
