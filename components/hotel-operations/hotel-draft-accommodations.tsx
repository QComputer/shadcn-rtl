"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  DraftPromotionForm,
  DraftPromotionStatus,
  completeDraftPromotion,
  draftActionsEnabled,
  promotionLabels,
  promotionMessageForStatus,
  promotionPayload,
  requestDraftPromotion,
  type PromotionRoomType,
} from "./draft-accommodation-promotion-ui";
import type {
  DraftAccommodationSourceFieldMapping,
  DraftAccommodationSourceReviewResponse,
} from "@/lib/hotel/management/draft-accommodation-contracts";

type SourceUnit = DraftAccommodationSourceReviewResponse["sourceUnits"][number];
type SourceDraft = NonNullable<SourceUnit["draft"]>;
type SourceCapacityField = "maxAdults" | "maxChildren";
type CompatibleSourceDraft = Omit<SourceDraft, "version" | "sourceFieldMappings"> & {
  version?: number;
  sourceFieldMappings?: SourceDraft["sourceFieldMappings"];
};
type CompatibleSourceUnit = Omit<SourceUnit, "draft"> & { draft: CompatibleSourceDraft | null };
export type CompatibleSourceReview = Omit<DraftAccommodationSourceReviewResponse, "counts" | "exceptions" | "sourceUnits" | "unmatchedDrafts" | "tariffs" | "sourceFieldReviewStorage"> & {
  counts?: DraftAccommodationSourceReviewResponse["counts"];
  exceptions?: DraftAccommodationSourceReviewResponse["exceptions"];
  sourceUnits: CompatibleSourceUnit[];
  unmatchedDrafts?: DraftAccommodationSourceReviewResponse["unmatchedDrafts"];
  tariffs?: DraftAccommodationSourceReviewResponse["tariffs"];
  sourceFieldReviewStorage?: "AVAILABLE" | "MIGRATION_REQUIRED";
};
type SourceActionRequest =
  | { kind: "prefill"; draft: SourceDraft }
  | { kind: "confirm"; draft: SourceDraft; field: SourceCapacityField };
type SourceActionNotice = { draftId: string; state: "prefilled" | "confirmed" | "conflict" | "forbidden" | "failed" | "migration-required" };

export function sourceActionFailureState(status: number, errorCode?: string): SourceActionNotice["state"] {
  if (status === 401 || status === 403) return "forbidden";
  if (status === 409) return "conflict";
  if (status === 503 && errorCode === "HOTEL_DRAFT_SOURCE_REVIEW_MIGRATION_REQUIRED") return "migration-required";
  return "failed";
}

const sourceMappingStates = [
  "READY_TO_PREFILL", "SOURCE_CANDIDATE", "SOURCE_VALUE_UNAVAILABLE", "SOURCE_VALUE_REQUIRES_REVIEW",
  "EXISTING_VALUE_REQUIRES_REVIEW", "EXISTING_VALUE_PRESERVED", "MANAGER_CONFIRMED", "MANAGER_PROVIDED",
] as const satisfies readonly DraftAccommodationSourceFieldMapping["state"][];

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

