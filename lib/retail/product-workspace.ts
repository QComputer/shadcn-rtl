export type CatalogProfile = "restaurant" | "fashion" | "electronics" | "general";

export function catalogProfile(vertical?: string | null): CatalogProfile {
  if (vertical === "RESTAURANT") return "restaurant";
  if (vertical === "CLOTHING_STORE" || vertical === "SHOE_STORE") return "fashion";
  if (vertical === "ELECTRONICS_STORE") return "electronics";
  return "general";
}

const RETAIL_PRODUCT_WORKSPACE_VERTICALS = new Set([
  "RESTAURANT",
  "SHOE_STORE",
  "CLOTHING_STORE",
  "ELECTRONICS_STORE",
  "PHARMACY",
  "SUPERMARKET",
  "FLORIST",
]);

export function usesRetailProductWorkspace(membership: {
  organizationType?: string | null;
  organizationVertical?: string | null;
  organizationCapabilities?: readonly string[] | null;
  organizationRetailProductExperience?: boolean;
} | null | undefined, legacyEditor = false) {
  const vertical = membership?.organizationVertical ?? null;
  const hasSupportedVertical = RETAIL_PRODUCT_WORKSPACE_VERTICALS.has(vertical ?? "");
  const hasExplicitUnclassifiedRetailOptIn = !vertical && membership?.organizationRetailProductExperience === true;

  return !legacyEditor
    && membership?.organizationType === "SHOP"
    && membership.organizationCapabilities?.includes("SHOP") === true
    && (hasSupportedVertical || hasExplicitUnclassifiedRetailOptIn);
}
