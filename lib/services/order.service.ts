import { prisma } from "@/lib/db";
import { randomBytes } from "crypto";
import { revalidatePath } from "next/cache";
import type { CreateOrderInput, UpdateOrderStatusInput } from "@/lib/validators";
import { hasPermission, type UserRole } from "@/lib/types";
import { Decimal } from "@prisma/client/runtime/library";
import { InventoryMovementReason, OrderStatus, PaymentMethod, PaymentStatus, OrderType, type InventoryMovementReason as InventoryMovementReasonType, type Prisma } from "@prisma/client";
import { operationalNotificationRouter } from "@/lib/notifications/operational-router";
import { customerOrderLifecycleRouter } from "@/lib/notifications/customer-order-lifecycle-router";
import { buildOrderPushTargetUrl } from "@/lib/push-target-url";
import { requireActiveOrganizationCapability } from "@/lib/organization-capabilities.server";
import { ApiError } from "@/lib/api-guards";
import { updateOrderReadyTimeSchema } from "@/lib/validators/tenant-platform";
import { toMoneyDecimal, toMoneyNumber } from "@/lib/money";
import { releaseRetailCouponReservationsTx, restoreRetailInventoryTx } from "@/lib/retail/payment-expiration.server";
import { fulfillmentEventNote, type HandoverInput } from "@/lib/retail/fulfillment";
import { isRetailOrderTransitionAllowed } from "@/lib/retail/order-operations";
import { isLegacyTransferOrder, matchesSelectedLegacyReceipt } from "@/lib/legacy-order-payment";
import { getRetailCashModeFromPaymentMetadata } from "@/lib/order-presentation";
import { generateUniqueRetailOrderTrackingCode } from "@/lib/retail/order-tracking-code.server";

const ALLOWED_ORDER_STATUS_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PENDING: ["PLACED", "ACCEPTED", "CANCELLED"],
  PLACED: ["ACCEPTED", "CANCELLED"],
  ACCEPTED: ["PREPARING", "READY", "CANCELLED"],
  PREPARING: ["READY", "CANCELLED"],
  READY: ["PICKED_UP", "DELIVERED", "CANCELLED"],
  PICKED_UP: ["DELIVERED", "CANCELLED"],
  DELIVERED: ["REFUNDED"],
  RECEIVED: ["REFUNDED"],
  CANCELLED: [],
  REFUNDED: [],
};


function generatePublicTrackingToken() {
  return randomBytes(24).toString("base64url");
}

function assertAllowedStatusTransition(currentStatus: OrderStatus, nextStatus: OrderStatus) {
  if (currentStatus === nextStatus) return;

  const allowed = ALLOWED_ORDER_STATUS_TRANSITIONS[currentStatus] ?? [];
  if (!allowed.includes(nextStatus)) {
    throw new Error(`Invalid order status transition: ${currentStatus} -> ${nextStatus}`);
  }
}

async function updateProgress(
  orderId: string,
  type: "PREPARATION" | "PICK_UP" | "DELIVERY",
  estimatedEndTime: Date,
) {
  const progressId = await getProgressId(orderId, type);
  if (!progressId) return null;

  const progress = await prisma.progress.update({
    where: { id: progressId },
    data: { estimatedEndTime },
  });
  
  return progress;
}

async function getProgress(
  orderId: string,
  type: "PREPARATION" | "PICK_UP" | "DELIVERY",
) {
  const progressId = await getProgressId(orderId, type)
  if (!progressId) return null
  const progress = await prisma.progress.findFirst({
    where: { id: progressId },
  });
  return progress;
}
async function getProgressId(
  orderId: string,
  type: "PREPARATION" | "PICK_UP" | "DELIVERY",
) {
  let progressId: string | null = null;
  let order;
  switch (type) {
    case "PREPARATION":
      order = await prisma.order.findFirst({
        where: { id: orderId },
        select: { preparationProgressId: true },
      });
      if (!order?.preparationProgressId) return null;
      progressId = await order.preparationProgressId;
      break;
    case "PICK_UP":
      order = await prisma.order.findFirst({
        where: { id: orderId },
        select: { pickupProgressId: true },
      });
      if (!order?.pickupProgressId) return null;
      progressId = await order.pickupProgressId;
      break;
    case "DELIVERY":
      order = await prisma.order.findFirst({
        where: { id: orderId },
        select: { deliveryProgressId: true },
      });
      if (!order?.deliveryProgressId) return null;
      progressId = await order.deliveryProgressId;
      break;
  }

  return progressId;
}

function getProductPriceWithDiscount(item: {
  variant: {
    price: number | Decimal | null;
    productId: string;
    product: {
      basePrice: number | Decimal;
      discountType: string | null;
      discountValue: number | Decimal | null;
    };
  };
  variantId: string;
  quantity: number;
}): Decimal {
  const basePrice = toMoneyDecimal(item.variant.price ?? item.variant.product.basePrice, "order item price");
  const discountType = item.variant.product.discountType;
  const discountValue = item.variant.product.discountValue === null
    ? new Decimal(0)
    : toMoneyDecimal(item.variant.product.discountValue, "order item discount");

  if (discountType === "percentage" && discountValue.gt(0)) {
    return basePrice.mul(new Decimal(1).sub(discountValue.div(100)));
  }
  if (discountType === "fixed" && discountValue.gt(0)) {
    return Decimal.max(new Decimal(0), basePrice.sub(discountValue));
  }
  return basePrice;
}

export class OrderService {
  private async getDeliveryFee(organizationSlug: string, type: string) {
    if (type !== "DELIVERY") return new Decimal(0);

    const settings = await prisma.organizationSettings.findUnique({
      where: { organizationSlug },
    });

    return new Decimal(settings?.deliveryFee ?? 0);
  }

  private buildProgressEstimates(preparationDuration: number) {
    const now = new Date();
    const pickupDuration = 5;
    const deliveryDuration = 10;

    const preparationEstimatedEndTime = new Date(
      now.getTime() + preparationDuration * 60 * 1000,
    );
    const pickupEstimatedEndTime = new Date(
      preparationEstimatedEndTime.getTime() + pickupDuration * 60 * 1000,
    );
    const deliveryEstimatedEndTime = new Date(
      pickupEstimatedEndTime.getTime() + deliveryDuration * 60 * 1000,
    );

    return {
      preparationEstimatedEndTime,
      pickupEstimatedEndTime,
      deliveryEstimatedEndTime,
    };
  }

  private async getPreparationMinutes(
    organizationSlug: string,
    items: Array<{ variant: { product: { preparationMinutes?: number | null } } }>,
  ) {
    const settings = await prisma.organizationSettings.findUnique({
      where: { organizationSlug },
      select: { defaultPreparationMinutes: true },
    });
    const configured = items
      .map((item) => item.variant.product.preparationMinutes)
      .filter((minutes): minutes is number => typeof minutes === "number" && minutes > 0);
    return configured.length > 0
      ? Math.max(...configured)
      : settings?.defaultPreparationMinutes ?? 30;
  }

