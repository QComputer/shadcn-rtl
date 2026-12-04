import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { DraftAccommodationSourceReviewResponse } from "../../lib/hotel/management/draft-accommodation-contracts";
import { DraftSourceReviewPanel, HotelDraftAccommodations, sourceActionFailureState, validateSourceReviewResponse } from "../../components/hotel-operations/hotel-draft-accommodations";

const review: DraftAccommodationSourceReviewResponse = {
  contractVersion: 1,
  scope: { organizationId: "org-selected", propertyId: "property-selected" },
  sourceFieldReviewStorage: "AVAILABLE",
  counts: { sourceUnitRecords: 1, matchedDrafts: 1, unmatchedDrafts: 1, sourceTariffs: 1 },
  exceptions: {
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
  },
  sourceUnits: [{
    sourceCode: "A-101",
    sourceCategoryKey: "double",
    sourceFacts: {
      categoryKey: "double",
      categoryLabelFa: "اتاق دوتخته",
      kindAsWritten: "room",
      floorAsWritten: 1,
      capacityAsWritten: { adults: 2, children: null, extraPersons: null, notePresent: true },
      bedConfigurationAsRead: { double_bed: 1 },
      areaSquareMetersAsRead: null,
      windowOrNaturalLightAsWritten: true,
      westernToiletAsWritten: false,
      extraServiceAllowedAsPrinted: null,
      sourcePages: { physical: 3, technical: null },
    },
    provenance: { kind: "DAMOON_QUESTIONNAIRE_IMPORT", verificationState: "SOURCE_REVIEWED", operationallyVerified: false },
    activationState: { publicationState: "NOT_PUBLISHED", bookable: false },
    draft: {
      id: "draft-1", version: 1, state: "ACTIVE_DRAFT", category: "double", floor: "1",
      categoryMapping: "MATCH", floorMapping: "MATCH",
      sourceFieldMappings: {
        maxAdults: { sourceValue: 2, draftValue: null, state: "READY_TO_PREFILL", canPrefill: true, canConfirm: false },
        maxChildren: { sourceValue: null, draftValue: null, state: "SOURCE_VALUE_UNAVAILABLE", canPrefill: false, canConfirm: false },
        beds: "MANUAL_REVIEW_REQUIRED",
        maxOccupancy: "NO_DETERMINISTIC_SOURCE",
      },
    },
  }],
  unmatchedDrafts: [{
    id: "draft-legacy", temporaryCode: "LEGACY-4", category: "legacy", floor: null, version: 2,
    state: "ACTIVE", reconciliationState: "NO_SOURCE_IMPORT_MATCH",
  }],
  tariffs: [{
    sourceCategory: "double", amountIrr: "12,500,000", currency: "IRR", verificationState: "SOURCE_REVIEWED",
    activationState: { publicationState: "NOT_PUBLISHED", pricingUnitState: "UNCONFIRMED", transactionEligible: false },
    operationalUse: "INFORMATIONAL_SOURCE_ONLY",
  }],
};

test("source review is localized, scope-bound and distinguishes source facts from operations", () => {
  const confirmedUnitReview = {
    ...review,
    tariffs: review.tariffs.map((tariff) => ({
      ...tariff,
      activationState: { ...tariff.activationState, pricingUnitState: "CONFIRMED" as const },
    })),
  };
  for (const [locale, expected, unmatched, unknown, confirmedPricingUnit] of [
    ["en", "Not operationally verified", "No source import match", "Unknown", "Pricing unit confirmed"],
    ["fa", "از نظر عملیاتی تأیید نشده", "تطبیقی با واردات منبع ندارد", "نامشخص", "واحد قیمت‌گذاری تأییدشده"],
    ["ar", "لم يتم التحقق تشغيلياً", "لا يوجد تطابق مع استيراد المصدر", "غير معروف", "وحدة التسعير مؤكدة"],
  ] as const) {
    const markup = renderToStaticMarkup(createElement(DraftSourceReviewPanel, { review, locale }));
    assert.ok(markup.includes("data-source-review-scope=\"org-selected:property-selected\""));
    assert.ok(markup.includes(expected), `${locale} explains source facts are not operationally verified`);
    assert.ok(markup.includes("12,500,000"), `${locale} preserves the exact informational tariff string`);
    assert.ok(markup.includes(unmatched));
    assert.ok(markup.includes(unknown));
    assert.ok(markup.includes("double_bed"));
    assert.ok(!markup.includes("notePresent"));
    assert.ok(!markup.includes("notePresent:true"));
    assert.ok(markup.includes("LEGACY-4"));
    assert.ok(markup.includes("aria-labelledby=\"draft-source-unmatched-title\""));
    assert.ok(markup.includes("NOT_PUBLISHED") === false, "status codes are presented as localized labels");
    const confirmedMarkup = renderToStaticMarkup(createElement(DraftSourceReviewPanel, { review: confirmedUnitReview, locale }));
    assert.ok(confirmedMarkup.includes(confirmedPricingUnit), `${locale} localizes the confirmed pricing-unit state`);
    assert.ok(!confirmedMarkup.includes("CONFIRMED"), `${locale} does not expose the raw confirmation enum`);
  }
});

