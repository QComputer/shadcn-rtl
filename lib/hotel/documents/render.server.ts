import "server-only";
import PDFDocument from "pdfkit";
import bidiFactory from "bidi-js";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { jalaliDayLabel } from "@/lib/booking/jalali-calendar";
import type { HotelDocument } from "./projection.server";

export type DocumentLocale = "fa" | "en" | "ar";
const keys = [
  "request", "voucher", "outcome", "pendingNotice", "confirmedNotice", "outcomeNotice", "document", "issued", "version",
  "summary", "reference", "status", "checkIn", "checkOut", "nights", "adults", "children", "units", "rooms",
  "room", "rate", "quantity", "capacity", "price", "assigned", "details", "beds", "area", "amenities", "guests",
  "number", "name", "roomUnit", "financial", "accommodation", "charges", "discounts", "total", "deposit", "paid",
  "balance", "paymentStatus", "method", "deadline", "refunded", "instructions", "messages", "message", "special",
  "policies", "policy", "cutoff", "retention", "firstNight", "wholeStay", "hours", "contact", "disclaimer", "page", "of",
] as const;
type Key = typeof keys[number];
const words: Record<DocumentLocale, Record<Key, string>> = {
  en: Object.fromEntries(keys.map((k, i) => [k, [
    "Booking request receipt", "Hotel booking voucher", "Booking outcome", "This is a request, not a confirmed reservation. Availability is subject to holds and management approval.", "Reservation confirmed", "Booking outcome recorded",
    "Document reference", "Issued", "Data version", "Booking summary", "Booking reference", "Status", "Check-in", "Check-out", "Nights", "Adults", "Children", "Requested units", "Room information",
    "Room type", "Rate plan", "Qty", "Capacity", "Price", "Assigned room", "Room details", "Bed configuration", "Area", "Amenities", "Registered guests",
    "No.", "Guest name", "Room / unit", "Financial summary", "Accommodation price", "Additional charges", "Discounts", "Total reservation amount", "Required deposit", "Verified paid amount",
    "Outstanding balance", "Payment status", "Payment method", "Payment deadline", "Refunded amount", "Payment instructions", "Messages", "Reception message", "Special requests",
    "Booking and cancellation policies", "Policy", "Free cancellation cutoff (hours)", "Cancellation retention", "First night", "Reservation total", "Hours before arrival", "Contact", "Booking document only. This is not an invoice or payment receipt.", "Page", "of",
  ][i]])) as Record<Key, string>,
  fa: Object.fromEntries(keys.map((k, i) => [k, [
    "رسید درخواست رزرو", "واچر رزرو هتل", "نتیجه رزرو", "این سند مربوط به درخواست است. رزرو پس از بررسی مدیریت و طبق شرایط نگهداری موجودی تأیید می‌شود.", "رزرو تأیید شده است", "نتیجه رزرو ثبت شده است",
    "شناسه سند", "تاریخ صدور", "نسخه داده", "خلاصه رزرو", "شناسه رزرو", "وضعیت", "ورود", "خروج", "تعداد شب", "تعداد بزرگسال", "تعداد کودک", "تعداد اتاق درخواستی", "اطلاعات اتاق‌ها",
    "نوع اتاق", "طرح نرخ", "تعداد", "ظرفیت", "قیمت", "اتاق تخصیص‌یافته", "جزئیات اتاق", "چیدمان تخت", "مساحت", "امکانات", "مهمانان ثبت‌شده",
    "ردیف", "نام مهمان", "اتاق", "خلاصه مالی", "هزینه اقامت", "هزینه‌های اضافی", "تخفیف", "مبلغ کل رزرو", "پیش‌پرداخت لازم", "مبلغ پرداخت تأییدشده",
    "مانده قابل پرداخت", "وضعیت پرداخت", "روش پرداخت", "مهلت پرداخت", "مبلغ بازپرداخت", "دستور پرداخت", "پیام‌ها", "پیام پذیرش", "درخواست ویژه",
    "شرایط رزرو و لغو", "شرایط", "مهلت لغو رایگان (ساعت)", "سهم کسرشده در لغو", "شب اول", "کل رزرو", "ساعت مانده تا ورود", "اطلاعات تماس", "این سند فاکتور یا رسید پرداخت نیست.", "صفحه", "از",
  ][i]])) as Record<Key, string>,
  ar: Object.fromEntries(keys.map((k, i) => [k, [
    "إيصال طلب الحجز", "قسيمة حجز الفندق", "نتيجة الحجز", "هذا طلب حجز يخضع التوفر فيه لسياسة الحجز المؤقت وموافقة الإدارة.", "تم تأكيد الحجز", "تم تسجيل نتيجة الحجز",
    "مرجع المستند", "تاريخ الإصدار", "إصدار البيانات", "ملخص الحجز", "مرجع الحجز", "الحالة", "الوصول", "المغادرة", "عدد الليالي", "البالغون", "الأطفال", "عدد الوحدات المطلوبة", "معلومات الغرف",
    "نوع الغرفة", "خطة السعر", "العدد", "السعة", "السعر", "الغرفة المخصصة", "تفاصيل الغرفة", "ترتيب الأسرة", "المساحة", "المرافق", "الضيوف المسجلون",
    "الرقم", "اسم الضيف", "الغرفة", "الملخص المالي", "سعر الإقامة", "رسوم إضافية", "الخصومات", "إجمالي الحجز", "العربون المطلوب", "المبلغ المدفوع المؤكد",
    "الرصيد المتبقي", "حالة الدفع", "طريقة الدفع", "موعد الدفع", "المبلغ المسترد", "تعليمات الدفع", "الرسائل", "رسالة الاستقبال", "طلبات خاصة",
    "سياسات الحجز والإلغاء", "السياسة", "مهلة الإلغاء المجاني (ساعة)", "نسبة الاستقطاع", "الليلة الأولى", "إجمالي الحجز", "ساعات قبل الوصول", "التواصل", "هذا المستند ليس فاتورة أو إيصال دفع.", "صفحة", "من",
  ][i]])) as Record<Key, string>,
};
const states: Record<DocumentLocale, Record<string, string>> = {
  en: { RECEIVED: "Received", IN_REVIEW: "In review", OPTION_OFFERED: "Option offered", CONFIRMED: "Confirmed", CHECKED_IN: "Checked in", CHECKED_OUT: "Checked out", CANCELLED: "Cancelled", DECLINED: "Declined", UNAVAILABLE: "Unavailable", CLOSED: "Closed", HELD: "Temporarily held", PENDING_PAYMENT: "Payment pending", NO_SHOW: "No show", EXPIRED: "Expired", UNPAID: "Unpaid", PAID: "Paid", PARTIALLY_PAID: "Partially paid", REFUNDED: "Refunded", PARTIALLY_REFUNDED: "Partially refunded", CASH: "Cash", POS: "Card terminal", BANK_TRANSFER: "Bank transfer" },
  fa: { RECEIVED: "دریافت‌شده", IN_REVIEW: "در حال بررسی", OPTION_OFFERED: "پیشنهاد ارائه شد", CONFIRMED: "تأییدشده", CHECKED_IN: "پذیرش‌شده", CHECKED_OUT: "پایان اقامت", CANCELLED: "لغوشده", DECLINED: "پذیرفته نشد", UNAVAILABLE: "ناموجود", CLOSED: "بسته‌شده", HELD: "نگهداری موقت", PENDING_PAYMENT: "در انتظار پرداخت", NO_SHOW: "عدم مراجعه", EXPIRED: "منقضی", UNPAID: "پرداخت‌نشده", PAID: "پرداخت‌شده", PARTIALLY_PAID: "پرداخت جزئی", REFUNDED: "بازپرداخت‌شده", PARTIALLY_REFUNDED: "بازپرداخت جزئی", CASH: "نقدی", POS: "کارت‌خوان", BANK_TRANSFER: "انتقال بانکی" },
  ar: { RECEIVED: "تم الاستلام", IN_REVIEW: "قيد المراجعة", OPTION_OFFERED: "تم تقديم خيار", CONFIRMED: "مؤكد", CHECKED_IN: "تم الوصول", CHECKED_OUT: "تمت المغادرة", CANCELLED: "ملغى", DECLINED: "مرفوض", UNAVAILABLE: "غير متاح", CLOSED: "مغلق", HELD: "محجوز مؤقتاً", PENDING_PAYMENT: "بانتظار الدفع", NO_SHOW: "لم يحضر", EXPIRED: "منتهي", UNPAID: "غير مدفوع", PAID: "مدفوع", PARTIALLY_PAID: "مدفوع جزئياً", REFUNDED: "تم رد المبلغ", PARTIALLY_REFUNDED: "تم رد جزء من المبلغ", CASH: "نقداً", POS: "جهاز البطاقة", BANK_TRANSFER: "تحويل بنكي" },
};
Object.assign(states.en, { REJECTED: "Rejected", NEW: "New", CONTACTED: "Reception contacted" });
Object.assign(states.fa, { REJECTED: "ردشده", NEW: "جدید", CONTACTED: "تماس پذیرش برقرار شد" });
Object.assign(states.ar, { REJECTED: "مرفوض", NEW: "جديد", CONTACTED: "تواصل الاستقبال" });
const beds: Record<DocumentLocale, Record<string, string>> = {
  en: { single: "Single", double: "Double", queen: "Queen", king: "King", sofa: "Sofa", bunk: "Bunk", crib: "Crib" },
  fa: { single: "تک‌نفره", double: "دونفره", queen: "کوئین", king: "کینگ", sofa: "مبل", bunk: "دوطبقه", crib: "تخت کودک" },
  ar: { single: "مفرد", double: "مزدوج", queen: "كوين", king: "كينغ", sofa: "أريكة", bunk: "بطابقين", crib: "سرير طفل" },
};
const bidi = bidiFactory();
const escape = (v: string) => v.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const fontPath = (bold = false) => path.join(process.cwd(), "public", "fonts", "Vazirmatn-" + (bold ? "Bold" : "Regular") + ".ttf");
type Table = { title: string; headers: string[]; widths: number[]; rows: string[][] };
type Layout = { title: string; notice: string; hotel: string; contact: string[]; identity: string[]; tables: Table[]; notes: { title: string; text: string }[]; disclaimer: string; color: string };

