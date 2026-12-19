import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { syntheticHotelDocument } from "@/tests/fixtures/hotel-documents";
import { renderHotelDocumentPdf, renderHotelDocumentHtml } from "@/lib/hotel/documents/render.server";
import { closePdfRenderer } from "@/lib/documents/chromium-pdf.server";

async function main() {
  const output = process.argv[2];
  if (!output) throw new Error("Provide an output directory for synthetic samples");
  await mkdir(output, { recursive: true });
  for (const [name, kind, locale, units] of [
    ["A-pending-fa", "REQUEST", "fa", 1], ["B-confirmed-fa", "VOUCHER", "fa", 1],
    ["C-group-fa", "VOUCHER", "fa", 8], ["D-confirmed-ar", "VOUCHER", "ar", 1],
    ["E-confirmed-en", "VOUCHER", "en", 1], ["F-outcome-fa", "OUTCOME", "fa", 1],
  ] as const) {
    const document = syntheticHotelDocument(kind);
    document.logo = "/brand/marks/bazarbaaz-mark-128.png"; // Packaged stand-in for a configured tenant logo.
    document.lines = document.lines.slice(0, units);
    if (units === 8) {
      for (const [i, line] of document.lines.entries()) {
        const type = document.lines[i % 2];
        line.room = type.room;
        line.roomLocalized = type.roomLocalized;
      }
    }
    document.adults = units * 2;
    document.reference = "HD-" + name + "-001";
    document.bookingReference = "D26-ABC-12345678";
    document.total = String(BigInt("12345678") * BigInt(units));
    document.paid = kind === "REQUEST" ? "0" : "2345678";
    document.deposit = kind === "REQUEST" ? null : "2345678";
    document.paymentStatus = kind === "REQUEST" ? "UNPAID" : "PARTIALLY_PAID";
    if (kind === "REQUEST") document.paymentMethod = null;
    if (kind === "REQUEST") for (const line of document.lines) line.nightlyRates = undefined;
    if (locale === "fa") document.specialRequests = "درخواست اتاق آرام";
    document.balance = String(BigInt(document.total) - BigInt(document.paid || "0"));
    if (kind === "OUTCOME") {
      document.paid = "0";
      document.deposit = null;
      document.balance = document.total;
      document.paymentStatus = "UNPAID";
      document.paymentMethod = null;
    }
    document.message = kind === "REQUEST" ? null : locale === "fa" ? "پیام پذیرش برای مهمان" : locale === "ar" ? "رسالة الاستقبال للضيف" : "Reception message for the guest";
    if (locale !== "fa") document.lines[0].policy = locale === "ar" ? "تطبق شروط الإلغاء المسجلة عند الحجز." : "Cancellation terms recorded at booking apply.";
    if (units === 8) document.lines[0].policy = ("شرایط لغو بر اساس سیاست ثبت‌شده در زمان رزرو و تأیید پذیرش اعمال می‌شود. ").repeat(4);
    await writeFile(path.join(output, name + ".pdf"), await renderHotelDocumentPdf(document, locale));
    await writeFile(path.join(output, name + ".html"), renderHotelDocumentHtml(document, locale));
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(closePdfRenderer);
