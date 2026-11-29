import "server-only";
import { InventoryMovementReason, Prisma, RetailReturnRequestStatus } from "@prisma/client";
import { z } from "zod";
import { ApiError } from "@/lib/api-guards";
import prisma from "@/lib/db";
import { checkoutOrderOwner, type RetailCheckoutOwner } from "@/lib/retail/checkout-owner.server";
import type { TenantContext } from "@/lib/tenant-context";

const MAX_STOCK = 1_000_000_000;
const transactionApiErrorStatuses = new Map<string, number>([
  ["Order not found.", 404],
  ["Return request not found.", 404],
  ["Return requests are available after the order is recorded as handed over.", 409],
  ["One or more selected items are not part of this order.", 400],
  ["Requested quantity exceeds the quantity not already recorded as returned.", 409],
  ["A return request is already awaiting store review.", 409],
  ["This return request has already been completed.", 409],
  ["This return request has already been reviewed.", 409],
  ["Approve this return before recording received goods.", 409],
  ["Record receipt and inspection for every requested order item exactly once.", 400],
  ["Record at least one item physically received, or decline the request if no goods were returned.", 409],
  ["Received quantity cannot exceed the customer request.", 409],
  ["This item has no stock variant; it can be received but not automatically restocked.", 409],
  ["A stock variant is no longer active in this store.", 409],
  ["A stock variant does not match its purchased item.", 409],
  ["Restock quantity exceeds the supported inventory limit.", 409],
]);

function rethrowTransactionApiError(error: unknown): never {
  if (error instanceof ApiError) throw error;
  if (error instanceof Error) {
    const status = transactionApiErrorStatuses.get(error.message);
    if (status) throw new ApiError(status, error.message);
  }
  throw error;
}
export const customerReturnRequestInput = z.object({
  reason: z.string().trim().min(5).max(500),
  items: z.array(z.object({ orderItemId: z.string().min(1).max(64), quantity: z.number().int().min(1).max(1000) }).strict()).min(1).max(30),
}).strict().superRefine((input, context) => {
  if (new Set(input.items.map(item => item.orderItemId)).size !== input.items.length) {
    context.addIssue({ code: "custom", path: ["items"], message: "Choose each order item only once." });
  }
});

export const merchantReturnActionInput = z.object({
  action: z.enum(["APPROVE", "REJECT", "COMPLETE"]),
  note: z.string().trim().max(500).optional(),
  items: z.array(z.object({ orderItemId: z.string().min(1).max(64), receivedQuantity: z.number().int().min(0).max(1000),
    restockQuantity: z.number().int().min(0).max(1000) }).strict()).max(30).optional(),
}).strict().superRefine((input, context) => {
  if (input.action === "REJECT" && !input.note) context.addIssue({ code: "custom", path: ["note"], message: "A reason is required when declining a return request." });
  if (input.action === "COMPLETE" && !input.items?.length) context.addIssue({ code: "custom", path: ["items"], message: "Record the received and inspected quantities." });
  if (input.action === "COMPLETE" && input.items?.some(item => item.restockQuantity > item.receivedQuantity)) {
    context.addIssue({ code: "custom", path: ["items"], message: "Restock quantity cannot exceed the quantity physically received." });
  }
  if (input.items && new Set(input.items.map(item => item.orderItemId)).size !== input.items.length) {
    context.addIssue({ code: "custom", path: ["items"], message: "Each return item must be recorded only once." });
  }
});

function assertMerchant(context: TenantContext) {
  if (!["ADMIN", "MANAGER", "SUPER_ADMIN"].includes(context.role)) throw new ApiError(403, "Return reconciliation requires an active store administrator.");
}

function isHandedOver(order: { type: string; status: string }) {
  return order.type === "DELIVERY" ? order.status === "DELIVERED" : order.type === "PICK_UP" && order.status === "PICKED_UP";
}

function customerProjection(request: {
  id: string; reason: string; status: RetailReturnRequestStatus; reviewNote: string | null; reviewedAt: Date | null;
  completedAt: Date | null; createdAt: Date; items: Array<{ requestedQuantity: number; receivedQuantity: number | null;
    restockQuantity: number | null; orderItem: { id: string; productNameSnapshot: string | null; variantNameSnapshot: string | null;
      skuSnapshot: string | null; quantity: number } }>;
}) {
  return { id: request.id, reason: request.reason, status: request.status, reviewNote: request.reviewNote,
    reviewedAt: request.reviewedAt?.toISOString() ?? null, completedAt: request.completedAt?.toISOString() ?? null,
    createdAt: request.createdAt.toISOString(), items: request.items.map(item => ({ orderItemId: item.orderItem.id,
      name: item.orderItem.productNameSnapshot ?? "Purchased product", variantName: item.orderItem.variantNameSnapshot,
      sku: item.orderItem.skuSnapshot, orderQuantity: item.orderItem.quantity, requestedQuantity: item.requestedQuantity,
      receivedQuantity: item.receivedQuantity, restockQuantity: item.restockQuantity })) };
}