function isNullableCount(value: unknown): value is number | null {
  return value === null || isCount(value);
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isSourceFieldMapping(value: unknown): value is DraftAccommodationSourceFieldMapping {
  return isRecord(value)
    && isNullableCount(value.sourceValue)
    && isNullableCount(value.draftValue)
    && typeof value.state === "string"
    && sourceMappingStates.includes(value.state as DraftAccommodationSourceFieldMapping["state"])
    && typeof value.canPrefill === "boolean"
    && typeof value.canConfirm === "boolean";
}

function isSourceReviewExceptionSummary(value: unknown): value is DraftAccommodationSourceReviewResponse["exceptions"] {
  if (!isRecord(value) || !isRecord(value.capacityByField)) return false;
  for (const field of ["maxAdults", "maxChildren"] as const) {
    const fieldCounts = value.capacityByField[field];
    if (!isRecord(fieldCounts) || sourceMappingStates.some((state) => !isCount(fieldCounts[state]))) return false;
  }
  return [
    value.categoryMappingConflicts, value.floorMappingConflicts, value.bedsManualReview,
    value.maxOccupancyWithoutDeterministicSource, value.tariffsWithUnconfirmedPricingUnit,
    value.tariffsNotTransactionEligible,
  ].every(isCount);
}

function isCompatibleSourceUnit(value: unknown): value is SourceUnit {
  if (!isRecord(value) || typeof value.sourceCode !== "string" || !value.sourceCode || !isRecord(value.sourceFacts)) return false;
  const facts = value.sourceFacts;
  const capacity = facts.capacityAsWritten;
  const pages = facts.sourcePages;
  const beds = facts.bedConfigurationAsRead;
  if (!isRecord(capacity) || !isRecord(pages) || !isRecord(beds)) return false;
  if (!isNullableString(facts.categoryKey) || !isNullableString(facts.categoryLabelFa)
    || !(facts.kindAsWritten === null || facts.kindAsWritten === "room" || facts.kindAsWritten === "suite")
    || !isNullableCount(facts.floorAsWritten)
    || !isNullableCount(capacity.adults) || !isNullableCount(capacity.children) || !isNullableCount(capacity.extraPersons)
    || typeof capacity.notePresent !== "boolean"
    || !isNullableCount(facts.areaSquareMetersAsRead)
    || !(facts.windowOrNaturalLightAsWritten === null || typeof facts.windowOrNaturalLightAsWritten === "boolean")
    || !(facts.westernToiletAsWritten === null || typeof facts.westernToiletAsWritten === "boolean")
    || !(facts.extraServiceAllowedAsPrinted === null || typeof facts.extraServiceAllowedAsPrinted === "boolean")
    || !isNullableCount(pages.physical) || !isNullableCount(pages.technical)) return false;
  if (!Object.values(beds).every((item) => item === null || typeof item === "boolean" || typeof item === "string" || isCount(item))) return false;
  if (!isRecord(value.provenance) || typeof value.provenance.kind !== "string" || typeof value.provenance.verificationState !== "string" || value.provenance.operationallyVerified !== false) return false;
  if (!isRecord(value.activationState) || typeof value.activationState.publicationState !== "string" || typeof value.activationState.bookable !== "boolean") return false;
  if (value.draft === null) return true;
  if (!isRecord(value.draft) || typeof value.draft.id !== "string" || !value.draft.id || typeof value.draft.category !== "string"
    || typeof value.draft.state !== "string" || !isNullableString(value.draft.floor)
    || !(value.draft.categoryMapping === "SOURCE_VALUE_UNAVAILABLE" || value.draft.categoryMapping === "MATCH" || value.draft.categoryMapping === "CONFLICT")
    || !(value.draft.floorMapping === "SOURCE_VALUE_UNAVAILABLE" || value.draft.floorMapping === "MATCH" || value.draft.floorMapping === "CONFLICT")) return false;
  return value.draft.version === undefined || isCount(value.draft.version) && value.draft.version >= 1;
}

export function validateSourceReviewResponse(value: unknown, organizationId: string, propertyId: string): {
  review: CompatibleSourceReview;
  actionsAvailable: boolean;
} | null {
  if (!isRecord(value) || value.contractVersion !== 1 || !isRecord(value.scope)
    || value.scope.organizationId !== organizationId || value.scope.propertyId !== propertyId
    || !Array.isArray(value.sourceUnits) || !value.sourceUnits.every(isCompatibleSourceUnit)) return null;
  if (value.sourceFieldReviewStorage !== undefined && typeof value.sourceFieldReviewStorage !== "string") return null;

  const countsAreValid = isRecord(value.counts)
    && [value.counts.sourceUnitRecords, value.counts.matchedDrafts, value.counts.unmatchedDrafts, value.counts.sourceTariffs].every(isCount);
  const unmatchedAreValid = value.unmatchedDrafts === undefined || Array.isArray(value.unmatchedDrafts) && value.unmatchedDrafts.every((draft) =>
    isRecord(draft) && typeof draft.id === "string" && typeof draft.temporaryCode === "string" && typeof draft.category === "string"
      && isNullableString(draft.floor) && isCount(draft.version) && typeof draft.state === "string" && draft.reconciliationState === "NO_SOURCE_IMPORT_MATCH");
  const tariffsAreValid = value.tariffs === undefined || Array.isArray(value.tariffs) && value.tariffs.every((tariff) =>
    isRecord(tariff) && typeof tariff.sourceCategory === "string" && typeof tariff.amountIrr === "string" && typeof tariff.currency === "string"
      && typeof tariff.verificationState === "string" && tariff.operationalUse === "INFORMATIONAL_SOURCE_ONLY"
      && isRecord(tariff.activationState) && typeof tariff.activationState.publicationState === "string"
      && typeof tariff.activationState.pricingUnitState === "string" && typeof tariff.activationState.transactionEligible === "boolean");
  if (!unmatchedAreValid || !tariffsAreValid) return null;

  const sourceUnits = value.sourceUnits.map((unit) => {
    const draft = unit.draft;
    if (draft === null) return unit;
    const mapping = isRecord(draft.sourceFieldMappings)
      && isSourceFieldMapping(draft.sourceFieldMappings.maxAdults)
      && isSourceFieldMapping(draft.sourceFieldMappings.maxChildren)
      && draft.sourceFieldMappings.beds === "MANUAL_REVIEW_REQUIRED"
      && draft.sourceFieldMappings.maxOccupancy === "NO_DETERMINISTIC_SOURCE"
      ? draft.sourceFieldMappings as SourceDraft["sourceFieldMappings"]
      : undefined;
    return { ...unit, draft: { ...draft, sourceFieldMappings: mapping } };
  });
  const exceptions = isSourceReviewExceptionSummary(value.exceptions) ? value.exceptions : undefined;
  const mappingsAreComplete = sourceUnits.every((unit) => unit.draft === null || unit.draft.sourceFieldMappings !== undefined && unit.draft.version !== undefined);
  const review = {
    contractVersion: 1 as const,
    scope: { organizationId, propertyId },
    sourceUnits,
    ...(countsAreValid ? { counts: value.counts as DraftAccommodationSourceReviewResponse["counts"] } : {}),
    ...(exceptions ? { exceptions } : {}),
    ...(unmatchedAreValid && value.unmatchedDrafts !== undefined ? { unmatchedDrafts: value.unmatchedDrafts as DraftAccommodationSourceReviewResponse["unmatchedDrafts"] } : {}),
    ...(tariffsAreValid && value.tariffs !== undefined ? { tariffs: value.tariffs as DraftAccommodationSourceReviewResponse["tariffs"] } : {}),
    ...(value.sourceFieldReviewStorage === "AVAILABLE" || value.sourceFieldReviewStorage === "MIGRATION_REQUIRED"
      ? { sourceFieldReviewStorage: value.sourceFieldReviewStorage }
      : {}),
  } satisfies CompatibleSourceReview;
  return { review, actionsAvailable: value.sourceFieldReviewStorage === "AVAILABLE" && countsAreValid && exceptions !== undefined && mappingsAreComplete };
}

const labels = {
  en: {
    title: "Draft accommodations", warning: "These records are provisional. They do not appear on the guest site or count toward bookable inventory.",
    counts: (pending: number, promoted: number) => `${pending} pending · ${promoted} promoted`, search: "Search code or category", noMatches: "No drafts match this search.",
    facts: "Verified facts", adults: "adults", children: "children", total: "total occupancy", estimates: "Estimated guests",
    promotionCaveat: "Complete details do not guarantee booking availability or promotion.",
    loading: "Loading drafts…", empty: "There are no active drafts.", unavailable: "Drafts could not be loaded.",
    retry: "Reload drafts", create: "New draft", edit: "Edit", archive: "Archive", cancel: "Cancel", save: "Save draft",
    confirmArchive: "Archive this draft?", archived: "Draft archived.", saved: "Draft saved.",
    forbidden: "You do not have access to manage these drafts.",
    conflict: "This draft changed or its temporary code is already in use. Reload the list to check the latest records.",
    invalid: "Check the draft details and try again.", failed: "The change could not be saved.",
    unknown: "Unknown", leaveBlank: "Leave fields blank where details are unknown.",
    temporaryCode: "Temporary code", category: "Category", floor: "Floor", layout: "Layout", description: "Description",
    estimatedMinGuests: "Estimated minimum guests", estimatedMaxGuests: "Estimated maximum guests",
    maxAdults: "Verified adult limit", maxChildren: "Verified child limit", maxOccupancy: "Verified total limit",
    beds: "Beds", bedType: "Bed type", bedCount: "Count", addBed: "Add bed type", removeBed: "Remove",
  },
  fa: {
    title: "پیش‌نویس واحدهای اقامتی", warning: "این اطلاعات موقت هستند. در سایت مهمان نمایش داده نمی‌شوند و در ظرفیت قابل رزرو محاسبه نمی‌شوند.",
    counts: (pending: number, promoted: number) => `${pending} در انتظار · ${promoted} ارتقایافته`, search: "جست‌وجوی کد یا دسته‌بندی", noMatches: "پیش‌نویسی با این جست‌وجو پیدا نشد.",
    facts: "اطلاعات تأییدشده", adults: "بزرگسال", children: "کودک", total: "ظرفیت کل", estimates: "مهمان تخمینی",
    promotionCaveat: "کامل بودن اطلاعات، دسترس‌پذیری برای رزرو یا ارتقا را تضمین نمی‌کند.",
    loading: "در حال بارگیری پیش‌نویس‌ها…", empty: "پیش‌نویس فعالی وجود ندارد.", unavailable: "بارگیری پیش‌نویس‌ها انجام نشد.",
    retry: "بارگیری دوباره", create: "پیش‌نویس جدید", edit: "ویرایش", archive: "بایگانی", cancel: "انصراف", save: "ذخیره پیش‌نویس",
    confirmArchive: "این پیش‌نویس بایگانی شود؟", archived: "پیش‌نویس بایگانی شد.", saved: "پیش‌نویس ذخیره شد.",
    forbidden: "به مدیریت این پیش‌نویس‌ها دسترسی ندارید.",
    conflict: "پیش‌نویس تغییر کرده یا کد موقت تکراری است. برای دیدن اطلاعات فعلی فهرست را دوباره بارگیری کنید.",
    invalid: "اطلاعات پیش‌نویس را بررسی کنید و دوباره تلاش کنید.", failed: "ذخیره تغییر انجام نشد.",
    unknown: "نامشخص", leaveBlank: "اگر جزئیاتی مشخص نیست، فیلد مربوط را خالی بگذارید.",
    temporaryCode: "کد موقت", category: "دسته‌بندی", floor: "طبقه", layout: "چیدمان", description: "توضیحات",
    estimatedMinGuests: "حداقل تخمینی مهمان", estimatedMaxGuests: "حداکثر تخمینی مهمان",
    maxAdults: "حداکثر تأییدشده بزرگسال", maxChildren: "حداکثر تأییدشده کودک", maxOccupancy: "ظرفیت کل تأییدشده",
    beds: "تخت‌ها", bedType: "نوع تخت", bedCount: "تعداد", addBed: "افزودن نوع تخت", removeBed: "حذف",
  },
  ar: {
    title: "مسودات وحدات الإقامة", warning: "هذه السجلات مؤقتة. لا تظهر للضيوف ولا تُحتسب ضمن الوحدات القابلة للحجز.",
    counts: (pending: number, promoted: number) => `${pending} قيد الانتظار · ${promoted} تمت ترقيتها`, search: "البحث بالرمز أو الفئة", noMatches: "لا توجد مسودات تطابق البحث.",
    facts: "البيانات المؤكدة", adults: "بالغون", children: "أطفال", total: "السعة الإجمالية", estimates: "الضيوف التقديريون",
    promotionCaveat: "اكتمال التفاصيل لا يضمن توفر الحجز أو الترقية.",
    loading: "جارٍ تحميل المسودات…", empty: "لا توجد مسودات نشطة.", unavailable: "تعذّر تحميل المسودات.",
    retry: "إعادة تحميل المسودات", create: "مسودة جديدة", edit: "تعديل", archive: "أرشفة", cancel: "إلغاء", save: "حفظ المسودة",
    confirmArchive: "هل تريد أرشفة هذه المسودة؟", archived: "تمت أرشفة المسودة.", saved: "تم حفظ المسودة.",
    forbidden: "ليس لديك صلاحية إدارة هذه المسودات.",
    conflict: "تغيرت المسودة أو أن الرمز المؤقت مستخدم بالفعل. أعد تحميل القائمة للتحقق من أحدث السجلات.",
    invalid: "تحقق من تفاصيل المسودة وحاول مرة أخرى.", failed: "تعذّر حفظ التغيير.",
    unknown: "غير معروف", leaveBlank: "اترك الحقول فارغة عندما تكون التفاصيل غير معروفة.",
    temporaryCode: "الرمز المؤقت", category: "الفئة", floor: "الطابق", layout: "التوزيع", description: "الوصف",
    estimatedMinGuests: "الحد الأدنى التقديري للضيوف", estimatedMaxGuests: "الحد الأقصى التقديري للضيوف",
    maxAdults: "الحد المؤكد للبالغين", maxChildren: "الحد المؤكد للأطفال", maxOccupancy: "السعة الإجمالية المؤكدة",
    beds: "الأسرّة", bedType: "نوع السرير", bedCount: "العدد", addBed: "إضافة نوع سرير", removeBed: "إزالة",
  },
} as const;

const sourceReviewCopy = {
  en: {
    open: "Review imported source facts", close: "Hide source review", title: "Imported source review",
    intro: "These are reviewed source records, not operational verification. They do not establish inventory, capacity, publication, rates for transactions, or booking eligibility.",
    loading: "Loading source review…", failed: "The source review could not be loaded.", forbidden: "You do not have permission to view this source review.", retry: "Retry source review",
    counts: (units: number, matched: number, unmatched: number, tariffs: number) => `${units} source units · ${matched} exact matches · ${unmatched} unmatched drafts · ${tariffs} tariffs`,
    sourceCode: "Source code", category: "Source category", categoryFa: "Category as recorded (Persian)", kind: "Kind as written", floor: "Floor as written",
    capacity: "Capacity as written", adults: "Adults", children: "Children", extraPersons: "Extra persons", beds: "Bed configuration as read",
    area: "Area (m²) as read", light: "Window or natural light as written", westernToilet: "Western toilet as written", extraService: "Extra service as printed",
    pages: "Source pages", physicalPage: "Physical", technicalPage: "Technical", draft: "Matched draft", mapping: "Draft mapping", draftState: "Draft state",
    verification: "Source review state", reviewed: "Source reviewed", identifiersVerified: "Source identifiers verified", transcribed: "Transcribed from source", notOperational: "Not operationally verified", publication: "Publication state", bookable: "Currently marked bookable",
    unknown: "Unknown", yes: "Yes", no: "No", none: "None recorded", unmatched: "Unmatched drafts", noSourceMatch: "No source import match",
    tariffs: "Printed tariff sources", amount: "Source amount", currency: "Currency", tariffReview: "Source review state", pricingUnit: "Pricing unit", transactions: "Transaction eligibility",
    informational: "Informational source only", notPublished: "Not published", published: "Published", unconfirmed: "Unconfirmed", pricingUnitConfirmed: "Pricing unit confirmed", eligible: "Eligible", notEligible: "Not eligible",
    stateUnknown: "State unknown", match: "Match", conflict: "Conflict", sourceUnavailable: "Source value unavailable", active: "Active", archived: "Archived", promoted: "Promoted",
    sourceExceptions: "Source review priorities", categoryConflicts: "Category mapping conflicts", floorConflicts: "Floor mapping conflicts",
    readyAdults: "Adult values ready to copy", readyChildren: "Child values ready to copy", readyToPrefill: "Ready to copy", bedsReview: "Bed configurations needing manual review",
    sourceCandidate: "Copied; manager review required", requiresReview: "Requires review", existingPreserved: "Existing value preserved", managerConfirmed: "Manager-confirmed source value", managerProvided: "Manager-provided value",
    capacityMappingDetails: "Capacity mapping states", sourceUnavailableState: "Source unavailable", sourceReviewRequired: "Source value needs review", existingReviewRequired: "Existing value needs review",
    occupancyReview: "Total occupancy without a deterministic source", tariffUnitReview: "Tariffs without a confirmed pricing unit", tariffTransactionsBlocked: "Tariffs not eligible for transactions",
    capacityActions: "Capacity actions apply only to the draft’s adult and explicit child fields. They do not confirm operational capacity or enable booking.",
    compatibleReadOnly: "Some source-review details or actions are unavailable in this environment. Validated source facts remain viewable; no missing values are assumed.",
    migrationRequired: "Capacity mapping actions are unavailable until the required Hotel data update is applied. Source facts remain read-only.",
    migrationAction: "Capacity mapping actions are temporarily unavailable because the required Hotel data update has not been applied.",
    summaryUnavailable: "The complete source exception summary is unavailable.", mappingUnavailable: "Capacity mapping controls are unavailable for this source-review response.",
    countsUnavailable: "Source summary counts are unavailable.",
    applyCandidates: "Copy eligible values to draft", confirmField: (field: string, value: number) => `Confirm ${field}: ${value}`,
    prefilled: "Eligible source values copied to the draft. Review them before treating them as confirmed.", confirmed: "Source candidate recorded as manager-confirmed. This does not enable operations or booking.",
    conflictAction: "This draft or source changed. The draft and source review are refreshing; verify the current values before trying again.", forbiddenAction: "You do not have permission to change source mappings.", failedAction: "The source mapping could not be updated. Retry after reviewing the current draft.",
    adultsField: "Adults", childrenField: "Children", mappingState: "Draft field state", bedsManual: "Manual review required", occupancyUnknown: "No deterministic source", savingAction: "Updating source mapping…",
  },
  fa: {
    open: "بررسی اطلاعات منبع واردشده", close: "بستن بررسی منبع", title: "بررسی سوابق منبع",
    intro: "این‌ها اطلاعات بازبینی‌شدهٔ منبع هستند و به‌معنای تأیید عملیاتی نیستند؛ موجودی، ظرفیت، انتشار، نرخ قابل‌پرداخت یا امکان رزرو را ثابت نمی‌کنند.",
    loading: "در حال بارگیری بررسی منبع…", failed: "بارگیری بررسی منبع انجام نشد.", forbidden: "اجازهٔ مشاهدهٔ این بررسی را ندارید.", retry: "تلاش دوباره برای بارگیری",
    counts: (units: number, matched: number, unmatched: number, tariffs: number) => `${units} واحد منبع · ${matched} تطبیق دقیق · ${unmatched} پیش‌نویس بدون تطبیق · ${tariffs} نرخ`,
    sourceCode: "کد منبع", category: "دسته‌بندی منبع", categoryFa: "دسته‌بندی ثبت‌شده (فارسی)", kind: "نوع ثبت‌شده", floor: "طبقهٔ ثبت‌شده",
    capacity: "ظرفیت ثبت‌شده", adults: "بزرگسال", children: "کودک", extraPersons: "نفر اضافه", beds: "ترکیب تخت ثبت‌شده",
    area: "مساحت خوانده‌شده (مترمربع)", light: "پنجره یا نور طبیعی ثبت‌شده", westernToilet: "توالت فرنگی ثبت‌شده", extraService: "خدمات اضافهٔ چاپ‌شده",
    pages: "صفحه‌های منبع", physicalPage: "فیزیکی", technicalPage: "فنی", draft: "پیش‌نویس تطبیق‌یافته", mapping: "تطبیق پیش‌نویس", draftState: "وضعیت پیش‌نویس",
    verification: "وضعیت بازبینی منبع", reviewed: "منبع بازبینی‌شده", identifiersVerified: "شناسه‌های منبع تأییدشده", transcribed: "رونویسی‌شده از منبع", notOperational: "از نظر عملیاتی تأیید نشده", publication: "وضعیت انتشار", bookable: "وضعیت فعلی رزروپذیری",
    unknown: "نامشخص", yes: "بله", no: "خیر", none: "موردی ثبت نشده", unmatched: "پیش‌نویس‌های بدون تطبیق", noSourceMatch: "تطبیقی با واردات منبع ندارد",
    tariffs: "منابع نرخ چاپ‌شده", amount: "مبلغ منبع", currency: "ارز", tariffReview: "وضعیت بازبینی منبع", pricingUnit: "واحد قیمت‌گذاری", transactions: "پذیرش تراکنش",
    informational: "صرفاً اطلاعات منبع", notPublished: "منتشرنشده", published: "منتشرشده", unconfirmed: "تأییدنشده", pricingUnitConfirmed: "واحد قیمت‌گذاری تأییدشده", eligible: "مجاز", notEligible: "غیرمجاز",
    stateUnknown: "وضعیت نامشخص", match: "منطبق", conflict: "ناسازگار", sourceUnavailable: "مقدار منبع موجود نیست", active: "فعال", archived: "بایگانی‌شده", promoted: "ارتقایافته",
    sourceExceptions: "موارد نیازمند بررسی منبع", categoryConflicts: "ناسازگاری دسته‌بندی", floorConflicts: "ناسازگاری طبقه",
    readyAdults: "مقدار بزرگسال آمادهٔ انتقال", readyChildren: "مقدار کودک آمادهٔ انتقال", readyToPrefill: "آمادهٔ انتقال", bedsReview: "ترکیب تخت نیازمند بررسی دستی",
    sourceCandidate: "منتقل‌شده؛ نیازمند بررسی مدیر", requiresReview: "نیازمند بررسی", existingPreserved: "مقدار قبلی حفظ شده", managerConfirmed: "مقدار منبع تأییدشده توسط مدیر", managerProvided: "مقدار واردشده توسط مدیر",
    capacityMappingDetails: "وضعیت‌های تطبیق ظرفیت", sourceUnavailableState: "مقدار منبع موجود نیست", sourceReviewRequired: "مقدار منبع نیازمند بررسی", existingReviewRequired: "مقدار قبلی نیازمند بررسی",
    occupancyReview: "ظرفیت کل بدون منبع قطعی", tariffUnitReview: "نرخ بدون واحد قیمت‌گذاری تأییدشده", tariffTransactionsBlocked: "نرخ غیرمجاز برای تراکنش",
    capacityActions: "این اقدامات فقط فیلدهای بزرگسال و کودکِ ثبت‌شده در پیش‌نویس را تغییر می‌دهند؛ ظرفیت عملیاتی یا امکان رزرو را تأیید نمی‌کنند.",
    compatibleReadOnly: "بخشی از جزئیات یا اقدامات بررسی منبع در این محیط در دسترس نیست. اطلاعات معتبر منبع قابل مشاهده است و برای مقدارهای ناموجود فرضی ساخته نمی‌شود.",
    migrationRequired: "اقدامات تطبیق ظرفیت تا اعمال به‌روزرسانی داده‌های موردنیاز هتل در دسترس نیست. اطلاعات منبع فقط خواندنی باقی می‌ماند.",
    migrationAction: "اقدامات تطبیق ظرفیت موقتاً در دسترس نیست؛ به‌روزرسانی داده‌های موردنیاز هتل هنوز اعمال نشده است.",
    summaryUnavailable: "خلاصهٔ کامل موارد بررسی منبع در دسترس نیست.", mappingUnavailable: "کنترل‌های تطبیق ظرفیت برای این پاسخ بررسی منبع در دسترس نیست.",
    countsUnavailable: "تعدادهای خلاصهٔ منبع در دسترس نیست.",
    applyCandidates: "انتقال مقدارهای مجاز به پیش‌نویس", confirmField: (field: string, value: number) => `تأیید ${field}: ${value}`,
    prefilled: "مقدارهای مجاز منبع به پیش‌نویس منتقل شد. پیش از تأیید نهایی آن‌ها را بررسی کنید.", confirmed: "این نامزد منبع به‌عنوان تأیید مدیر ثبت شد؛ عملیات یا رزرو را فعال نمی‌کند.",
    conflictAction: "پیش‌نویس یا منبع تغییر کرده است. پیش‌نویس و بررسی منبع در حال تازه‌سازی است؛ پیش از تلاش دوباره مقدارهای فعلی را بررسی کنید.", forbiddenAction: "اجازهٔ تغییر تطبیق منبع را ندارید.", failedAction: "به‌روزرسانی تطبیق منبع انجام نشد. پس از بررسی پیش‌نویس دوباره تلاش کنید.",
    adultsField: "بزرگسال", childrenField: "کودک", mappingState: "وضعیت فیلد پیش‌نویس", bedsManual: "نیازمند بررسی دستی", occupancyUnknown: "منبع قطعی ندارد", savingAction: "در حال به‌روزرسانی تطبیق منبع…",
  },
  ar: {
    open: "مراجعة بيانات المصدر المستوردة", close: "إخفاء مراجعة المصدر", title: "مراجعة سجل المصدر",
    intro: "هذه سجلات مصدر تمت مراجعتها، وليست تحققاً تشغيلياً. ولا تثبت المخزون أو السعة أو النشر أو صلاحية السعر للمعاملات أو أهلية الحجز.",
    loading: "جارٍ تحميل مراجعة المصدر…", failed: "تعذّر تحميل مراجعة المصدر.", forbidden: "ليس لديك إذن لعرض مراجعة المصدر هذه.", retry: "إعادة محاولة تحميل مراجعة المصدر",
    counts: (units: number, matched: number, unmatched: number, tariffs: number) => `${units} وحدات مصدر · ${matched} مطابقات دقيقة · ${unmatched} مسودات غير مطابقة · ${tariffs} أسعار`,
    sourceCode: "رمز المصدر", category: "فئة المصدر", categoryFa: "الفئة كما سُجلت (بالفارسية)", kind: "النوع كما كُتب", floor: "الطابق كما كُتب",
    capacity: "السعة كما كُتبت", adults: "بالغون", children: "أطفال", extraPersons: "أشخاص إضافيون", beds: "ترتيب الأسرّة كما قُرئ",
    area: "المساحة كما قُرئت (م²)", light: "النافذة أو الضوء الطبيعي كما كُتب", westernToilet: "المرحاض الغربي كما كُتب", extraService: "الخدمة الإضافية كما طُبعت",
    pages: "صفحات المصدر", physicalPage: "مادي", technicalPage: "فني", draft: "المسودة المطابقة", mapping: "مطابقة المسودة", draftState: "حالة المسودة",
    verification: "حالة مراجعة المصدر", reviewed: "تمت مراجعة المصدر", identifiersVerified: "تم التحقق من معرّفات المصدر", transcribed: "منقول من المصدر", notOperational: "لم يتم التحقق تشغيلياً", publication: "حالة النشر", bookable: "مؤشر قابلية الحجز الحالي",
    unknown: "غير معروف", yes: "نعم", no: "لا", none: "لا توجد بيانات مسجلة", unmatched: "المسودات غير المطابقة", noSourceMatch: "لا يوجد تطابق مع استيراد المصدر",
    tariffs: "مصادر الأسعار المطبوعة", amount: "مبلغ المصدر", currency: "العملة", tariffReview: "حالة مراجعة المصدر", pricingUnit: "وحدة التسعير", transactions: "أهلية المعاملات",
    informational: "معلومات المصدر فقط", notPublished: "غير منشور", published: "منشور", unconfirmed: "غير مؤكد", pricingUnitConfirmed: "وحدة التسعير مؤكدة", eligible: "مؤهل", notEligible: "غير مؤهل",
    stateUnknown: "الحالة غير معروفة", match: "مطابق", conflict: "تعارض", sourceUnavailable: "قيمة المصدر غير متاحة", active: "نشط", archived: "مؤرشف", promoted: "تمت ترقيته",
    sourceExceptions: "أولويات مراجعة المصدر", categoryConflicts: "تعارضات مطابقة الفئات", floorConflicts: "تعارضات مطابقة الطوابق",
    readyAdults: "قيم البالغين الجاهزة للنسخ", readyChildren: "قيم الأطفال الجاهزة للنسخ", readyToPrefill: "جاهز للنسخ", bedsReview: "ترتيبات الأسرّة التي تتطلب مراجعة يدوية",
    sourceCandidate: "نُسخت؛ تتطلب مراجعة المدير", requiresReview: "يتطلب مراجعة", existingPreserved: "تم الحفاظ على القيمة الحالية", managerConfirmed: "قيمة مصدر أكدها المدير", managerProvided: "قيمة أدخلها المدير",
    capacityMappingDetails: "حالات مطابقة السعة", sourceUnavailableState: "قيمة المصدر غير متاحة", sourceReviewRequired: "قيمة المصدر تحتاج إلى مراجعة", existingReviewRequired: "القيمة الحالية تحتاج إلى مراجعة",
    occupancyReview: "السعة الإجمالية بلا مصدر محدد", tariffUnitReview: "أسعار بلا وحدة تسعير مؤكدة", tariffTransactionsBlocked: "أسعار غير مؤهلة للمعاملات",
    capacityActions: "تؤثر إجراءات السعة على حقلي البالغين والأطفال الصريحين في المسودة فقط. ولا تؤكد السعة التشغيلية أو تتيح الحجز.",
    compatibleReadOnly: "بعض تفاصيل مراجعة المصدر أو إجراءاتها غير متاحة في هذه البيئة. تظل بيانات المصدر التي تم التحقق منها قابلة للعرض، ولا تُفترض القيم المفقودة.",
    migrationRequired: "إجراءات مطابقة السعة غير متاحة حتى تطبيق تحديث بيانات الفندق المطلوب. تظل بيانات المصدر للقراءة فقط.",
    migrationAction: "إجراءات مطابقة السعة غير متاحة مؤقتاً لأن تحديث بيانات الفندق المطلوب لم يُطبق بعد.",
    summaryUnavailable: "ملخص استثناءات المصدر الكامل غير متاح.", mappingUnavailable: "عناصر التحكم في مطابقة السعة غير متاحة لاستجابة مراجعة المصدر هذه.",
    countsUnavailable: "أعداد ملخص المصدر غير متاحة.",
    applyCandidates: "نسخ القيم المؤهلة إلى المسودة", confirmField: (field: string, value: number) => `تأكيد ${field}: ${value}`,
    prefilled: "نُسخت قيم المصدر المؤهلة إلى المسودة. راجعها قبل اعتبارها مؤكدة.", confirmed: "سُجلت قيمة المصدر كتأكيد من المدير. لا يؤدي ذلك إلى تفعيل التشغيل أو الحجز.",
    conflictAction: "تغيرت المسودة أو المصدر. يجري تحديث المسودة ومراجعة المصدر؛ تحقق من القيم الحالية قبل المحاولة مجدداً.", forbiddenAction: "ليس لديك إذن لتغيير مطابقات المصدر.", failedAction: "تعذر تحديث مطابقة المصدر. أعد المحاولة بعد مراجعة المسودة الحالية.",
    adultsField: "البالغون", childrenField: "الأطفال", mappingState: "حالة حقل المسودة", bedsManual: "تتطلب مراجعة يدوية", occupancyUnknown: "لا يوجد مصدر محدد", savingAction: "جارٍ تحديث مطابقة المصدر…",
  },
} as const;

function sourceReviewLabels(locale: string) {
  return locale === "en" || locale === "ar" ? sourceReviewCopy[locale] : sourceReviewCopy.fa;
}

function sourceReviewState(value: string, text: ReturnType<typeof sourceReviewLabels>) {
  if (value === "SOURCE_VALUE_UNAVAILABLE") return text.sourceUnavailable;
  if (value === "SOURCE_REVIEWED") return text.reviewed;
  if (value === "SOURCE_IDENTIFIERS_VERIFIED") return text.identifiersVerified;
  if (value === "SOURCE_TRANSCRIBED") return text.transcribed;
  if (value === "MATCH") return text.match;
  if (value === "CONFLICT") return text.conflict;
  if (value === "ACTIVE") return text.active;
  if (value === "ARCHIVED" || value === "ARCHIVED_DRAFT") return text.archived;
  if (value === "PROMOTED" || value === "PROMOTED_DRAFT") return text.promoted;
  if (value === "NOT_PUBLISHED") return text.notPublished;
  if (value === "PUBLISHED") return text.published;
  if (value === "UNCONFIRMED") return text.unconfirmed;
  if (value === "CONFIRMED") return text.pricingUnitConfirmed;
  if (value === "UNKNOWN") return text.stateUnknown;
  if (value === "READY_TO_PREFILL") return text.readyToPrefill;
  if (value === "SOURCE_CANDIDATE") return text.sourceCandidate;
  if (value === "SOURCE_VALUE_UNAVAILABLE") return text.sourceUnavailable;
  if (value === "SOURCE_VALUE_REQUIRES_REVIEW" || value === "EXISTING_VALUE_REQUIRES_REVIEW") return text.requiresReview;
  if (value === "EXISTING_VALUE_PRESERVED") return text.existingPreserved;
  if (value === "MANAGER_CONFIRMED") return text.managerConfirmed;
  if (value === "MANAGER_PROVIDED") return text.managerProvided;
  return value;
}

export function DraftSourceReviewPanel({ review, locale, actionsAvailable = false, busyDraftId = null, actionsBusy = false, notice = null, onAction }: {
  review: CompatibleSourceReview;
  locale: string;
  actionsAvailable?: boolean;
  busyDraftId?: string | null;
  actionsBusy?: boolean;
  notice?: SourceActionNotice | null;
  onAction?: (action: SourceActionRequest) => void;
}) {
  const text = sourceReviewLabels(locale);
  const value = (item: string | number | boolean | null | undefined) => item == null ? text.unknown : typeof item === "boolean" ? item ? text.yes : text.no : item;
  const stateText = (item: string) => sourceReviewState(item, text);
  const capacityLabel = (field: SourceCapacityField) => field === "maxAdults" ? text.adultsField : text.childrenField;
  const capacityStates = [
    ["READY_TO_PREFILL", text.readyToPrefill],
    ["SOURCE_CANDIDATE", text.sourceCandidate],
    ["SOURCE_VALUE_UNAVAILABLE", text.sourceUnavailableState],
    ["SOURCE_VALUE_REQUIRES_REVIEW", text.sourceReviewRequired],
    ["EXISTING_VALUE_REQUIRES_REVIEW", text.existingReviewRequired],
    ["EXISTING_VALUE_PRESERVED", text.existingPreserved],
    ["MANAGER_CONFIRMED", text.managerConfirmed],
    ["MANAGER_PROVIDED", text.managerProvided],
  ] as const;
  const exceptionItems = review.exceptions ? [
    [text.categoryConflicts, review.exceptions.categoryMappingConflicts],
    [text.floorConflicts, review.exceptions.floorMappingConflicts],
    [text.readyAdults, review.exceptions.capacityByField.maxAdults.READY_TO_PREFILL],
    [text.readyChildren, review.exceptions.capacityByField.maxChildren.READY_TO_PREFILL],
    [text.bedsReview, review.exceptions.bedsManualReview],
    [text.occupancyReview, review.exceptions.maxOccupancyWithoutDeterministicSource],
    [text.tariffUnitReview, review.exceptions.tariffsWithUnconfirmedPricingUnit],
    [text.tariffTransactionsBlocked, review.exceptions.tariffsNotTransactionEligible],
  ] as const : [];
  return <div className="space-y-4 rounded-lg border bg-background p-3" data-source-review-scope={`${review.scope.organizationId}:${review.scope.propertyId}`}>
    <div className="space-y-1">
      <h3 className="font-semibold">{text.title}</h3>
      <p className="text-sm text-muted-foreground">{text.intro}</p>
      {review.counts
        ? <p className="text-sm font-medium" role="status">{text.counts(review.counts.sourceUnitRecords, review.counts.matchedDrafts, review.counts.unmatchedDrafts, review.counts.sourceTariffs)}</p>
        : <p className="text-sm text-muted-foreground" role="status">{text.countsUnavailable}</p>}
    </div>
    <section className="space-y-2 rounded-md bg-muted/50 p-3" aria-labelledby="draft-source-exceptions-title">
      <h4 id="draft-source-exceptions-title" className="text-sm font-semibold">{text.sourceExceptions}</h4>
      {review.exceptions ? <>
        <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {exceptionItems.map(([label, count]) => <div key={label} className="flex items-baseline justify-between gap-3">
            <dt className="text-muted-foreground">{label}</dt><dd className="font-medium tabular-nums">{count}</dd>
          </div>)}
        </dl>
        <details className="rounded-md border bg-background p-2 text-sm">
        <summary className="cursor-pointer font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{text.capacityMappingDetails}</summary>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          {(["maxAdults", "maxChildren"] as const).map((field) => <section key={field} aria-label={capacityLabel(field)}>
            <h5 className="font-medium">{capacityLabel(field)}</h5>
            <dl className="mt-1 space-y-1">
              {capacityStates.map(([state, label]) => <div key={state} className="flex justify-between gap-3">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="font-medium tabular-nums">{review.exceptions.capacityByField[field][state]}</dd>
              </div>)}
            </dl>
          </section>)}
        </div>
        </details>
      </> : <p className="text-sm text-muted-foreground" role="status">{text.summaryUnavailable}</p>}
    </section>
    {!actionsAvailable && <p className="rounded-md border bg-muted/30 p-3 text-sm text-muted-foreground" role="status">{review.sourceFieldReviewStorage === "MIGRATION_REQUIRED" ? text.migrationRequired : text.compatibleReadOnly}</p>}
    {notice && <p role={notice.state === "failed" || notice.state === "forbidden" || notice.state === "conflict" || notice.state === "migration-required" ? "alert" : "status"} className="rounded-md border bg-background p-3 text-sm">
      {notice.state === "prefilled" ? text.prefilled : notice.state === "confirmed" ? text.confirmed : notice.state === "conflict" ? text.conflictAction : notice.state === "forbidden" ? text.forbiddenAction : notice.state === "migration-required" ? text.migrationAction : text.failedAction}
    </p>}
    <div className="space-y-3">
      {review.sourceUnits.map((unit) => <article key={unit.sourceCode} className="space-y-2 rounded-md border p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-medium"><span>{text.sourceCode}: </span><bdi>{unit.sourceCode}</bdi></h4>
          <span className="rounded-full bg-muted px-2 py-1 text-xs">{stateText(unit.provenance.verificationState)} · {text.notOperational}</span>
        </div>
        <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <div><dt className="text-muted-foreground">{text.category}</dt><dd><bdi>{value(unit.sourceFacts.categoryKey)}</bdi></dd></div>
          <div><dt className="text-muted-foreground">{text.categoryFa}</dt><dd>{value(unit.sourceFacts.categoryLabelFa)}</dd></div>
          <div><dt className="text-muted-foreground">{text.kind}</dt><dd>{value(unit.sourceFacts.kindAsWritten)}</dd></div>
          <div><dt className="text-muted-foreground">{text.floor}</dt><dd>{value(unit.sourceFacts.floorAsWritten)}</dd></div>
          <div><dt className="text-muted-foreground">{text.capacity}</dt><dd>{text.adults}: {value(unit.sourceFacts.capacityAsWritten.adults)} · {text.children}: {value(unit.sourceFacts.capacityAsWritten.children)} · {text.extraPersons}: {value(unit.sourceFacts.capacityAsWritten.extraPersons)}</dd></div>
          <div><dt className="text-muted-foreground">{text.beds}</dt><dd>{Object.entries(unit.sourceFacts.bedConfigurationAsRead).length
            ? Object.entries(unit.sourceFacts.bedConfigurationAsRead).map(([key, item]) => <span key={key} className="me-2 inline-block"><bdi>{key}</bdi>: <bdi>{value(item)}</bdi></span>)
            : text.unknown}</dd></div>
          <div><dt className="text-muted-foreground">{text.area}</dt><dd>{value(unit.sourceFacts.areaSquareMetersAsRead)}</dd></div>
          <div><dt className="text-muted-foreground">{text.light}</dt><dd>{value(unit.sourceFacts.windowOrNaturalLightAsWritten)}</dd></div>
          <div><dt className="text-muted-foreground">{text.westernToilet}</dt><dd>{value(unit.sourceFacts.westernToiletAsWritten)}</dd></div>
          <div><dt className="text-muted-foreground">{text.extraService}</dt><dd>{value(unit.sourceFacts.extraServiceAllowedAsPrinted)}</dd></div>
          <div><dt className="text-muted-foreground">{text.pages}</dt><dd>{text.physicalPage}: {value(unit.sourceFacts.sourcePages.physical)} · {text.technicalPage}: {value(unit.sourceFacts.sourcePages.technical)}</dd></div>
          <div><dt className="text-muted-foreground">{text.publication}</dt><dd>{stateText(unit.activationState.publicationState)} · {text.bookable}: {value(unit.activationState.bookable)}</dd></div>
        </dl>
      {unit.draft && <div className="space-y-2 break-words text-sm" aria-busy={busyDraftId === unit.draft.id}>
          <p>{text.draft}: <bdi>{unit.draft.category}</bdi> · {text.draftState}: {stateText(unit.draft.state)} · {text.mapping}: {text.category} {stateText(unit.draft.categoryMapping)}, {text.floor} {stateText(unit.draft.floorMapping)}</p>
          {unit.draft.sourceFieldMappings ? <dl className="grid gap-2 sm:grid-cols-2">
            {(["maxAdults", "maxChildren"] as const).map((field) => {
              const mapping = unit.draft!.sourceFieldMappings![field];
              const label = capacityLabel(field);
              return <div key={field} className="rounded-md border p-2">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span>{text.sourceCode}: <bdi>{value(mapping.sourceValue)}</bdi></span>
                  <span>· {text.draft}: <bdi>{value(mapping.draftValue)}</bdi></span>
                  <span>· {text.mappingState}: {stateText(mapping.state)}</span>
                </dd>
                {actionsAvailable && unit.draft.version !== undefined && unit.draft.sourceFieldMappings && mapping.canConfirm && onAction && mapping.sourceValue !== null && <Button type="button" variant="outline" size="sm" className="mt-2" disabled={actionsBusy || busyDraftId === unit.draft.id}
                  onClick={() => onAction({ kind: "confirm", draft: unit.draft as SourceDraft, field })}>
                  {text.confirmField(label, mapping.sourceValue)}
                </Button>}
              </div>;
            })}
          </dl> : <p className="text-muted-foreground" role="status">{text.mappingUnavailable}</p>}
          {unit.draft.sourceFieldMappings?.beds === "MANUAL_REVIEW_REQUIRED" && <p className="text-muted-foreground">{text.beds}: {text.bedsManual}</p>}
          {unit.draft.sourceFieldMappings?.maxOccupancy === "NO_DETERMINISTIC_SOURCE" && <p className="text-muted-foreground">{text.capacity}: {text.occupancyUnknown}</p>}
          {actionsAvailable && unit.draft.version !== undefined && unit.draft.sourceFieldMappings && (unit.draft.sourceFieldMappings.maxAdults.canPrefill || unit.draft.sourceFieldMappings.maxChildren.canPrefill) && onAction && <div className="space-y-2">
            <Button type="button" variant="outline" size="sm" disabled={actionsBusy || busyDraftId === unit.draft.id}
              onClick={() => onAction({ kind: "prefill", draft: unit.draft as SourceDraft })}>{text.applyCandidates}</Button>
            <p className="text-xs text-muted-foreground">{text.capacityActions}</p>
          </div>}
          {busyDraftId === unit.draft.id && <p role="status" className="text-xs text-muted-foreground">{text.savingAction}</p>}
        </div>}
      </article>)}
      {(review.unmatchedDrafts?.length ?? 0) > 0 && <section className="space-y-2" aria-labelledby="draft-source-unmatched-title">
        <h4 id="draft-source-unmatched-title" className="font-medium">{text.unmatched}</h4>
        <ul className="divide-y rounded-md border">
          {review.unmatchedDrafts?.map((draft) => <li key={draft.id} className="flex flex-wrap justify-between gap-2 p-2 text-sm">
            <span><bdi>{draft.temporaryCode}</bdi> · {draft.category} · {text.floor}: {value(draft.floor)}</span>
            <span>{stateText(draft.state)} · {text.noSourceMatch}</span>
          </li>)}
        </ul>
      </section>}
      {(review.tariffs?.length ?? 0) > 0 && <section className="space-y-2" aria-labelledby="draft-source-tariffs-title">
        <h4 id="draft-source-tariffs-title" className="font-medium">{text.tariffs}</h4>
        <ul className="divide-y rounded-md border">
          {review.tariffs?.map((tariff, index) => <li key={`${tariff.sourceCategory}:${index}`} className="space-y-1 p-2 text-sm">
            <p><bdi>{tariff.sourceCategory}</bdi> · {text.amount}: <bdi>{tariff.amountIrr}</bdi> <bdi>{tariff.currency}</bdi> · {text.informational}</p>
            <p className="text-muted-foreground">{text.tariffReview}: {stateText(tariff.verificationState)} · {text.publication}: {stateText(tariff.activationState.publicationState)} · {text.pricingUnit}: {stateText(tariff.activationState.pricingUnitState)} · {text.transactions}: {tariff.activationState.transactionEligible ? text.eligible : text.notEligible}</p>
          </li>)}
        </ul>
      </section>}
    </div>
  </div>;
}

