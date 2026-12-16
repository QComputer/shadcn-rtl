import { z } from "zod";

/**
 * Operational virtual-tour page hero media for a hotel property.
 *
 * Deliberately independent of Website Studio: hero images, tour URLs and rotation
 * interval here are operational presentation data owned by the property. Saving never
 * creates a revision, never needs editorial review and never needs a publication step.
 * The virtual-tour page hero is completely independent of the landing-page hero.
 */

export const virtualTourVirtualTourUrlSchema = z.string().max(2048).refine((value) => {
  if (!value) return true;
  try { const url = new URL(value); return url.protocol === "https:" && url.origin === "https://andarama.bazarbaaz.ir" && !url.username && !url.password; } catch { return false; }
}, "Invalid tour URL");

export const VIRTUAL_TOUR_HERO_SLOTS = ["HERO_DESKTOP", "HERO_MOBILE"] as const;
export type VirtualTourHeroSlot = (typeof VIRTUAL_TOUR_HERO_SLOTS)[number];

export const VIRTUAL_TOUR_HERO_TOUR_LIMIT = 10;
export const VIRTUAL_TOUR_INTERVAL_MIN = 2;
export const VIRTUAL_TOUR_INTERVAL_MAX = 60;
export const VIRTUAL_TOUR_INTERVAL_DEFAULT = 10;

export const virtualTourHeroMediaItemSchema = z.object({
  imageId: z.string().min(1).max(128),
  slot: z.enum(VIRTUAL_TOUR_HERO_SLOTS),
  sortOrder: z.number().int().min(0).max(0),
  altText: z.object({ fa: z.string().max(4000).optional(), en: z.string().max(4000).optional(), ar: z.string().max(4000).optional() }).strict(),
}).strict();

export const replaceVirtualTourHeroMediaSchema = z.object({
  expectedVersion: z.string().regex(/^[a-f0-9]{64}$/),
  items: z.array(virtualTourHeroMediaItemSchema).max(40),
  virtualTourUrls: z.array(virtualTourVirtualTourUrlSchema).max(VIRTUAL_TOUR_HERO_TOUR_LIMIT).nullable().optional(),
  intervalSeconds: z.number().int().min(VIRTUAL_TOUR_INTERVAL_MIN).max(VIRTUAL_TOUR_INTERVAL_MAX).nullable().optional(),
}).strict().superRefine(({ items }, ctx) => {
  const heroSlots = new Set<string>();
  for (const item of items) {
    const key = `${item.slot}:${item.sortOrder}`;
    if (ctx.issues.some((i) => i.path.join(".") === key)) {
      ctx.addIssue({ code: "custom", message: "Duplicate slot order", path: ["items"] });
    }
    if (heroSlots.has(item.slot)) ctx.addIssue({ code: "custom", message: "Only one image per hero slot", path: ["items"] });
    heroSlots.add(item.slot);
    if (item.sortOrder !== 0) ctx.addIssue({ code: "custom", message: "Hero images are not ordered", path: ["items"] });
  }
});
export type ReplaceVirtualTourHeroMedia = z.infer<typeof replaceVirtualTourHeroMediaSchema>;

export type VirtualTourHeroMediaItem = {
  imageId: string;
  slot: VirtualTourHeroSlot;
  sortOrder: number;
  altText: { fa?: string; en?: string; ar?: string };
};

export type VirtualTourHeroMediaImage = {
  imageId: string;
  src: string;
  filename: string;
  mimeType: string;
};

export type VirtualTourHeroMediaState = {
  version: string;
  configured: boolean;
  items: Array<VirtualTourHeroMediaItem & { eligible: boolean }>;
  virtualTourUrls: string[];
  intervalSeconds: number;
  images?: VirtualTourHeroMediaImage[];
  library?: VirtualTourHeroMediaImage[];
};

export type ReplaceVirtualTourHeroMediaPayload = {
  expectedVersion: string;
  items: VirtualTourHeroMediaItem[];
  virtualTourUrls?: string[] | null;
  intervalSeconds?: number | null;
};

export function sortVirtualTourHeroMedia<T extends { slot: string; sortOrder: number }>(items: readonly T[]): T[] {
  const rank = (slot: string) => (slot === "HERO_DESKTOP" ? 0 : 1);
  return [...items].sort((left, right) => (rank(left.slot) - rank(right.slot)) || (left.sortOrder - right.sortOrder));
}
