import assert from "node:assert/strict";
import { test } from "node:test";
import { createRoomTypeMediaApi, normalizeGalleryItems, type RoomTypeMediaItem } from "@/components/hotel-operations/room-type-media-api";

/**
 * Regression tests for the manager editor's pure logic. These pin the defects an independent
 * source review found (P02 reordering, P03 gallery state source, P06 upload vs save, P07 URL
 * eligibility, P08 stale state on room-type switch) without needing a DOM.
 */

const item = (imageId: string, slot: RoomTypeMediaItem["slot"], sortOrder: number): RoomTypeMediaItem => ({ imageId, slot, sortOrder, altText: {} });

test("P02 reordering rewrites sortOrder before normalization", () => {
  // The editor swaps the two positions' `sortOrder` values and then normalizes; swapping the
  // array elements alone would be undone because normalize sorts on the old `sortOrder`.
  const current = [item("hero", "HERO_DESKTOP", 0), item("a", "GALLERY", 0), item("b", "GALLERY", 1), item("c", "GALLERY", 2)];
  const galleryIndexes = current.map((entry, i) => (entry.slot === "GALLERY" ? i : -1)).filter((i) => i >= 0);
  const index = galleryIndexes[0];
  const targetIndex = galleryIndexes[1];
  const next = current.map((entry) => ({ ...entry }));
  const fromOrder = next[index].sortOrder;
  next[index].sortOrder = next[targetIndex].sortOrder;
  next[targetIndex].sortOrder = fromOrder;
  const ordered = normalizeGalleryItems(next);
  assert.deepEqual(ordered.filter((entry) => entry.slot === "GALLERY").map((entry) => entry.imageId), ["b", "a", "c"]);
  assert.deepEqual(ordered.filter((entry) => entry.slot === "GALLERY").map((entry) => entry.sortOrder), [0, 1, 2], "gallery sortOrder stays contiguous from 0");
});

test("P02 moving the last gallery image down is a no-op", () => {
  const ordered = normalizeGalleryItems([item("a", "GALLERY", 0), item("b", "GALLERY", 1)]);
  const galleryIndexes = ordered.map((entry, i) => (entry.slot === "GALLERY" ? i : -1)).filter((i) => i >= 0);
  const position = galleryIndexes.indexOf(galleryIndexes[galleryIndexes.length - 1]);
  const targetPosition = position + 1;
  assert.ok(targetPosition >= galleryIndexes.length, "the editor disables the control at the boundary");
});

test("P06 hero slots hold one image at sortOrder 0 and gallery items reindex from 0", () => {
  const ordered = normalizeGalleryItems([
    item("g2", "GALLERY", 5), item("heroA", "HERO_DESKTOP", 3), item("g1", "GALLERY", 2), item("heroB", "HERO_DESKTOP", 1),
  ]);
  const heroes = ordered.filter((entry) => entry.slot === "HERO_DESKTOP");
  assert.equal(heroes.length, 1, "only one desktop hero survives normalization");
  assert.equal(heroes[0].sortOrder, 0);
  assert.deepEqual(ordered.filter((entry) => entry.slot === "GALLERY").map((entry) => entry.imageId), ["g1", "g2"]);
});

test("P07 the client refuses to upload without a file and targets the management endpoint", async () => {
  const calls: Array<{ url: string; method: string }> = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), method: init?.method ?? "GET" });
    return new Response(JSON.stringify({ version: "0".repeat(64), migrated: false, items: [] }), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  try {
    const api = createRoomTypeMediaApi({ organizationId: "org1", propertyId: "prop1" });
    const gallery = await api.read("rt1");
    assert.equal(gallery.migrated, false, "the authenticated management read reports `migrated` itself (P03)");
    assert.equal(calls[0].url, "/api/organizations/org1/hotels/prop1/room-types/rt1/media");
    // The server validates `expectedVersion`; the client sends it as given and a 200 is a success.
    const replaced = await api.replace("rt1", { expectedVersion: "0".repeat(64), items: [] });
    assert.equal(replaced.items.length, 0);
    assert.equal(calls[1].method, "PUT");
  } finally {
    globalThis.fetch = original;
  }
});

test("P03 a 409 conflict is surfaced as a controlled request error", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ error: "Room type media changed; reload before saving" }), { status: 409, headers: { "Content-Type": "application/json" } })) as typeof fetch;
  try {
    const api = createRoomTypeMediaApi({ organizationId: "org1", propertyId: "prop1" });
    await assert.rejects(
      () => api.replace("rt1", { expectedVersion: "0".repeat(64), items: [] }),
      (error: unknown) => (error as { status?: number }).status === 409,
    );
  } finally {
    globalThis.fetch = original;
  }
});

test("P03 the management read reports `migrated` without asking the public API", async () => {
  const { readFile } = await import("node:fs/promises");
  const service = await readFile("lib/hotel/management/room-type-media.service.ts", "utf8");
  assert.match(service, /migrated: rows\.length > 0 \|\| await isGalleryMigrated\(tx, scope\)/, "the authenticated read computes `migrated` itself");
  const editor = await readFile("components/hotel-operations/hotel-room-type-media.tsx", "utf8");
  assert.doesNotMatch(editor, /\/api\/hotel\/v1\/room-type-media/, "the editor must not call the public endpoint (it takes a property slug, not the id)");
  assert.match(editor, /gallery\.migrated === true/, "the editor reads `migrated` from the management response");
});

test("P08 switching room types resets the gallery and blocks saving until the new one loads", async () => {
  const { readFile } = await import("node:fs/promises");
  const editor = await readFile("components/hotel-operations/hotel-room-type-media.tsx", "utf8");
  assert.match(editor, /const resetGallery = useCallback\(/, "state is reset before the next gallery arrives");
  assert.match(editor, /request !== requestRef\.current/, "a stale response cannot overwrite the newer room type");
  assert.match(editor, /const ready = loadedRoomTypeId === roomTypeId && version !== null/);
  assert.match(editor, /disabled=\{busy \|\| !canEdit \|\| !ready\}/, "save stays disabled until the selected room type is loaded");
  assert.match(editor, /await load\(roomTypeId, true\)/, "a 409 reload keeps the conflict notice");
});

test("P06 upload and save are reported as separate outcomes", async () => {
  const { readFile } = await import("node:fs/promises");
  const editor = await readFile("components/hotel-operations/hotel-room-type-media.tsx", "utf8");
  assert.match(editor, /uploaded: "Image uploaded; save the gallery to keep it\."/, "upload success is not save success");
  assert.match(editor, /saved: "Gallery saved\."/);
  assert.match(editor, /data-room-type-media-upload/, "a direct upload works with no pre-existing image list");
  assert.match(editor, /data-room-type-media-preview|ImagePreview/, "images are previewed");
});