async function findOwnedOrder(owner: RetailCheckoutOwner, organizationSlug: string, orderNumber: string) {
  const order = await prisma.order.findFirst({ where: { orderNumber, organizationSlug,
    ...checkoutOrderOwner(owner, organizationSlug), retailCheckoutKey: { not: null }, deletedAt: null },
    select: { id: true, status: true, type: true, organization: { select: { id: true } },
      items: { orderBy: { id: "asc" }, select: { id: true, quantity: true, variantId: true, productNameSnapshot: true,
        variantNameSnapshot: true, skuSnapshot: true } } } });
  if (!order) throw new ApiError(404, "Order not found.");
  return order;
}

export async function getCustomerRetailReturns(owner: RetailCheckoutOwner, organizationSlug: string, orderNumber: string) {
  const order = await findOwnedOrder(owner, organizationSlug, orderNumber);
  const [requests, completedLines] = await Promise.all([
    prisma.retailReturnRequest.findMany({ where: { orderId: order.id, organizationId: order.organization.id },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 20,
      include: { items: { orderBy: { id: "asc" }, include: { orderItem: { select: { id: true, quantity: true,
        productNameSnapshot: true, variantNameSnapshot: true, skuSnapshot: true } } } } } }),
    prisma.retailReturnRequestItem.findMany({ where: { request: { orderId: order.id, status: "COMPLETED" } },
      select: { orderItemId: true, receivedQuantity: true } }),
  ]);
  const returned = new Map<string, number>();
  for (const item of completedLines) returned.set(item.orderItemId, (returned.get(item.orderItemId) ?? 0) + (item.receivedQuantity ?? 0));
  const active = requests.some(request => request.status === "REQUESTED" || request.status === "APPROVED");
  return { available: isHandedOver(order) && !active, hasActiveRequest: active,
    items: order.items.map(item => ({ orderItemId: item.id, name: item.productNameSnapshot ?? "Purchased product",
      variantName: item.variantNameSnapshot, sku: item.skuSnapshot, quantity: item.quantity,
      remainingQuantity: Math.max(0, item.quantity - (returned.get(item.id) ?? 0)), canRestock: Boolean(item.variantId) })),
    requests: requests.map(customerProjection) };
}

