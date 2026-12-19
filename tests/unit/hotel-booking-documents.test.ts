import test from "node:test";
import assert from "node:assert/strict";
import { inflateSync } from "node:zlib";
import { syntheticHotelDocument } from "@/tests/fixtures/hotel-documents";
import { documentLayout, renderHotelDocumentHtml, renderHotelDocumentPdf } from "@/lib/hotel/documents/render.server";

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

test("Persian financial and date values retain their logical PDF text", async () => {
  const d = syntheticHotelDocument("VOUCHER");
  d.total = "12345678";
  const layout = documentLayout(d, "fa");
  assert.ok(layout.tables.some(t => t.rows.some(r => r.includes("۱۲٬۳۴۵٬۶۷۸ ریال"))));
  assert.ok(layout.tables[0].rows.some(r => r.some(v => v.includes("2027-01-10"))));
  const pdf = await renderHotelDocumentPdf(d, "fa");
  const source = pdf.toString("latin1");
  const streams = [...source.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)];
  const content = streams.flatMap(m => {
    try { return [inflateSync(Buffer.from(m[1], "latin1")).toString("latin1")]; } catch { return []; }
  }).join("\n");
  const actual = [...content.matchAll(/\/ActualText\s*\(([\s\S]*?)\)\s*>> BDC/g)].map(m => {
    const literal = m[1].replace(/\\([0-7]{1,3}|[\s\S])/g, (_, c: string) => {
      if (/^[0-7]+$/.test(c)) return String.fromCharCode(parseInt(c, 8));
      return ({ n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" } as Record<string, string>)[c] ?? c;
    });
    const bytes = Buffer.from(literal, "latin1");
    return bytes.subarray(0, 2).equals(Buffer.from([0xfe, 0xff])) ? Buffer.from(bytes.subarray(2)).swap16().toString("utf16le") : bytes.toString("latin1");
  });
  assert.ok(actual.some(s => s.includes("۱۲٬۳۴۵٬۶۷۸ ریال")));
  assert.ok(actual.some(s => s.includes("2027-01-10")));
  assert.ok(actual.some(s => s.includes("+98 21 1234 5678")));
});
