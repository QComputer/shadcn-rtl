const SUPPORTED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

/** Validates that a filename is safe for storage use. */
export function isValidStorageFilename(filename: string | null | undefined): filename is string {
  return typeof filename === "string" && /^[A-Za-z0-9_.-]+$/.test(filename) && !filename.includes("..");
}

/** Validates that a MIME type is supported for public media serving. */
export function isSupportedPublicMimeType(mimeType: string | null | undefined): mimeType is string {
  return typeof mimeType === "string" && SUPPORTED_MIME_TYPES.has(mimeType);
}

/** Validates that an organization ID is safe for use in storage paths. */
export function isValidStorageOrganizationId(orgId: string | null | undefined): orgId is string {
  return typeof orgId === "string" && /^[A-Za-z0-9_-]+$/.test(orgId);
}

/**
 * Validates a canonical Runflare persistent-media URL against the expected organization and filename.
 *
 * Canonical format: /api/media/{organizationId}/tenants/{organizationId}/uploads/{filename}
 *
 * Both organization identifiers must match the expected organization ID exactly.
 * The filename must match the stored filename exactly.
 * No query strings, fragments, traversal sequences, or encoding mismatches are allowed.
 */
export function isCanonicalTenantDiskUrl(
  url: string,
  expectedOrganizationId: string,
  expectedFilename: string
): boolean {
  if (!isValidStorageOrganizationId(expectedOrganizationId) || !isValidStorageFilename(expectedFilename)) {
    return false;
  }

  const parts = url.split("/");
  // Expected: ["", "api", "media", orgId, "tenants", orgId, "uploads", filename]
  if (parts.length !== 8 || parts[0] !== "" || parts[1] !== "api" || parts[2] !== "media") {
    return false;
  }

  try {
    const [, , , routeOrg, tenants, keyOrg, uploads, filename] = parts;

    // All path segments must be properly encoded (no double-encoding or unencoded special chars)
    if (
      encodeURIComponent(routeOrg) !== routeOrg ||
      encodeURIComponent(keyOrg) !== keyOrg ||
      encodeURIComponent(filename) !== filename
    ) {
      return false;
    }

    return (
      routeOrg === expectedOrganizationId &&
      tenants === "tenants" &&
      keyOrg === expectedOrganizationId &&
      uploads === "uploads" &&
      filename === expectedFilename
    );
  } catch {
    return false;
  }
}

/**
 * Validates a legacy upload URL format: /uploads/{filename}
 */
export function isLegacyUploadUrl(url: string, expectedFilename: string): boolean {
  return url === `/uploads/${expectedFilename}`;
}

/**
 * Validates a Vercel Blob public URL format.
 * Must be HTTPS, hostname ending with .public.blob.vercel-storage.com, and filename matches.
 */
export function isVercelBlobPublicUrl(url: string, expectedFilename: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname.endsWith(".public.blob.vercel-storage.com") &&
      parsed.pathname.split("/").at(-1) === expectedFilename
    );
  } catch {
    return false;
  }
}

/**
 * Core media eligibility check for website-studio / Hotel / Retail shared policy.
 * Accepts:
 * - Legacy /uploads/{filename}
 * - Canonical Runflare persistent-media URLs (tenant-scoped)
 * - Approved Vercel public Blob URLs
 */
export function isEligiblePublicMediaUrl(
  image: {
    filename: string | null;
    url: string;
    mimeType: string | null;
    organizationId?: string | null;
  },
  expectedOrganizationId?: string | null
): boolean {
  if (!isValidStorageFilename(image.filename) || !isSupportedPublicMimeType(image.mimeType)) {
    return false;
  }

  if (expectedOrganizationId != null && image.organizationId != null && image.organizationId !== expectedOrganizationId) return false;
  const orgId = expectedOrganizationId ?? image.organizationId;
  if (orgId && isCanonicalTenantDiskUrl(image.url, orgId, image.filename)) {
    return true;
  }

  if (isLegacyUploadUrl(image.url, image.filename)) {
    return true;
  }

  if (isVercelBlobPublicUrl(image.url, image.filename)) {
    return true;
  }

  return false;
}