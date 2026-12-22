import { redirect } from "next/navigation";

export default async function OrganizationRegistration({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  redirect(`/${locale === "en" || locale === "ar" ? locale : "fa"}/register`);
}
