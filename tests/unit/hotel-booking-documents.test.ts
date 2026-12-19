import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { storeTenantDiskImage } from "@/lib/storage/tenant-image-storage.server";
import { closePdfRenderer, PdfCapacityError, renderChromiumPdf } from "@/lib/documents/chromium-pdf.server";
import { syntheticHotelDocument } from "@/tests/fixtures/hotel-documents";
import { documentLayout, renderHotelDocumentHtml, renderHotelDocumentPdf } from "@/lib/hotel/documents/render.server";

after(closePdfRenderer);

test("document types, locales, escaping and all group guests remain visible", async () => {
  for (const kind of ["REQUEST", "VOUCHER", "OUTCOME"] as const) {
    const d = syntheticHotelDocument(kind);
    d.message = "<script>alert(1)</script>";
    for (const locale of ["fa", "ar", "en"] as const) {
      const html = renderHotelDocumentHtml(d, locale);
      assert.match(html, /size:A4/);
      assert.match(html, locale === "en" ? /dir="ltr"/ : /dir="rtl"/);
      assert.ok(html.replace(/[\u2066-\u2069]/g, "").includes("&lt;script&gt;"));
      assert.ok(!html.includes("<script>"));
      assert.ok(html.includes("\u2066Wi-Fi (5 GHz)\u2069"));
      assert.ok(html.replace(/[\u2066-\u2069]/g, "").includes("ضيف تجريبي 16"));
      assert.equal(documentLayout(d, locale).tables.find(t => t.headers.length === 6)?.rows.length, 8);
      assert.equal(documentLayout(d, locale).tables.find(t => t.headers.length === 3)?.rows.length, 16);
    }
  }
  const pdf = await renderHotelDocumentPdf(syntheticHotelDocument("VOUCHER"), "ar");
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  assert.ok(pdf.length > 10000);
});

test("Persian source values and searchable Chromium PDF fonts are preserved", async () => {
  const d = syntheticHotelDocument("VOUCHER");
  d.total = "12345678";
  const layout = documentLayout(d, "fa");
  assert.equal(layout.title, "تأییدیه رزرو هتل");
  assert.equal(layout.status, "تأییدشده");
  assert.equal(layout.tables[1].title, "خلاصه مالی");
  assert.ok(layout.tables.some(t => t.headers.includes("نرخ هر شب") && t.rows[0][1].includes("۴٬۱۱۵٬۲۲۶")));
  assert.ok(layout.tables.some(t => t.rows.some(r => r.includes("۱۲٬۳۴۵٬۶۷۸ ریال"))));
  assert.ok(layout.tables[0].rows.some(r => r.some(v => v.includes("2027-01-10"))));
  const pdf = await renderHotelDocumentPdf(d, "fa");
  const source = pdf.toString("latin1");
  assert.ok(source.includes("/ToUnicode"));
  assert.ok(source.includes("/FontFile"));
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  assert.ok(renderHotelDocumentHtml(d, "fa").replace(/[\u2066-\u2069]/g, "").includes("۱۲٬۳۴۵٬۶۷۸ ریال"));
});

test("configured local logo is included in the Chromium document", async () => {
  const d = syntheticHotelDocument("VOUCHER");
  d.logo = "/brand/marks/bazarbaaz-mark-128.png";
  assert.ok(renderHotelDocumentHtml(d, "en").includes(d.logo));
  assert.equal((await renderHotelDocumentPdf(d, "en")).subarray(0, 5).toString(), "%PDF-");
});

test("only public logos from the document tenant are embedded", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "hotel-pdf-logo-"));
  const previous = process.env.MEDIA_STORAGE_ROOT;
  process.env.MEDIA_STORAGE_ROOT = root;
  try {
    const image = await readFile(path.join(process.cwd(), "public/brand/marks/bazarbaaz-mark-128.png"));
    const publicLogo = await storeTenantDiskImage({ organizationId: "tenant-a", filename: "logo.png", buffer: image, access: "public", mimeType: "image/png" });
    const privateLogo = await storeTenantDiskImage({ organizationId: "tenant-a", filename: "private.png", buffer: image, access: "private", mimeType: "image/png" });
    const d = syntheticHotelDocument("VOUCHER");
    d.logoOrganizationId = "tenant-a";
    d.logo = publicLogo.url;
    assert.ok((await renderHotelDocumentPdf(d, "fa")).toString("latin1").includes("/Subtype /Image"));
    d.logo = privateLogo.url;
    assert.ok(!(await renderHotelDocumentPdf(d, "fa")).toString("latin1").includes("/Subtype /Image"));
    d.logo = publicLogo.url;
    d.logoOrganizationId = "tenant-b";
    assert.ok(!(await renderHotelDocumentPdf(d, "fa")).toString("latin1").includes("/Subtype /Image"));
  } finally {
    if (previous === undefined) delete process.env.MEDIA_STORAGE_ROOT;
    else process.env.MEDIA_STORAGE_ROOT = previous;
    await rm(root, { recursive: true, force: true });
  }
});

test("shared renderer bounds concurrent browser contexts", async () => {
  const first = renderChromiumPdf("<!doctype html><p>one</p>");
  const second = renderChromiumPdf("<!doctype html><p>two</p>");
  await assert.rejects(renderChromiumPdf("<!doctype html><p>three</p>"), PdfCapacityError);
  const documents = await Promise.all([first, second]);
  assert.ok(documents.every(pdf => pdf.subarray(0, 5).toString() === "%PDF-"));
});