export function hotelDraftLabels(locale: string) {
  return { ...(locale === "en" || locale === "ar" ? labels[locale] : labels.fa), ...promotionLabels(locale) };
}

const occupancyFields = ["estimatedMinGuests", "estimatedMaxGuests", "maxAdults", "maxChildren", "maxOccupancy"] as const;
type OccupancyField = typeof occupancyFields[number];
type Draft = Record<OccupancyField, number | null> & {
  id: string;
  version: number;
  temporaryCode: string;
  category: string;
  floor: string | null;
  layout: string | null;
  description: string | null;
  beds: Array<{ type: string; count: number }> | null;
  promotedRoomId: string | null;
  promotedAt: string | null;
};

type Form = Record<OccupancyField, string> & {
  temporaryCode: string;
  category: string;
  floor: string;
  layout: string;
  description: string;
  beds: Array<{ key: number; type: string; count: string }>;
};

function toForm(draft?: Draft): Form {
  return {
    temporaryCode: draft?.temporaryCode ?? "",
    category: draft?.category ?? "",
    floor: draft?.floor ?? "",
    layout: draft?.layout ?? "",
    description: draft?.description ?? "",
    estimatedMinGuests: String(draft?.estimatedMinGuests ?? ""),
    estimatedMaxGuests: String(draft?.estimatedMaxGuests ?? ""),
    maxAdults: String(draft?.maxAdults ?? ""),
    maxChildren: String(draft?.maxChildren ?? ""),
    maxOccupancy: String(draft?.maxOccupancy ?? ""),
    beds: draft?.beds?.map((bed, key) => ({ ...bed, key, count: String(bed.count) })) ?? [],
  };
}

