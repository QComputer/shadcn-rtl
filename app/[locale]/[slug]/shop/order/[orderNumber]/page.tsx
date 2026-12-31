"use client";
import { retailOrderStatusLabel } from "@/lib/retail/order-operations";
import { appFetch } from "@/lib/app-base-path";

import React, { useState, useEffect, use, useRef } from "react";
import Link from "next/link";
import { 
  CheckCircle, 
  Package, 
  MapPin, 
  Phone, 
  ArrowRight,
  Clock,
  Truck,
  XCircle,
  ArrowLeft,
  Timer,
  ChevronLeft,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import type { ClientGuestCustomer as GuestCustomer, ClientOrganization as Organization, ClientPaymentSettings as PaymentSettings, ClientUser as User } from "@/lib/client-model-types";
import { getDictionary, getDictValue } from "@/lib/dictionary"
import { formatPersianDate, formatRelativePersianTime, formatToman, toPersianDigits } from "@/lib/persian";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { isLegacyTransferOrder } from "@/lib/legacy-order-payment";
import { buildShopCheckoutPath, buildShopOrderPath, buildShopProductsPath } from "@/lib/shop-public-paths";
import { useShopRoutePaths } from "@/lib/contexts/shop-route-context";

interface OrderItem {
  id: string;
  quantity: number;
  price: number;
  variant: {
    id: string;
    name: string;
    product: {
      id: string;
      name: string;
      image: string | null;
      images: string[]
    };
  };
}

interface Progress {
  id: string
  estimatedEndTime: Date | null
  endTime: Date | null
}

interface Order {
  retailCheckoutKey?: string | null;
  legacyReceiptStatus?: string | null;
  id: string
  orderNumber: string
  trackingCode?: string | null
  type: "DELIVERY" | "PICK_UP"
  status: "PENDING" | "PLACED" | "ACCEPTED" | "PREPARING" | "READY" | "PICKED_UP" | "DELIVERED" | "CANCELLED" | "RECEIVED" | "REFUNDED"
  subtotal: number
  deliveryFee: number
  tax: number
  discount: number
  total: number
  deliveryAddress: string | null
  notes: string | null
  createdAt: string
  customer: User | null
  guestCustomer: GuestCustomer | null
  organizationSlug: string
  organization: Organization

  preparationProgress: Progress | null
  pickupProgress: Progress | null
  deliveryProgress: Progress | null

  assignedDriver: {
    id: string
    name: string
    firstName: string | null
    lastName: string | null
  } | null
  items: OrderItem[]

  paymentStatus: "PENDING" | "COMPLETED" | "FAILED" | "REFUNDED"
  paymentMethod: string
  paymentId: string
}

interface OrderConfirmationData {
  order: Order;
}

type RecentOrder = Pick<Order, "orderNumber" | "createdAt" | "status" | "total">;

export default function OrderConfirmationPage({ 
  params,
  searchParams,
}: { 
  params: Promise<{ locale: string; slug: string; orderNumber: string }>
  searchParams?: Promise<{ token?: string }>
}) {
  const resolvedParams = use(params);
  const resolvedSearchParams = searchParams ? use(searchParams) : undefined;
  const locale = resolvedParams.locale;
  const slug = resolvedParams.slug;
  const orderNumber = resolvedParams.orderNumber;
  const trackingToken = resolvedSearchParams?.token || "";
  const { productsHref, orderHref } = useShopRoutePaths({
    productsHref: buildShopProductsPath({ locale, shopSlug: slug }),
    checkoutHref: buildShopCheckoutPath({ locale, shopSlug: slug }),
    orderHref: (nextOrderNumber) => buildShopOrderPath({ locale, shopSlug: slug, orderNumber: nextOrderNumber }),
  });

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [data, setData] = useState<OrderConfirmationData | null>(null);
  const [paymentSettings, setPaymentSettings] = useState<PaymentSettings | null>(null);
  const [recentOrders, setRecentOrders] = useState<RecentOrder[]>([]);
  const [receipt, setReceipt] = useState<File | null>(null);
  const [receiptError, setReceiptError] = useState<string | null>(null);
  const [receiptSending, setReceiptSending] = useState(false);
  const [retry, setRetry] = useState(0);
  const receiptInput = useRef<HTMLInputElement>(null);
  const receiptWriteVersion = useRef(0);

  const dict = getDictionary(locale);
  const isRTL = locale === "fa" || locale === "ar";
  const t = (key: string) => getDictValue(dict, key);

  useEffect(() => {
    const controller = new AbortController();
    const suffix = trackingToken ? `?token=${encodeURIComponent(trackingToken)}` : "";
    let fetching = false;
    async function refreshOrder() {
      if (fetching) return;
      fetching = true;
      const writeVersion = receiptWriteVersion.current;
      try {
        const response = await appFetch(`/api/public/orders/${encodeURIComponent(orderNumber)}${suffix}`, {
          cache: "no-store", signal: controller.signal,
        });
        if (!response.ok) {
          const key = response.status === 404 ? "order.notFound"
            : response.status === 403 ? "order.orderAccessRequired" : "order.orderLoadFailed";
          throw new Error(key);
        }
        const order: Order = await response.json();
        if (!controller.signal.aborted && receiptWriteVersion.current === writeVersion) {
          setData({ order });
          setLoadError(null);
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          const message = error instanceof Error ? error.message : "";
          const key = ["order.notFound", "order.orderAccessRequired"].includes(message) ? message : "order.orderLoadFailed";
          setLoadError(key);
          if (key !== "order.orderLoadFailed") setData(null);
        }
      } finally {
        fetching = false;
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void refreshOrder();
    const timer = setInterval(refreshOrder, 5000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [orderNumber, trackingToken, retry]);

  useEffect(() => {
    const controller = new AbortController();
    const options = { cache: "no-store" as const, signal: controller.signal };
    void appFetch(`/api/public/organizations/${encodeURIComponent(slug)}/shop`, options)
      .then(async (response) => {
        if (response.ok) setPaymentSettings((await response.json()).paymentSettings ?? null);
      }).catch(() => {});
    void appFetch(`/api/public/orders/history?organization=${encodeURIComponent(slug)}`, options)
      .then(async (response) => {
        if (response.ok) setRecentOrders((await response.json()).orders);
      }).catch(() => {});
    return () => controller.abort();
  }, [slug]);

  async function sendReceipt() {
    if (!receipt || receiptSending) return;
    setReceiptSending(true);
    setReceiptError(null);
    try {
      const body = new FormData();
      body.set("receipt", receipt);
      if (trackingToken) body.set("token", trackingToken);
      const response = await appFetch(
        `/api/public/orders/${encodeURIComponent(orderNumber)}/receipt?organization=${encodeURIComponent(slug)}`,
        { method: "POST", body },
      );
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(typeof result?.error === "string" ? result.error : t("order.receiptFailed"));
      }
      receiptWriteVersion.current++;
      setData((current) => current?.order.orderNumber === orderNumber
        ? { order: { ...current.order, legacyReceiptStatus: "PENDING_REVIEW" } } : current);
      setReceipt(null);
      if (receiptInput.current) receiptInput.current.value = "";
    } catch (error) {
      setReceiptError(error instanceof Error ? error.message : t("order.receiptFailed"));
    } finally {
      setReceiptSending(false);
    }
  }

  const statusConfig: Record<string, {  icon: typeof Clock; color: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  PENDING: {  icon: Clock, color: "bg-orange-500", variant: "secondary" },
  PLACED: {  icon: Package, color: "bg-yellow-500", variant: "default" },
  ACCEPTED: { icon: CheckCircle, color: "bg-blue-500", variant: "default" },
  PREPARING: {  icon: Package, color: "bg-green-400", variant: "default" },
  READY: {  icon: CheckCircle, color: "bg-green-600", variant: "default" },
  PICKED_UP: {  icon: Truck, color: "bg-blue-500", variant: "default" },
  DELIVERED: {  icon: CheckCircle, color: "bg-green-600", variant: "default" },
  CANCELLED: { icon: XCircle, color: "bg-red-500", variant: "destructive" },
  RECEIVED: {  icon: CheckCircle, color: "bg-green-700", variant: "default" },
  REFUNDED: { icon: XCircle, color: "bg-orange-500", variant: "destructive" },
}

const paymentStatusConfig: Record<Order["paymentStatus"], { label: string; icon: typeof Clock; color: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  PENDING: { label: "در انتظار پرداخت", icon: Clock, color: "bg-yellow-500 text-yellow-950", variant: "secondary" },
  COMPLETED: { label: "پرداخت شده", icon: CheckCircle, color: "bg-green-500 text-green-950", variant: "secondary" },
  FAILED: { label: "پرداخت ناموفق", icon: XCircle, color: "bg-red-500 text-red-50", variant: "destructive" },
  REFUNDED: { label: "بازپرداخت شده", icon: Package, color: "bg-orange-500 text-orange-950", variant: "outline" },
}

  if (loading && data?.order.orderNumber !== orderNumber) {
    return (
      <div className="min-h-screen bg-background">
        <div className="container mx-auto px-4 py-8">
          <div className="max-w-3xl mx-auto space-y-6">
            <Skeleton className="h-32 w-full" />
            <Skeleton className="h-64 w-full" />
            <Skeleton className="h-48 w-full" />
          </div>
        </div>
      </div>
    );
  }

  if (!data || data.order.orderNumber !== orderNumber) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Card className="w-full max-w-md">
          <CardHeader className="text-center">
            <Package className="h-16 w-16 mx-auto text-muted-foreground/50 mb-4" />
            <CardTitle>{t(loadError ?? "order.orderLoadFailed")}</CardTitle>
          </CardHeader>
          <CardContent className="flex justify-center">
            <Button type="button" onClick={() => { setLoading(true); setRetry((value) => value + 1); }}>
              {t("order.tryAgain")}
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }


  const receiptStatus = data.order.legacyReceiptStatus;
  const canSendReceipt = !data.order.retailCheckoutKey && data.order.paymentStatus === "PENDING" &&
    !["CANCELLED", "REFUNDED"].includes(data.order.status) &&
    isLegacyTransferOrder(data.order.paymentMethod, paymentSettings);

  return (
    <div className="min-h-screen bg-background">
      {/* Breadcrumb */}
      <div className="border-b bg-card">
        <div className="container mx-auto px-4 py-3">
          <nav className="flex items-center gap-2 text-sm text-muted-foreground">
            <Link href={productsHref} className="hover:text-foreground">
              {data.order.organization.name}
            </Link>
            <ChevronLeft className="h-4 w-4" />
            <span className="text-foreground font-medium">{t("order.title")} {data.order.orderNumber}</span>
          </nav>
        </div>
      </div>

      <section className="py-8">
        <div className="container mx-auto px-4">
          <div className="max-w-3xl mx-auto space-y-6">
          {/* Success Header */}
          <Card className="border-green-200 bg-green-50">
              <CardContent className="py-8 text-center">
                <CheckCircle className="h-16 w-16 mx-auto text-green-500 mb-4" />
                <h1 className="text-2xl font-bold text-green-800 mb-2">
                  {t("order.successfullyPlaced")}
                </h1>

                <div className="mt-4 flex items-center justify-center gap-2">
                  <span className="text-sm text-green-600">{t("order.orderNumber")+":"}</span>
                  <span className="font-mono font-bold text-green-800">{data.order.orderNumber}</span>
                </div>
                {data.order.trackingCode && (
                  <div className="mt-2 flex items-center justify-center gap-2">
                    <span className="text-sm text-green-600">کد پیگیری سفارش:</span>
                    <span dir="ltr" className="font-mono font-bold tracking-widest text-green-800">{data.order.trackingCode}</span>
                  </div>
                )}
              </CardContent>
          </Card>

          {/* Order Status */}
          <Card>
              <CardHeader>
                <CardTitle className="flex items-center justify-between">
                  <span>{t("order.status")}</span>
                  <Badge className={statusConfig[data.order.status].color}>
                    {data.order.retailCheckoutKey ? retailOrderStatusLabel(data.order.status, data.order.type) : t("order."+data.order.status)}
                  </Badge>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-muted-foreground">
                  {t("order.placedAt")} {formatPersianDate(data.order.createdAt)}
                  {"  -   ساعت " + formatPersianDate(data.order.createdAt, "time")}
                </p>
              </CardContent>
          </Card>
          
          {/* Order Payment Status */}
          <Card>
              <CardHeader>
                <CardTitle className="flex items-center justify-between">
                  <span>{t("order.paymentStatus")}</span>
                  <Badge className={paymentStatusConfig[data.order.paymentStatus].color}>
                    {paymentStatusConfig[data.order.paymentStatus].label}
                  </Badge>
                </CardTitle>
              </CardHeader>
              <CardContent>
                {canSendReceipt && (
                  <div className="space-y-3">
                    <p className="text-sm text-muted-foreground">{t(paymentSettings?.paymentCondition
                      ? "order.transferOptional" : "order.transferBeforeAcceptance")}</p>
                    <p className="text-sm"><bdi>{paymentSettings?.cardNumber}</bdi> · {paymentSettings?.cardOwnerName}</p>
                    {receiptStatus !== "PENDING_REVIEW" && (
                      <div className="space-y-2">
                        <Label htmlFor="receipt-image">{t("order.receiptImage")}</Label>
                        <Input id="receipt-image" ref={receiptInput} type="file"
                          accept="image/jpeg,image/png,image/webp" disabled={receiptSending}
                          onChange={(event) => { setReceipt(event.target.files?.[0] ?? null); setReceiptError(null); }} />
                        <Button type="button" size="sm" disabled={!receipt || receiptSending} onClick={() => void sendReceipt()}>
                          {t(receiptSending ? "order.receiptSending" : "order.receiptSend")}
                        </Button>
                      </div>
                    )}
                    {receiptError && <p role="alert" className="text-sm text-destructive">{receiptError}</p>}
                  </div>
                )}
                {receiptStatus === "PENDING_REVIEW" && <p role="status" className="mt-2 text-sm">{t("order.receiptPending")}</p>}
                {receiptStatus === "REJECTED" && <p role="status" className="mt-2 text-sm">{t("order.receiptRejected")}</p>}
              </CardContent>
          </Card>
          
          {/* Progress */}
          <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2">
                    <Timer className="h-4 w-4" />
                    زمان های تخمیی
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-1 space-y-2">
                  <div className="grid gap-3 grid-cols-2 ">
                    <Label htmlFor="preparationProgress">آماده سازی:</Label>
                    <div className="col-2">
                    {data.order.preparationProgress?.estimatedEndTime && formatRelativePersianTime(data.order.preparationProgress.estimatedEndTime)} 
                    </div>
                  
                    {data.order.type==="DELIVERY" && <>

                      <Label htmlFor="preparationProgress">پیکاپ:</Label>
                    <div className="col-2">
                      {data.order.pickupProgress?.estimatedEndTime && formatRelativePersianTime(data.order.pickupProgress.estimatedEndTime)}
                    </div>
                    
                      <Label htmlFor="preparationProgress">تحویل دهی:</Label>
                    <div className="col-2">
                      {data.order.deliveryProgress?.estimatedEndTime && formatRelativePersianTime(data.order.deliveryProgress.estimatedEndTime)}
                    </div>
                    </>}
                  </div>
              </CardContent>
                    
          </Card>
          
          {/* Order Items */}
          <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Package className="h-5 w-5" />
                  {t("order.items")}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {data.order.items.map((item) => (
                  <div key={locale+item.id} className="flex gap-4">
                    <div className="h-16 w-16 rounded-md overflow-hidden bg-muted flex-shrink-0">
                      {item.variant.product.image? (
                        <img
                          src={item.variant.product.image}
                          alt={item.variant.product.name}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="h-full w-full flex items-center justify-center">
                          <Package className="h-6 w-6 text-muted-foreground/50" />
                        </div>
                      )}
                    </div>
                    <div className="flex-1">
                      <p className="font-medium">{item.variant.product.name}</p>
                      <p className="text-sm text-muted-foreground">
                         × {locale==="fa" ? toPersianDigits(item.quantity) : item.quantity}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-medium">{formatToman(item.price * item.quantity)}</p>
                      <p className="text-xs text-muted-foreground">
                        {t("order.each")} {formatToman(item.price)} 
                      </p>
                    </div>
                  </div>
                ))}

                <Separator />

                <div className="flex justify-between text-lg font-medium">
                  <span>{t('cart.total')}</span>
                  <span>{formatToman(data.order.total)}</span>
                </div>
              </CardContent>
          </Card>

          {/* Customer & Shipping Info */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Customer Info */}
              {(data.order.guestCustomer || data.order.customer) &&
                <Card>
                <CardHeader>
                  <CardTitle className="text-base">{t("order.customerInfo")}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  <div>
                    <span>{data.order.guestCustomer?.name}</span>
                    <span>{data.order.customer?.name}</span>
                  </div>
                  <div className="flex items-center gap-2 text-sm">
                    <Phone className="h-4 w-4 text-muted-foreground" />
                    <span>{data.order.guestCustomer?.phone}</span>
                    <span>{data.order.customer?.phone}</span>
                  </div>

                </CardContent>
              </Card>}

              {/* Shipping Address */}
              {(data.order.type ==="DELIVERY") &&
              <Card>
                <CardHeader>
                  <CardTitle className="text-base flex items-center gap-2">
                    <MapPin className="h-4 w-4" />
                    {t("order.address")}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-xs">{data.order.deliveryAddress || t("order.noAddress")}</p>
                </CardContent>
              </Card>}
          </div>

          {/* Order Notes */}
          {data.order.notes && (
            <Card>
                <CardHeader>
                  <CardTitle className="text-base">{t("order.notes")}</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-xs text-muted-foreground">{data.order.notes}</p>
                </CardContent>
            </Card>
          )}
          {!data.order.retailCheckoutKey && recentOrders.some((order) => order.orderNumber !== orderNumber) && (
            <Card>
              <CardHeader><CardTitle>{t("order.previousOrders")}</CardTitle></CardHeader>
              <CardContent>
                <ul className="divide-y">
                  {recentOrders.filter((order) => order.orderNumber !== orderNumber).map((order) => (
                    <li key={order.orderNumber}>
                      <Link href={orderHref(order.orderNumber)} className="flex flex-wrap justify-between gap-2 py-3 text-sm hover:underline">
                        <bdi>{order.orderNumber}</bdi>
                        <span>{new Intl.DateTimeFormat(locale).format(new Date(order.createdAt))}</span>
                        <span>{formatToman(Number(order.total))}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
          {/* Actions */}
          <div className="flex flex-col sm:flex-row gap-4 justify-end items-end">
              <Link href={productsHref}>
                <Button size="lg">
                  {t("order.continueShopping")}
                  {isRTL ? <ArrowLeft className="mr-2 h-4 w-4" /> : <ArrowRight className="ml-2 h-4 w-4" />}
                </Button>
              </Link>
          </div>

          </div>
        </div>
      </section>
    </div>
  );
}
