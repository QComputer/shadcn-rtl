import { z } from "zod";

/**
 * Operational homepage media for a hotel property.
 *
 * Deliberately independent of the Website Studio content contract: a hero image, a gallery
 * image or a tour here is operational presentation data owned by the property, so saving it
 * never creates a revision, never needs editorial review and never needs a publication step.
 */

/**
 * Trusted public virtual-tour provider: Andarama only, https, no credentials. The whole URL is
 * kept, so scene fragments (`#scene-...`) and query parameters survive unchanged.
 */
export const homepageVirtualTourUrlSchema = z.string().max(2048).refine((value) => {
  if (!value) return true;
  try { const url = new URL(value); return url.protocol === "https:" && url.origin === "https://andarama.bazarbaaz.ir" && !url.username && !url.password; } catch { return false; }
}, "Invalid tour URL");

export const HOMEPAGE_MEDIA_SLOTS = ["HERO_DESKTOP", "HERO_MOBILE", "GALLERY"] as const;
export type HomepageMediaSlot = (typeof HOMEPAGE_MEDIA_SLOTS)[number];

/** The middle section shows the first four gallery images. */
export const HOMEPAGE_GALLERY_LIMIT = 4;
/** Upper bound on a rotating hero: enough for a real rotation, small enough to bound a payload. */
export const HOMEPAGE_HERO_LIMIT = 12;
export const HOMEPAGE_HERO_TOUR_LIMIT = 10;
export const HOMEPAGE_INTERVAL_MIN = 2;
export const HOMEPAGE_INTERVAL_MAX = 60;
export const HOMEPAGE_INTERVAL_DEFAULT = 10;

export const homepageMediaItemSchema = z.object({
  imageId: z.string().min(1).max(128),
  slot: z.enum(HOMEPAGE_MEDIA_SLOTS),
  sortOrder: z.number().int().min(0).max(1000),
  altText: z.object({ fa: z.string().max(4000).optional(), en: z.string().max(4000).optional(), ar: z.string().max(4000).optional() }).strict(),
}).strict();

export const replaceHomepageMediaSchema = z.object({
  expectedVersion: z.string().regex(/^[a-f0-9]{64}$/),
  items: z.array(homepageMediaItemSchema).max(80),
  /**
   * Absent means "leave as stored"; null clears it. `heroTourUrls` is an ordered list, so
   * removing one tour or reordering the list is an explicit, complete replacement.
   */
  heroTourUrls: z.array(homepageVirtualTourUrlSchema).max(HOMEPAGE_HERO_TOUR_LIMIT).nullable().optional(),
  middleTourUrl: homepageVirtualTourUrlSchema.nullable().optional(),
  heroIntervalSeconds: z.number().int().min(HOMEPAGE_INTERVAL_MIN).max(HOMEPAGE_INTERVAL_MAX).nullable().optional(),
}).strict().superRefine(({ items }, ctx) => {
  const keys = new Set<string>();
  const heroSlots = new Set<string>();
  let heroDesktop = 0;
  let heroMobile = 0;
  let gallery = 0;
  for (const item of items) {
    const key = `${item.slot}:${item.sortOrder}`;
    if (keys.has(key)) ctx.addIssue({ code: "custom", message: "Duplicate slot order", path: ["items"] });
    keys.add(key);
    if (item.slot === "GALLERY") {
      gallery += 1;
      if (item.sortOrder >= HOMEPAGE_GALLERY_LIMIT) ctx.addIssue({ code: "custom", message: "The middle section shows four gallery images", path: ["items"] });
      continue;
    }
    // A hero slot holds exactly one image; the rotation comes from the hero tour list.
    if (item.sortOrder !== 0) ctx.addIssue({ code: "custom", message: "Hero images are not ordered", path: ["items"] });
    if (heroSlots.has(item.slot)) ctx.addIssue({ code: "custom", message: "Only one image per hero slot", path: ["items"] });
    heroSlots.add(item.slot);
    if (item.slot === "HERO_DESKTOP") heroDesktop += 1;
    else heroMobile += 1;
  }
  if (heroDesktop > 1 || heroMobile > 1) ctx.addIssue({ code: "custom", message: "Only one image per hero slot", path: ["items"] });
});
export type ReplaceHomepageMedia = z.infer<typeof replaceHomepageMediaSchema>;

/** Deterministic order: hero slots first, then gallery by position. */
export function sortHomepageMedia<T extends { slot: string; sortOrder: number }>(items: readonly T[]): T[] {
  const rank = (slot: string) => (slot === "HERO_DESKTOP" ? 0 : slot === "HERO_MOBILE" ? 1 : 2);
  return [...items].sort((left, right) => (rank(left.slot) - rank(right.slot)) || (left.sortOrder - right.sortOrder));
}

/** Keep one image per hero slot and renumber the gallery from zero. */
export function normalizeHomepageMedia<T extends { slot: string; sortOrder: number }>(items: readonly T[]): T[] {
  const heroes: T[] = [];
  const gallery: T[] = [];
  for (const item of items) {
    if (item.slot === "GALLERY") gallery.push(item);
    else if (!heroes.some((hero) => hero.slot === item.slot)) heroes.push({ ...item, sortOrder: 0 });
  }
  return [
    ...heroes,
    ...gallery
      .slice()
      .sort((left, right) => left.sortOrder - right.sortOrder)
      .slice(0, HOMEPAGE_GALLERY_LIMIT)
      .map((item, index) => ({ ...item, sortOrder: index })),
  ];
}
