import assert from "node:assert/strict";
import test from "node:test";
import {
  isCanonicalTenantDiskUrl,
  isLegacyUploadUrl,
  isVercelBlobPublicUrl,
  isEligiblePublicMediaUrl,
  isValidStorageFilename,
  isSupportedPublicMimeType,
  isValidStorageOrganizationId,
} from "@/lib/storage/media-url-validator";

test("isValidStorageFilename accepts valid filenames and rejects invalid", () => {
  assert.equal(isValidStorageFilename("image.png"), true);
  assert.equal(isValidStorageFilename("image-123.webp"), true);
  assert.equal(isValidStorageFilename("image_file.jpg"), true);
  assert.equal(isValidStorageFilename(null), false);
  assert.equal(isValidStorageFilename(""), false);
  assert.equal(isValidStorageFilename("../etc/passwd"), false);
  assert.equal(isValidStorageFilename("image..png"), false);
  assert.equal(isValidStorageFilename("image/.png"), false);
  assert.equal(isValidStorageFilename("image\\.png"), false);
});

test("isSupportedPublicMimeType accepts supported MIME types", () => {
  assert.equal(isSupportedPublicMimeType("image/jpeg"), true);
  assert.equal(isSupportedPublicMimeType("image/png"), true);
  assert.equal(isSupportedPublicMimeType("image/webp"), true);
  assert.equal(isSupportedPublicMimeType("image/gif"), true);
  assert.equal(isSupportedPublicMimeType("image/svg+xml"), false);
  assert.equal(isSupportedPublicMimeType("text/html"), false);
  assert.equal(isSupportedPublicMimeType(null), false);
  assert.equal(isSupportedPublicMimeType(""), false);
});

test("isValidStorageOrganizationId validates organization IDs", () => {
  assert.equal(isValidStorageOrganizationId("org-a"), true);
  assert.equal(isValidStorageOrganizationId("org_123"), true);
  assert.equal(isValidStorageOrganizationId("org-test"), true);
  assert.equal(isValidStorageOrganizationId(""), false);
  assert.equal(isValidStorageOrganizationId("org.a"), false);
  assert.equal(isValidStorageOrganizationId("org@"), false);
  assert.equal(isValidStorageOrganizationId(null), false);
});

test("isCanonicalTenantDiskUrl validates canonical Runflare URLs", () => {
  const orgId = "org-a";
  const filename = "hero.png";
  const validUrl = `/api/media/${orgId}/tenants/${orgId}/uploads/${filename}`;

  assert.equal(isCanonicalTenantDiskUrl(validUrl, orgId, filename), true);

  // Mismatched outer organization ID
  assert.equal(isCanonicalTenantDiskUrl(`/api/media/org-b/tenants/${orgId}/uploads/${filename}`, orgId, filename), false);

  // Mismatched inner tenant ID
  assert.equal(isCanonicalTenantDiskUrl(`/api/media/${orgId}/tenants/org-b/uploads/${filename}`, orgId, filename), false);

  // Foreign organization image
  assert.equal(isCanonicalTenantDiskUrl(`/api/media/org-b/tenants/org-b/uploads/${filename}`, orgId, filename), false);

  // Filename mismatch
  assert.equal(isCanonicalTenantDiskUrl(`/api/media/${orgId}/tenants/${orgId}/uploads/other.png`, orgId, filename), false);

  // Wrong path structure
  assert.equal(isCanonicalTenantDiskUrl(`/api/media/${orgId}/tenants/${orgId}/private/${filename}`, orgId, filename), false);
  assert.equal(isCanonicalTenantDiskUrl(`/api/media/${orgId}/uploads/${filename}`, orgId, filename), false);

  // Traversal attempts
  assert.equal(isCanonicalTenantDiskUrl(`/api/media/${orgId}/tenants/${orgId}/uploads/../${filename}`, orgId, filename), false);
  assert.equal(isCanonicalTenantDiskUrl(`/api/media/${orgId}/tenants/${orgId}/uploads/%2e%2e/${filename}`, orgId, filename), false);

  // Query strings and fragments
  assert.equal(isCanonicalTenantDiskUrl(`${validUrl}?v=1`, orgId, filename), false);
  assert.equal(isCanonicalTenantDiskUrl(`${validUrl}#hash`, orgId, filename), false);

  // Encoding mismatches
  assert.equal(isCanonicalTenantDiskUrl(`/api/media/${encodeURIComponent(orgId)}/tenants/${encodeURIComponent(orgId)}/uploads/${encodeURIComponent(filename)}`, orgId, filename), true);
  assert.equal(isCanonicalTenantDiskUrl(`/api/media/org%2Da/tenants/org-a/uploads/hero.png`, orgId, filename), false);
  assert.equal(isCanonicalTenantDiskUrl(`/api/media/org-a/tenants/org%2Da/uploads/hero.png`, orgId, filename), false);
});

