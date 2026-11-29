import "server-only";
import { Prisma, RetailRefundRequestStatus } from "@prisma/client";
import { z } from "zod";
import { ApiError } from "@/lib/api-guards";
import prisma from "@/lib/db";
import { checkoutOrderOwner, type RetailCheckoutOwner } from "@/lib/retail/checkout-owner.server";
import type { TenantContext } from "@/lib/tenant-context";

const externalRefundMethods = new Set(["BANK_TRANSFER", "CASH"]);

export const customerRefundRequestInput = z.object({
  reason: z.string().trim().min(5).max(500),
}).strict();

export const merchantRefundActionInput = z.object({
  action: z.enum(["APPROVE", "REJECT", "COMPLETE"]),
  note: z.string().trim().max(500).optional(),
  refundReference: z.string().trim().min(1).max(120).regex(/^[A-Za-z0-9._:/-]+$/).optional(),
}).strict().superRefine((input, context) => {
  if (input.action === "REJECT" && !input.note) context.addIssue({ code: "custom", path: ["note"], message: "A reason is required when rejecting a refund request." });
  if (input.action === "COMPLETE" && !input.refundReference) context.addIssue({ code: "custom", path: ["refundReference"], message: "The completed refund reference is required." });
});

function assertMerchant(context: TenantContext) {
  if (!["ADMIN", "MANAGER", "SUPER_ADMIN"].includes(context.role)) throw new ApiError(403, "Refund review requires an active store administrator.");
}

function toPublicRequest(request: {
  id: string; amount: Prisma.Decimal; reason: string; status: RetailRefundRequestStatus;
  reviewNote: string | null; reviewedAt: Date | null; completedAt: Date | null; createdAt: Date;
}) {
  return { id: request.id, amount: request.amount.toString(), reason: request.reason, status: request.status,
    reviewNote: request.reviewNote, reviewedAt: request.reviewedAt?.toISOString() ?? null,
    completedAt: request.completedAt?.toISOString() ?? null, createdAt: request.createdAt.toISOString() };
}

async function getOwnedRetailOrder(owner: RetailCheckoutOwner, organizationSlug: string, orderNumber: string) {
  const order = await prisma.order.findFirst({
    where: { orderNumber, organizationSlug, ...checkoutOrderOwner(owner, organizationSlug), retailCheckoutKey: { not: null }, deletedAt: null },
    select: { id: true, total: true, paymentStatus: true, status: true, paymentMethod: true,
      payment: { select: { amount: true, method: true, status: true } }, organization: { select: { id: true } } },
  });
  if (!order) throw new ApiError(404, "Order not found.");
  return order;
}

export async function getCustomerRetailRefund(owner: RetailCheckoutOwner, organizationSlug: string, orderNumber: string) {
  const order = await getOwnedRetailOrder(owner, organizationSlug, orderNumber);
  const available = order.paymentStatus === "COMPLETED" && order.payment?.status === "COMPLETED" &&
    order.payment.amount.equals(order.total) && order.payment.method === order.paymentMethod &&
    order.status !== "CANCELLED" && order.status !== "REFUNDED" && externalRefundMethods.has(order.paymentMethod ?? "");
  const request = await prisma.retailRefundRequest.findFirst({ where: { orderId: order.id, organizationId: order.organization.id },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true, amount: true, reason: true, status: true, reviewNote: true, reviewedAt: true, completedAt: true, createdAt: true } });
  return { available, amount: available ? order.total.toString() : null, request: request ? toPublicRequest(request) : null };
}

