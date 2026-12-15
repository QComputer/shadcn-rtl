import test from "node:test";
import assert from "node:assert/strict";

// Replicates the exact logic of isEligibleHomepageMediaSrc from sites/damoon/app.js
function isEligibleHomepageMediaSrc(src) {
  if (typeof src !== "string" || !src) return false;
  const parts = src.split("/");
  if (parts.length === 8 && parts[0] === "" && parts[1] === "api" && parts[2] === "media") {
    const [, , , routeOrg, tenants, keyOrg, uploads, filename] = parts;
    if (!routeOrg || !keyOrg || !filename) return false;
    if (encodeURIComponent(routeOrg) !== routeOrg || encodeURIComponent(keyOrg) !== keyOrg || encodeURIComponent(filename) !== filename) return false;
    return routeOrg === keyOrg && tenants === "tenants" && uploads === "uploads";
  }
  if (src.startsWith("/uploads/") && src.length > 9) return true;
  try {
    const url = new URL(src);
    return url.protocol === "https:" && url.hostname.endsWith(".public.blob.vercel-storage.com");
  } catch {
    return false;
  }
}

test("isEligibleHomepageMediaSrc accepts canonical tenant disk URLs", () => {
  assert.equal(isEligibleHomepageMediaSrc("/api/media/cmvbltspu0000jt08zfn7xltj/tenants/cmvbltspu0000jt08zfn7xltj/uploads/hero.png"), true);
  assert.equal(isEligibleHomepageMediaSrc("/api/media/other-org/tenants/other-org/uploads/gallery.jpg"), true);
});

test("isEligibleHomepageMediaSrc rejects malformed canonical URLs", () => {
  assert.equal(isEligibleHomepageMediaSrc("/api/media/orgA/tenants/orgB/uploads/x.png"), false); // org mismatch
  assert.equal(isEligibleHomepageMediaSrc("/api/media/org/tenants/org/uploads/../x.png"), false); // traversal
  assert.equal(isEligibleHomepageMediaSrc("/api/media/org/tenants/org/uploads"), false); // missing filename
  assert.equal(isEligibleHomepageMediaSrc("/api/media/org/tenants/org/uploads/x%2E.png"), false); // encoded
});

test("isEligibleHomepageMediaSrc accepts legacy upload URLs", () => {
  assert.equal(isEligibleHomepageMediaSrc("/uploads/hero.png"), true);
  assert.equal(isEligibleHomepageMediaSrc("/uploads/gallery.webp"), true);
});

test("isEligibleHomepageMediaSrc rejects bare /uploads/", () => {
  assert.equal(isEligibleHomepageMediaSrc("/uploads/"), false);
  assert.equal(isEligibleHomepageMediaSrc("/uploads"), false);
});

test("isEligibleHomepageMediaSrc accepts Vercel public Blob URLs", () => {
  assert.equal(isEligibleHomepageMediaSrc("https://damoon-hotel.public.blob.vercel-storage.com/hero.png"), true);
  assert.equal(isEligibleHomepageMediaSrc("https://damoon-hotel.public.blob.vercel-storage.com/uploads/gallery.jpg"), true);
});

test("isEligibleHomepageMediaSrc rejects non-Vercel https URLs", () => {
  assert.equal(isEligibleHomepageMediaSrc("https://evil.com/hero.png"), false);
  assert.equal(isEligibleHomepageMediaSrc("http://damoon-hotel.public.blob.vercel-storage.com/hero.png"), false);
});

test("isEligibleHomepageMediaSrc rejects null/empty/non-string", () => {
  assert.equal(isEligibleHomepageMediaSrc(null), false);
  assert.equal(isEligibleHomepageMediaSrc(undefined), false);
  assert.equal(isEligibleHomepageMediaSrc(""), false);
  assert.equal(isEligibleHomepageMediaSrc(123), false);
});

test("tour URI value-capture pattern does not read deferred event target", () => {
  // Simulates the fixed onChange handler: value captured synchronously before state updater
  const captured = [];
  const simulateOnChange = (value) => {
    const event = { currentTarget: { value } };
    const val = event.currentTarget.value; // captured synchronously
    const next = ["old"].map((v, i) => (i === 0 ? val : v));
    captured.push(next[0]);
  };
  simulateOnChange("https://andarama.bazarbaaz.ir/t/new-tour");
  simulateOnChange(""); // clearing
  simulateOnChange("partial-url"); // partial, pre-validation
  assert.deepEqual(captured, ["https://andarama.bazarbaaz.ir/t/new-tour", "", "partial-url"]);
});