export async function submitCustomerRetailReturnRequest(input: { owner: RetailCheckoutOwner; organizationSlug: string;
  orderNumber: string; reason: string; items: Array<{ orderItemId: string; quantity: number }> }) {
  const parsed = customerReturnRequestInput.safeParse({ reason: input.reason, items: input.items });
  if (!parsed.success) throw new ApiError(400, "Choose at least one item and enter a return request reason.");
  try {
    return await prisma.$transaction(async tx => {
      const where = { orderNumber: input.orderNumber, organizationSlug: input.organizationSlug,
        ...checkoutOrderOwner(input.owner, input.organizationSlug), retailCheckoutKey: { not: null }, deletedAt: null } satisfies Prisma.OrderWhereInput;
      const candidate = await tx.order.findFirst({ where, select: { id: true } });
      if (!candidate) throw new ApiError(404, "Order not found.");
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${candidate.id} FOR UPDATE`;
      const order = await tx.order.findFirst({ where, select: { id: true, status: true, type: true, organization: { select: { id: true } },
        items: { where: { id: { in: parsed.data.items.map(item => item.orderItemId) } }, select: { id: true, quantity: true } } } });
      if (!order) throw new ApiError(404, "Order not found.");
      if (!isHandedOver(order)) throw new ApiError(409, "Return requests are available after the order is recorded as handed over.");
      if (order.items.length !== parsed.data.items.length) throw new ApiError(400, "One or more selected items are not part of this order.");
      const completed = await tx.retailReturnRequestItem.findMany({ where: { orderItemId: { in: order.items.map(item => item.id) },
        request: { orderId: order.id, status: "COMPLETED" } }, select: { orderItemId: true, receivedQuantity: true } });
      const returned = new Map<string, number>();
      for (const item of completed) returned.set(item.orderItemId, (returned.get(item.orderItemId) ?? 0) + (item.receivedQuantity ?? 0));
      for (const requestItem of parsed.data.items) {
        const orderItem = order.items.find(item => item.id === requestItem.orderItemId)!;
        if (requestItem.quantity > orderItem.quantity - (returned.get(orderItem.id) ?? 0)) {
          throw new ApiError(409, "Requested quantity exceeds the quantity not already recorded as returned.");
        }
      }
      const request = await tx.retailReturnRequest.create({ data: { organizationId: order.organization.id, orderId: order.id,
        reason: parsed.data.reason, items: { create: parsed.data.items.map(item => ({ orderItemId: item.orderItemId, requestedQuantity: item.quantity })) } },
        include: { items: { include: { orderItem: { select: { id: true, quantity: true, productNameSnapshot: true,
          variantNameSnapshot: true, skuSnapshot: true } } } } } });
      return { request: customerProjection(request) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new ApiError(409, "A return request is already awaiting store review.");
    rethrowTransactionApiError(error);
  }
}

export async function listMerchantRetailReturns(context: TenantContext) {
  assertMerchant(context);
  const requests = await prisma.retailReturnRequest.findMany({ where: { organizationId: context.organizationId,
    order: { organizationSlug: context.organizationSlug, retailCheckoutKey: { not: null } } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 100,
    include: { order: { select: { orderNumber: true, type: true, status: true, paymentStatus: true } },
      items: { orderBy: { id: "asc" }, include: { orderItem: { select: { id: true, quantity: true, productNameSnapshot: true,
        variantNameSnapshot: true, skuSnapshot: true, variantId: true } } } } } });
  return requests.map(request => ({ ...customerProjection(request), orderNumber: request.order.orderNumber,
    orderType: request.order.type, orderStatus: request.order.status, paymentStatus: request.order.paymentStatus,
    items: request.items.map(item => ({ orderItemId: item.orderItem.id, name: item.orderItem.productNameSnapshot ?? "Purchased product",
      variantName: item.orderItem.variantNameSnapshot, sku: item.orderItem.skuSnapshot, orderQuantity: item.orderItem.quantity,
      requestedQuantity: item.requestedQuantity, receivedQuantity: item.receivedQuantity, restockQuantity: item.restockQuantity,
      canRestock: Boolean(item.orderItem.variantId) })) }));
}

export async function reviewMerchantRetailReturn(input: { context: TenantContext; actorUserId: string; requestId: string;
  action: z.infer<typeof merchantReturnActionInput>["action"]; note?: string;
  items?: Array<{ orderItemId: string; receivedQuantity: number; restockQuantity: number }> }) {
  assertMerchant(input.context);
  const parsed = merchantReturnActionInput.safeParse({ action: input.action,
    ...(input.note === undefined ? {} : { note: input.note }), ...(input.items === undefined ? {} : { items: input.items }) });
  if (!parsed.success) throw new ApiError(400, "Return reconciliation details are invalid.");
  try {
    return await prisma.$transaction(async tx => {
    const initial = await tx.retailReturnRequest.findFirst({ where: { id: input.requestId, organizationId: input.context.organizationId },
      select: { orderId: true } });
    if (!initial) throw new ApiError(404, "Return request not found.");
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${initial.orderId} FOR UPDATE`;
    const request = await tx.retailReturnRequest.findFirst({ where: { id: input.requestId, organizationId: input.context.organizationId },
      include: { order: { include: { organization: { select: { id: true, slug: true } } } },
        items: { orderBy: { id: "asc" }, include: { orderItem: { select: { id: true, quantity: true,
          productId: true, variantId: true, productNameSnapshot: true, variantNameSnapshot: true, skuSnapshot: true } } } } } });
    if (!request || request.order.organization.id !== input.context.organizationId || request.order.organization.slug !== input.context.organizationSlug) {
      throw new ApiError(404, "Return request not found.");
    }
    const now = new Date();
    if (parsed.data.action === "APPROVE" || parsed.data.action === "REJECT") {
      if (!["REQUESTED", "APPROVED"].includes(request.status)) throw new ApiError(409, "This return request has already been completed.");
      if (parsed.data.action === "APPROVE" && request.status !== "REQUESTED") throw new ApiError(409, "This return request has already been reviewed.");
      const status = parsed.data.action === "APPROVE" ? "APPROVED" : "REJECTED";
      await tx.retailReturnRequest.update({ where: { id: request.id }, data: { status, reviewNote: parsed.data.note ?? null,
        reviewedById: input.actorUserId, reviewedAt: now } });
      await tx.auditLog.create({ data: { action: "UPDATE", entityType: "RetailReturnRequest", entityId: request.id,
        description: `Retail return request ${status.toLowerCase()}`, userId: input.actorUserId,
        organizationId: input.context.organizationId, organizationSlug: input.context.organizationSlug,
        newValue: { status, orderId: request.order.id, note: parsed.data.note ?? null } } });
      return { id: request.id, status };
    }
    if (request.status !== "APPROVED" || !parsed.data.items) throw new ApiError(409, "Approve this return before recording received goods.");
    if (parsed.data.items.length !== request.items.length || parsed.data.items.some(item => !request.items.some(line => line.orderItemId === item.orderItemId || line.orderItem.id === item.orderItemId))) {
      throw new ApiError(400, "Record receipt and inspection for every requested order item exactly once.");
    }
    if (parsed.data.items.reduce((sum, item) => sum + item.receivedQuantity, 0) === 0) {
      throw new ApiError(409, "Record at least one item physically received, or decline the request if no goods were returned.");
    }
    const lines = parsed.data.items.map(item => {
      const requested = request.items.find(line => line.orderItem.id === item.orderItemId)!;
      if (item.receivedQuantity > requested.requestedQuantity) throw new ApiError(409, "Received quantity cannot exceed the customer request.");
      return { ...item, requested };
    });
    const variantIds = [...new Set(lines.filter(line => line.restockQuantity > 0).map(line => line.requested.orderItem.variantId).filter((id): id is string => Boolean(id)))].sort();
    if (lines.some(line => line.restockQuantity > 0 && !line.requested.orderItem.variantId)) throw new ApiError(409, "This item has no stock variant; it can be received but not automatically restocked.");
    if (variantIds.length) await tx.$queryRaw`SELECT "id" FROM "ProductVariant" WHERE "id" IN (${Prisma.join(variantIds)}) ORDER BY "id" FOR UPDATE`;
    const variants = variantIds.length ? await tx.productVariant.findMany({ where: { id: { in: variantIds }, deletedAt: null,
      product: { organizationId: input.context.organizationId } }, select: { id: true, productId: true, inventory: true } }) : [];
    if (variants.length !== variantIds.length) throw new ApiError(409, "A stock variant is no longer active in this store.");
    const restockByVariant = new Map<string, number>();
    for (const line of lines) {
      const variantId = line.requested.orderItem.variantId;
      const variant = variantId ? variants.find(candidate => candidate.id === variantId) : null;
      if (line.restockQuantity > 0 && (!variant || variant.productId !== line.requested.orderItem.productId)) throw new ApiError(409, "A stock variant does not match its purchased item.");
      if (variant && line.restockQuantity > 0) restockByVariant.set(variant.id, (restockByVariant.get(variant.id) ?? 0) + line.restockQuantity);
      await tx.retailReturnRequestItem.update({ where: { id: line.requested.id }, data: {
        receivedQuantity: line.receivedQuantity, restockQuantity: line.restockQuantity } });
    }
    for (const [variantId, restockQuantity] of restockByVariant) {
      const variant = variants.find(candidate => candidate.id === variantId)!;
      if (variant.inventory + restockQuantity > MAX_STOCK) throw new ApiError(409, "Restock quantity exceeds the supported inventory limit.");
      const after = variant.inventory + restockQuantity;
      await tx.productVariant.update({ where: { id: variant.id }, data: { inventory: after } });
      await tx.inventoryMovement.create({ data: { variantId: variant.id, orderId: request.orderId,
        quantityDelta: restockQuantity, quantityBefore: variant.inventory, quantityAfter: after,
        reason: InventoryMovementReason.RETAIL_RETURN_RESTOCK, createdById: input.actorUserId,
        note: `Physical return inspected and restocked under request ${request.id}.` } });
    }
    await tx.retailReturnRequest.update({ where: { id: request.id }, data: { status: "COMPLETED",
      reviewNote: parsed.data.note ?? request.reviewNote, completedById: input.actorUserId, completedAt: now } });
    await tx.auditLog.create({ data: { action: "UPDATE", entityType: "RetailReturnRequest", entityId: request.id,
      description: "Merchant recorded physical receipt and inspection for a Retail return.", userId: input.actorUserId,
      organizationId: input.context.organizationId, organizationSlug: input.context.organizationSlug,
      newValue: { status: "COMPLETED", orderId: request.orderId,
        receivedUnits: lines.reduce((sum, item) => sum + item.receivedQuantity, 0),
        restockedUnits: lines.reduce((sum, item) => sum + item.restockQuantity, 0) } } });
    // Payment/refund status is intentionally untouched; a return request is physical inventory evidence only.
    return { id: request.id, status: "COMPLETED" as const };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    rethrowTransactionApiError(error);
  }
}
