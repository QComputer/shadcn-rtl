import { z } from "zod";
import { BED_CAPACITY, type BedConfiguration } from "@/lib/hotel/domain/types";

export const HOTEL_BED_TYPES_SETTINGS_KEY = "hotelBedTypesByProperty";
const kinds = Object.keys(BED_CAPACITY) as BedConfiguration["kind"][];
export const createHotelBedTypeSchema = z.object({ name: z.string().trim().min(1).max(80), kind: z.enum(kinds) }).strict();
const itemSchema = createHotelBedTypeSchema.extend({ id: z.string().uuid() }).strict();
export type HotelBedType = z.infer<typeof itemSchema>;

export function readHotelBedTypes(settings: unknown, propertyId: string): HotelBedType[] {
  if (settings == null) return [];
  if (typeof settings !== "object" || Array.isArray(settings)) throw new Error("Invalid organization settings");
  const catalog = (settings as Record<string, unknown>)[HOTEL_BED_TYPES_SETTINGS_KEY];
  if (catalog === undefined) return [];
  if (!catalog || typeof catalog !== "object" || Array.isArray(catalog)) throw new Error("Invalid hotel bed catalog");
  const values = (catalog as Record<string, unknown>)[propertyId];
  if (values === undefined) return [];
  return z.array(itemSchema).max(100).parse(values);
}