  private generateOrderNumber() {
    return `ORD-${Date.now()}-${randomBytes(4).toString("hex").toUpperCase()}`;
  }

  private async generateUniqueOrderNumber(tx: Prisma.TransactionClient) {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const orderNumber = this.generateOrderNumber();
      const existing = await tx.order.findUnique({
        where: { orderNumber },
        select: { id: true },
      });

      if (!existing) return orderNumber;
    }

    throw new Error("Unable to generate unique order number");
  }

  private async generateUniquePublicTrackingToken(tx: Prisma.TransactionClient) {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const publicTrackingToken = generatePublicTrackingToken();
      const existing = await tx.order.findUnique({
        where: { publicTrackingToken },
        select: { id: true },
      });

      if (!existing) return publicTrackingToken;
    }

    throw new Error("Unable to generate unique public tracking token");
  }

  private calculateDiscount(subtotal: Decimal, promotion: { discountType: string; discountValue: Decimal }) {
    const discount = promotion.discountType === "percentage"
      ? subtotal.mul(promotion.discountValue).div(100)
      : promotion.discountValue;

    return discount.gt(subtotal) ? subtotal : discount;
  }

  private async createOrderStatusHistory(
    tx: Prisma.TransactionClient,
    input: {
      orderId: string;
      previousStatus?: OrderStatus | null;
      newStatus: OrderStatus;
      changedById?: string | null;
      note?: string | null;
    },
  ) {
    return tx.orderStatusHistory.create({
      data: {
        orderId: input.orderId,
        previousStatus: input.previousStatus ?? null,
        newStatus: input.newStatus,
        changedById: input.changedById ?? null,
        note: input.note ?? null,
      },
    });
  }


  private async createInventoryMovement(
    tx: Prisma.TransactionClient,
    input: {
      variantId: string;
      orderId?: string | null;
      quantityDelta: number;
      quantityBefore?: number | null;
      quantityAfter?: number | null;
      reason: InventoryMovementReason;
      note?: string | null;
      createdById?: string | null;
    },
  ) {
    return tx.inventoryMovement.create({
      data: {
        variantId: input.variantId,
        orderId: input.orderId ?? null,
        quantityDelta: input.quantityDelta,
        quantityBefore: input.quantityBefore ?? null,
        quantityAfter: input.quantityAfter ?? null,
        reason: input.reason,
        note: input.note ?? null,
        createdById: input.createdById ?? null,
      },
    });
  }

  private async decrementOrderInventory(
    tx: Prisma.TransactionClient,
    input: {
      orderId: string;
      items: Array<{ variantId: string; quantity: number; variant: { allowBackOrder: boolean; product: { trackInventory: boolean } } }>;
      actorUserId?: string | null;
      note: string;
    },
  ) {
    for (const item of input.items) {
      if (!item.variant.product.trackInventory) continue;

      const inventoryUpdate = await tx.productVariant.updateMany({
        where: {
          id: item.variantId,
          deletedAt: null,
          ...(item.variant.allowBackOrder ? {} : { inventory: { gte: item.quantity } }),
        },
        data: {
          inventory: {
            decrement: item.quantity,
          },
        },
      });

      if (inventoryUpdate.count !== 1) {
        throw new Error("Insufficient inventory");
      }

      const updatedVariant = await tx.productVariant.findUnique({
        where: { id: item.variantId },
        select: { inventory: true },
      });

      await this.createInventoryMovement(tx, {
        variantId: item.variantId,
        orderId: input.orderId,
        quantityDelta: -item.quantity,
        quantityBefore: updatedVariant ? updatedVariant.inventory + item.quantity : null,
        quantityAfter: updatedVariant?.inventory ?? null,
        reason: InventoryMovementReason.ORDER_CREATED,
        note: input.note,
        createdById: input.actorUserId ?? null,
      });
    }
  }

  private async restoreOrderInventory(
    tx: Prisma.TransactionClient,
    input: {
      orderId: string;
      items: Array<{ variantId: string | null; quantity: number }>;
      reason: Extract<InventoryMovementReasonType, "ORDER_CANCELLED" | "ORDER_REFUNDED">;
      actorUserId?: string | null;
      note: string;
    },
  ) {
    const existingRestore = await tx.inventoryMovement.count({
      where: {
        orderId: input.orderId,
        reason: { in: [InventoryMovementReason.ORDER_CANCELLED, InventoryMovementReason.ORDER_REFUNDED] },
      },
    });

    if (existingRestore > 0) {
      return;
    }

    for (const item of input.items) {
      if (!item.variantId) continue;

      const updatedVariant = await tx.productVariant.update({
        where: { id: item.variantId },
        data: {
          inventory: {
            increment: item.quantity,
          },
        },
        select: { inventory: true },
      });

      await this.createInventoryMovement(tx, {
        variantId: item.variantId,
        orderId: input.orderId,
        quantityDelta: item.quantity,
        quantityBefore: updatedVariant.inventory - item.quantity,
        quantityAfter: updatedVariant.inventory,
        reason: input.reason,
        note: input.note,
        createdById: input.actorUserId ?? null,
      });
    }
  }

  private async createPaymentEvent(
    tx: Prisma.TransactionClient,
    input: {
      orderId: string;
      previousStatus?: PaymentStatus | null;
      newStatus: PaymentStatus;
      method?: PaymentMethod | null;
      amount?: Decimal | null;
      transactionId?: string | null;
      note?: string | null;
      createdById?: string | null;
    },
  ) {
    return tx.paymentEvent.create({
      data: {
        orderId: input.orderId,
        previousStatus: input.previousStatus ?? null,
        newStatus: input.newStatus,
        method: input.method ?? null,
        amount: input.amount ?? null,
        transactionId: input.transactionId ?? null,
        note: input.note ?? null,
        createdById: input.createdById ?? null,
      },
    });
  }

  async create(data: CreateOrderInput, customerId: string) {
    const { organizationSlug, promotionCode, ...orderData } = data;
    await requireActiveOrganizationCapability({ organizationSlug, capability: "SHOP" });

    const cart = await prisma.shopCart.findUnique({
      where: {
        organizationSlug_customerId: { organizationSlug, customerId },
      },
      include: {
        items: {
          include: {
            variant: {
              include: {
                product: true,
              },
            },
          },
        },
      },
    });

    if (!cart || cart.items.length === 0) {
      throw new Error("Cart is empty");
    }

    const preparationMinutes = await this.getPreparationMinutes(organizationSlug, cart.items);
    const {
      preparationEstimatedEndTime,
      pickupEstimatedEndTime,
      deliveryEstimatedEndTime,
    } = this.buildProgressEstimates(preparationMinutes);

    const order = await prisma.$transaction(async (tx) => {
      const orderNumber = await this.generateUniqueOrderNumber(tx);
      const publicTrackingToken = await this.generateUniquePublicTrackingToken(tx);
      const trackingCode = await generateUniqueRetailOrderTrackingCode(tx, organizationSlug);
      let subtotal = new Decimal(0);
      const orderItems = [];

      for (const item of cart.items) {
        const price = getProductPriceWithDiscount(item);
        const itemTotal = price.mul(item.quantity);
        subtotal = subtotal.add(itemTotal);

        orderItems.push({
          quantity: item.quantity,
          price,
          productId: item.variant.productId,
          variantId: item.variantId,
        });
      }

      let discount = new Decimal(0);
      let promotionId: string | undefined;

      if (promotionCode) {
        const promotion = await tx.promotion.findFirst({
          where: {
            code: promotionCode,
            organizationSlug,
            isActive: true,
            startsAt: { lte: new Date() },
            expiresAt: { gte: new Date() },
          },
        });

        if (!promotion) {
          throw new Error("Promotion not found or expired");
        }

        if (promotion.minOrderAmount && subtotal.lt(promotion.minOrderAmount)) {
          throw new Error("Order subtotal is below promotion minimum amount");
        }

        if (promotion.maxUses !== null && promotion.usedCount >= promotion.maxUses) {
          throw new Error("Promotion usage limit reached");
        }

        const promotionUpdate = await tx.promotion.updateMany({
          where: {
            id: promotion.id,
            ...(promotion.maxUses === null
              ? {}
              : { usedCount: { lt: promotion.maxUses } }),
          },
          data: { usedCount: { increment: 1 } },
        });

        if (promotionUpdate.count !== 1) {
          throw new Error("Promotion usage limit reached");
        }

        promotionId = promotion.id;
        discount = this.calculateDiscount(subtotal, promotion);
      }

      const deliveryFee = await this.getDeliveryFee(organizationSlug, data.type);
      const total = subtotal.add(deliveryFee).sub(discount);

      const preparationProgress = await tx.progress.create({
        data: { estimatedEndTime: preparationEstimatedEndTime },
      });
      const pickupProgress = await tx.progress.create({
        data: { estimatedEndTime: pickupEstimatedEndTime },
      });
      const deliveryProgress = await tx.progress.create({
        data: { estimatedEndTime: deliveryEstimatedEndTime },
      });

const newOrder = await tx.order.create({
         data: {
           orderNumber,
           type: orderData.type,
           status: "PENDING",
           subtotal,
           deliveryFee,
           discount,
           total,
           deliveryAddress: orderData.deliveryAddress,
           deliveryLat: data.deliveryLat ?? undefined,
           deliveryLng: data.deliveryLng ?? undefined,
           notes: orderData.notes,
           organizationSlug,
           publicTrackingToken,
           trackingCode,
           customerId,
           estimatedReadyAt: preparationEstimatedEndTime,
           preparationMinutesSnapshot: preparationMinutes,
           preparationProgressId: preparationProgress.id,
           pickupProgressId: pickupProgress.id,
           deliveryProgressId: deliveryProgress.id,
           promotionId,
           promotionCode,
           paymentMethod: data.paymentMethod,
           items: {
             create: orderItems,
           },
         },
         include: {
           items: {
             include: {
               product: true,
               variant: true,
             },
           },
           customer: {
             select: {
               id: true,
               name: true,
               email: true,
               firstName: true,
               lastName: true,
             },
           },
           organization: {
             select: {
               id: true,
               name: true,
               slug: true,
             },
           },
         },
       });

      // Create in-app notifications for operational staff (inside transaction for consistency)
      await operationalNotificationRouter.notifyOrderCreatedForStaff({
        prisma: tx,
        organizationId: newOrder.organization.id,
        order: {
          orderNumber: newOrder.orderNumber,
          total: toMoneyNumber(newOrder.total),
          type: newOrder.type,
          customerName: newOrder.customer?.firstName || newOrder.customer?.name || null,
        },
        actorUserId: customerId,
      });

      await this.decrementOrderInventory(tx, {
        orderId: newOrder.id,
        items: cart.items,
        actorUserId: customerId,
        note: "Inventory decremented during registered order checkout",
      });

      await this.createOrderStatusHistory(tx, {
        orderId: newOrder.id,
        previousStatus: null,
        newStatus: newOrder.status,
        changedById: customerId,
        note: "Order created",
      });

      await this.createPaymentEvent(tx, {
        orderId: newOrder.id,
        previousStatus: null,
        newStatus: newOrder.paymentStatus,
        method: newOrder.paymentMethod,
        amount: newOrder.total,
        createdById: customerId,
        note: "Payment initialized during order creation",
      });

      await tx.shopCartItem.deleteMany({
        where: { cartId: cart.id },
      });

      await tx.shopCart.update({
        where: { id: cart.id },
        data: { status: "ACTIVE" },
      });

      // Web Push attempt happens after transaction in non-blocking manner
      operationalNotificationRouter.attemptStaffWebPush({
        organizationId: newOrder.organization.id,
        order: {
          orderNumber: newOrder.orderNumber,
          total: toMoneyNumber(newOrder.total),
          type: newOrder.type,
        },
        actorUserId: customerId,
      }).catch((err) => {
        console.error("[order-service] Web Push notification failed (non-blocking)", err instanceof Error ? err.message : String(err));
      });

      return newOrder;
    });

    revalidatePath(`/dashboard/orders`);
    revalidatePath(`/shop/${order.organization.slug}/order/${order.orderNumber}`);
    return order;
  }

  async createForGuest(data: CreateOrderInput, sessionId: string) {
    const {
      organizationSlug,
      promotionCode,
      customerName,
      customerPhone,
      ...orderData
    } = data;

    await requireActiveOrganizationCapability({ organizationSlug, capability: "SHOP" });

    if (!sessionId) {
      throw new Error("Guest session is required");
    }

    const cart = await prisma.shopCart.findUnique({
      where: {
        organizationSlug_sessionId: { organizationSlug, sessionId },
      },
      include: {
        items: {
          include: {
            variant: {
              include: {
                product: true,
              },
            },
          },
        },
      },
    });

    if (!cart || cart.items.length === 0) {
      throw new Error("Cart is empty");
    }

    const preparationMinutes = await this.getPreparationMinutes(organizationSlug, cart.items);
    const {
      preparationEstimatedEndTime,
      pickupEstimatedEndTime,
      deliveryEstimatedEndTime,
    } = this.buildProgressEstimates(preparationMinutes);

    const order = await prisma.$transaction(async (tx) => {
      const orderNumber = await this.generateUniqueOrderNumber(tx);
      const publicTrackingToken = await this.generateUniquePublicTrackingToken(tx);
      const trackingCode = await generateUniqueRetailOrderTrackingCode(tx, organizationSlug);
      let subtotal = new Decimal(0);
      const orderItems = [];

      for (const item of cart.items) {
        const price = getProductPriceWithDiscount(item);
        const itemTotal = price.mul(item.quantity);
        subtotal = subtotal.add(itemTotal);

        orderItems.push({
          quantity: item.quantity,
          price,
          productId: item.variant.productId,
          variantId: item.variantId,
        });
      }

      let discount = new Decimal(0);
      let promotionId: string | undefined;

      if (promotionCode) {
        const promotion = await tx.promotion.findFirst({
          where: {
            code: promotionCode,
            organizationSlug,
            isActive: true,
            startsAt: { lte: new Date() },
            expiresAt: { gte: new Date() },
          },
        });

        if (!promotion) {
          throw new Error("Promotion not found or expired");
        }

        if (promotion.minOrderAmount && subtotal.lt(promotion.minOrderAmount)) {
          throw new Error("Order subtotal is below promotion minimum amount");
        }

        if (promotion.maxUses !== null && promotion.usedCount >= promotion.maxUses) {
          throw new Error("Promotion usage limit reached");
        }

        const promotionUpdate = await tx.promotion.updateMany({
          where: {
            id: promotion.id,
            ...(promotion.maxUses === null
              ? {}
              : { usedCount: { lt: promotion.maxUses } }),
          },
          data: { usedCount: { increment: 1 } },
        });

        if (promotionUpdate.count !== 1) {
          throw new Error("Promotion usage limit reached");
        }

        promotionId = promotion.id;
        discount = this.calculateDiscount(subtotal, promotion);
      }

const deliveryFee = await this.getDeliveryFee(organizationSlug, data.type);
      const total = subtotal.add(deliveryFee).sub(discount);
      const guestCustomer = await tx.guestCustomer.upsert({
        where: { sessionId },
        update: {
          name: customerName || "مهمان",
          phone: customerPhone,
          address: orderData.deliveryAddress,
        },
        create: {
          sessionId,
          name: customerName || "مهمان",
          phone: customerPhone,
          address: orderData.deliveryAddress,
        },
      });

      const preparationProgress = await tx.progress.create({
        data: { estimatedEndTime: preparationEstimatedEndTime },
      });
      const pickupProgress = await tx.progress.create({
        data: { estimatedEndTime: pickupEstimatedEndTime },
      });
      const deliveryProgress = await tx.progress.create({
        data: { estimatedEndTime: deliveryEstimatedEndTime },
      });

const newOrder = await tx.order.create({
         data: {
           orderNumber,
           type: orderData.type,
           status: "PENDING",
           subtotal,
           deliveryFee,
           discount,
           total,
           deliveryAddress: orderData.deliveryAddress,
           deliveryLat: data.deliveryLat ?? undefined,
           deliveryLng: data.deliveryLng ?? undefined,
           notes: orderData.notes,
           organizationSlug,
           publicTrackingToken,
           trackingCode,
           guestCustomerId: guestCustomer.id,
           estimatedReadyAt: preparationEstimatedEndTime,
           preparationMinutesSnapshot: preparationMinutes,
           preparationProgressId: preparationProgress.id,
           pickupProgressId: pickupProgress.id,
           deliveryProgressId: deliveryProgress.id,
           promotionId,
           promotionCode,
           paymentMethod: data.paymentMethod,
           items: {
             create: orderItems,
           },
         },
         include: {
           items: {
             include: {
               product: true,
               variant: true,
             },
           },
           guestCustomer: {
             select: {
               id: true,
               name: true,
               phone: true,
             },
           },
           organization: {
             select: {
               id: true,
               name: true,
               slug: true,
             },
           },
         },
       });

      // Create in-app notifications for operational staff (inside transaction for consistency)
      await operationalNotificationRouter.notifyOrderCreatedForStaff({
        prisma: tx,
        organizationId: newOrder.organization.id,
        order: {
          orderNumber: newOrder.orderNumber,
          total: toMoneyNumber(newOrder.total),
          type: newOrder.type,
          customerName: guestCustomer?.name || null,
        },
        actorUserId: null,
      });

      await this.decrementOrderInventory(tx, {
        orderId: newOrder.id,
        items: cart.items,
        actorUserId: null,
        note: "Inventory decremented during guest order checkout",
      });

      await this.createOrderStatusHistory(tx, {
        orderId: newOrder.id,
        previousStatus: null,
        newStatus: newOrder.status,
        changedById: null,
        note: "Guest order created",
      });

      await this.createPaymentEvent(tx, {
        orderId: newOrder.id,
        previousStatus: null,
        newStatus: newOrder.paymentStatus,
        method: newOrder.paymentMethod,
        amount: newOrder.total,
        createdById: null,
        note: "Payment initialized during guest order creation",
      });
      await tx.shopCartItem.deleteMany({
        where: { cartId: cart.id },
      });

      await tx.shopCart.update({
        where: { id: cart.id },
        data: { status: "ACTIVE" },
      });

      // Web Push attempt happens after transaction in non-blocking manner
      operationalNotificationRouter.attemptStaffWebPush({
        organizationId: newOrder.organization.id,
        order: {
          orderNumber: newOrder.orderNumber,
          total: toMoneyNumber(newOrder.total),
          type: newOrder.type,
        },
        actorUserId: null,
      }).catch((_err) => {
        // Non-blocking - already logged inside the method
      });

      return newOrder;
    });

    revalidatePath(`/dashboard/orders`);
    revalidatePath(`/shop/${order.organization.slug}/order/${order.orderNumber}`);
    return order;
  }

  async getById(id: string) {
    const order = await prisma.order.findUnique({
      where: { id },
      include: {
        customer: {
          select: {
            id: true,
            name: true,
            email: true,
            firstName: true,
            lastName: true,
            phone: true,
          },
        },
        guestCustomer: {
          select: {
            id: true,
            name: true,
            phone: true,
          },
        },
        preparationProgress: {
          select: {
            id: true,
            endTime: true,
            estimatedEndTime: true,
          },
        },
        pickupProgress: {
          select: {
            id: true,
            endTime: true,
            estimatedEndTime: true,
          },
        },
        deliveryProgress: {
          select: {
            id: true,
            endTime: true,
            estimatedEndTime: true,
          },
        },
        assignedDriver: {
          select: {
            id: true,
            name: true,
            firstName: true,
            lastName: true,
            phone: true,
          },
        },
        organization: {
          select: {
            id: true,
            name: true,
            slug: true,
          },
        },
        items: {
          include: {
            product: true,
            variant: true,
          },
        },
        payment: true,
        paymentEvents: { orderBy: { createdAt: "desc" } },
        statusHistory: { orderBy: { createdAt: "desc" } },
        readyTimeHistory: {
          orderBy: { createdAt: "desc" },
          take: 20,
          include: { changedBy: { select: { id: true, name: true, firstName: true, lastName: true } } },
        },
        promotion: true,
      },
    });
    return order ? { ...order, retailCashMode: order.retailCheckoutKey && order.paymentMethod === "CASH" ? getRetailCashModeFromPaymentMetadata(order.payment?.metadata) : null } : null;
  }

  async listAll(params: {
    page?: number;
    pageSize?: number;
    organizationSlug?: string;
    customerId?: string;
    guestCustomerId?: string;
    driverId?: string;
    status?: string;
    type?: string;
    fromDate?: string;
    toDate?: string;
  }) {
    const {
      page = 1,
      pageSize = 20,
      organizationSlug,
      customerId,
      guestCustomerId,
      driverId,
      status,
      type,
      fromDate,
      toDate,
    } = params;

    const where: Record<string, unknown> = {};

    if (organizationSlug) where.organizationSlug = organizationSlug;
    if (customerId) where.customerId = customerId;
    if (guestCustomerId) where.guestCustomerId = guestCustomerId;
    if (driverId) where.driverId = driverId;
    if (status) where.status = status;
    if (type) where.type = type;
    if (fromDate || toDate) {
      where.createdAt = {};
      if (fromDate)
        (where.createdAt as Record<string, Date>).gte = new Date(fromDate);
      if (toDate)
        (where.createdAt as Record<string, Date>).lte = new Date(toDate);
    }

    const [data, total] = await Promise.all([
      prisma.order.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { createdAt: "desc" },
        include: {
          customer: {
            select: {
              id: true,
              name: true,
              firstName: true,
              lastName: true,
              email: true,
            },
          },
          guestCustomer: {
            select: {
              id: true,
              name: true,
              firstName: true,
              lastName: true,
              email: true,
            },
          },
          items: {
            include: {
              product: true,
              variant: true,
            },
          },
          assignedDriver: {
            select: {
              id: true,
              name: true,
              firstName: true,
              lastName: true,
            },
          },
          preparationProgress: {
            select: {
              id: true,
              startTime: true,
              endTime: true,
              estimatedEndTime: true,
            },
          },
          pickupProgress: {
            select: {
              id: true,
              startTime: true,
              endTime: true,
              estimatedEndTime: true,
            },
          },
          deliveryProgress: {
            select: {
              id: true,
              startTime: true,
              endTime: true,
              estimatedEndTime: true,
            },
          },
        },
      }),
      prisma.order.count({ where }),
    ]);

    return {
      data,
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    };
  }

  async list(params: {
    page?: number;
    pageSize?: number;
    organizationSlug?: string;
    customerId?: string;
    guestCustomerId?: string;
    driverId?: string;
    status?: string;
    type?: string;
    fromDate?: string;
    toDate?: string;
  }, organizationId: string) {
    const {
      page = 1,
      pageSize = 20,
      organizationSlug,
      customerId,
      guestCustomerId,
      driverId,
      status,
      type,
      fromDate,
      toDate,
    } = params;
const org = await prisma.organization.findUnique({
  where: {id: organizationId},
  select: {slug: true}
})
if (!org?.slug) return
    const where: Record<string, unknown> = {};

    where.organizationSlug = org.slug;
    if (customerId) where.customerId = customerId;
    if (guestCustomerId) where.guestCustomerId = guestCustomerId;
    if (driverId) where.driverId = driverId;
    if (status) where.status = status;
    if (type) where.type = type;
    if (fromDate || toDate) {
      where.createdAt = {};
      if (fromDate)
        (where.createdAt as Record<string, Date>).gte = new Date(fromDate);
      if (toDate)
        (where.createdAt as Record<string, Date>).lte = new Date(toDate);
    }

    const [data, total] = await Promise.all([
      prisma.order.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { createdAt: "desc" },
        include: {
          customer: {
            select: {
              id: true,
              name: true,
              firstName: true,
              lastName: true,
              email: true,
            },
          },
          guestCustomer: {
            select: {
              id: true,
              name: true,
              firstName: true,
              lastName: true,
              email: true,
            },
          },
          items: {
            include: {
              product: true,
              variant: true,
            },
          },
          assignedDriver: {
            select: {
              id: true,
              name: true,
              firstName: true,
              lastName: true,
            },
          },
          preparationProgress: {
            select: {
              id: true,
              startTime: true,
              endTime: true,
              estimatedEndTime: true,
            },
          },
          pickupProgress: {
            select: {
              id: true,
              startTime: true,
              endTime: true,
              estimatedEndTime: true,
            },
          },
          deliveryProgress: {
            select: {
              id: true,
              startTime: true,
              endTime: true,
              estimatedEndTime: true,
            },
          },
          payment: { select: { metadata: true } },
        },
      }),
      prisma.order.count({ where }),
    ]);

    const presentedOrders = data.map(({ payment, ...order }) => ({
      ...order,
      retailCashMode: order.retailCheckoutKey && order.paymentMethod === "CASH"
        ? getRetailCashModeFromPaymentMetadata(payment?.metadata)
        : null,
    }));

    return {
      data: presentedOrders,
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    };
  }

  async listForDriver(
    params: {
      page?: number;
      pageSize?: number;
      organizationSlug?: string;
      customerId?: string;
      guestCustomerId?: string;
      status?: string;
      type?: string;
      fromDate?: string;
      toDate?: string;
    },
    driverId: string,
  ) {
    const {
      page = 1,
      pageSize = 20,
      organizationSlug,
      customerId,
      guestCustomerId,
      status,
      type,
      fromDate,
      toDate,
    } = params;

    const baseWhere: Prisma.OrderWhereInput = {};

    if (organizationSlug) {
      baseWhere.organizationSlug = organizationSlug;
    }
    if (customerId) baseWhere.customerId = customerId;
    if (guestCustomerId) baseWhere.guestCustomerId = guestCustomerId;
    if (type) baseWhere.type = type as OrderType;
    if (fromDate || toDate) {
      baseWhere.createdAt = {};
      if (fromDate)
        (baseWhere.createdAt as Prisma.DateTimeFilter).gte = new Date(
          fromDate,
        );
      if (toDate)
        (baseWhere.createdAt as Prisma.DateTimeFilter).lte = new Date(toDate);
    }

    const allowedStatusFilters: OrderStatus[] = [
      OrderStatus.PENDING,
      OrderStatus.PLACED,
      OrderStatus.ACCEPTED,
      OrderStatus.PREPARING,
      OrderStatus.READY,
      OrderStatus.PICKED_UP,
      OrderStatus.DELIVERED,
      OrderStatus.CANCELLED,
      OrderStatus.RECEIVED,
      OrderStatus.REFUNDED,
    ];
    if (status && !allowedStatusFilters.includes(status as OrderStatus)) {
      throw new Error("Invalid order status filter");
    }

    const statusFilter = status as OrderStatus | undefined;
    const availableDriverStatuses: OrderStatus[] = [
      OrderStatus.ACCEPTED,
      OrderStatus.PREPARING,
      OrderStatus.READY,
      OrderStatus.PICKED_UP,
    ];

    const assignedWhere: Prisma.OrderWhereInput = { ...baseWhere, driverId };
    if (statusFilter) {
      assignedWhere.status = statusFilter;
    }

    const availableWhere: Prisma.OrderWhereInput = {
      ...baseWhere,
      driverId: null,
      status: statusFilter
        ? statusFilter
        : { in: availableDriverStatuses },
      denies: { none: { userId: driverId } },
    };

    if (statusFilter && !availableDriverStatuses.includes(statusFilter)) {
      availableWhere.status = { in: [] };
    }

    const orderWhere: Prisma.OrderWhereInput = { OR: [assignedWhere, availableWhere] };

    const [data, total] = await Promise.all([
      prisma.order.findMany({
        where: orderWhere,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { createdAt: "desc" },
        include: {
          organization: {
            select: {
              id: true,
              slug: true,
              name: true,
              logo: true,
            },
          },
          customer: {
            select: {
              id: true,
              name: true,
              firstName: true,
              lastName: true,
            },
          },
          guestCustomer: {
            select: {
              id: true,
              name: true,
            },
          },
          items: {
            include: {
              product: true,
              variant: true,
            },
          },
          assignedDriver: {
            select: {
              id: true,
              name: true,
              firstName: true,
              lastName: true,
            },
          },
          preparationProgress: {
            select: {
              id: true,
              startTime: true,
              endTime: true,
              estimatedEndTime: true,
            },
          },
          pickupProgress: {
            select: {
              id: true,
              startTime: true,
              endTime: true,
              estimatedEndTime: true,
            },
          },
          deliveryProgress: {
            select: {
              id: true,
              startTime: true,
              endTime: true,
              estimatedEndTime: true,
            },
          },
          denies: true,
        },
      }),
      prisma.order.count({ where: orderWhere }),
    ]);

    return {
      data,
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    };
  }

  async updateStatus(
    id: string,
    data: UpdateOrderStatusInput,
    userRole: UserRole,
    userId: string,
    guard?: { organizationSlug: string; expectedStatus: OrderStatus; handover?: HandoverInput },
  ) {
    if (!hasPermission(userRole, "order:update")) {
      throw new Error("Unauthorized");
    }

    if (userRole === "DRIVER") {
      const order = await prisma.order.findUnique({
        where: { id },
        select: { status: true },
      });
      if (!order) throw new Error("Order not found");
      const next = data.status as OrderStatus;
      if (!(order.status === "PICKED_UP" && next === "DELIVERED")) {
        throw new Error("Drivers can only mark PICKED_UP orders as DELIVERED");
      }
    }

    const nextStatus = data.status as OrderStatus;

    const order = await prisma.$transaction(async (tx) => {
      // Serialize retail cancellation against payment settlement and the expiry worker,
      // then read the authoritative state after acquiring the lock.
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${id} FOR UPDATE`;
      const existingOrder = await tx.order.findUnique({
        where: { id },
        include: {
          items: true,
          payment: true,
          customer: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              name: true,
            },
          },
          guestCustomer: {
            select: {
              id: true,
              phone: true,
            },
          },
          organization: {
            select: {
              id: true,
              slug: true,
            },
          },
        },
      });

      if (!existingOrder) {
        throw new Error("Order not found");
      }

      if (guard && (existingOrder.deletedAt || existingOrder.organizationSlug !== guard.organizationSlug || !existingOrder.retailCheckoutKey)) {
        throw new ApiError(404, "سفارش فروشگاهی پیدا نشد.");
      }
      if (guard && existingOrder.status !== nextStatus && existingOrder.status !== guard.expectedStatus) {
        throw new ApiError(409, "وضعیت سفارش تغییر کرده است؛ دوباره بررسی کنید.");
      }
      if (existingOrder.retailCheckoutKey && !isRetailOrderTransitionAllowed(existingOrder, nextStatus)) {
        throw new ApiError(409, "این عملیات در وضعیت فعلی سفارش مجاز نیست. بازگشت کالا و بازپرداخت نیازمند بررسی جداگانه است.");
      }
      if (existingOrder.status === nextStatus) {
        return {
          order: existingOrder,
          orderNumber: existingOrder.orderNumber,
          previousStatus: existingOrder.status,
          customerId: existingOrder.customerId,
          guestCustomerId: existingOrder.guestCustomerId,
          guestCustomer: existingOrder.guestCustomer,
          organization: existingOrder.organization,
          changed: false,
        };
      }

      assertAllowedStatusTransition(existingOrder.status, nextStatus);
      if (!existingOrder.retailCheckoutKey && nextStatus === "ACCEPTED" && existingOrder.paymentStatus !== "COMPLETED") {
        const settings = await tx.paymentSettings.findUnique({
          where: { organizationSlug: existingOrder.organizationSlug },
          select: { cardNumber: true, paymentMethodInt: true, paymentCondition: true },
        });
        if (settings?.paymentCondition !== true && isLegacyTransferOrder(existingOrder.paymentMethod, settings)) {
          throw new ApiError(409, "برای پذیرش سفارش ابتدا پرداخت را تأیید کنید.");
        }
      }

      if (existingOrder.retailCheckoutKey && nextStatus === "REFUNDED") {
        throw new ApiError(409, "Retail refunds require a separate verified refund workflow.");
      }
      if (existingOrder.retailCheckoutKey && nextStatus === "CANCELLED" &&
          existingOrder.paymentStatus === "COMPLETED") {
        throw new ApiError(409, "A paid retail order requires a separate refund review before cancellation.");
      }
      if (existingOrder.retailCheckoutKey && existingOrder.paymentMethod === "CASH" &&
          nextStatus === "ACCEPTED" && existingOrder.paymentStatus !== "COMPLETED") {
        const metadata = existingOrder.payment?.metadata;
        const retail = metadata && typeof metadata === "object" && !Array.isArray(metadata)
          ? (metadata as Record<string, unknown>).retailR4 : null;
        if (retail && typeof retail === "object" && !Array.isArray(retail) &&
            (retail as Record<string, unknown>).cashBeforeConfirmation === true) {
          throw new ApiError(409, "Cash must be confirmed before accepting this order.");
        }
      }

      const shouldRestoreInventory =
        ["REFUNDED", "CANCELLED"].includes(nextStatus) &&
        !["REFUNDED", "CANCELLED"].includes(existingOrder.status);

      const updatedOrder = await tx.order.update({
        where: { id },
        data: {
          status: nextStatus,
          ...(nextStatus === "DELIVERED" && { deliveredAt: new Date() }),
        },
      });

      await this.createOrderStatusHistory(tx, {
        orderId: id,
        previousStatus: existingOrder.status,
        newStatus: nextStatus,
        changedById: userId,
        note: guard?.handover && existingOrder.retailCheckoutKey && ["PICKED_UP", "DELIVERED"].includes(nextStatus)
          ? fulfillmentEventNote(guard.handover) : data.status === "CANCELLED" ? "Order cancelled" : "Order status updated",
      });

      if (existingOrder.retailCheckoutKey && nextStatus === "CANCELLED") {
        await releaseRetailCouponReservationsTx(tx, existingOrder.id, existingOrder.organization.id, new Date());
      }

      if (shouldRestoreInventory) {
        if (existingOrder.retailCheckoutKey && nextStatus === "CANCELLED") {
          await restoreRetailInventoryTx(tx, { orderId: existingOrder.id, organizationId: existingOrder.organization.id,
            reason: "CANCELLED", actorUserId: userId });
        } else {
          await this.restoreOrderInventory(tx, {
            orderId: existingOrder.id,
            items: existingOrder.items,
            reason: nextStatus === "REFUNDED"
              ? InventoryMovementReason.ORDER_REFUNDED
              : InventoryMovementReason.ORDER_CANCELLED,
            actorUserId: userId,
            note: nextStatus === "REFUNDED"
              ? "Inventory restored after order refund"
              : "Inventory restored after order cancellation",
          });
        }
      }

      if (existingOrder.retailCheckoutKey && nextStatus === "CANCELLED") {
        await tx.paymentRequest.updateMany({
          where: { orderId: existingOrder.id, organizationId: existingOrder.organization.id,
            status: { in: ["CREATED", "AWAITING_CUSTOMER", "PENDING_VERIFICATION", "FAILED"] } },
          data: { status: "CANCELLED", cancelledAt: new Date() },
        });
      }

      return {
        order: updatedOrder,
        orderNumber: existingOrder.orderNumber,
        previousStatus: existingOrder.status,
        customerId: existingOrder.customerId,
        guestCustomerId: existingOrder.guestCustomerId,
        guestCustomer: existingOrder.guestCustomer,
        organization: existingOrder.organization,
        changed: true,
      };
    });

    if (!order.changed) {
      return order.order;
    }

    customerOrderLifecycleRouter.notifyOrderStatusChangedSafe({
      organizationId: order.organization.id,
      orderId: order.order.id,
      orderNumber: order.orderNumber,
      previousStatus: order.previousStatus,
      newStatus: nextStatus,
      customerId: order.customerId,
      guestCustomerId: order.guestCustomerId,
      guestPhone: order.guestCustomer?.phone || null,
      actorUserId: userId,
    }).catch((err) => {
      console.error("[order-service] customer order status notification failed (non-blocking)", err instanceof Error ? err.message : String(err));
    });

    revalidatePath(`/dashboard/orders/${id}`);
    return order.order;
  }

  async updateEstimatedEndTime(
    id: string,
    userRole: UserRole,
    type: "PREPARATION" | "PICK_UP" | "DELIVERY",
    estimatedEndTime: Date,
    userId?: string,
  ) {
    if (!hasPermission(userRole, "order:update")) {
      throw new Error("Unauthorized");
    }
    //console.log("----------------------estimatedEndTime:", estimatedEndTime);

    const progress = await updateProgress(id, type, estimatedEndTime);

    return progress;
  }

  async updateReadyTime(
    id: string,
    input: { preparationMinutes: number; reason: string; expectedVersion: number },
    actorUserId: string,
  ) {
    const validated = updateOrderReadyTimeSchema.safeParse(input);
    if (!validated.success) {
      throw new ApiError(400, validated.error.issues[0]?.message ?? "Invalid ready time update");
    }
    input = validated.data;
    const now = new Date();
    const estimatedReadyAt = new Date(now.getTime() + input.preparationMinutes * 60_000);

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.order.findFirst({
        where: { id, deletedAt: null },
        select: {
          id: true,
          orderNumber: true,
          organizationSlug: true,
          customerId: true,
          driverId: true,
          preparationProgressId: true,
          estimatedReadyAt: true,
          readyTimeVersion: true,
          organization: { select: { id: true, slug: true } },
        },
      });
      if (!existing) throw new Error("Order not found");
      if (existing.readyTimeVersion !== input.expectedVersion) throw new Error("Order ready time version conflict");

      const nextVersion = existing.readyTimeVersion + 1;
      const updated = await tx.order.updateMany({
        where: { id, readyTimeVersion: input.expectedVersion },
        data: {
          estimatedReadyAt,
          preparationMinutesSnapshot: input.preparationMinutes,
          readyTimeVersion: { increment: 1 },
        },
      });
      if (updated.count !== 1) throw new Error("Order ready time version conflict");

      if (existing.preparationProgressId) {
        await tx.progress.update({
          where: { id: existing.preparationProgressId },
          data: { estimatedEndTime: estimatedReadyAt },
        });
      }

      await tx.orderReadyTimeHistory.create({
        data: {
          orderId: id,
          organizationId: existing.organization.id,
          previousEstimatedReadyAt: existing.estimatedReadyAt,
          estimatedReadyAt,
          preparationMinutes: input.preparationMinutes,
          reason: input.reason,
          changedById: actorUserId,
          version: nextVersion,
        },
      });
      await tx.auditLog.create({
        data: {
          action: "UPDATE",
          entityType: "OrderReadyTime",
          entityId: id,
          description: input.reason,
          previousValue: { estimatedReadyAt: existing.estimatedReadyAt?.toISOString() ?? null, version: existing.readyTimeVersion },
          newValue: { estimatedReadyAt: estimatedReadyAt.toISOString(), preparationMinutes: input.preparationMinutes, version: nextVersion },
          userId: actorUserId,
          organizationId: existing.organization.id,
          organizationSlug: existing.organization.slug,
        },
      });

      return { ...existing, estimatedReadyAt, preparationMinutesSnapshot: input.preparationMinutes, readyTimeVersion: nextVersion };
    });

    const recipients = [...new Set([result.customerId, result.driverId].filter((id): id is string => Boolean(id)))];
    await Promise.all(recipients.map((recipientId) => customerOrderLifecycleRouter.notifyOrderReadyTimeChangedSafe({
      organizationId: result.organization.id,
      orderId: result.id,
      orderNumber: result.orderNumber,
      estimatedReadyAt,
      recipientId,
      actorUserId,
      targetUrl: buildOrderPushTargetUrl({
        organizationSlug: result.organization.slug,
        orderNumber: result.orderNumber,
        audience: recipientId === result.driverId ? "DRIVER" : "CUSTOMER",
      }),
    })));

    try {
      revalidatePath("/dashboard/orders");
    } catch (error) {
      // The database transaction is authoritative; cache invalidation must not turn a committed update into a 500.
      if (process.env.NODE_ENV !== "test") {
        console.error("[order-service] ready-time cache revalidation failed", error);
      }
    }
    return this.getById(id);
  }

  async updatePaymentStatus(
    orderId: string,
    input: {
      status: PaymentStatus;
      receiptReportId?: string;
      paymentId?: string | null;
      note?: string | null;
    },
    actorUserId: string,
  ) {
    const nextStatus = input.status;

    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
      const existingOrder = await tx.order.findUnique({
        where: { id: orderId },
        select: {
          id: true,
          orderNumber: true,
          total: true,
          paymentStatus: true,
          paymentMethod: true,
          paymentId: true,
          retailCheckoutKey: true,
          customerId: true,
          guestCustomerId: true,
          guestCustomer: {
            select: {
              id: true,
              phone: true,
            },
          },
          organization: {
            select: {
              id: true,
              slug: true,
            },
          },
        },
      });

      if (!existingOrder) {
        throw new Error("Order not found");
      }

      if (existingOrder.retailCheckoutKey) throw new ApiError(409, "Retail payments require the verified retail workflow.");

      const pendingReceipt = nextStatus === "COMPLETED" ? await tx.retailPaymentReport.findFirst({
        where: { orderId, organizationId: existingOrder.organization.id, kind: "BANK_RECEIPT", status: "PENDING_REVIEW" },
        select: { id: true },
      }) : null;
      if (nextStatus === "COMPLETED" && !pendingReceipt) {
        const settings = await tx.paymentSettings.findUnique({
          where: { organizationSlug: existingOrder.organization.slug },
          select: { cardNumber: true, paymentMethodInt: true },
        });
        if (existingOrder.paymentMethod === "BANK_TRANSFER" || isLegacyTransferOrder(existingOrder.paymentMethod, settings)) {
          throw new ApiError(409, "برای تأیید پرداخت ابتدا فیش در انتظار را انتخاب کنید.");
        }
      }
      if (!matchesSelectedLegacyReceipt(pendingReceipt?.id ?? null, input.receiptReportId)) {
        throw new ApiError(409, "برای تأیید پرداخت، فیش در انتظار را انتخاب کنید و سفارش را دوباره باز کنید.");
      }

      const paidAt = nextStatus === "COMPLETED" ? new Date() : null;

      const updatedOrder = await tx.order.update({
        where: { id: orderId },
        data: {
          paymentStatus: nextStatus,
          paymentId: input.paymentId ?? existingOrder.paymentId,
          paidAt,
          payment: {
            upsert: {
              create: {
                amount: existingOrder.total,
                method: existingOrder.paymentMethod ?? "CASH",
                status: nextStatus,
                transactionId: input.paymentId ?? undefined,
                metadata: input.note ? { note: input.note } : undefined,
              },
              update: {
                status: nextStatus,
                transactionId: input.paymentId ?? undefined,
                metadata: input.note ? { note: input.note } : undefined,
              },
            },
          },
        },
        include: { payment: true },
      });

      if (pendingReceipt) {
        await tx.retailPaymentReport.update({
          where: { id: pendingReceipt.id },
          data: { status: "APPROVED", reviewedById: actorUserId, reviewedAt: paidAt },
        });
      }
      await this.createPaymentEvent(tx, {
        orderId,
        previousStatus: existingOrder.paymentStatus,
        newStatus: nextStatus,
        method: existingOrder.paymentMethod,
        amount: existingOrder.total,
        transactionId: input.paymentId ?? existingOrder.paymentId,
        note: input.note ?? "Payment status updated",
        createdById: actorUserId,
      });

      return {
        order: updatedOrder,
        orderNumber: existingOrder.orderNumber,
        previousStatus: existingOrder.paymentStatus,
        customerId: existingOrder.customerId,
        guestCustomerId: existingOrder.guestCustomerId,
        guestCustomer: existingOrder.guestCustomer,
        organization: existingOrder.organization,
      };
    });

    customerOrderLifecycleRouter.notifyPaymentStatusChangedSafe({
      organizationId: result.organization.id,
      orderId: result.order.id,
      orderNumber: result.orderNumber,
      previousStatus: result.previousStatus,
      newStatus: nextStatus,
      customerId: result.customerId,
      guestCustomerId: result.guestCustomerId,
      guestPhone: result.guestCustomer?.phone || null,
      actorUserId,
    }).catch((err) => {
      console.error("[order-service] customer payment status notification failed (non-blocking)", err instanceof Error ? err.message : String(err));
    });

    revalidatePath(`/dashboard/orders/${orderId}`);
    return result.order;
  }

  async assignDriver(orderId: string, driverId: string, userRole: UserRole) {
    if (!hasPermission(userRole, "order:assign_driver")) {
      throw new Error("Unauthorized");
    }

    const order = await prisma.order.update({
      where: { id: orderId },
      data: { driverId },
    });

    revalidatePath(`/dashboard/orders/${orderId}`);
    return order;
  }

  async getDriverOrders(driverId: string) {
    return prisma.order.findMany({
      where: {
        OR: [
          { driverId },
          {
            status: { in: ["ACCEPTED", "PREPARING", "READY"] },
            driverId: null,
          },
        ],
      },
      include: {
        customer: {
          select: {
            id: true,
            name: true,
            firstName: true,
            lastName: true,
            phone: true,
          },
        },
        guestCustomer: {
          select: {
            id: true,
            name: true,
            firstName: true,
            lastName: true,
            phone: true,
          },
        },
        organization: {
          select: {
            id: true,
            name: true,
            address: true,
            phone: true,
          },
        },
        denies: true,
        items: true,
      },
      orderBy: { createdAt: "desc" },
    });
  }

  async acceptOrderByDriver(orderId: string, driverId: string) {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { denies: true },
    });

    if (!order) {
      throw new Error("Order not found");
    }

    if (order.driverId === driverId) {
      return order;
    }

    if (order.driverId) {
      throw new Error("Order is already assigned");
    }

    if (!["ACCEPTED", "PREPARING", "READY"].includes(order.status)) {
      throw new Error("Order is not available for driver acceptance");
    }

    if (order.denies.some((deny) => deny.userId === driverId)) {
      throw new Error("Driver has denied this order");
    }

    const organization = await prisma.organization.findUnique({
      where: { slug: order.organizationSlug },
      select: { id: true, slug: true },
    });

    if (!organization) {
      throw new Error("Organization not found");
    }

    const [membership, follow] = await Promise.all([
      prisma.organizationMember.findFirst({
        where: {
          userId: driverId,
          organizationId: organization.id,
          organizationSlug: organization.slug,
          isActive: true,
        },
      }),
      prisma.follow.findUnique({
        where: {
          customerId_organizationId: {
            customerId: driverId,
            organizationId: organization.id,
          },
        },
      }),
    ]);

    if (!membership && !follow) {
      throw new Error("Driver does not have access to this organization");
    }

    const updated = await prisma.order.updateMany({
      where: {
        id: orderId,
        driverId: null,
        status: { in: ["ACCEPTED", "PREPARING", "READY"] },
      },
      data: { driverId },
    });

    if (updated.count !== 1) {
      throw new Error("Order is no longer available");
    }

    revalidatePath(`/dashboard/driver-orders`);
    return prisma.order.findUnique({ where: { id: orderId } });
  }

  async denyOrderByDriver(orderId: string, driverId: string) {
    const deny = await prisma.deny.findUnique({
      where: { orderId_userId: { orderId, userId: driverId } },
    });
    return deny
      ? deny
      : prisma.deny.create({ data: { orderId, userId: driverId } });
  }

  async unDenyOrderByDriver(orderId: string, driverId: string) {
    return prisma.deny.delete({
      where: { orderId_userId: { orderId, userId: driverId } },
    });
  }
}

export const orderService = new OrderService();
