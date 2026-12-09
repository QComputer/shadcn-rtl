import { z } from "zod";

/**
 * Trusted public virtual-tour provider: Andarama only, https, no credentials. The whole URL is
 * kept, so scene fragments (`#scene-...`) and query parameters survive unchanged.
 */
export const roomTypeVirtualTourUrlSchema = z.string().max(2048).refine((value) => {
  if (!value) return true;
  try { const url = new URL(value); return url.protocol === "https:" && url.origin === "https://andarama.bazarbaaz.ir" && !url.username && !url.password; } catch { return false; }
}, "Invalid tour URL");

export const roomTypeMediaItemSchema = z.object({
  imageId: z.string().min(1).max(128),
  slot: z.enum(["GALLERY", "HERO_DESKTOP", "HERO_MOBILE"]),
  sortOrder: z.number().int().min(0).max(1000),
  altText: z.object({ fa: z.string().max(4000).optional(), en: z.string().max(4000).optional(), ar: z.string().max(4000).optional() }).strict(),
}).strict();
export const replaceRoomTypeMediaSchema = z.object({
  expectedVersion: z.string().regex(/^[a-f0-9]{64}$/),
  items: z.array(roomTypeMediaItemSchema).max(80),
  /// Absent means "leave as stored"; empty string or null clears it.
  virtualTourUrl: roomTypeVirtualTourUrlSchema.nullable().optional(),
}).strict().superRefine(({ items }, ctx) => {
  const keys = new Set<string>();
  for (const item of items) {
    const key = `${item.slot}:${item.sortOrder}`;
    if (keys.has(key) || (item.slot !== "GALLERY" && item.sortOrder !== 0)) ctx.addIssue({code: "custom", message: "Duplicate or invalid slot order", path: ["items"]});
    keys.add(key);
  }
});
export type ReplaceRoomTypeMedia = z.infer<typeof replaceRoomTypeMediaSchema>;
