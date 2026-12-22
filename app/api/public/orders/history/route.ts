import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { jsonError } from "@/lib/api-guards";
import { legacyOrderViewer } from "@/lib/services/legacy-order-viewer.server";
import { prisma } from "@/lib/db";
import { requireCartStore } from "@/lib/retail/cart-access.server";

export async function GET(request: NextRequest) {
  try {
    const organization = await requireCartStore(request, request.nextUrl.searchParams.get("organization") ?? "");
    const { customerId, guestSessionId } = await legacyOrderViewer(request, organization.id);
    const owners: Prisma.OrderWhereInput[] = [];
    if (customerId) owners.push({ customerId });
    if (guestSessionId) owners.push({ guestCustomer: { sessionId: guestSessionId } });
    const orders = owners.length ? await prisma.order.findMany({
      where: { organizationSlug: organization.slug, deletedAt: null, retailCheckoutKey: null, OR: owners },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 20,
      select: { orderNumber: true, createdAt: true, status: true, total: true },
    }) : [];
    return NextResponse.json({ orders }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return jsonError(error, "بارگذاری سابقهٔ سفارش‌ها ناموفق بود.");
  }
}
