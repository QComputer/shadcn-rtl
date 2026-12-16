"use client";

/**
 * Client for the operational virtual-tour page hero media API (Hotel Operations → virtual-tour hero images & tours).
 *
 * Deliberately independent of the Website Studio CMS client: virtual-tour hero media is operational
 * presentation data owned by the property, so saving it never creates a revision, never needs
 * editorial review and never needs a publication step.
 */

export type VirtualTourHeroSlot = "HERO_DESKTOP" | "HERO_MOBILE";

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

export const VIRTUAL_TOUR_HERO_TOUR_LIMIT = 10;
export const VIRTUAL_TOUR_INTERVAL_MIN = 2;
export const VIRTUAL_TOUR_INTERVAL_MAX = 60;
export const VIRTUAL_TOUR_INTERVAL_DEFAULT = 10;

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

export function isTrustedTourUrl(value: string) {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.origin === "https://andarama.bazarbaaz.ir" && !url.username && !url.password;
  } catch { return false; }
}

export class VirtualTourHeroMediaRequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function baseUrl(organizationId: string, propertyId: string) {
  return `/api/organizations/${encodeURIComponent(organizationId)}/hotels/${encodeURIComponent(propertyId)}/virtual-tour-hero-media`;
}

async function parse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new VirtualTourHeroMediaRequestError(response.status, payload?.error ?? "درخواست انجام نشد.");
  }
  return (await response.json()) as T;
}

export function createVirtualTourHeroMediaApi(input: { organizationId: string; propertyId: string }) {
  const base = baseUrl(input.organizationId, input.propertyId);
  return {
    async read(): Promise<VirtualTourHeroMediaState> {
      return parse<VirtualTourHeroMediaState>(await fetch(base, { credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" } }));
    },
    async replace(body: ReplaceVirtualTourHeroMediaPayload): Promise<VirtualTourHeroMediaState> {
      return parse<VirtualTourHeroMediaState>(await fetch(base, {
        method: "PUT",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(body),
      }));
    },
    async upload(file: File, purpose = "hotel-virtual-tour-hero-media"): Promise<VirtualTourHeroMediaImage> {
      const form = new FormData();
      form.set("file", file);
      form.set("access", "PUBLIC");
      form.set("purpose", purpose);
      form.set("organizationId", input.organizationId);
      const image = await parse<{ id?: string; url?: string; filename?: string | null; mimeType?: string | null }>(await fetch("/api/upload", { method: "POST", credentials: "same-origin", body: form }));
      if (!image?.id) throw new VirtualTourHeroMediaRequestError(500, "پاسخ آپلود تصویر معتبر نیست.");
      return { imageId: image.id, src: image.url ?? "", filename: image.filename ?? file.name, mimeType: image.mimeType ?? file.type };
    },
  };
}