function toPayload(form: Form) {
  const count = (value: string) => value === "" ? null : Number(value);
  return {
    temporaryCode: form.temporaryCode.trim(),
    category: form.category.trim(),
    floor: form.floor.trim() || null,
    layout: form.layout.trim() || null,
    description: form.description.trim() || null,
    estimatedMinGuests: count(form.estimatedMinGuests),
    estimatedMaxGuests: count(form.estimatedMaxGuests),
    maxAdults: count(form.maxAdults),
    maxChildren: count(form.maxChildren),
    maxOccupancy: count(form.maxOccupancy),
    beds: form.beds.length ? form.beds.map(({ type, count }) => ({ type: type.trim(), count: Number(count) })) : null,
  };
}

export function HotelDraftAccommodations({ organizationId, propertyId, locale, sourceReviewOnly = false }: {
  organizationId: string;
  propertyId: string;
  locale: string;
  sourceReviewOnly?: boolean;
}) {
  const text = useMemo(() => hotelDraftLabels(locale), [locale]);
  const endpoint = `/api/organizations/${encodeURIComponent(organizationId)}/hotels/${encodeURIComponent(propertyId)}/draft-accommodations`;
  const sourceReviewEndpoint = `${endpoint}/source-review`;
  const operationsEndpoint = `/api/organizations/${encodeURIComponent(organizationId)}/hotels/${encodeURIComponent(propertyId)}/operations`;
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [reload, setReload] = useState(0);
  const [editor, setEditor] = useState<{ draft: Draft | null; form: Form } | null>(null);
  const [archive, setArchive] = useState<Draft | null>(null);
  const [promotionDraft, setPromotionDraft] = useState<Draft | null>(null);
  const [promotionRoomTypes, setPromotionRoomTypes] = useState<PromotionRoomType[] | null>(null);
  const [promotionLoading, setPromotionLoading] = useState(false);
  const [promotionError, setPromotionError] = useState(false);
  const [promotedRoomCodes, setPromotedRoomCodes] = useState<Record<string, string>>({});
  const [promotionRoomTypeId, setPromotionRoomTypeId] = useState("");
  const [physicalRoomCode, setPhysicalRoomCode] = useState("");
  const [confirmPhysicalRoomCode, setConfirmPhysicalRoomCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean; conflict?: boolean } | null>(null);
  const [search, setSearch] = useState("");
  const [sourceReviewOpen, setSourceReviewOpen] = useState(sourceReviewOnly);
  const [sourceReview, setSourceReview] = useState<CompatibleSourceReview | null>(null);
  const [sourceReviewActionsAvailable, setSourceReviewActionsAvailable] = useState(false);
  const [sourceReviewError, setSourceReviewError] = useState<"forbidden" | "unavailable" | null>(null);
  const [sourceReviewLoading, setSourceReviewLoading] = useState(false);
  const [sourceReviewRetry, setSourceReviewRetry] = useState(0);
  const [sourceActionBusyDraftId, setSourceActionBusyDraftId] = useState<string | null>(null);
  const [sourceActionNotice, setSourceActionNotice] = useState<SourceActionNotice | null>(null);

  useEffect(() => {
    if (sourceReviewOnly) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(endpoint, { cache: "no-store", signal: controller.signal });
        if (!response.ok) {
          if (!controller.signal.aborted) {
            setLoadError(response.status === 401 || response.status === 403 ? text.forbidden : text.unavailable);
          }
          return;
        }
        const result: { drafts: Draft[] } = await response.json();
        if (!controller.signal.aborted) setDrafts(result.drafts);
      } catch {
        if (!controller.signal.aborted) setLoadError(text.unavailable);
      }
    }
    void load();
    return () => controller.abort();
  }, [endpoint, reload, text, sourceReviewOnly]);

  useEffect(() => {
    if (!sourceReviewOpen || sourceReview) return;
    const controller = new AbortController();
    async function loadSourceReview() {
      setSourceReviewLoading(true);
      setSourceReviewError(null);
      try {
        const response = await fetch(sourceReviewEndpoint, { cache: "no-store", signal: controller.signal });
        if (!response.ok) {
          if (!controller.signal.aborted) setSourceReviewError(response.status === 401 || response.status === 403 ? "forbidden" : "unavailable");
          return;
        }
        const envelope: unknown = await response.json();
        const parsed = validateSourceReviewResponse(isRecord(envelope) ? envelope.review : undefined, organizationId, propertyId);
        if (!parsed) {
          throw new Error("Source review scope mismatch");
        }
        if (!controller.signal.aborted) {
          setSourceReview(parsed.review);
          setSourceReviewActionsAvailable(parsed.actionsAvailable);
        }
      } catch {
        if (!controller.signal.aborted) setSourceReviewError("unavailable");
      } finally {
        if (!controller.signal.aborted) setSourceReviewLoading(false);
      }
    }
    void loadSourceReview();
    return () => controller.abort();
  }, [organizationId, propertyId, sourceReviewEndpoint, sourceReviewOpen, sourceReview, sourceReviewRetry]);

  function refreshSourceReview() {
    setSourceReview(null);
    setSourceReviewActionsAvailable(false);
    setSourceReviewError(null);
    setSourceReviewRetry((attempt) => attempt + 1);
  }

  async function updateSourceMapping(action: SourceActionRequest) {
    if (busy || sourceActionBusyDraftId) return;
    const draftId = action.draft.id;
    const actionPath = action.kind === "prefill" ? "source-prefill" : "source-confirmation";
    const body = action.kind === "prefill"
      ? { version: action.draft.version }
      : { version: action.draft.version, fields: [action.field] };
    const url = `${endpoint}/${encodeURIComponent(draftId)}/${actionPath}`;
    setBusy(true);
    setSourceActionBusyDraftId(draftId);
    setSourceActionNotice(null);
    try {
      const response = await fetch(url, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        let errorCode: string | undefined;
        try {
          const errorBody: unknown = await response.json();
          if (isRecord(errorBody) && typeof errorBody.code === "string") errorCode = errorBody.code;
        } catch { /* Older handlers may return an empty or non-JSON error body. */ }
        const state = sourceActionFailureState(response.status, errorCode);
        setSourceActionNotice({ draftId, state });
        if (state === "conflict") {
          setDrafts(null);
          setLoadError("");
          setReload((attempt) => attempt + 1);
          refreshSourceReview();
        } else if (state === "migration-required") {
          refreshSourceReview();
        }
        return;
      }
      const result = await response.json() as { draft?: Draft };
      if (!result.draft || result.draft.id !== draftId) throw new Error("Source action draft mismatch");
      setDrafts((current) => current?.map((draft) => draft.id === result.draft!.id ? result.draft! : draft) ?? null);
      setSourceActionNotice({ draftId, state: action.kind === "prefill" ? "prefilled" : "confirmed" });
      refreshSourceReview();
    } catch {
      setSourceActionNotice({ draftId, state: "failed" });
    } finally {
      setSourceActionBusyDraftId(null);
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!promotionDraft) return;
    const controller = new AbortController();
    async function loadRoomTypes() {
      setPromotionLoading(true);
      setPromotionError(false);
      setPromotionRoomTypes(null);
      const from = new Date();
      from.setUTCHours(0, 0, 0, 0);
      const to = new Date(from);
      to.setUTCDate(to.getUTCDate() + 1);
      const query = new URLSearchParams({ from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) });
      try {
        const response = await fetch(`${operationsEndpoint}?${query}`, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("room type request failed");
        const result: { roomTypes: PromotionRoomType[] } = await response.json();
        if (!controller.signal.aborted) {
          setPromotionRoomTypes(result.roomTypes);
          setPromotionRoomTypeId("");
        }
      } catch {
        if (!controller.signal.aborted) setPromotionError(true);
      } finally {
        if (!controller.signal.aborted) setPromotionLoading(false);
      }
    }
    void loadRoomTypes();
    return () => controller.abort();
  }, [operationsEndpoint, promotionDraft, text]);

  function openEditor(draft?: Draft) {
    setArchive(null);
    setMessage(null);
    setEditor({ draft: draft ?? null, form: toForm(draft) });
  }

  function updateForm<K extends keyof Form>(key: K, value: Form[K]) {
    setEditor((current) => current && { ...current, form: { ...current.form, [key]: value } });
  }

  function reloadDrafts() {
    setEditor(null);
    setArchive(null);
    setPromotionDraft(null);
    setMessage(null);
    setDrafts(null);
    setLoadError("");
    setSourceActionNotice(null);
    setReload((current) => current + 1);
    refreshSourceReview();
  }

  async function mutate(url: string, method: "POST" | "PATCH", data: unknown, mode: "draft" | "archive" | "promotion" = "draft") {
    if (sourceActionBusyDraftId) return;
    setBusy(true);
    setMessage(null);
    try {
      const response = mode === "promotion"
        ? await requestDraftPromotion(url, data as ReturnType<typeof promotionPayload>)
        : await (async () => {
          const raw = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
          return { ok: raw.ok, status: raw.status, body: raw.ok ? await raw.json() as { draft: Draft } : null };
        })();
      if (!response.ok || !response.body) {
        const statusMessage = promotionMessageForStatus(response.status, text);
        if (statusMessage.conflict) {
          reloadDrafts();
          setMessage(statusMessage);
        } else {
          setMessage(statusMessage);
        }
        return;
      }
      if (mode === "promotion") {
        completeDraftPromotion(response.body as { draft: Draft; room: { id: string; code: string } }, text, {
          rememberRoomCode: (draftId, roomCode) => setPromotedRoomCodes((current) => ({ ...current, [draftId]: roomCode })),
          refreshDrafts: () => {
            setPromotionDraft(null);
            setPromotionRoomTypes(null);
            setEditor(null);
            setArchive(null);
            setDrafts(null);
            setLoadError("");
            setReload((current) => current + 1);
            setSourceActionNotice(null);
            refreshSourceReview();
          },
          notify: (message) => setMessage({ text: message }),
        });
        return;
      }
      const { draft } = response.body as { draft: Draft };
      setDrafts((current) => {
        const remaining = (current ?? []).filter((item) => item.id !== draft.id);
        return mode === "archive" ? remaining : [...remaining, draft].sort((a, b) => a.temporaryCode.localeCompare(b.temporaryCode, locale));
      });
      setEditor(null);
      setArchive(null);
      setSourceActionNotice(null);
      refreshSourceReview();
      setMessage({ text: mode === "archive" ? text.archived : text.saved });
    } catch {
      setMessage({ text: text.failed, error: true });
    } finally {
      setBusy(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || busy) return;
    const { draft, form } = editor;
    const data = toPayload(form);
    if ((data.estimatedMinGuests === null) !== (data.estimatedMaxGuests === null)
      || (data.estimatedMinGuests !== null && data.estimatedMaxGuests !== null && data.estimatedMinGuests > data.estimatedMaxGuests)
      || (data.maxOccupancy !== null && data.maxOccupancy < Math.max(data.maxAdults ?? 0, data.maxChildren ?? 0))) {
      setMessage({ text: text.invalid, error: true });
      return;
    }
    void (draft
      ? mutate(`${endpoint}/${encodeURIComponent(draft.id)}`, "PATCH", { ...data, version: draft.version })
      : mutate(endpoint, "POST", data));
  }

  function openPromotion(draft: Draft) {
    setEditor(null);
    setArchive(null);
    setMessage(null);
    setPromotionDraft(draft);
    setPromotionRoomTypeId("");
    setPhysicalRoomCode("");
    setConfirmPhysicalRoomCode(false);
  }

  function promote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!promotionDraft || busy) return;
    const payload = promotionPayload(promotionDraft.version, promotionRoomTypeId, physicalRoomCode, confirmPhysicalRoomCode);
    if (!payload) {
      setMessage({ text: text.roomCodeRequired, error: true });
      return;
    }
    void mutate(`${endpoint}/${encodeURIComponent(promotionDraft.id)}/promote`, "POST", payload, "promotion");
  }

  const form = editor?.form;
  const pendingCount = drafts?.filter((draft) => !draft.promotedRoomId).length ?? 0;
  const promotedCount = drafts?.length ? drafts.length - pendingCount : 0;
  const query = search.trim().toLowerCase();
  const visibleDrafts = drafts?.filter((draft) => draft.id === archive?.id || `${draft.temporaryCode} ${draft.category}`.toLowerCase().includes(query)) ?? [];
  const displayFact = (value: number | null) => value === null ? text.unknown : value;
  const sourceText = sourceReviewLabels(locale);
  const scopedSourceReview = sourceReview?.scope.organizationId === organizationId && sourceReview.scope.propertyId === propertyId
    ? sourceReview
    : null;
  return (
    <section id="hotel-draft-accommodations" dir={locale === "en" ? "ltr" : "rtl"} className="scroll-mt-24 space-y-4 rounded-xl border bg-card p-4" aria-labelledby={!sourceReviewOnly ? "hotel-draft-accommodations-title" : undefined} aria-label={sourceReviewOnly ? sourceText.open : undefined}>
      {!sourceReviewOnly ? <>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="hotel-draft-accommodations-title" className="text-lg font-semibold">{text.title}</h2>
          {drafts && !editor && !archive && !promotionDraft && <Button type="button" disabled={busy} onClick={() => openEditor()}>{text.create}</Button>}
        </div>
        <p className="rounded-md bg-muted p-3 text-sm">{text.warning}</p>
      </> : null}
      <div className="space-y-3">
        {!sourceReviewOnly ? <Button type="button" variant="outline" aria-expanded={sourceReviewOpen} aria-controls="hotel-draft-source-review" disabled={busy} onClick={() => setSourceReviewOpen((open) => !open)}>
          {sourceReviewOpen ? sourceText.close : sourceText.open}
        </Button> : null}
        <div id="hotel-draft-source-review" className="space-y-3" hidden={!sourceReviewOpen}>
          {sourceReviewLoading && !sourceReview && <p role="status" className="text-sm">{sourceText.loading}</p>}
          {sourceReviewError && <div className="flex flex-wrap items-center gap-2">
            <p role="alert" className="text-sm text-destructive">{sourceReviewError === "forbidden" ? sourceText.forbidden : sourceText.failed}</p>
            <Button type="button" variant="outline" size="sm" disabled={sourceReviewLoading} onClick={() => {
              setSourceReview(null);
              setSourceReviewError(null);
              setSourceReviewRetry((attempt) => attempt + 1);
            }}>{sourceText.retry}</Button>
          </div>}
          {scopedSourceReview && <DraftSourceReviewPanel
            review={scopedSourceReview}
            locale={locale}
            actionsAvailable={sourceReviewActionsAvailable}
            actionsBusy={busy}
            busyDraftId={sourceActionBusyDraftId}
            notice={sourceActionNotice && scopedSourceReview.sourceUnits.some((unit) => unit.draft?.id === sourceActionNotice.draftId) ? sourceActionNotice : null}
            onAction={(action) => { void updateSourceMapping(action); }}
          />}
        </div>
      </div>
      {!sourceReviewOnly ? <>
      {drafts && <>
        <p className="text-sm font-medium" role="status">{text.counts(pendingCount, promotedCount)}</p>
        <label className="block space-y-1 text-sm"><span>{text.search}</span>
          <Input type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
        </label>
      </>}
      {loadError && <div className="space-y-2"><p role="alert" className="text-sm text-destructive">{loadError}</p>
        <Button type="button" variant="outline" onClick={reloadDrafts}>{text.retry}</Button></div>}
      {!drafts && !loadError && <p role="status" className="text-sm">{text.loading}</p>}
      {message && <div className="space-y-2">
        <p role={message.error ? "alert" : "status"} className={message.error ? "text-sm text-destructive" : "text-sm"}>{message.text}</p>
        {message.conflict && <Button type="button" variant="outline" onClick={reloadDrafts}>{text.retry}</Button>}
      </div>}
      {drafts?.length === 0 && <p className="text-sm text-muted-foreground">{text.empty}</p>}
      {form && <form onSubmit={save} className="rounded-md border p-3">
        <fieldset className="grid gap-3 sm:grid-cols-2" disabled={busy}>
          <legend className="mb-2 font-medium">{editor.draft ? <>{text.edit} · <bdi>{editor.draft.temporaryCode}</bdi></> : text.create}</legend>
          <p className="text-sm text-muted-foreground sm:col-span-2">{text.leaveBlank}</p>
          {([
            ["temporaryCode", 80, true], ["category", 100, true], ["floor", 80, false], ["layout", 500, false],
          ] as const).map(([key, maxLength, required]) => <label key={key} className="space-y-1 text-sm">
            <span>{text[key]}</span><Input value={form[key]} onChange={(event) => updateForm(key, event.target.value)} maxLength={maxLength} required={required} />
          </label>)}
          <label className="space-y-1 text-sm sm:col-span-2">
            <span>{text.description}</span><Textarea value={form.description} maxLength={4000} onChange={(event) => updateForm("description", event.target.value)} />
          </label>
          {occupancyFields.map((key) => <label key={key} className="space-y-1 text-sm">
            <span>{text[key]}</span><Input type="number" min={key === "maxChildren" ? 0 : 1} max={100} placeholder={text.unknown} value={form[key]} onChange={(event) => updateForm(key, event.target.value)} />
          </label>)}
          <fieldset className="space-y-2 sm:col-span-2">
            <legend className="text-sm font-medium">{text.beds}</legend>
            {!form.beds.length && <p className="text-sm text-muted-foreground">{text.unknown}</p>}
            {form.beds.map((bed) => <div key={bed.key} className="flex flex-wrap items-end gap-2">
              <label className="min-w-32 flex-1 space-y-1 text-sm"><span>{text.bedType}</span>
                <Input value={bed.type} maxLength={80} required onChange={(event) => updateForm("beds", form.beds.map((item) => item.key === bed.key ? { ...item, type: event.target.value } : item))} />
              </label>
              <label className="w-24 space-y-1 text-sm"><span>{text.bedCount}</span>
                <Input type="number" min={1} max={100} value={bed.count} required onChange={(event) => updateForm("beds", form.beds.map((item) => item.key === bed.key ? { ...item, count: event.target.value } : item))} />
              </label>
              <Button type="button" variant="ghost" onClick={() => updateForm("beds", form.beds.filter((item) => item.key !== bed.key))}>{text.removeBed}</Button>
            </div>)}
            <Button type="button" variant="outline" disabled={form.beds.length >= 20} onClick={() => updateForm("beds", [...form.beds, {
              key: (form.beds.at(-1)?.key ?? -1) + 1, type: "", count: "",
            }])}>{text.addBed}</Button>
          </fieldset>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button type="submit">{text.save}</Button>
            <Button type="button" variant="outline" onClick={() => { setEditor(null); setMessage(null); }}>{text.cancel}</Button>
          </div>
        </fieldset>
      </form>}
      {promotionDraft && <DraftPromotionForm text={text} cancelLabel={text.cancel} temporaryCode={promotionDraft.temporaryCode} roomTypes={promotionRoomTypes}
        loading={promotionLoading} loadError={promotionError} roomTypeId={promotionRoomTypeId} physicalRoomCode={physicalRoomCode}
        confirmed={confirmPhysicalRoomCode} busy={busy} onRoomType={setPromotionRoomTypeId} onCode={setPhysicalRoomCode}
        onConfirmation={setConfirmPhysicalRoomCode} onSubmit={promote} onCancel={() => { setPromotionDraft(null); setPromotionRoomTypes(null); setMessage(null); }} />}
      {!!drafts?.length && (visibleDrafts.length ? <ul className="divide-y rounded-md border">
        {visibleDrafts.map((draft) => <li key={draft.id} className="space-y-2 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 break-words"><bdi className="font-medium">{draft.temporaryCode}</bdi> · {draft.category}</div>
            <DraftPromotionStatus text={text} promotedRoomId={draft.promotedRoomId} promotedAt={draft.promotedAt} roomCode={promotedRoomCodes[draft.id]} />
            {draftActionsEnabled(draft.promotedRoomId) && <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" disabled={busy || !!editor || !!archive || !!promotionDraft} onClick={() => openEditor(draft)}>{text.edit}</Button>
              <Button type="button" variant="ghost" size="sm" disabled={busy || !!editor || !!archive || !!promotionDraft} onClick={() => { setArchive(draft); setMessage(null); }}>{text.archive}</Button>
              <Button type="button" variant="outline" size="sm" disabled={busy || !!editor || !!archive || !!promotionDraft} onClick={() => openPromotion(draft)}>{text.promote}</Button>
            </div>}
          </div>
          <p className="text-sm text-muted-foreground">
            {text.facts}: {text.adults} {displayFact(draft.maxAdults)} · {text.children} {displayFact(draft.maxChildren)} · {text.total} {displayFact(draft.maxOccupancy)} · {text.beds}: {draft.beds?.length ? draft.beds.map((bed) => `${bed.type} × ${bed.count}`).join(", ") : text.unknown}
          </p>
          {(draft.estimatedMinGuests !== null || draft.estimatedMaxGuests !== null) && <p className="text-sm text-muted-foreground">
            {text.estimates}: {displayFact(draft.estimatedMinGuests)}–{displayFact(draft.estimatedMaxGuests)}
          </p>}
          {draft.description && <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{draft.description}</p>}
          {archive?.id === draft.id && <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-medium">{text.confirmArchive}</p>
            <Button type="button" variant="destructive" size="sm" disabled={busy} onClick={() => {
              void mutate(`${endpoint}/${encodeURIComponent(draft.id)}/archive`, "POST", { version: draft.version }, "archive");
            }}>{text.archive}</Button>
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => { setArchive(null); setMessage(null); }}>{text.cancel}</Button>
          </div>}
        </li>)}
      </ul> : <p className="text-sm text-muted-foreground">{text.noMatches}</p>)}
      {!!drafts?.length && <p className="text-xs text-muted-foreground">{text.promotionCaveat}</p>}
      </> : null}
    </section>
  );
}
