import { RetailRefunds } from "@/components/dashboard/retail-refunds";

export default async function RetailRefundsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return <RetailRefunds locale={locale === "en" ? "en" : "fa"} />;
}