export async function submitCustomerRetailRefundRequest(input: {
  owner: RetailCheckoutOwner; organizationSlug: string; orderNumber: string; reason: string;
}) {
  const parsed = customerRefundRequestInput.safeParse({ reason: input.reason });
  if (!parsed.success) throw new ApiError(400, "Enter a refund request reason of 5 to 500 characters.");
  try {
    const result = await prisma.$transaction(async (tx) => {
      const where = { orderNumber: input.orderNumber, organizationSlug: input.organizationSlug,
        ...checkoutOrderOwner(input.owner, input.organizationSlug), retailCheckoutKey: { not: null }, deletedAt: null } satisfies Prisma.OrderWhereInput;
      const candidate = await tx.order.findFirst({ where, select: { id: true } });
      if (!candidate) throw new ApiError(404, "Order not found.");
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${candidate.id} FOR UPDATE`;
      const order = await tx.order.findFirst({ where, select: { id: true, total: true, paymentStatus: true, status: true, paymentMethod: true,
        payment: { select: { amount: true, method: true, status: true } }, organization: { select: { id: true } } } });
      if (!order) throw new ApiError(404, "Order not found.");
      if (!externalRefundMethods.has(order.paymentMethod ?? "")) throw new ApiError(409, "Refund requests are currently available for cash and bank-transfer orders only.");
      if (order.paymentStatus !== "COMPLETED" || order.payment?.status !== "COMPLETED" || !order.payment.amount.equals(order.total) ||
          order.payment.method !== order.paymentMethod || ["CANCELLED", "REFUNDED"].includes(order.status)) {
        throw new ApiError(409, "Only paid, non-cancelled Retail orders can be submitted for a refund.");
      }
      const active = await tx.retailRefundRequest.findFirst({ where: { orderId: order.id, status: { in: ["REQUESTED", "APPROVED"] } }, select: { id: true } });
      if (active) throw new ApiError(409, "A refund request is already being reviewed.");
      const request = await tx.retailRefundRequest.create({ data: { organizationId: order.organization.id, orderId: order.id, amount: order.total, reason: parsed.data.reason },
        select: { id: true, amount: true, reason: true, status: true, reviewNote: true, reviewedAt: true, completedAt: true, createdAt: true } });
      return toPublicRequest(request);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return { request: result };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new ApiError(409, "A refund request is already being reviewed.");
    throw error;
  }
}

export async function listMerchantRetailRefundRequests(context: TenantContext) {
  assertMerchant(context);
  const requests = await prisma.retailRefundRequest.findMany({
    where: { organizationId: context.organizationId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 100,
    select: { id: true, amount: true, reason: true, status: true, reviewNote: true, reviewedById: true, reviewedAt: true,
      refundReference: true, completedById: true, completedAt: true, createdAt: true,
      order: { select: { orderNumber: true, status: true, paymentStatus: true, paymentMethod: true, total: true, customer: { select: { name: true, phone: true } }, guestCustomer: { select: { name: true, phone: true } } } } },
  });
  return requests.map((request) => ({ ...toPublicRequest(request), orderNumber: request.order.orderNumber,
    orderStatus: request.order.status, paymentStatus: request.order.paymentStatus, paymentMethod: request.order.paymentMethod,
    total: request.order.total.toString(), customer: request.order.customer ?? request.order.guestCustomer,
    refundReference: request.refundReference, reviewedById: request.reviewedById, completedById: request.completedById }));
}

export async function reviewMerchantRetailRefund(input: {
  context: TenantContext; actorUserId: string; requestId: string;
  action: z.infer<typeof merchantRefundActionInput>["action"]; note?: string; refundReference?: string;
}) {
  assertMerchant(input.context);
  const parsed = merchantRefundActionInput.safeParse({ action: input.action, ...(input.note === undefined ? {} : { note: input.note }),
    ...(input.refundReference === undefined ? {} : { refundReference: input.refundReference }) });
  if (!parsed.success) throw new ApiError(400, "Refund action details are invalid.");
  return prisma.$transaction(async (tx) => {
    const initial = await tx.retailRefundRequest.findFirst({ where: { id: input.requestId, organizationId: input.context.organizationId }, select: { orderId: true } });
    if (!initial) throw new ApiError(404, "Refund request not found.");
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${initial.orderId} FOR UPDATE`;
    const request = await tx.retailRefundRequest.findFirst({ where: { id: input.requestId, organizationId: input.context.organizationId },
        include: { order: { include: { payment: true, organization: { select: { id: true, slug: true } } } } } });
    if (!request || request.order.organization.id !== input.context.organizationId || request.order.organization.slug !== input.context.organizationSlug) {
      throw new ApiError(404, "Refund request not found.");
    }
    const { order } = request;
    if (!order.retailCheckoutKey || order.paymentStatus !== "COMPLETED" || order.payment?.status !== "COMPLETED" ||
        !order.payment.amount.equals(order.total) || order.payment.method !== order.paymentMethod ||
        !externalRefundMethods.has(order.paymentMethod ?? "") || !request.amount.equals(order.total) || ["CANCELLED", "REFUNDED"].includes(order.status)) {
      throw new ApiError(409, "This order is not eligible for the manual refund workflow.");
    }
    const now = new Date();
    if (parsed.data.action === "APPROVE" || parsed.data.action === "REJECT") {
      if (request.status !== "REQUESTED") throw new ApiError(409, "This refund request has already been reviewed.");
      const status = parsed.data.action === "APPROVE" ? "APPROVED" : "REJECTED";
      await tx.retailRefundRequest.update({ where: { id: request.id }, data: { status, reviewNote: parsed.data.note ?? null,
        reviewedById: input.actorUserId, reviewedAt: now } });
      await tx.auditLog.create({ data: { action: "UPDATE", entityType: "RetailRefundRequest", entityId: request.id,
        description: `Retail refund request ${status.toLowerCase()}`, userId: input.actorUserId, organizationId: input.context.organizationId,
        organizationSlug: input.context.organizationSlug, newValue: { status, orderId: order.id, note: parsed.data.note ?? null } } });
      return { id: request.id, status };
    }
    if (request.status !== "APPROVED" || !parsed.data.refundReference) throw new ApiError(409, "Approve this request before recording an executed refund.");
    await tx.retailRefundRequest.update({ where: { id: request.id }, data: { status: "COMPLETED", refundReference: parsed.data.refundReference,
      reviewNote: parsed.data.note ?? request.reviewNote, completedById: input.actorUserId, completedAt: now } });
    await tx.order.update({ where: { id: order.id }, data: { status: "REFUNDED", paymentStatus: "REFUNDED" } });
    await tx.payment.update({ where: { orderId: order.id }, data: { status: "REFUNDED" } });
    await tx.paymentEvent.create({ data: { orderId: order.id, previousStatus: "COMPLETED", newStatus: "REFUNDED", method: order.paymentMethod,
      amount: request.amount, transactionId: parsed.data.refundReference,
      note: "Merchant recorded a completed full cash/bank refund after external reconciliation.", createdById: input.actorUserId } });
    await tx.orderStatusHistory.create({ data: { orderId: order.id, previousStatus: order.status, newStatus: "REFUNDED",
      note: "Retail full refund completed and recorded.", changedById: input.actorUserId } });
    await tx.auditLog.create({ data: { action: "UPDATE", entityType: "RetailRefundRequest", entityId: request.id,
      description: "Merchant recorded a completed Retail refund after external reconciliation.", userId: input.actorUserId,
      organizationId: input.context.organizationId, organizationSlug: input.context.organizationSlug,
      newValue: { status: "COMPLETED", orderId: order.id, amount: request.amount.toString() } } });
    // Returned stock is not restored automatically: a refund is not proof that goods were returned or inspected.
    return { id: request.id, status: "COMPLETED" as const };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}
