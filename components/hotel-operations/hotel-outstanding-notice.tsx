export function HotelOutstandingNotice({ status, total, paid, refunded, currency, locale }: {
  status: string;
  total: string | number;
  paid: string | number;
  refunded: string | number;
  currency: string;
  locale: string;
}) {
  const balance = Number(total) - Number(paid) + Number(refunded);
  if (status !== "CONFIRMED" || !Number.isFinite(balance) || balance <= 0) return null;
  const label = locale === "en" ? "Outstanding balance" : locale === "ar" ? "الرصيد المتبقي" : "مانده پرداخت‌نشده";
  return <p className="inline-flex rounded bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-950 dark:bg-amber-950 dark:text-amber-100">
    {label} · <bdi dir="ltr">{new Intl.NumberFormat(locale === "en" || locale === "ar" ? locale : "fa").format(balance)} {currency}</bdi>
  </p>;
}
