import { z } from "zod";

/**
 * Operational unified hotel gallery for a hotel property.
 *
 * Single authoritative source for gallery images across:
 *   A. The landing-page middle-section hero image carousel (first four items)
 *   B. The landing-page gallery (first four items)
 *   C. The dedicated public gallery page (complete ordered collection)
 *
 * Deliberately independent of Website Studio: gallery items, ordering and metadata are
 * operational presentation data owned by the property. Saving never creates a revision,
 * never needs editorial review and never needs a publication step.
 */

export const galleryUrlSchema = z.string().max(2048).refine((value) => {
  if (!value) return true;
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password;
  } catch { return false;
  }
}, "Invalid link URL");

export const GALLERY_SLOTS = ["GALLERY"] as const;
export type GallerySlot = (typeof GALLERY_SLOTS)[number];

export const GALLERY_ITEM_LIMIT = 200;
export const GALLERY_LANDING_PAGE_LIMIT = 4;

export const GALLERY_LOCALES = ["fa", "en", "ar"] as const;
export type GalleryLocale = (typeof GALLERY_LOCALES)[number];

export const galleryItemMetadataSchema = z.object({
  title: z.object({ fa: z.string().max(200).optional(), en: z.string().max(200).optional(), ar: z.string().max(200).optional() }).strict().optional(),
  description: z.object({ fa: z.string().max(1000).optional(), en: z.string().max(1000).optional(), ar: z.string().max(1000).optional() }).strict().optional(),
  linkUrl: galleryUrlSchema.optional(),
  linkLabel: z.object({ fa: z.string().max(100).optional(), en: z.string().max(100).optional(), ar: z.string().max(100).optional() }).strict().optional(),
  altText: z.object({ fa: z.string().max(400).optional(), en: z.string().max(400).optional(), ar: z.string().max(400).optional() }).strict().optional(),
}).strict();

export const galleryItemSchema = z.object({
  imageId: z.string().min(1).max(128),
  sortOrder: z.number().int().min(0).max(10000),
  metadata: galleryItemMetadataSchema.optional(),
}).strict();

export const replaceGallerySchema = z.object({
  expectedVersion: z.string().regex(/^[a-f0-9]{64}$/),
  items: z.array(galleryItemSchema).max(GALLERY_ITEM_LIMIT),
}).strict().superRefine(({ items }, ctx) => {
  const keys = new Set<string>();
  for (const item of items) {
    const key = `sort:${item.sortOrder}`;
    if (keys.has(key)) ctx.addIssue({ code: "custom", message: "Duplicate sort order", path: ["items"] });
    keys.add(key);
  }
});
export type ReplaceGallery = z.infer<typeof replaceGallerySchema>;

export type GalleryItem = {
  imageId: string;
  sortOrder: number;
  metadata?: {
    title?: { fa?: string; en?: string; ar?: string };
    description?: { fa?: string; en?: string; ar?: string };
    linkUrl?: string;
    linkLabel?: { fa?: string; en?: string; ar?: string };
    altText?: { fa?: string; en?: string; ar?: string };
  };
};

export type GalleryImage = {
  imageId: string;
  src: string;
  filename: string;
  mimeType: string;
};

export type GalleryState = {
  version: string;
  configured: boolean;
  items: Array<GalleryItem & { eligible: boolean }>;
  images?: GalleryImage[];
  library?: GalleryImage[];
};

export type ReplaceGalleryPayload = {
  expectedVersion: string;
  items: GalleryItem[];
};

export function sortGallery<T extends { sortOrder: number }>(items: readonly T[]): T[] {
  return [...items].sort((left, right) => left.sortOrder - right.sortOrder);
}

export function landingPageGalleryItems<T extends { sortOrder: number; eligible: boolean }>(items: readonly T[]): T[] {
  return sortGallery(items).filter((item) => item.eligible).slice(0, GALLERY_LANDING_PAGE_LIMIT);
}