test("capacity review shows only contract-authorized actions and bounded exception counts", () => {
  const markup = renderToStaticMarkup(createElement(DraftSourceReviewPanel, {
    review,
    locale: "en",
    actionsAvailable: true,
    onAction: () => undefined,
  }));
  assert.ok(markup.includes("Source review priorities"));
  assert.ok(markup.includes("Adult values ready to copy"));
  assert.ok(markup.includes("Bed configurations needing manual review"));
  assert.ok(markup.includes("Capacity mapping states"));
  assert.ok(markup.includes("Existing value preserved"));
  assert.ok(markup.includes("Copy eligible values to draft"));
  assert.ok(markup.includes("Adults"));
  assert.ok(markup.includes("Children"));
  assert.ok(markup.includes("do not confirm operational capacity or enable booking"));
  assert.ok(!markup.includes("maxOccupancy"), "unsupported total occupancy field is never offered as an action");
  assert.ok(!markup.includes("Copy beds"));
});

test("older incomplete source-review DTO keeps verified source facts read-only without invented counts or actions", () => {
  const { counts: _counts, exceptions: _exceptions, ...olderReview } = review;
  const sourceUnit = olderReview.sourceUnits[0];
  const { sourceFieldMappings: _mappings, version: _version, ...olderDraft } = sourceUnit.draft!;
  void _counts;
  void _exceptions;
  void _mappings;
  void _version;
  const payload = {
    review: {
      ...olderReview,
      sourceUnits: [{ ...sourceUnit, draft: olderDraft }],
    },
  };
  const parsed = validateSourceReviewResponse(payload.review, "org-selected", "property-selected");
  assert.ok(parsed, "compatible read-only source facts are retained");
  assert.equal(parsed.actionsAvailable, false);

  const markup = renderToStaticMarkup(createElement(DraftSourceReviewPanel, {
    review: parsed.review,
    locale: "en",
    actionsAvailable: parsed.actionsAvailable,
    onAction: () => assert.fail("incomplete DTO must not expose source actions"),
  }));
  assert.ok(markup.includes("A-101"));
  assert.ok(markup.includes("double_bed"));
  assert.ok(markup.includes("Source summary counts are unavailable."));
  assert.ok(markup.includes("The complete source exception summary is unavailable."));
  assert.ok(markup.includes("Some source-review details or actions are unavailable in this environment. Validated source facts remain viewable; no missing values are assumed."));
  assert.ok(markup.includes("no missing values are assumed"));
  assert.ok(!markup.includes("Copy eligible values to draft"));
  assert.ok(!markup.includes("Adult values ready to copy"));
});

test("migration-required source storage preserves review facts but disables actions with a clear state", () => {
  const parsed = validateSourceReviewResponse({ ...review, sourceFieldReviewStorage: "MIGRATION_REQUIRED" }, "org-selected", "property-selected");
  assert.ok(parsed);
  assert.equal(parsed.actionsAvailable, false);
  const markup = renderToStaticMarkup(createElement(DraftSourceReviewPanel, {
    review: parsed.review,
    locale: "en",
    actionsAvailable: parsed.actionsAvailable,
    onAction: () => assert.fail("migration-required state must not expose source actions"),
  }));
  assert.ok(markup.includes("Capacity mapping actions are unavailable until the required Hotel data update is applied."));
  assert.ok(markup.includes("A-101"));
  assert.ok(!markup.includes("Copy eligible values to draft"));
  assert.equal(sourceActionFailureState(503, "HOTEL_DRAFT_SOURCE_REVIEW_MIGRATION_REQUIRED"), "migration-required");
  assert.equal(sourceActionFailureState(503, "OTHER_UNAVAILABLE"), "failed");
});

test("unknown source-review storage states preserve facts read-only and fail closed", () => {
  const parsed = validateSourceReviewResponse({ ...review, sourceFieldReviewStorage: "FUTURE_STATE" }, "org-selected", "property-selected");
  assert.ok(parsed);
  assert.equal(parsed.actionsAvailable, false);
  assert.equal(parsed.review.sourceFieldReviewStorage, undefined);
  const markup = renderToStaticMarkup(createElement(DraftSourceReviewPanel, {
    review: parsed.review,
    locale: "en",
    actionsAvailable: parsed.actionsAvailable,
    onAction: () => assert.fail("unknown storage states must never permit source actions"),
  }));
  assert.ok(markup.includes("A-101"), "verified source facts remain readable");
  assert.ok(markup.includes("Some source-review details or actions are unavailable in this environment. Validated source facts remain viewable; no missing values are assumed."));
  assert.ok(!markup.includes("Copy eligible values to draft"));
});

test("manager draft workspace keeps source review collapsed until requested", () => {
  const markup = renderToStaticMarkup(createElement(HotelDraftAccommodations, {
    organizationId: "org-selected",
    propertyId: "property-selected",
    locale: "en",
  }));
  assert.ok(markup.includes("aria-expanded=\"false\""));
  assert.ok(markup.includes("aria-controls=\"hotel-draft-source-review\""));
  assert.ok(markup.includes("id=\"hotel-draft-source-review\" class=\"space-y-3\" hidden=\"\""));
  assert.ok(!markup.includes("Imported source review"));
});
