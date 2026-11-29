import { RetailReturns } from "@/components/dashboard/retail-returns";

export default async function RetailReturnsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return <RetailReturns locale={locale === "en" ? "en" : "fa"} />;
}
