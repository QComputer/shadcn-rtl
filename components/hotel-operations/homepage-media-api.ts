"use client";

/**
 * Client for the operational homepage media API (Hotel Operations → homepage images & tours).
 *
 * Deliberately independent of the Website Studio CMS client: homepage media is operational
 * presentation data owned by the property, so saving it never creates a revision, never needs
 * editorial review and never needs a publication step.
 */

export type HomepageMediaSlot = "HERO_DESKTOP" | "HERO_MOBILE" | "GALLERY";

/** Mirrors `homepageMediaItemSchema`: alt text is optional per locale and unknown keys are rejected. */
export type HomepageMediaItem = {
  imageId: string;
  slot: HomepageMediaSlot;
  sortOrder: number;
  altText: { fa?: string; en?: string; ar?: string };
};

export type HomepageMediaImage = {
  imageId: string;
  src: string;
  filename: string;
  mimeType: string;
};

export type HomepageMediaState = {
  version: string;
  /** The property saved homepage media (rows or settings) — including a save that emptied it. */
  configured: boolean;
  items: Array<HomepageMediaItem & { eligible: boolean }>;
  heroTourUrls: string[];
  middleTourUrl: string | null;
  heroIntervalSeconds: number;
  /** The authorised URL of every eligible image in the homepage media, for previews. */
  images?: HomepageMediaImage[];
  /** The tenant's existing eligible images, selectable without Website Studio. */
  library?: HomepageMediaImage[];
};

export type HomepageMediaPayload = {
  expectedVersion: string;
  items: HomepageMediaItem[];
  /** Ordered list: the whole list is the value, so removing or reordering a tour is a save. */
  heroTourUrls?: string[] | null;
  middleTourUrl?: string | null;
  heroIntervalSeconds?: number | null;
};

/** The middle section shows the first four gallery images. */
export const HOMEPAGE_GALLERY_LIMIT = 4;
export const HOMEPAGE_HERO_TOUR_LIMIT = 10;
export const HOMEPAGE_INTERVAL_MIN = 2;
export const HOMEPAGE_INTERVAL_MAX = 60;
export const HOMEPAGE_INTERVAL_DEFAULT = 10;

/**
 * The exact URL shapes the backend accepts — `isCanonicalTenantDiskUrl`, `isLegacyUploadUrl`
 * and `isVercelBlobPublicUrl`. Kept in lockstep with `isEligiblePublicMediaUrl`; the tenant check
 * stays strict in every branch.
 */
const SUPPORTED_MIME = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const STORAGE_FILENAME = /^[A-Za-z0-9_.-]+$/;
const STORAGE_ORG = /^[A-Za-z0-9_-]+$/;

export function isEligibleMediaUrl(src: unknown, organizationId: string, mimeType?: string | null): src is string {
  if (typeof src !== "string" || !src || !STORAGE_ORG.test(organizationId)) return false;
  if (mimeType != null && !SUPPORTED_MIME.has(mimeType)) return false;
  const filename = src.split("/").at(-1) ?? "";
  if (!STORAGE_FILENAME.test(filename) || filename.includes("..")) return false;
  const parts = src.split("/");
  if (parts.length === 8 && parts[0] === "" && parts[1] === "api" && parts[2] === "media") {
    const [, , , routeOrg, tenants, keyOrg, uploads, stored] = parts;
    if (encodeURIComponent(routeOrg) !== routeOrg || encodeURIComponent(keyOrg) !== keyOrg || encodeURIComponent(stored) !== stored) return false;
    return routeOrg === organizationId && keyOrg === organizationId && tenants === "tenants" && uploads === "uploads" && stored === filename;
  }
  if (src === `/uploads/${filename}`) return true;
  try {
    const parsed = new URL(src);
    return parsed.protocol === "https:" && parsed.hostname.endsWith(".public.blob.vercel-storage.com") && parsed.pathname.split("/").at(-1) === filename;
  } catch {
    return false;
  }
}

/** Same trusted-provider rule the API enforces, so the editor rejects a bad URL before saving. */
export function isTrustedTourUrl(value: string) {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.origin === "https://andarama.bazarbaaz.ir" && !url.username && !url.password;
  } catch { return false; }
}

/** Hero slots hold exactly one image at sortOrder 0; gallery items are ordered from 0. */
export function normalizeHomepageItems(items: HomepageMediaItem[]): HomepageMediaItem[] {
  const heroes: HomepageMediaItem[] = [];
  const gallery: HomepageMediaItem[] = [];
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

export class HomepageMediaRequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function baseUrl(organizationId: string, propertyId: string) {
  return `/api/organizations/${encodeURIComponent(organizationId)}/hotels/${encodeURIComponent(propertyId)}/homepage-media`;
}

async function parse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new HomepageMediaRequestError(response.status, payload?.error ?? "درخواست انجام نشد.");
  }
  return (await response.json()) as T;
}

export function createHomepageMediaApi(input: { organizationId: string; propertyId: string }) {
  const base = baseUrl(input.organizationId, input.propertyId);
  return {
    async read(): Promise<HomepageMediaState> {
      return parse<HomepageMediaState>(await fetch(base, { credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" } }));
    },
    async replace(body: HomepageMediaPayload): Promise<HomepageMediaState> {
      return parse<HomepageMediaState>(await fetch(base, {
        method: "PUT",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(body),
      }));
    },
    /** Upload one PUBLIC image; the response carries the stored URL, which the preview needs. */
    async upload(file: File, purpose = "hotel-homepage-media"): Promise<HomepageMediaImage> {
      const form = new FormData();
      form.set("file", file);
      form.set("access", "PUBLIC");
      form.set("purpose", purpose);
      form.set("organizationId", input.organizationId);
      const image = await parse<{ id?: string; url?: string; filename?: string | null; mimeType?: string | null }>(await fetch("/api/upload", { method: "POST", credentials: "same-origin", body: form }));
      if (!image?.id) throw new HomepageMediaRequestError(500, "پاسخ آپلود تصویر معتبر نیست.");
      return { imageId: image.id, src: image.url ?? "", filename: image.filename ?? file.name, mimeType: image.mimeType ?? file.type };
    },
  };
}
