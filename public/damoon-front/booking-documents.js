const copy = {
  en: ["Download PDF", "Print document", "Preparing document…", "Document unavailable. Check your tracking details and try again."],
  fa: ["دریافت PDF", "چاپ سند", "در حال آماده‌سازی سند…", "سند در دسترس نیست. اطلاعات پیگیری را بررسی و دوباره تلاش کنید."],
  ar: ["تنزيل PDF", "طباعة المستند", "جارٍ إعداد المستند…", "المستند غير متاح. تحقق من بيانات التتبع وحاول مجدداً."],
};
const titles = {
  en: { REQUEST: "Booking request receipt", VOUCHER: "Hotel booking voucher", OUTCOME: "Booking outcome" },
  fa: { REQUEST: "رسید درخواست رزرو", VOUCHER: "واچر رزرو هتل", OUTCOME: "نتیجه رزرو" },
  ar: { REQUEST: "إيصال طلب الحجز", VOUCHER: "قسيمة حجز الفندق", OUTCOME: "نتيجة الحجز" },
};

export function mountDocumentActions(parent, access, locale, kind = "REQUEST") {
  const words = copy[locale] || copy.en;
  const title = document.createElement("p");
  title.textContent = (titles[locale] || titles.en)[kind];
  const actions = document.createElement("div");
  actions.className = "booking-step__actions";
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  async function open(format) {
    const printWindow = format === "html" ? window.open("", "_blank") : null;
    if (format === "html" && !printWindow) { status.textContent = words[3]; return; }
    if (printWindow) printWindow.opener = null;
    status.textContent = words[2];
    buttons.forEach(b => { b.disabled = true; });
    try {
      const response = await fetch("/api/hotel/v1/documents", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...access, locale, format }),
      });
      if (!response.ok) throw new Error("Document unavailable");
      if (format === "html") {
        const html = await response.text();
        printWindow.document.open();
        printWindow.document.write(html);
        printWindow.document.close();
        await Promise.race([
          Promise.all([printWindow.document.fonts.ready, ...Array.from(printWindow.document.images, image => image.decode().catch(() => undefined))]),
          new Promise(resolve => setTimeout(resolve, 3000)),
        ]);
        printWindow.focus();
        printWindow.print();
      } else {
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = /filename="([A-Za-z0-9_-]+\.pdf)"/i.exec(response.headers.get("Content-Disposition") || "")?.[1] || "hotel-booking.pdf";
        document.body.append(link); link.click(); link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      }
      status.textContent = "";
    } catch {
      if (printWindow && !printWindow.closed) printWindow.close();
      status.textContent = words[3];
    } finally { buttons.forEach(b => { b.disabled = false; }); }
  }
  const buttons = ["pdf", "html"].map((format, i) => {
    const button = document.createElement("button");
    button.type = "button"; button.className = "booking-link";
    button.textContent = words[i]; button.addEventListener("click", () => open(format));
    actions.append(button); return button;
  });
  parent.append(title, actions, status);
}