test("isLegacyUploadUrl validates legacy upload URLs", () => {
  assert.equal(isLegacyUploadUrl("/uploads/hero.png", "hero.png"), true);
  assert.equal(isLegacyUploadUrl("/uploads/other.png", "hero.png"), false);
  assert.equal(isLegacyUploadUrl("/uploads/", "hero.png"), false);
});

test("isVercelBlobPublicUrl validates Vercel Blob URLs", () => {
  assert.equal(isVercelBlobPublicUrl("https://bucket.public.blob.vercel-storage.com/hero.png", "hero.png"), true);
  assert.equal(isVercelBlobPublicUrl("https://bucket.public.blob.vercel-storage.com/path/hero.png", "hero.png"), true);
  assert.equal(isVercelBlobPublicUrl("http://bucket.public.blob.vercel-storage.com/hero.png", "hero.png"), false); // not HTTPS
  assert.equal(isVercelBlobPublicUrl("https://evil.example/hero.png", "hero.png"), false); // wrong hostname
  assert.equal(isVercelBlobPublicUrl("https://bucket.public.blob.vercel-storage.com/other.png", "hero.png"), false); // filename mismatch
});

test("isEligiblePublicMediaUrl accepts all valid formats", () => {
  const orgId = "org-a";
  const filename = "hero.png";
  const runflareUrl = `/api/media/${orgId}/tenants/${orgId}/uploads/${filename}`;
  const legacyUrl = `/uploads/${filename}`;
  const blobUrl = `https://bucket.public.blob.vercel-storage.com/${filename}`;

  // Valid Runflare URL
  assert.equal(isEligiblePublicMediaUrl({ filename, url: runflareUrl, mimeType: "image/png", organizationId: orgId }, orgId), true);

  // Valid legacy URL
  assert.equal(isEligiblePublicMediaUrl({ filename, url: legacyUrl, mimeType: "image/png", organizationId: orgId }, orgId), true);

  // Valid Vercel Blob URL
  assert.equal(isEligiblePublicMediaUrl({ filename, url: blobUrl, mimeType: "image/png", organizationId: orgId }, orgId), true);

  // Missing organizationId in image but provided as fallback
  assert.equal(isEligiblePublicMediaUrl({ filename, url: runflareUrl, mimeType: "image/png", organizationId: null }, orgId), true);
});

test("isEligiblePublicMediaUrl rejects invalid media", () => {
  const orgId = "org-a";
  const filename = "hero.png";
  const runflareUrl = `/api/media/${orgId}/tenants/${orgId}/uploads/${filename}`;

  // Wrong organization ID
  assert.equal(isEligiblePublicMediaUrl({ filename, url: runflareUrl, mimeType: "image/png", organizationId: "org-b" }, orgId), false);

  // Private access not checked here (handled by callers)
  // But wrong org in URL should fail
  assert.equal(isEligiblePublicMediaUrl({ filename, url: `/api/media/org-b/tenants/org-b/uploads/${filename}`, mimeType: "image/png", organizationId: orgId }, orgId), false);

  // Unsupported MIME type
  assert.equal(isEligiblePublicMediaUrl({ filename, url: runflareUrl, mimeType: "image/svg+xml", organizationId: orgId }, orgId), false);

  // Invalid filename
  assert.equal(isEligiblePublicMediaUrl({ filename: "../etc/passwd", url: runflareUrl, mimeType: "image/png", organizationId: orgId }, orgId), false);
  assert.equal(isEligiblePublicMediaUrl({ filename: null, url: runflareUrl, mimeType: "image/png", organizationId: orgId }, orgId), false);

  // Malformed Runflare URL
  assert.equal(isEligiblePublicMediaUrl({ filename, url: `/api/media/${orgId}/uploads/${filename}`, mimeType: "image/png", organizationId: orgId }, orgId), false);

  // Cross-tenant URL
  assert.equal(isEligiblePublicMediaUrl({ filename, url: `/api/media/org-b/tenants/org-b/uploads/${filename}`, mimeType: "image/png", organizationId: orgId }, orgId), false);

  // Traversal in filename
  assert.equal(isEligiblePublicMediaUrl({ filename: "hero.png", url: `/api/media/${orgId}/tenants/${orgId}/uploads/../hero.png`, mimeType: "image/png", organizationId: orgId }, orgId), false);

  // Query string
  assert.equal(isEligiblePublicMediaUrl({ filename, url: `${runflareUrl}?v=1`, mimeType: "image/png", organizationId: orgId }, orgId), false);

  // Fragment
  assert.equal(isEligiblePublicMediaUrl({ filename, url: `${runflareUrl}#hash`, mimeType: "image/png", organizationId: orgId }, orgId), false);
});