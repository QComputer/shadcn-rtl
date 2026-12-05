import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "node:test";
import { DraftSourceReviewPanel, type CompatibleSourceReview } from "../../components/hotel-operations/hotel-draft-accommodations";

function sourceUnit(index: number): CompatibleSourceReview["sourceUnits"][number] {
  const sourceCode = `DM-${String(index).padStart(2, "0")}`;
  return {
    sourceCode,
    sourceCategoryKey: "ROOM",
    sourceFacts: {
      categoryKey: "ROOM",
      categoryLabelFa: "اتاق",
      kindAsWritten: "room",
      floorAsWritten: index,
      capacityAsWritten: { adults: 2, children: null, extraPersons: null, notePresent: false },
      bedConfigurationAsRead: { single_bed: 2 },
      areaSquareMetersAsRead: null,
      windowOrNaturalLightAsWritten: null,
      westernToiletAsWritten: null,
      extraServiceAllowedAsPrinted: null,
      sourcePages: { physical: index, technical: null },
    },
    provenance: { kind: "DAMOON_QUESTIONNAIRE_IMPORT", verificationState: "SOURCE_REVIEWED", operationallyVerified: false },
    activationState: { publicationState: "NOT_PUBLISHED", bookable: false },
    draft: index === 31 ? null : {
      id: `draft-${index}`,
      version: 1,
      state: "ACTIVE_DRAFT",
      category: "ROOM",
      floor: String(index),
      categoryMapping: "MATCH",
      floorMapping: "MATCH",
      sourceFieldMappings: {
        maxAdults: { sourceValue: 2, draftValue: 2, state: "MANAGER_CONFIRMED", canPrefill: false, canConfirm: false },
        maxChildren: { sourceValue: null, draftValue: null, state: "SOURCE_VALUE_UNAVAILABLE", canPrefill: false, canConfirm: false },
        beds: "MANUAL_REVIEW_REQUIRED",
        maxOccupancy: "NO_DETERMINISTIC_SOURCE",
      },
    },
  };
}

function syntheticReview(): CompatibleSourceReview {
  const emptyStates = {
    READY_TO_PREFILL: 0,
    SOURCE_CANDIDATE: 0,
    SOURCE_VALUE_UNAVAILABLE: 0,
    SOURCE_VALUE_REQUIRES_REVIEW: 0,
    EXISTING_VALUE_REQUIRES_REVIEW: 0,
    EXISTING_VALUE_PRESERVED: 0,
    MANAGER_CONFIRMED: 0,
    MANAGER_PROVIDED: 0,
  };
  return {
    contractVersion: 1,
    scope: { organizationId: "synthetic-org", propertyId: "synthetic-property" },
    sourceFieldReviewStorage: "AVAILABLE",
    counts: { sourceUnitRecords: 31, matchedDrafts: 30, unmatchedDrafts: 1, sourceTariffs: 0 },
    exceptions: {
      categoryMappingConflicts: 0,
      floorMappingConflicts: 0,
      capacityByField: { maxAdults: { ...emptyStates }, maxChildren: { ...emptyStates } },
      bedsManualReview: 0,
      maxOccupancyWithoutDeterministicSource: 0,
      tariffsWithUnconfirmedPricingUnit: 0,
      tariffsNotTransactionEligible: 0,
    },
    sourceUnits: Array.from({ length: 31 }, (_, index) => sourceUnit(index + 1)),
    unmatchedDrafts: [{
      id: "legacy-draft",
      temporaryCode: "LEGACY-7",
      category: "legacy category",
      floor: null,
      version: 1,
      state: "ACTIVE",
      reconciliationState: "NO_SOURCE_IMPORT_MATCH",
    }],
    tariffs: [],
  };
}

test("source review keeps all 31 documented rows discoverable beside a legacy unmatched draft", () => {
  const review = syntheticReview();
  const markup = renderToStaticMarkup(createElement(DraftSourceReviewPanel, { review, locale: "en" }));

  assert.equal((markup.match(/<article\b/g) ?? []).length, 31, "every source-backed accommodation remains listed");
  assert.match(markup, /31 source units · 30 exact matches · 1 unmatched drafts · 0 tariffs/);
  assert.match(markup, /DM-01/);
  assert.match(markup, /DM-31/);
  assert.match(markup, /not operationally verified/i);
  assert.match(markup, /LEGACY-7/);
  assert.match(markup, /No source import match/);
});
