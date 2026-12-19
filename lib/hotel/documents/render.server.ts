import "server-only";
import { renderChromiumPdf, type PdfAsset } from "@/lib/documents/chromium-pdf.server";
import { isCanonicalTenantDiskUrl } from "@/lib/storage/media-url-validator";
import { getPersistentDiskAssetMetadata, readPersistentDiskAsset } from "@/lib/storage/persistent-disk-storage";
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
Object.assign(words.fa, { voucher: "تأییدیه رزرو هتل", price: "مبلغ کل اقامت", beds: "چیدمان تخت‌ها" });
Object.assign(words.ar, { price: "إجمالي الإقامة" });
Object.assign(words.en, { price: "Total stay price" });
Object.assign(states.en, { REJECTED: "Rejected", NEW: "New", CONTACTED: "Reception contacted" });
Object.assign(states.fa, { REJECTED: "ردشده", NEW: "جدید", CONTACTED: "تماس پذیرش برقرار شد" });
Object.assign(states.ar, { REJECTED: "مرفوض", NEW: "جديد", CONTACTED: "تواصل الاستقبال" });
const beds: Record<DocumentLocale, Record<string, string>> = {
  en: { single: "Single", double: "Double", queen: "Queen", king: "King", sofa: "Sofa", bunk: "Bunk", crib: "Crib" },
  fa: { single: "تخت یک‌نفره", double: "تخت دونفره", queen: "تخت کوئین‌سایز", king: "تخت کینگ‌سایز", sofa: "تخت‌خواب‌شو", bunk: "تخت دوطبقه", crib: "تخت کودک" },
  ar: { single: "مفرد", double: "مزدوج", queen: "كوين", king: "كينغ", sofa: "أريكة", bunk: "بطابقين", crib: "سرير طفل" },
};
const escape = (v: string) => v.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
type Table = { title: string; headers: string[]; widths: number[]; rows: string[][] };
type Layout = { title: string; notice: string; status: string; statusLabel: string; hotel: string; contact: string[]; identity: string[]; tables: Table[]; notes: { title: string; text: string }[]; disclaimer: string; color: string };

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
    [t.checkIn, date(d.checkIn) + " · " + d.checkInTime, t.checkOut, date(d.checkOut) + " · " + d.checkOutTime],
    [t.nights, n(d.nights), t.units, n(d.lines.length)],
    [t.adults, n(d.adults), t.children, n(d.children)],
  ] });
  const grouped = new Map<string, { line: HotelDocument["lines"][number]; count: number; assigned: string[]; amount: bigint | null }>();
  for (const line of d.lines) {
    const room = localized(line.roomLocalized, line.room), rate = localized(line.rateLocalized, line.rate);
    const key = JSON.stringify([room, rate, line.capacity, line.beds, line.size, line.amenities, line.nightlyRates]);
    const group = grouped.get(key) || { line, count: 0, assigned: [], amount: null };
    group.count++; if (line.assigned) group.assigned.push(line.assigned);
    if (line.amount !== null) group.amount = (group.amount || BigInt(0)) + BigInt(line.amount);
    grouped.set(key, group);
  }
  tables.push({ title: t.rooms, headers: [t.room, t.rate, t.quantity, t.capacity, t.price, t.assigned], widths: [105, 75, 38, 53, 119, 109],
    rows: [...grouped.values()].map(g => [localized(g.line.roomLocalized, g.line.room), localized(g.line.rateLocalized, g.line.rate), n(g.count), g.line.capacity === null ? "—" : n(g.line.capacity), money(g.amount === null ? null : String(g.amount)), g.assigned.join("\n") || "—"]) });
  const nightly = [...grouped.values()].filter(g => g.line.nightlyRates?.length);
  if (nightly.length) tables.push({
    title: { fa: "نرخ شبانه به ترتیب شب‌های اقامت", ar: "الأسعار الليلية بترتيب ليالي الإقامة", en: "Nightly rates in stay order" }[locale],
    headers: [t.room, { fa: "نرخ هر شب", ar: "سعر كل ليلة", en: "Rate per night" }[locale]], widths: [210, 289],
    rows: nightly.map(g => [localized(g.line.roomLocalized, g.line.room), g.line.nightlyRates!.every(v => v === g.line.nightlyRates![0])
      ? money(g.line.nightlyRates![0]) : g.line.nightlyRates!.map((v, i) => n(i + 1) + " · " + money(v)).join("\n")]),
  });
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
  const compact: string[][] = [];
  if (d.total !== null) {
    compact.push([t.total, money(d.total), d.paid !== null ? t.paid : "", d.paid !== null ? money(d.paid) : ""]);
    if (d.balance !== null || d.paymentStatus) compact.push([d.balance !== null ? t.balance : "", d.balance !== null ? money(d.balance) : "", d.paymentStatus ? t.paymentStatus : "", d.paymentStatus ? state(d.paymentStatus) : ""]);
    tables.splice(1, 0, { title: t.financial, headers: [], widths: [115, 134, 115, 135], rows: compact });
  }
  if (d.accommodation !== null && d.accommodation !== undefined) add(t.accommodation, money(d.accommodation));
  if (d.additionalCharges && d.additionalCharges !== "0") add(t.charges, money(d.additionalCharges));
  if (d.discounts && d.discounts !== "0") add(t.discounts, money(d.discounts));
  if (!compact.length && d.total !== null) add(t.total, money(d.total));
  if (d.deposit !== null) add(t.deposit, money(d.deposit));
  if (!compact.length && d.paid !== null) add(t.paid, money(d.paid));
  if (!compact.length && d.balance !== null) add(t.balance, money(d.balance));
  if (!compact.length && d.paymentStatus) add(t.paymentStatus, state(d.paymentStatus));
  if (d.paymentMethod) add(t.method, state(d.paymentMethod));
  if (d.deadline) add(t.deadline, date(d.deadline) + "\n" + d.deadline.slice(11, 16) + " UTC");
  if (d.refunded && d.refunded !== "0") add(t.refunded, money(d.refunded));
  if (compact.length && financial.length && financial.length <= 2) {
    tables[1].rows.push([...financial[0], ...(financial[1] || ["", ""])]);
  } else if (financial.length) tables.push({ title: compact.length ? { fa: "جزئیات پرداخت", ar: "تفاصيل الدفع", en: "Payment details" }[locale] : t.financial, headers: [], widths: [260, 239], rows: financial });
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
    status: state(d.status), statusLabel: { fa: "وضعیت رزرو", ar: "حالة الحجز", en: "Booking status" }[locale],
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
    '@page{size:A4 portrait;margin:14mm;@top-left{content:"' + l.hotel.replace(/[<>"\\\r\n]/g, " ").slice(0, 70) + '";font:8pt Vazirmatn;color:#53646b}@top-right{content:"' + d.bookingReference.replace(/[^A-Za-z0-9_-]/g, "_") + '";font:8pt Vazirmatn;color:#53646b}@bottom-center{content:"' + words[locale].page + ' " counter(page) " ' + words[locale].of + ' " counter(pages);font-size:9pt;color:#53646b}}@page:first{@top-left{content:none}@top-right{content:none}}*{box-sizing:border-box}body{font:11pt/1.45 Vazirmatn,Tahoma,sans-serif;color:#202b31;background:white;max-width:182mm;margin:10mm auto}' +
    'header{border-bottom:2px solid ' + l.color + ';padding-bottom:5px}.header-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;break-inside:avoid}.brand{display:flex;align-items:flex-start;gap:8px}header img{display:block;max-width:48px;max-height:42px;object-fit:contain;flex-shrink:0}.hotel-name{font-size:14pt;color:' + l.color + '}.status{border:1.5px solid #222;padding:4px 8px;margin:6px 0;break-inside:avoid}.status strong{font-size:12pt}h1{font-size:17pt;margin:3px 0;color:' + l.color + '}h2{font-size:14pt;margin:8px 0 3px;color:' + l.color + ';break-after:avoid}' +
    'p{margin:2px 0;white-space:pre-wrap;overflow-wrap:anywhere}table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:10pt;line-height:1.3}thead{display:table-header-group}th,td{border-bottom:1px solid #d5dce0;padding:2px 4px;text-align:start;vertical-align:top;white-space:pre-wrap;overflow-wrap:anywhere}th{background:#f1f4f5}tr{break-inside:avoid}section{margin:4px 0}h2{margin:6px 0 3px}footer{border-top:1px solid #aaa;margin-top:6px;font-size:9pt;break-inside:avoid}bdi{unicode-bidi:isolate}@media print{body{margin:0;max-width:none}h2{break-after:avoid}}' +
    '</style></head><body><header><div class="header-grid"><div class="brand">' + (d.logo ? '<img alt="" src="' + escape(d.logo) + '">' : "") + '<div><strong class="hotel-name">' + cell(l.hotel) + '</strong>' +
    l.contact.map(v => '<p>' + cell(v) + '</p>').join("") + '</div></div><div><h1>' + escape(l.title) + '</h1>' +
    l.identity.map(v => '<p>' + cell(v) + '</p>').join("") + '</div></div><p>' + escape(l.notice) + '</p></header>' +
    '<div class="status">' + escape(l.statusLabel) + ' · <strong>' + cell(l.status) + '</strong></div>' +
    l.tables.map(t => '<section><h2>' + escape(t.title) + '</h2><table><colgroup>' + t.widths.map(w => '<col style="width:' + w / 499 * 100 + '%">').join("") +
      '</colgroup>' + (t.headers.length ? '<thead><tr>' + t.headers.map(h => '<th>' + escape(h) + '</th>').join("") + '</tr></thead>' : "") +
      '<tbody>' + t.rows.map(r => '<tr>' + r.map(v => '<td>' + cell(v) + '</td>').join("") + '</tr>').join("") + '</tbody></table></section>').join("") +
    l.notes.map(n => '<section><h2>' + escape(n.title) + '</h2><p>' + cell(n.text) + '</p></section>').join("") +
    '<footer>' + escape(l.disclaimer) + '</footer></body></html>';
}

function isolateLtr(text: string) {
  return text.replace(
    /\+[\d۰-۹٠-٩][\d۰-۹٠-٩ ()-]*[\d۰-۹٠-٩]|[A-Za-z][A-Za-z0-9.,:\/+%_@-]*(?: (?:[A-Za-z][A-Za-z0-9.,:\/+%_@-]*|\([A-Za-z0-9][A-Za-z0-9 .:+/%_-]*\)))*|\([A-Za-z0-9][A-Za-z0-9 .:+/%_-]*\)|[0-9۰-۹٠-٩][0-9۰-۹٠-٩.,:\/+%_@٬٫-]*/gu,
    v => "\u2066" + v + "\u2069",
  );
}


export async function renderHotelDocumentPdf(d: HotelDocument, locale: DocumentLocale): Promise<Buffer> {
  const assets: Record<string, PdfAsset> = {};
  for (const weight of ["Regular", "Bold"]) {
    const url = "/fonts/Vazirmatn-" + weight + ".ttf";
    assets[url] = { contentType: "font/ttf", body: await readFile(path.join(process.cwd(), "public", url)) };
  }
  let document = d;
  if (d.logo && /^\/brand\/[a-zA-Z0-9_./-]+\.(png|jpe?g)$/i.test(d.logo) && !d.logo.includes("..")) {
    try {
      assets[d.logo] = { contentType: /\.png$/i.test(d.logo) ? "image/png" : "image/jpeg",
        body: await readFile(path.join(process.cwd(), "public", d.logo)) };
    } catch { document = { ...d, logo: null }; }
  } else if (d.logo) {
    const filename = d.logo.split("/").at(-1);
    if (d.logoOrganizationId && filename && /\.(png|jpe?g|webp|gif)$/i.test(filename) &&
        isCanonicalTenantDiskUrl(d.logo, d.logoOrganizationId, filename)) {
      const reference = { organizationId: d.logoOrganizationId, key: `tenants/${d.logoOrganizationId}/uploads/${filename}` };
      try {
        const metadata = await getPersistentDiskAssetMetadata(reference);
        const asset = metadata?.access === "public" && /^image\/(png|jpeg|webp|gif)$/.test(metadata.mimeType)
          ? await readPersistentDiskAsset(reference) : null;
        if (asset && metadata) assets[d.logo] = { contentType: metadata.mimeType, body: asset.buffer };
        else document = { ...d, logo: null };
      } catch { document = { ...d, logo: null }; }
    } else document = { ...d, logo: null };
  }
  return renderChromiumPdf(renderHotelDocumentHtml(document, locale), assets);
}
