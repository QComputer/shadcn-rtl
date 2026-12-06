export type UnitTypeEditValues = {
  categoryId: string | null;
  name: string;
  description: string;
  localizedContent: { fa: string; en: string; ar: string };
  maxAdults: string;
  maxChildren: string;
  maxOccupancy: string;
  sizeSqm: string;
  beds: Array<{ kind: string; count: string | number; bedTypeId?: string; bedTypeName?: string; type?: string; widthCm?: number }>;
  isActive: boolean;
};

export type UnitTypeEditBaseline = {
  categoryId: string | null;
  name: string;
  description: string | null;
  localizedContent: unknown;
  maxAdults: number;
  maxChildren: number;
  maxOccupancy: number;
  sizeSqm: number | null;
  beds: unknown;
  isActive: boolean;
};

function localizedValues(value: unknown): UnitTypeEditValues["localizedContent"] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { fa: "", en: "", ar: "" };
  const record = value as Record<string, unknown>;
  return {
    fa: typeof record.fa === "string" ? record.fa : "",
    en: typeof record.en === "string" ? record.en : "",
    ar: typeof record.ar === "string" ? record.ar : "",
  };
}

function canonicalBeds(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => {
    const record = entry && typeof entry === "object" ? entry as Record<string, unknown> : {};
    const count = typeof record.count === "number" ? record.count : typeof record.count === "string" && record.count.trim() ? Number(record.count) : NaN;
    return {
      kind: typeof record.kind === "string" ? record.kind : "",
      count: Number.isSafeInteger(count) ? count : null,
      ...(typeof record.type === "string" ? { type: record.type } : {}),
      ...(typeof record.bedTypeId === "string" ? { bedTypeId: record.bedTypeId } : {}),
      ...(typeof record.bedTypeName === "string" ? { bedTypeName: record.bedTypeName } : {}),
      ...(typeof record.widthCm === "number" ? { widthCm: record.widthCm } : {}),
    };
  });
}

/** Build a versioned PATCH with only values that differ from the loaded type. */
export function buildUnitTypeUpdatePayload(expectedVersion: number, baseline: UnitTypeEditBaseline, values: UnitTypeEditValues) {
  const payload: Record<string, unknown> = { expectedVersion };
  if (values.categoryId !== baseline.categoryId) payload.categoryId = values.categoryId;

  const name = values.name.trim();
  if (name !== baseline.name) payload.name = name;

  const description = values.description.trim();
  if (description !== (baseline.description ?? "")) payload.description = description;

  const localizedContent = values.localizedContent;
  const originalLocalizedContent = localizedValues(baseline.localizedContent);
  if (localizedContent.fa !== originalLocalizedContent.fa || localizedContent.en !== originalLocalizedContent.en || localizedContent.ar !== originalLocalizedContent.ar) {
    payload.localizedContent = localizedContent;
  }

  const maxAdults = Number(values.maxAdults);
  if (maxAdults !== baseline.maxAdults) payload.maxAdults = maxAdults;

  const maxChildren = Number(values.maxChildren);
  if (maxChildren !== baseline.maxChildren) payload.maxChildren = maxChildren;

  const maxOccupancy = Number(values.maxOccupancy);
  if (maxOccupancy !== baseline.maxOccupancy) payload.maxOccupancy = maxOccupancy;

  const sizeSqm = values.sizeSqm.trim() ? Number(values.sizeSqm) : null;
  if (sizeSqm !== baseline.sizeSqm) payload.sizeSqm = sizeSqm;

  const beds = canonicalBeds(values.beds);
  if (JSON.stringify(beds) !== JSON.stringify(canonicalBeds(baseline.beds))) payload.beds = beds;

  if (values.isActive !== baseline.isActive) payload.isActive = values.isActive;
  return payload;
}
