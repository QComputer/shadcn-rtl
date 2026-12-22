import { type DraftVariantDefinition, type NewRetailVariantDraft } from "./draft-variant-generation";

export function buildSingleDimensionDrafts(input: {
  definition: DraftVariantDefinition;
  values: string[];
  existing: Array<{ options: Record<string, string> }>;
  price: string;
  inventory: string;
  allowBackOrder: boolean;
}): NewRetailVariantDraft[] {
  const values = [...new Set(input.values.map(value => value.trim()).filter(Boolean))];
  if (!values.length || values.some(value => value.length > 50)) throw new RangeError("Enter values of up to 50 characters.");
  if (!/^\d+$/.test(input.inventory) || Number(input.inventory) > 1_000_000_000) throw new RangeError("Invalid inventory.");
  if (input.price && (!Number.isFinite(Number(input.price)) || Number(input.price) <= 0)) throw new RangeError("Invalid price.");
  const allowed = Array.isArray(input.definition.allowedValues) ? input.definition.allowedValues.map(String) : [];
  if (input.definition.valueType === "ENUM" && allowed.length && values.some(value => !allowed.includes(value))) throw new RangeError("Value is outside the allowed choices.");
  if (input.definition.valueType === "NUMBER" && values.some(value => !Number.isFinite(Number(value)))) throw new RangeError("Enter numeric values.");
  if (input.definition.valueType === "BOOLEAN" && values.some(value => value !== "true" && value !== "false")) throw new RangeError("Enter true or false.");
  const existing = new Set(input.existing.map(variant => variant.options[input.definition.id]));
  const planned = values.filter(value => !existing.has(value));
  if (input.existing.length + planned.length > 100) throw new RangeError("A product cannot have more than 100 variants.");
  return planned.map(name => ({
    galleryMode: "INHERIT", name, sku: "", price: input.price, inventory: input.inventory,
    reservedQuantity: 0, allowBackOrder: input.allowBackOrder, manuallyUnavailable: false,
    options: { [input.definition.id]: name }, imageIds: [],
  }));
}
