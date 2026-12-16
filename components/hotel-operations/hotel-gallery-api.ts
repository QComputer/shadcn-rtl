"use client";

/**
 * Client for the operational unified hotel gallery API (Hotel Operations → gallery images).
 *
 * Deliberately independent of the Website Studio CMS client: gallery management is operational
 * presentation data owned by the property, so saving it never creates a revision, never needs
 * editorial review and never needs a publication step.
 */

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

export const GALLERY_ITEM_LIMIT = 200;
export const GALLERY_LANDING_PAGE_LIMIT = 4;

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
  } catch { return false; }
}

export class HotelGalleryRequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function baseUrl(organizationId: string, propertyId: string) {
  return `/api/organizations/${encodeURIComponent(organizationId)}/hotels/${encodeURIComponent(propertyId)}/gallery`;
}

async function parse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new HotelGalleryRequestError(response.status, payload?.error ?? "درخواست انجام نشد.");
  }
  return (await response.json()) as T;
}

export function createHotelGalleryApi(input: { organizationId: string; propertyId: string }) {
  const base = baseUrl(input.organizationId, input.propertyId);
  return {
    async read(): Promise<GalleryState> {
      return parse<GalleryState>(await fetch(base, { credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" } }));
    },
    async replace(body: ReplaceGalleryPayload): Promise<GalleryState> {
      return parse<GalleryState>(await fetch(base, {
        method: "PUT",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(body),
      }));
    },
    async upload(file: File, purpose = "hotel-gallery"): Promise<GalleryImage> {
      const form = new FormData();
      form.set("file", file);
      form.set("access", "PUBLIC");
      form.set("purpose", purpose);
      form.set("organizationId", input.organizationId);
      const image = await parse<{ id?: string; url?: string; filename?: string | null; mimeType?: string | null }>(await fetch("/api/upload", { method: "POST", credentials: "same-origin", body: form }));
      if (!image?.id) throw new HotelGalleryRequestError(500, "پاسخ آپلود تصویر معتبر نیست.");
      return { imageId: image.id, src: image.url ?? "", filename: image.filename ?? file.name, mimeType: image.mimeType ?? file.type };
    },
  };
}
