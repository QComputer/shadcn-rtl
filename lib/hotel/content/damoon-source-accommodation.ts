import { damoonPhysicalCategorySummary } from "../../../sites/damoon/real-accommodation-data.js";

export type DamoonSourceCategoryFact = Readonly<{
  slug: string;
  kind: "ROOM" | "SUITE";
  count: number;
  order: number;
}>;

export const damoonSourceCategoryFacts: readonly DamoonSourceCategoryFact[] = Object.freeze(
  damoonPhysicalCategorySummary.map((category, order) => Object.freeze({
    slug: category.code,
    kind: ["single", "double", "twin"].includes(category.code) ? "ROOM" as const : "SUITE" as const,
    count: category.count,
    order,
  })),
);

export const damoonSourceCategoryTotals = Object.freeze({
  totalRooms: damoonSourceCategoryFacts.filter(({ kind }) => kind === "ROOM").reduce((sum, { count }) => sum + count, 0),
  totalSuites: damoonSourceCategoryFacts.filter(({ kind }) => kind === "SUITE").reduce((sum, { count }) => sum + count, 0),
});

export function isDamoonSourceAccommodation(organizationSlug: string | null | undefined, propertySlug: string): boolean {
  return (organizationSlug === "damoon" || organizationSlug === "damoon-hotel") &&
    (propertySlug === "damoon" || (organizationSlug === "damoon-hotel" && propertySlug === "damoon-hotel"));
}

type SourceCatalog = {
  totalRooms?: unknown;
  totalSuites?: unknown;
  categories?: unknown;
};

function hasContent(value: unknown): boolean {
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  if (value && typeof value === "object") return Object.values(value).some(hasContent);
  return value !== undefined && value !== null && value !== false;
}

export function isValidDamoonSourceCatalog(catalog?: SourceCatalog | null): boolean {
  if (catalog == null) return true;
  if (!Array.isArray(catalog.categories) || catalog.categories.length !== damoonSourceCategoryFacts.length) return false;
  if (catalog.totalRooms !== damoonSourceCategoryTotals.totalRooms || catalog.totalSuites !== damoonSourceCategoryTotals.totalSuites) return false;

  const categories = catalog.categories as Array<Record<string, unknown>>;
  const bySlug = new Map<string, Record<string, unknown>>();
  for (const category of categories) {
    if (!category || typeof category !== "object" || typeof category.slug !== "string" || bySlug.has(category.slug)) return false;
    bySlug.set(category.slug, category);
  }
  return damoonSourceCategoryFacts.every((fact) => {
    const category = bySlug.get(fact.slug);
    return !!category && category.kind === fact.kind && category.count === fact.count &&
      !hasContent(category.amenities) && !hasContent(category.capacitySpecification);
  });
}
