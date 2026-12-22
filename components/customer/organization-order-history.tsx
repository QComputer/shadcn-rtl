"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { CustomerSsoEntry } from "@/components/customer/customer-sso-entry";
import { CustomerPhoneStatus } from "@/components/customer/customer-phone-status";
import { useSession } from "next-auth/react";
import { getDictionary, getDictValue } from "@/lib/dictionary";
import { usePathname } from "next/navigation";
import { appFetch, appPath } from "@/lib/app-base-path";

type Order = { orderNumber: string; createdAt: string; status: string; total: string | number };
const labels = {
  fa: { title: "سفارش‌های من", empty: "سفارشی برای نمایش پیدا نشد.", login: "ورود یا ساخت حساب", invite: "با حساب کاربری دسترسی به سفارش‌های این فروشگاه آسان‌تر است. سفارش مهمان نیز از همین مرورگر قابل پیگیری است.", error: "دریافت سفارش‌ها انجام نشد.", retry: "تلاش دوباره", loading: "در حال دریافت سفارش‌ها…", unavailable: "مشاهده برخی سفارش‌ها در دسترس نیست.", total: "تومان" },
  en: { title: "My orders", empty: "No orders to show.", login: "Sign in or create an account", invite: "An account makes it easier to access this store’s orders. Guest orders can also be tracked in the original browser.", error: "Could not load orders.", retry: "Retry", loading: "Loading orders…", unavailable: "Some orders are unavailable.", total: "Toman" },
  ar: { title: "طلباتي", empty: "لا توجد طلبات للعرض.", login: "الدخول أو إنشاء حساب", invite: "يسهل الحساب الوصول إلى طلبات هذا المتجر. يمكن متابعة طلب الضيف من المتصفح الأصلي.", error: "تعذر تحميل الطلبات.", retry: "إعادة المحاولة", loading: "جار تحميل الطلبات…", unavailable: "بعض الطلبات غير متاحة.", total: "تومان" },
};
export function OrganizationOrderHistory({ locale, slug, orderHref }: { locale: string; slug: string; orderHref: (number: string) => string }) {
  const language = locale === "en" || locale === "ar" ? locale : "fa";
  const t = labels[language];
  const pathname = usePathname();
  const { data: session, status: sessionStatus } = useSession();
  const dictionary = getDictionary(language);
  const [orders, setOrders] = useState<Order[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "partial" | "error">("loading");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const options = { cache: "no-store" as const, signal: controller.signal };
    const query = encodeURIComponent(slug);
    void Promise.allSettled([
      appFetch(`/api/public/orders/history?organization=${query}`, options),
      appFetch(`/api/retail/v1/orders?organization=${query}`, options),
    ].map(async promise => {
      const response = await promise;
      if (!response.ok) throw new Error("unavailable");
      const data = await response.json() as { orders: Order[] };
      if (!Array.isArray(data.orders)) throw new Error("invalid");
      return data.orders;
    })).then(results => {
      if (controller.signal.aborted) return;
      const successful = results.filter((result): result is PromiseFulfilledResult<Order[]> => result.status === "fulfilled");
      setOrders([...new Map(successful.flatMap(result => result.value).map(order => [order.orderNumber, order])).values()]
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)));
      setState(successful.length === 2 ? "ready" : successful.length ? "partial" : "error");
    });
    return () => controller.abort();
  }, [slug, retry]);
  const callback = pathname?.startsWith(`/${locale}/`) ? pathname : "";
  const login = appPath(`/${locale}/login/phone?${new URLSearchParams({ organization: slug, ...(callback ? { callbackUrl: callback } : {}) })}`);
  return <section className="space-y-4 rounded-xl border bg-card p-4 md:p-6" dir={language === "en" ? "ltr" : "rtl"}>
    <h2 className="text-xl font-semibold">{t.title}</h2>
    {state === "loading" && <p role="status">{t.loading}</p>}
    {state === "error" && <p role="status">{t.error}</p>}
    {state === "partial" && <p role="status" className="text-sm text-muted-foreground">{t.unavailable}</p>}
    {state === "ready" && !orders.length && <p className="text-sm text-muted-foreground">{t.empty}</p>}
    {(state === "error" || state === "partial") && <button className="text-sm underline" onClick={() => { setState("loading"); setRetry(n => n + 1); }}>{t.retry}</button>}
    <ul className="divide-y">{orders.map(order => <li key={order.orderNumber}>
      <Link className="flex flex-wrap justify-between gap-2 py-3 text-sm hover:underline" href={orderHref(order.orderNumber)}>
        <bdi>{order.orderNumber}</bdi><span>{getDictValue(dictionary, `order.${order.status}`)}</span><span>{new Intl.DateTimeFormat(language).format(new Date(order.createdAt))}</span>
        <span>{Number(order.total).toLocaleString(language)} {t.total}</span>
      </Link>
    </li>)}</ul>
    {sessionStatus !== "loading" && session?.user?.role !== "CUSTOMER" && <div className="space-y-2 border-t pt-4"><p className="text-sm text-muted-foreground">{t.invite}</p>
      <Link className="inline-block rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground" href={login}>{t.login}</Link>
    </div>}
    {sessionStatus !== "loading" && session?.user?.role !== "CUSTOMER" && <CustomerSsoEntry locale={locale} slug={slug} />}
    {sessionStatus === "authenticated" && session?.user?.role === "CUSTOMER" && <CustomerPhoneStatus locale={locale} />}
  </section>;
}
