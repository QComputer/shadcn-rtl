import "server-only";

import type { Prisma } from "@prisma/client";
import { ApiError } from "@/lib/api-guards";
import { prisma } from "@/lib/db";
import { isLegacyTransferOrder } from "@/lib/legacy-order-payment";
import { removeRetailReceipt, storeRetailReceipt } from "@/lib/retail/receipt-storage.server";

export type LegacyOrderReceiptAccess = {
  organizationId: string;
  organizationSlug: string;
  orderNumber: string;
  customerId: string | null;
  guestSessionId: string | null;
  token: string | null;
};

async function requireReceiptOrder(db: typeof prisma | Prisma.TransactionClient, access: LegacyOrderReceiptAccess) {
  const owners: Prisma.OrderWhereInput[] = [];
  if (access.customerId) owners.push({ customerId: access.customerId });
  if (access.guestSessionId) owners.push({ guestCustomer: { sessionId: access.guestSessionId } });
  if (access.token) owners.push({ publicTrackingToken: access.token });

  const order = await db.order.findFirst({
    where: {
      orderNumber: access.orderNumber, organizationSlug: access.organizationSlug,
      organization: { id: access.organizationId, isActive: true, deletedAt: null },
      deletedAt: null, retailCheckoutKey: null, OR: owners,
    },
    select: {
      id: true, customerId: true, guestCustomerId: true, status: true, paymentStatus: true, paymentMethod: true,
      organization: { select: { paymentSettings: { select: { cardNumber: true, paymentMethodInt: true } } } },
      retailPaymentReports: {
        where: { organizationId: access.organizationId, kind: "BANK_RECEIPT", status: "PENDING_REVIEW" },
        select: { id: true }, take: 1,
      },
    },
  });
  if (!order) throw new ApiError(404, "سفارش قابل دسترسی نیست.");
  if (order.paymentStatus !== "PENDING" || ["CANCELLED", "REFUNDED"].includes(order.status) ||
      !isLegacyTransferOrder(order.paymentMethod, order.organization.paymentSettings)) {
    throw new ApiError(409, "این سفارش در حال حاضر فیش واریز نمی‌پذیرد.");
  }
  if (order.retailPaymentReports.length) throw new ApiError(409, "فیش قبلی در انتظار بررسی فروشگاه است.");
  return order;
}

export async function submitLegacyOrderReceipt(access: LegacyOrderReceiptAccess, buffer: Buffer, mimeType: string) {
  const order = await requireReceiptOrder(prisma, access);
  const receiptKey = await storeRetailReceipt(buffer, mimeType, access.organizationId);
  try {
    return await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${order.id} FOR UPDATE`;
      const current = await requireReceiptOrder(tx, access);
      if (current.id !== order.id) throw new ApiError(409, "سفارش تغییر کرده است.");
      return tx.retailPaymentReport.create({
        data: {
          orderId: current.id, organizationId: access.organizationId, kind: "BANK_RECEIPT", receiptKey,
          submittedById: current.customerId ?? (current.guestCustomerId ? `guest:${current.guestCustomerId}` : "tracking-link"),
        },
        select: { status: true },
      });
    });
  } catch (error) {
    try { await removeRetailReceipt(receiptKey, access.organizationId); }
    catch (cleanupError) { console.error("Legacy receipt cleanup failed", cleanupError); }
    throw error;
  }
}
