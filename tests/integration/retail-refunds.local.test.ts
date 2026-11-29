import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

const enabled = process.env.RETAIL_REFUNDS_PG_ACCEPTANCE === "1";

function assertGuardedDatabase() {
  assert.equal(process.env.DATABASE_RUNTIME_ADAPTER, "postgresql");
  assert.equal(process.env.LOCAL_PRISMA_EXPECTED_PORT, "55435");
  assert.equal(process.env.DATABASE_URL, process.env.DIRECT_URL);
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(url.protocol, "postgresql:");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.port, "55435");
  assert.equal(url.pathname, "/retail_refunds_acceptance");
}

test("Retail full-refund requests are owner scoped and settle only after merchant records an external cash/bank refund", {
  skip: !enabled, concurrency: false,
}, async () => {
  assertGuardedDatabase();
  const [{ PrismaClient }, refunds] = await Promise.all([import("@prisma/client"), import("@/lib/retail/refunds.server")]);
  const db = new PrismaClient({ log: ["error"] });
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const organizationIds: string[] = [];
  const userIds: string[] = [];
  const orderIds: string[] = [];
  try {
    const [organizationA, organizationB] = await Promise.all(["a", "b"].map(label => db.organization.create({ data: {
      type: "SHOP", name: `Refund ${label} ${suffix}`, slug: `refund-${label}-${suffix}`,
    } })));
    organizationIds.push(organizationA.id, organizationB.id);
    const customer = await db.user.create({ data: { name: `refund-customer-${suffix}`, password: "synthetic-refund-test", role: "CUSTOMER" } });
    const merchant = await db.user.create({ data: { name: `refund-merchant-${suffix}`, password: "synthetic-refund-test", role: "ADMIN" } });
    userIds.push(customer.id, merchant.id);
    const orderNumber = `RF-${suffix}`;
    const order = await db.order.create({ data: {
      orderNumber, retailCheckoutKey: `refund-checkout-${suffix}`, organizationSlug: organizationA.slug,
      customerId: customer.id, type: "PICK_UP", status: "DELIVERED", subtotal: 125000, deliveryFee: 0, tax: 0,
      discount: 0, total: 125000, paymentMethod: "BANK_TRANSFER", paymentStatus: "COMPLETED",
    } });
    orderIds.push(order.id);
    await db.payment.create({ data: { orderId: order.id, amount: 125000, method: "BANK_TRANSFER", status: "COMPLETED", transactionId: `original-${suffix}` } });

    const owner = customer.id;
    const merchantContext = { organizationId: organizationA.id, organizationSlug: organizationA.slug, role: "ADMIN" as const, actorUserId: merchant.id };
    const beforeEvents = await db.paymentEvent.count({ where: { orderId: order.id } });
    assert.equal((await refunds.getCustomerRetailRefund(owner, organizationA.slug, orderNumber)).available, true);
    await assert.rejects(() => refunds.getCustomerRetailRefund(owner, organizationB.slug, orderNumber), /Order not found/);
    await assert.rejects(() => refunds.submitCustomerRetailRefundRequest({ owner: customer.id, organizationSlug: organizationB.slug, orderNumber, reason: "wrong store" }), /Order not found/);

    const { request } = await refunds.submitCustomerRetailRefundRequest({ owner, organizationSlug: organizationA.slug, orderNumber, reason: "The product did not fit as expected." });
    assert.equal(request.status, "REQUESTED");
    assert.equal(request.amount, "125000");
    await assert.rejects(() => refunds.submitCustomerRetailRefundRequest({ owner, organizationSlug: organizationA.slug, orderNumber, reason: "Please refund the order again." }), /already being reviewed/);
    assert.equal((await db.order.findUniqueOrThrow({ where: { id: order.id } })).paymentStatus, "COMPLETED", "a request does not change payment or fulfillment");
    await assert.rejects(() => refunds.reviewMerchantRetailRefund({ context: { ...merchantContext, organizationId: organizationB.id, organizationSlug: organizationB.slug }, actorUserId: merchant.id, requestId: request.id, action: "APPROVE" }), /Refund request not found/);

    const approved = await refunds.reviewMerchantRetailRefund({ context: merchantContext, actorUserId: merchant.id, requestId: request.id, action: "APPROVE", note: "Verified with customer." });
    assert.equal(approved.status, "APPROVED");
    assert.equal((await db.order.findUniqueOrThrow({ where: { id: order.id } })).paymentStatus, "COMPLETED", "approval alone does not claim a refund");
    await assert.rejects(() => refunds.reviewMerchantRetailRefund({ context: merchantContext, actorUserId: merchant.id, requestId: request.id, action: "COMPLETE" }), /invalid/i);
    const completed = await refunds.reviewMerchantRetailRefund({ context: merchantContext, actorUserId: merchant.id, requestId: request.id, action: "COMPLETE", refundReference: `bank-${suffix}` });
    assert.equal(completed.status, "COMPLETED");
    await assert.rejects(() => refunds.reviewMerchantRetailRefund({ context: merchantContext, actorUserId: merchant.id, requestId: request.id, action: "COMPLETE", refundReference: `bank-${suffix}` }), /already reviewed|eligible|completed/i);

    const [afterOrder, afterPayment, refundRow, event, statusHistory] = await Promise.all([
      db.order.findUniqueOrThrow({ where: { id: order.id } }), db.payment.findUniqueOrThrow({ where: { orderId: order.id } }),
      db.retailRefundRequest.findUniqueOrThrow({ where: { id: request.id } }), db.paymentEvent.findFirstOrThrow({ where: { orderId: order.id, newStatus: "REFUNDED" } }),
      db.orderStatusHistory.findFirstOrThrow({ where: { orderId: order.id, newStatus: "REFUNDED" } }),
    ]);
    assert.equal(afterOrder.status, "REFUNDED");
    assert.equal(afterOrder.paymentStatus, "REFUNDED");
    assert.equal(afterPayment.status, "REFUNDED");
    assert.equal(afterPayment.transactionId, `original-${suffix}`, "original transaction reference is preserved");
    assert.equal(refundRow.refundReference, `bank-${suffix}`);
    assert.equal(event.transactionId, `bank-${suffix}`);
    assert.equal(statusHistory.previousStatus, "DELIVERED");
    assert.equal(await db.paymentEvent.count({ where: { orderId: order.id } }), beforeEvents + 1, "the refund is recorded once");
    assert.equal(await db.inventoryMovement.count({ where: { orderId: order.id } }), 0, "refund does not invent returned stock");
    const list = await refunds.listMerchantRetailRefundRequests(merchantContext);
    assert.equal(list.find(row => row.id === request.id)?.status, "COMPLETED");

    const providerOrderNumber = `RFP-${suffix}`;
    const providerOrder = await db.order.create({ data: { orderNumber: providerOrderNumber, retailCheckoutKey: `provider-checkout-${suffix}`,
      organizationSlug: organizationA.slug, customerId: customer.id, type: "PICK_UP", status: "DELIVERED", subtotal: 5000,
      deliveryFee: 0, tax: 0, discount: 0, total: 5000, paymentMethod: "INOTI_USSD", paymentStatus: "COMPLETED" } });
    orderIds.push(providerOrder.id);
    await db.payment.create({ data: { orderId: providerOrder.id, amount: 5000, method: "INOTI_USSD", status: "COMPLETED" } });
    await assert.rejects(() => refunds.submitCustomerRetailRefundRequest({ owner, organizationSlug: organizationA.slug,
      orderNumber: providerOrderNumber, reason: "Please review this provider payment." }), /cash and bank-transfer/);
    assert.equal((await db.order.findUniqueOrThrow({ where: { id: providerOrder.id } })).paymentStatus, "COMPLETED");
  } finally {
    if (orderIds.length) {
      await db.auditLog.deleteMany({ where: { organizationId: { in: organizationIds } } });
      await db.orderStatusHistory.deleteMany({ where: { orderId: { in: orderIds } } });
      await db.paymentEvent.deleteMany({ where: { orderId: { in: orderIds } } });
      await db.retailRefundRequest.deleteMany({ where: { orderId: { in: orderIds } } });
      await db.payment.deleteMany({ where: { orderId: { in: orderIds } } });
      await db.order.deleteMany({ where: { id: { in: orderIds } } });
    }
    if (userIds.length) await db.user.deleteMany({ where: { id: { in: userIds } } });
    if (organizationIds.length) await db.organization.deleteMany({ where: { id: { in: organizationIds } } });
    await db.$disconnect();
  }
});
