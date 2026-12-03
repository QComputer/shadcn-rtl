export type HotelAccommodationCategory = {
  id: string;
  key: string | null;
  kind: "STANDARD" | "CUSTOM";
  labels: { fa: string; en: string; ar: string };
  sortOrder: number;
  isActive: boolean;
  archivedAt: string | null;
  version: number;
  assignedUnitTypeCount: number;
  permittedActions: { rename: boolean; reorder: boolean; archive: boolean; assign: boolean };
};

const localeKeys = ["fa", "en", "ar"] as const;

/** Fail closed on malformed or cross-organization category catalogs. */
export function parseHotelAccommodationCategories(payload: unknown, expectedOrganizationId: string, expectedPropertyId: string): HotelAccommodationCategory[] | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const envelope = payload as { contractVersion?: unknown; scope?: { organizationId?: unknown; propertyId?: unknown }; items?: unknown };
  if (envelope.contractVersion !== 1 || envelope.scope?.organizationId !== expectedOrganizationId || envelope.scope?.propertyId !== expectedPropertyId || !Array.isArray(envelope.items) || envelope.items.length > 500) return null;
  const parsed: HotelAccommodationCategory[] = [];

  for (const candidate of envelope.items) {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return null;
    const item = candidate as Record<string, unknown>;
    const labels = item.labels;
    const permittedActions = item.permittedActions;
    if (typeof item.id !== "string" || !item.id.trim() || item.id.length > 128) return null;
    if (item.key !== null && (typeof item.key !== "string" || !item.key.trim() || item.key.length > 100)) return null;
    if (item.kind !== "STANDARD" && item.kind !== "CUSTOM") return null;
    if (item.kind === "STANDARD" && typeof item.key !== "string") return null;
    if (item.kind === "CUSTOM" && item.key !== null) return null;
    if (!Number.isSafeInteger(item.sortOrder) || (item.sortOrder as number) < 0 || !Number.isSafeInteger(item.version) || (item.version as number) < 1) return null;
    if (typeof item.isActive !== "boolean" || !(item.archivedAt === null || typeof item.archivedAt === "string")) return null;
    if (!Number.isSafeInteger(item.assignedUnitTypeCount) || (item.assignedUnitTypeCount as number) < 0) return null;
    if (!labels || typeof labels !== "object" || Array.isArray(labels)) return null;
    const localized = labels as Record<string, unknown>;
    if (localeKeys.some((locale) => typeof localized[locale] !== "string" || !localized[locale]?.trim())) return null;
    if (!permittedActions || typeof permittedActions !== "object" || Array.isArray(permittedActions)) return null;
    const actions = permittedActions as Record<string, unknown>;
    if (["rename", "reorder", "archive", "assign"].some((action) => typeof actions[action] !== "boolean")) return null;
    parsed.push({
      id: item.id,
      key: item.key as string | null,
      kind: item.kind,
      labels: { fa: localized.fa as string, en: localized.en as string, ar: localized.ar as string },
      sortOrder: item.sortOrder as number,
      isActive: item.isActive,
      archivedAt: item.archivedAt as string | null,
      version: item.version as number,
      assignedUnitTypeCount: item.assignedUnitTypeCount as number,
      permittedActions: {
        rename: actions.rename as boolean,
        reorder: actions.reorder as boolean,
        archive: actions.archive as boolean,
        assign: actions.assign as boolean,
      },
    });
  }
  return parsed;
}

/** Build a readable lowercase identifier and avoid loaded property-local collisions. */
export function suggestUniqueUnitTypeSlug(name: string, existingSlugs: readonly string[]): string {
  const base = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "") || "unit-type";
  const used = new Set(existingSlugs.map((slug) => slug.toLowerCase()));
  if (!used.has(base)) return base;
  for (let suffix = 2; suffix <= existingSlugs.length + 2; suffix += 1) {
    const candidate = `${base.slice(0, 100 - String(suffix).length - 1).replace(/-+$/g, "")}-${suffix}`;
    if (!used.has(candidate)) return candidate;
  }
  return `${base.slice(0, 80)}-${existingSlugs.length + 3}`;
}

export type UnitTypeAction = "create" | "update" | "archive" | "category";
export type UnitTypeSafeError = "slug-conflict" | "conflict" | "archive-conflict" | "invalid" | "forbidden" | "not-found" | "unavailable" | "category-archived" | "standard-category-labels-fixed" | "failed";

export type AccommodationUnitSafeError = "validation" | "forbidden" | "conflict" | "not-found" | "unavailable" | "failed";

/** Use stable safe API codes only; never display server, provider, or database text. */
export function accommodationUnitSafeError(status: number, code?: unknown): AccommodationUnitSafeError {
  if (code === "HOTEL_MANAGEMENT_VALIDATION_FAILED" || code === "HOTEL_ACCOMMODATION_STANDARD_CATEGORY_LABELS_FIXED") return "validation";
  if (code === "HOTEL_MANAGEMENT_FORBIDDEN") return "forbidden";
  if (code === "HOTEL_MANAGEMENT_CONFLICT" || code === "HOTEL_RESOURCE_CONFLICT" || code === "HOTEL_ACCOMMODATION_CATEGORY_ARCHIVED") return "conflict";
  if (code === "HOTEL_RESOURCE_NOT_FOUND") return "not-found";
  if (code === "HOTEL_ACCOMMODATION_MANAGEMENT_MIGRATION_REQUIRED") return "unavailable";
  if (status === 400 || status === 422) return "validation";
  if (status === 401 || status === 403) return "forbidden";
  if (status === 404) return "not-found";
  if (status === 409) return "conflict";
  if (status === 503) return "unavailable";
  return "failed";
}

/** Map stable API codes with status fallbacks; never render backend or provider text. */
export function unitTypeSafeError(status: number, action: UnitTypeAction, code?: unknown): UnitTypeSafeError {
  if (code === "HOTEL_ACCOMMODATION_CATEGORY_ARCHIVED") return "category-archived";
  if (code === "HOTEL_ACCOMMODATION_STANDARD_CATEGORY_LABELS_FIXED") return "standard-category-labels-fixed";
  if (code === "HOTEL_MANAGEMENT_VALIDATION_FAILED") return action === "archive" ? "archive-conflict" : "invalid";
  if (code === "HOTEL_MANAGEMENT_FORBIDDEN") return "forbidden";
  if (code === "HOTEL_MANAGEMENT_CONFLICT") return action === "archive" ? "archive-conflict" : "conflict";
  if (code === "HOTEL_RESOURCE_CONFLICT") return action === "create" ? "slug-conflict" : action === "archive" ? "archive-conflict" : "conflict";
  if (code === "HOTEL_RESOURCE_NOT_FOUND") return "not-found";
  if (code === "HOTEL_ACCOMMODATION_MANAGEMENT_MIGRATION_REQUIRED") return "unavailable";
  if (status === 409) {
    if (action === "create") return "slug-conflict";
    return action === "archive" ? "archive-conflict" : "conflict";
  }
  if (status === 422 || status === 400) return action === "archive" ? "archive-conflict" : "invalid";
  if (status === 403 || status === 401) return "forbidden";
  if (status === 404) return "not-found";
  if (status === 503) return "unavailable";
  return "failed";
}