export function documentLayout(d: HotelDocument, locale: DocumentLocale): Layout {
  const t = words[locale];
  const n = (v: number | bigint) => new Intl.NumberFormat(locale === "fa" ? "fa-IR" : locale === "ar" ? "ar-u-nu-arab" : "en-US", { maximumFractionDigits: 0 }).format(v);
  const money = (v: string | null) => {
    if (v === null) return "—";
    const unit = d.currency === "IRR" ? ({ fa: "ریال", ar: "ريال إيراني", en: "IRR" })[locale] :
      d.currency === "TOMAN" ? ({ fa: "تومان", ar: "تومان", en: "Toman" })[locale] : d.currency || "";
    return (n(BigInt(v)) + " " + unit).trim();
  };
  const date = (v: string) => {
    const iso = v.slice(0, 10);
    if (locale === "fa") return jalaliDayLabel(iso, "fa") + "\n" + iso;
    return new Intl.DateTimeFormat(locale === "ar" ? "ar-u-nu-arab" : "en-GB", { dateStyle: "medium", calendar: "gregory", timeZone: "UTC" }).format(new Date(iso + "T12:00:00Z"));
  };
  const unknown = { en: "Unknown", fa: "نامشخص", ar: "غير معروف" }[locale];
  const state = (s: string | null) => s ? s.split(" / ").map(v => states[locale][v] || unknown).join(" / ") : "—";
  const localized = (values: Record<string, string> | undefined, fallback: string | null) => values?.[locale] || values?.en || values?.fa || fallback || "—";
  const tables: Table[] = [];
  tables.push({ title: t.summary, headers: [], widths: [110, 139, 110, 140], rows: [
    [t.reference, d.bookingReference, t.status, state(d.status)],
    [t.checkIn, date(d.checkIn) + "\n" + d.checkInTime, t.checkOut, date(d.checkOut) + "\n" + d.checkOutTime],
    [t.nights, n(d.nights), t.units, n(d.lines.length)],
    [t.adults, n(d.adults), t.children, n(d.children)],
  ] });
  const grouped = new Map<string, { line: HotelDocument["lines"][number]; count: number; assigned: string[]; amount: bigint | null }>();
  for (const line of d.lines) {
    const room = localized(line.roomLocalized, line.room), rate = localized(line.rateLocalized, line.rate);
    const key = JSON.stringify([room, rate, line.capacity, line.beds, line.size, line.amenities]);
    const group = grouped.get(key) || { line, count: 0, assigned: [], amount: null };
    group.count++; if (line.assigned) group.assigned.push(line.assigned);
    if (line.amount !== null) group.amount = (group.amount || BigInt(0)) + BigInt(line.amount);
    grouped.set(key, group);
  }
  tables.push({ title: t.rooms, headers: [t.room, t.rate, t.quantity, t.capacity, t.price, t.assigned], widths: [105, 75, 38, 53, 119, 109],
    rows: [...grouped.values()].map(g => [localized(g.line.roomLocalized, g.line.room), localized(g.line.rateLocalized, g.line.rate), n(g.count), g.line.capacity === null ? "—" : n(g.line.capacity), money(g.amount === null ? null : String(g.amount)), g.assigned.join("\n") || "—"]) });
  const details = [...grouped.values()].map(g => {
    const r = g.line;
    const bedText = r.beds?.split(/,\s*/).map(b => {
      const m = /^(\d+)\s+([a-z]+)$/i.exec(b);
      return m && beds[locale][m[2].toLowerCase()] ? n(Number(m[1])) + " × " + beds[locale][m[2].toLowerCase()] : b;
    }).join(" · ") || "—";
    const areaUnit = locale === "fa" ? "متر مربع" : locale === "ar" ? "متر مربع" : "m²";
    return [localized(r.roomLocalized, r.room), bedText, r.size ? n(Number(r.size)) + " " + areaUnit : "—", r.amenities.join(" · ") || "—"];
  });
  const currentAmenities = d.lines.some(r => r.amenitiesCurrent && r.amenities.length);
  const amenityLabel = currentAmenities ? t.amenities + ({ fa: " (فعلی)", ar: " (الحالية)", en: " (current)" })[locale] : t.amenities;
  if (details.some(r => r.slice(1).some(v => v !== "—"))) tables.push({ title: t.details, headers: [t.room, t.beds, t.area, amenityLabel], widths: [110, 125, 75, 189], rows: details });
  const guests = d.lines.flatMap((r, i) => r.guests.map(name => ({ name, room: r.assigned || n(i + 1) })));
  if (guests.length) tables.push({ title: t.guests, headers: [t.number, t.name, t.roomUnit], widths: [55, 300, 144],
    rows: guests.map((g, i) => [n(i + 1), g.name, g.room]) });
  const financial: string[][] = [];
  const add = (label: string, value: string | null | undefined) => { if (value !== null && value !== undefined && value !== "") financial.push([label, value]); };
  if (d.accommodation !== null && d.accommodation !== undefined) add(t.accommodation, money(d.accommodation));
  if (d.additionalCharges && d.additionalCharges !== "0") add(t.charges, money(d.additionalCharges));
  if (d.discounts && d.discounts !== "0") add(t.discounts, money(d.discounts));
  if (d.total !== null) add(t.total, money(d.total));
  if (d.deposit !== null) add(t.deposit, money(d.deposit));
  if (d.paid !== null) add(t.paid, money(d.paid));
  if (d.balance !== null) add(t.balance, money(d.balance));
  if (d.paymentStatus) add(t.paymentStatus, state(d.paymentStatus));
  if (d.paymentMethod) add(t.method, state(d.paymentMethod));
  if (d.deadline) add(t.deadline, date(d.deadline) + "\n" + d.deadline.slice(11, 16) + " UTC");
  if (d.refunded && d.refunded !== "0") add(t.refunded, money(d.refunded));
  if (financial.length) tables.push({ title: t.financial, headers: [], widths: [260, 239], rows: financial });
  const notes: Layout["notes"] = [];
  const arrival = { fa: "مانده هنگام ورود در پذیرش پرداخت می‌شود.", ar: "يُدفع الرصيد عند الوصول في الاستقبال.", en: "Pay the outstanding balance at reception on arrival." };
  if (d.paymentInstructions || d.paymentOnArrival) notes.push({ title: t.instructions, text: d.paymentInstructions || arrival[locale] });
  if (d.message) notes.push({ title: t.message, text: d.message });
  if (d.specialRequests) notes.push({ title: t.special, text: d.specialRequests });
  const policies = new Set<string>();
  for (const r of d.lines) {
    const p = r.policyTerms;
    const parts = [r.policy, p?.cutoffHours != null ? t.cutoff + ": " + n(p.cutoffHours) : null,
      p?.retention != null ? t.retention + ": " + n(p.retention * 100) + "%" : null,
      ...(p?.tiers || []).map(x => t.hours + ": " + n(x.hours) + " · " + n(x.basisPoints / 100) + "% · " + (x.basis === "FIRST_NIGHT" ? t.firstNight : t.wholeStay))].filter(Boolean).join("\n");
    if (parts) policies.add(parts);
  }
  if (policies.size) notes.push({ title: t.policies, text: [...policies].join("\n\n") });
  return { title: d.kind === "REQUEST" ? t.request : d.kind === "VOUCHER" ? t.voucher : t.outcome,
    notice: d.kind === "REQUEST" ? t.pendingNotice : d.kind === "VOUCHER" ? t.confirmedNotice : t.outcomeNotice,
    hotel: localized(d.hotelLocalized, d.hotel), contact: [d.address, d.phone, d.website].filter((v): v is string => !!v),
    identity: [t.document + ": " + d.reference, t.issued + ": " + date(d.issuedAt).replace(/\n/g, " · "), t.version + ": " + n(d.version)],
    tables, notes, disclaimer: t.disclaimer, color: d.brandColor && /^#[0-9a-f]{6}$/i.test(d.brandColor) ? d.brandColor : "#27586a" };
}

export function renderHotelDocumentHtml(d: HotelDocument, locale: DocumentLocale) {
  const l = documentLayout(d, locale);
  const cell = (s: string) => '<bdi dir="auto">' + escape(isolateLtr(s)) + "</bdi>";
  return '<!doctype html><html lang="' + locale + '" dir="' + (locale === "en" ? "ltr" : "rtl") + '"><head><meta charset="utf-8"><title>' + escape(l.title) + '</title><style>' +
    '@font-face{font-family:Vazirmatn;src:url(/fonts/Vazirmatn-Regular.ttf)}@font-face{font-family:Vazirmatn;src:url(/fonts/Vazirmatn-Bold.ttf);font-weight:700}' +
    '@page{size:A4 portrait;margin:14mm;@bottom-center{content:"' + words[locale].page + ' " counter(page) " ' + words[locale].of + ' " counter(pages);font-size:9pt;color:#53646b}}*{box-sizing:border-box}body{font:11pt/1.45 Vazirmatn,Tahoma,sans-serif;color:#202b31;background:white;max-width:182mm;margin:10mm auto}' +
    'header{border-bottom:2px solid ' + l.color + ';padding-bottom:5px}.header-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;break-inside:avoid}header img{max-width:65px;max-height:48px}h1{font-size:17pt;margin:3px 0;color:' + l.color + '}h2{font-size:14pt;margin:8px 0 3px;color:' + l.color + ';break-after:avoid}' +
    'p{margin:2px 0;white-space:pre-wrap;overflow-wrap:anywhere}table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:10pt;line-height:1.3}thead{display:table-header-group}th,td{border-bottom:1px solid #d5dce0;padding:3px 4px;text-align:start;vertical-align:top;white-space:pre-wrap;overflow-wrap:anywhere}th{background:#f1f4f5}tr{break-inside:avoid}section{margin:5px 0}footer{border-top:1px solid #aaa;margin-top:8px;font-size:9pt;break-inside:avoid}bdi{unicode-bidi:isolate}@media print{body{margin:0;max-width:none}h2{break-after:avoid}}' +
    '</style></head><body><header><div class="header-grid"><div>' + (d.logo ? '<img alt="" src="' + escape(d.logo) + '">' : "") + '<strong>' + cell(l.hotel) + '</strong>' +
    l.contact.map(v => '<p>' + cell(v) + '</p>').join("") + '</div><div><h1>' + escape(l.title) + '</h1>' +
    l.identity.map(v => '<p>' + cell(v) + '</p>').join("") + '</div></div><p>' + escape(l.notice) + '</p></header>' +
    l.tables.map(t => '<section><h2>' + escape(t.title) + '</h2><table><colgroup>' + t.widths.map(w => '<col style="width:' + w / 499 * 100 + '%">').join("") +
      '</colgroup>' + (t.headers.length ? '<thead><tr>' + t.headers.map(h => '<th>' + escape(h) + '</th>').join("") + '</tr></thead>' : "") +
      '<tbody>' + t.rows.map(r => '<tr>' + r.map(v => '<td>' + cell(v) + '</td>').join("") + '</tr>').join("") + '</tbody></table></section>').join("") +
    l.notes.map(n => '<section><h2>' + escape(n.title) + '</h2><p>' + cell(n.text) + '</p></section>').join("") +
    '<footer>' + escape(l.disclaimer) + '</footer></body></html>';
}

// UAX #9 determines visual run order. Fontkit shapes each logical run exactly
// once with its resolved direction. Explicit isolates protect LTR identifiers.
function isolateLtr(text: string) {
  return text.replace(
    /\+[\d۰-۹٠-٩][\d۰-۹٠-٩ ()-]*[\d۰-۹٠-٩]|[A-Za-z][A-Za-z0-9.,:\/+%_@-]*(?: (?:[A-Za-z][A-Za-z0-9.,:\/+%_@-]*|\([A-Za-z0-9][A-Za-z0-9 .:+/%_-]*\)))*|\([A-Za-z0-9][A-Za-z0-9 .:+/%_-]*\)|[0-9۰-۹٠-٩][0-9۰-۹٠-٩.,:\/+%_@٬٫-]*/gu,
    v => "\u2066" + v + "\u2069",
  );
}

function visualRuns(text: string, rtl: boolean) {
  const isolated = isolateLtr(text);
  const levels = bidi.getEmbeddingLevels(isolated, rtl ? "rtl" : "ltr");
  const indices = Array.from({ length: isolated.length }, (_, i) => i);
  for (const [a, b] of bidi.getReorderSegments(isolated, levels)) {
    const part = indices.slice(a, b + 1).reverse(); indices.splice(a, b - a + 1, ...part);
  }
  const groups: { level: number; indices: number[] }[] = [];
  for (const i of indices) {
    if (/[\u2066-\u2069]/u.test(isolated[i])) continue;
    const g = groups.at(-1), last = g?.indices.at(-1);
    if (g && last !== undefined && g.level === levels.levels[i] && Math.abs(last - i) === 1) g.indices.push(i);
    else groups.push({ level: levels.levels[i], indices: [i] });
  }
  return groups.map(g => ({ direction: g.level % 2 ? "rtl" : "ltr",
    text: g.indices.sort((a, b) => a - b).map(i => isolated[i]).join("") }));
}

export async function renderHotelDocumentPdf(d: HotelDocument, locale: DocumentLocale): Promise<Buffer> {
  const layout = documentLayout(d, locale), rtl = locale !== "en", t = words[locale];
  const doc = new PDFDocument({ size: "A4", margin: 0, bufferPages: true, info: { Title: layout.title, Author: layout.hotel } });
  const chunks: Buffer[] = [];
  const result = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", c => chunks.push(Buffer.from(c))); doc.on("end", () => resolve(Buffer.concat(chunks))); doc.on("error", reject);
  });
  doc.registerFont("DocumentRegular", fontPath()).registerFont("DocumentBold", fontPath(true));
  // PDFKit exposes no direction option for its embedded font. Its fontkit
  // instance accepts an explicit direction, avoiding Arabic-script inference
  // for Persian digit runs. The feature list also disables PDFKit word splitting.
  type Font = { layout: (s: string, features?: string[], script?: string, language?: string, direction?: string) => unknown };
  let direction: "rtl" | "ltr" = "ltr";
  for (const name of ["DocumentRegular", "DocumentBold"]) {
    doc.font(name);
    const font = (doc as unknown as { _font: { font: Font } })._font.font;
    const original = font.layout.bind(font);
    font.layout = (s, f, script, language) => original(s, f, script, language, direction);
  }
  const setFont = (bold: boolean) => { doc.font(bold ? "DocumentBold" : "DocumentRegular"); };
  setFont(false);
  const shape = { features: [] as never[] };
  const runs = (s: string) => visualRuns(s, rtl);
  const measure = (s: string, size: number) => {
    doc.fontSize(size);
    return runs(s).reduce((sum, r) => { direction = r.direction as typeof direction; return sum + doc.widthOfString(r.text, shape); }, 0);
  };
  const draw = (s: string, x: number, y: number, size: number, color = "#202b31") => {
    doc.fontSize(size).fillColor(color);
    const rs = runs(s), width = rs.reduce((sum, r) => { direction = r.direction as typeof direction; return sum + doc.widthOfString(r.text, shape); }, 0);
    let cursor = rtl ? x - width : x;
    doc.markContent("Span", { actual: s });
    for (const r of rs) {
      direction = r.direction as typeof direction;
      const w = doc.widthOfString(r.text, shape);
      doc.text(r.text, cursor, y, { lineBreak: false, ...shape }); cursor += w;
    }
    doc.endMarkedContent();
  };
  const wrap = (s: string, width: number, size: number) => {
    const lines: string[] = [];
    for (const part of s.split(/\r?\n/)) {
      let line = "";
      for (const word of part.split(/\s+/)) {
        const candidate = line ? line + " " + word : word;
        if (line && measure(candidate, size) > width) { lines.push(line); line = ""; }
        if (measure(word, size) > width) {
          for (const seg of new Intl.Segmenter(locale, { granularity: "grapheme" }).segment(word)) {
            if (line && measure(line + seg.segment, size) > width) { lines.push(line); line = ""; }
            line += seg.segment;
          }
        } else line = line ? line + " " + word : word;
      }
      lines.push(line);
    }
    return lines;
  };
  const margin = 48, width = 499, bottom = 785, lineHeight = 13, padding = 4;
  let y = margin;
  const textAt = (s: string, x: number, top: number, size: number, color?: string) => draw(s, x, top, size, color);
  const next = () => {
    doc.addPage(); y = margin;
    setFont(false);
    const id = d.bookingReference;
    textAt(id, rtl ? margin + width : margin, y, 9, "#53646b"); y += 24;
  };
  const paragraph = (s: string, size = 11, color = "#202b31") => {
    const bold = size >= 14;
    setFont(bold);
    for (const line of wrap(s, width, size)) {
      if (y + size * 1.4 > bottom) { next(); setFont(bold); }
      textAt(line, rtl ? margin + width : margin, y, size, color); y += size * 1.4;
    }
  };
  const headerBlock = (items: { text: string; size: number; color: string }[], anchor: number, top: number, available: number) => {
    let at = top;
    for (const item of items) {
      setFont(item.size >= 14);
      for (const line of wrap(item.text, available, item.size)) {
        textAt(line, anchor, at, item.size, item.color); at += item.size * 1.4;
      }
    }
    return at;
  };
  let hotelTop = y;
  if (d.logo) {
    try {
      doc.image(await readFile(path.join(process.cwd(), "public", d.logo)), rtl ? margin + width - 58 : margin, y, { fit: [58, 42] });
      hotelTop += 48;
    } catch { /* Optional local branding. */ }
  }
  const hotelEnd = headerBlock([{ text: layout.hotel, size: 16, color: layout.color },
    ...layout.contact.map(text => ({ text, size: 9, color: "#53646b" }))], rtl ? margin + width : margin, hotelTop, 230);
  const titleEnd = headerBlock([{ text: layout.title, size: 17, color: layout.color },
    ...layout.identity.map(text => ({ text, size: 9, color: "#53646b" }))], rtl ? margin + 235 : margin + 264, y, 235);
  y = Math.max(hotelEnd, titleEnd) + 5;
  doc.moveTo(margin, y).lineTo(margin + width, y).strokeColor(layout.color).lineWidth(1).stroke();
  y += 7; paragraph(layout.notice, 10); y += 8;
  for (const table of layout.tables) {
    const columns = table.widths;
    const rowLines = (row: string[], size: number, bold = false) => { setFont(bold); return row.map((v, i) => wrap(v, columns[i] - 12, size)); };
    const height = (cells: string[][]) => Math.max(...cells.map(c => c.length), 1) * lineHeight + padding;
    const paint = (cells: string[][], h: number, size: number, header: boolean) => {
      setFont(header);
      let x = rtl ? margin + width : margin;
      if (header) doc.rect(margin, y, width, h).fill("#f0f3f4");
      for (let i = 0; i < columns.length; i++) {
        const w = columns[i], left = rtl ? x - w : x, anchor = rtl ? left + w - 6 : left + 6;
        for (let j = 0; j < cells[i].length; j++) textAt(cells[i][j], anchor, y + 3 + j * lineHeight, size, header ? layout.color : "#202b31");
        x += rtl ? -w : w;
      }
      doc.moveTo(margin, y + h).lineTo(margin + width, y + h).strokeColor("#d5dce0").lineWidth(0.5).stroke(); y += h;
    };
    const headerCells = table.headers.length ? rowLines(table.headers, 10, true) : null;
    const headerHeight = headerCells ? height(headerCells) : 0;
    const heading = () => { paragraph(table.title, 14, layout.color); if (headerCells) paint(headerCells, headerHeight, 10, true); };
    const firstHeight = table.rows.length ? height(rowLines(table.rows[0], 10)) : 0;
    if (y + 28 + headerHeight + Math.min(firstHeight, 100) > bottom) next();
    heading();
    for (const row of table.rows) {
      const cells = rowLines(row, 10);
      if (y + height(cells) > bottom && height(cells) < 600) { next(); heading(); }
      let offset = 0;
      const count = Math.max(...cells.map(c => c.length));
      while (offset < count) {
        let fit = Math.floor((bottom - y - padding) / lineHeight);
        if (fit < 1) { next(); heading(); fit = Math.floor((bottom - y - padding) / lineHeight); }
        const take = Math.min(fit, count - offset);
        const slice = cells.map(c => c.slice(offset, offset + take));
        paint(slice, take * lineHeight + padding, 10, false); offset += take;
        if (offset < count) { next(); heading(); }
      }
    }
    y += 6;
  }
  for (const [index, note] of layout.notes.entries()) {
    setFont(false);
    const needed = 22 + wrap(note.text, width, 10).length * 14 + (index === layout.notes.length - 1 ? 14 : 0);
    if (y + Math.min(needed, 600) > bottom) next();
    paragraph(note.title, 14, layout.color); paragraph(note.text, 10); y += 8;
  }
  if (y + 25 > bottom) next();
  paragraph(layout.disclaimer, 9, "#53646b");
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(i);
    setFont(false);
    const nf = new Intl.NumberFormat(locale === "fa" ? "fa-IR" : locale === "ar" ? "ar-u-nu-arab" : "en-US", { useGrouping: false });
    textAt(t.page + " " + nf.format(i + 1) + " " + t.of + " " + nf.format(range.count), rtl ? margin + width : margin, 800, 9, "#53646b");
  }
  // Keep the embedded glyphs localized. The ToUnicode fallback normalizes
  // digits for extractors that ignore ActualText and misclassify Persian
  // digits as RTL. ActualText retains the original localized logical text.
  type Embedded = { unicode: number[][] };
  for (const bold of [false, true]) {
    setFont(bold);
    const embedded = (doc as unknown as { _font: Embedded })._font;
    for (const codes of embedded.unicode) {
      if (!codes) continue;
      for (let i = 0; i < codes.length; i++) {
        const c = codes[i];
        if (c >= 0x06f0 && c <= 0x06f9) codes[i] = 0x30 + c - 0x06f0;
        else if (c >= 0x0660 && c <= 0x0669) codes[i] = 0x30 + c - 0x0660;
        else if (c === 0x066c) codes[i] = 0x2c;
        else if (c === 0x066b) codes[i] = 0x2e;
      }
    }
  }
  doc.end();
  return result;
}
