"use client";

/**
 * Client for the operational room-type media API (Hotel Operations → room galleries).
 *
 * Deliberately independent of the Website Studio CMS client: a gallery is operational
 * presentation data, so saving it never creates a revision, never needs editorial review and
 * never needs a publication step.
 */

export type RoomTypeMediaSlot = "GALLERY" | "HERO_DESKTOP" | "HERO_MOBILE";

/** Mirrors `roomTypeMediaItemSchema`: alt text is optional per locale and unknown keys are rejected. */
export type RoomTypeMediaItem = {
  imageId: string;
  slot: RoomTypeMediaSlot;
  sortOrder: number;
  altText: { fa?: string; en?: string; ar?: string };
};

export type RoomTypeMediaGallery = {
  version: string;
  /** The room type's public Andarama tour, or null when none is configured. */
  virtualTourUrl?: string | null;
  /** Rows exist, or a replacement was recorded — so an emptied gallery is never "unconfigured". */
  migrated: boolean;
  items: Array<RoomTypeMediaItem & { eligible: boolean }>;
  /** A01: the authorised URL of every eligible image in the gallery, for previews. */
  images?: RoomTypeMediaImage[];
  /** A02: the tenant's existing eligible images, selectable without Website Studio. */
  library?: RoomTypeMediaImage[];
};

export type RoomTypeMediaImage = {
  imageId: string;
  src: string;
  filename: string;
  mimeType: string;
};

/**
 * A05: the exact shapes the backend accepts — `isCanonicalTenantDiskUrl`, `isLegacyUploadUrl`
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

export class RoomTypeMediaRequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function baseUrl(organizationId: string, propertyId: string) {
  return `/api/organizations/${encodeURIComponent(organizationId)}/hotels/${encodeURIComponent(propertyId)}/room-types`;
}

async function parse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new RoomTypeMediaRequestError(response.status, payload?.error ?? "درخواست انجام نشد.");
  }
  return (await response.json()) as T;
}

export function createRoomTypeMediaApi(input: { organizationId: string; propertyId: string }) {
  const base = baseUrl(input.organizationId, input.propertyId);
  return {
    async read(roomTypeId: string): Promise<RoomTypeMediaGallery> {
      return parse<RoomTypeMediaGallery>(await fetch(`${base}/${encodeURIComponent(roomTypeId)}/media`, { credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" } }));
    },
    /** A02: existing eligible images, read with the gallery (no separate endpoint needed). */
    async library(roomTypeId: string): Promise<RoomTypeMediaImage[]> {
      const gallery = await this.read(roomTypeId);
      return (gallery.library ?? []).filter((image) => isEligibleMediaUrl(image.src, input.organizationId, image.mimeType));
    },
    async replace(roomTypeId: string, body: { expectedVersion: string; items: RoomTypeMediaItem[]; virtualTourUrl?: string | null }): Promise<RoomTypeMediaGallery> {
      return parse<RoomTypeMediaGallery>(await fetch(`${base}/${encodeURIComponent(roomTypeId)}/media`, {
        method: "PUT",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(body),
      }));
    },
    /** Upload one PUBLIC image; the response carries the stored URL, which the preview needs. */
    async upload(file: File, purpose = "hotel-room-type-media"): Promise<RoomTypeMediaImage> {
      const form = new FormData();
      form.set("file", file);
      form.set("access", "PUBLIC");
      form.set("purpose", purpose);
      form.set("organizationId", input.organizationId);
      const image = await parse<{ id?: string; url?: string; filename?: string | null; mimeType?: string | null }>(await fetch("/api/upload", { method: "POST", credentials: "same-origin", body: form }));
      if (!image?.id) throw new RoomTypeMediaRequestError(500, "پاسخ آپلود تصویر معتبر نیست.");
      return { imageId: image.id, src: image.url ?? "", filename: image.filename ?? file.name, mimeType: image.mimeType ?? file.type };
    },
  };
}

/** Hero slots hold exactly one image at sortOrder 0; gallery items are ordered from 0. */
export function normalizeGalleryItems(items: RoomTypeMediaItem[]): RoomTypeMediaItem[] {
  const heroes: RoomTypeMediaItem[] = [];
  const gallery: RoomTypeMediaItem[] = [];
  for (const item of items) {
    if (item.slot === "GALLERY") gallery.push(item);
    else if (!heroes.some((hero) => hero.slot === item.slot)) heroes.push({ ...item, sortOrder: 0 });
  }
  return [
    ...heroes,
    ...gallery.sort((left, right) => left.sortOrder - right.sortOrder).map((item, index) => ({ ...item, sortOrder: index })),
  ];
}
