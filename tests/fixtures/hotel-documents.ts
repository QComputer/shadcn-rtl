import type { HotelDocument } from "@/lib/hotel/documents/projection.server";

export function syntheticHotelDocument(kind: HotelDocument["kind"] = "REQUEST"): HotelDocument {
  return {
    kind, reference: "HD-DEMO-001", bookingReference: "DEMO-BOOKING-001",
    issuedAt: "2026-12-20T10:00:00Z", version: 3,
    status: kind === "REQUEST" ? "RECEIVED" : kind === "VOUCHER" ? "CONFIRMED" : "CANCELLED",
    hotel: "Sample Hotel", hotelLocalized: { fa: "هتل نمونه", ar: "فندق تجريبي", en: "Sample Hotel" },
    logo: null, address: "تهران، خیابان نمونه", phone: "+98 21 1234 5678", website: null, brandColor: "#27586a",
    checkIn: "2027-01-10", checkOut: "2027-01-13", nights: 3, checkInTime: "14:00", checkOutTime: "12:00",
    adults: 16, children: 0,
    lines: Array.from({ length: 8 }, (_, i) => ({
      room: "Deluxe Suite " + (i + 1), roomLocalized: { fa: "سوئیت دلوکس " + (i + 1), ar: "جناح ديلوكس " + (i + 1), en: "Deluxe Suite " + (i + 1) },
      rate: "Flexible", rateLocalized: { fa: "نرخ انعطاف‌پذیر", ar: "سعر مرن", en: "Flexible" }, capacity: 2,
      beds: "1 queen", size: "30", amenities: ["Wi-Fi (5 GHz)", "صبحانه"],
      assigned: kind === "VOUCHER" ? String(101 + i) : null,
      guests: ["مهمان نمونه " + (i * 2 + 1), "ضيف تجريبي " + (i * 2 + 2)],
      amount: "12345678", nightlyRates: ["4115226", "4115226", "4115226"], policy: "لغو رزرو طبق شرایط تأییدشده هنگام ثبت درخواست انجام می‌شود.",
    })),
    currency: "IRR", total: "98765424", paid: "12345678", refunded: "0", balance: "86419746",
    deposit: "12345678", paymentStatus: "PARTIALLY_PAID", paymentMethod: "BANK_TRANSFER",
    deadline: null, paymentInstructions: null, message: kind === "OUTCOME" ? "Guest-visible explanation" : null,
    specialRequests: "Synthetic request",
  };
}
