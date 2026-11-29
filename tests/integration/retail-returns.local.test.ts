import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, it } from "node:test";
import { PaymentMethod, PaymentStatus, PrismaClient } from "@prisma/client";
import { ApiError } from "@/lib/api-guards";
import { getCustomerRetailReturns, listMerchantRetailReturns, reviewMerchantRetailReturn, submitCustomerRetailReturnRequest } from "@/lib/retail/returns.server";

const enabled = process.env.RETAIL_RETURNS_PG_ACCEPTANCE === "1";
const databaseUrl = process.env.DATABASE_URL ?? "";
let db: PrismaClient | undefined;
if (enabled) {
  const target = new URL(databaseUrl);
  assert.equal(target.hostname, "127.0.0.1");
  assert.equal(target.port, "55437");
  assert.equal(target.pathname, "/retail_returns_acceptance");
  assert.equal(process.env.DIRECT_URL, databaseUrl);
  assert.equal(process.env.LOCAL_PRISMA_EXPECTED_PORT, "55437");
  assert.equal(process.env.RETAIL_RETURNS_EXPECTED_DATABASE, "retail_returns_acceptance");
  assert.equal(process.env.DATABASE_RUNTIME_ADAPTER, "postgresql");
  db = new PrismaClient();
}
after(async () => { await db?.$disconnect(); });

it("keeps customer requests tenant-scoped and changes stock only for merchant-inspected physical returns", { skip: !enabled }, async () => {
  const prisma = db!;
  const suffix = randomUUID().replaceAll("-", "").slice(0, 14);
  const orgId = `rr_org_${suffix}`;
  const slug = `rr-store-${suffix}`;
  const otherOrgId = `rr_other_${suffix}`;
  const otherSlug = `rr-other-${suffix}`;
  const customerId = `rr_customer_${suffix}`;
  const adminId = `rr_admin_${suffix}`;
  const categoryId = `rr_category_${suffix}`;
  const productId = `rr_product_${suffix}`;
  const variantId = `rr_variant_${suffix}`;
  const orderId = `rr_order_${suffix}`;
  const orderNumber = `RR-${suffix}`;
  const itemId = `rr_item_${suffix}`;
  let requestId: string | undefined;
  try {
    await prisma.organization.create({ data: { id: orgId, type: "SHOP", name: `Returns ${suffix}`, slug } });
    await prisma.organization.create({ data: { id: otherOrgId, type: "SHOP", name: `Other ${suffix}`, slug: otherSlug } });
    await prisma.user.createMany({ data: [
      { id: customerId, name: `rrcustomer_${suffix}`, password: "synthetic-not-a-login-secret", role: "CUSTOMER" },
      { id: adminId, name: `rradmin_${suffix}`, password: "synthetic-not-a-login-secret", role: "ADMIN" },
    ] });
    await prisma.productCategory.create({ data: { id: categoryId, name: "Synthetic returns", organizationId: orgId, organizationSlug: slug } });
    await prisma.product.create({ data: { id: productId, name: "Synthetic shoe", basePrice: 100, organizationId: orgId, organizationSlug: slug, categoryId } });
    await prisma.productVariant.create({ data: { id: variantId, productId, inventory: 4, reservedQuantity: 1, sku: `RR-${suffix}` } });
    await prisma.order.create({ data: { id: orderId, orderNumber, retailCheckoutKey: randomUUID(), organizationSlug: slug,
      customerId, type: "DELIVERY", status: "DELIVERED", subtotal: 300, total: 300, paymentStatus: PaymentStatus.COMPLETED,
      items: { create: { id: itemId, quantity: 3, price: 100, productId, variantId, productNameSnapshot: "Synthetic shoe" } },
      payment: { create: { amount: 300, method: PaymentMethod.CASH, status: PaymentStatus.COMPLETED } } } });

    await prisma.order.update({ where: { id: orderId }, data: { status: "PENDING" } });
    await assert.rejects(() => submitCustomerRetailReturnRequest({ owner: customerId, organizationSlug: slug, orderNumber,
      reason: "Before handover", items: [{ orderItemId: itemId, quantity: 1 }] }), error => error instanceof ApiError && error.status === 409);
    await prisma.order.update({ where: { id: orderId }, data: { status: "DELIVERED" } });
    const customer = await getCustomerRetailReturns(customerId, slug, orderNumber);
    assert.equal(customer.available, true);
    assert.equal(customer.items[0]?.remainingQuantity, 3);
    const submitted = await submitCustomerRetailReturnRequest({ owner: customerId, organizationSlug: slug, orderNumber,
      reason: "Synthetic fit issue", items: [{ orderItemId: itemId, quantity: 2 }] });
    requestId = submitted.request.id;
    await assert.rejects(() => submitCustomerRetailReturnRequest({ owner: customerId, organizationSlug: slug, orderNumber,
      reason: "Duplicate open request", items: [{ orderItemId: itemId, quantity: 1 }] }), error => error instanceof ApiError && error.status === 409);

    await assert.rejects(() => listMerchantRetailReturns({ organizationId: otherOrgId, organizationSlug: otherSlug, actorUserId: adminId, role: "STAFF" }),
      (error: unknown) => error instanceof ApiError && error.status === 403);
    const tenantContext = { organizationId: orgId, organizationSlug: slug, actorUserId: adminId, role: "ADMIN" as const };
    assert.equal((await listMerchantRetailReturns(tenantContext)).length, 1);
    const otherTenantContext = { organizationId: otherOrgId, organizationSlug: otherSlug, actorUserId: adminId, role: "ADMIN" as const };
    assert.equal((await listMerchantRetailReturns(otherTenantContext)).length, 0);
    await assert.rejects(() => reviewMerchantRetailReturn({ context: otherTenantContext, actorUserId: adminId, requestId, action: "APPROVE", note: "Cross tenant" }),
      error => error instanceof ApiError && error.status === 404);
    await reviewMerchantRetailReturn({ context: tenantContext, actorUserId: adminId, requestId, action: "APPROVE", note: "Reviewed by synthetic merchant" });
    assert.equal((await prisma.productVariant.findUniqueOrThrow({ where: { id: variantId } })).inventory, 4, "approval alone must not change stock");
    await reviewMerchantRetailReturn({ context: tenantContext, actorUserId: adminId, requestId, action: "COMPLETE", items: [
      { orderItemId: itemId, receivedQuantity: 1, restockQuantity: 1 },
    ] });

    const [variant, order, payment, movements, finalRequest, customerAfter] = await Promise.all([
      prisma.productVariant.findUniqueOrThrow({ where: { id: variantId } }),
      prisma.order.findUniqueOrThrow({ where: { id: orderId } }),
      prisma.payment.findUniqueOrThrow({ where: { orderId } }),
      prisma.inventoryMovement.findMany({ where: { orderId, reason: "RETAIL_RETURN_RESTOCK" } }),
      prisma.retailReturnRequest.findUniqueOrThrow({ where: { id: requestId }, include: { items: true } }),
      getCustomerRetailReturns(customerId, slug, orderNumber),
    ]);
    assert.equal(variant.inventory, 5);
    assert.equal(variant.reservedQuantity, 1);
    assert.equal(order.status, "DELIVERED");
    assert.equal(order.paymentStatus, PaymentStatus.COMPLETED);
    assert.equal(payment.status, PaymentStatus.COMPLETED);
    assert.equal(movements.length, 1);
    assert.equal(movements[0]?.quantityDelta, 1);
    assert.equal(finalRequest.status, "COMPLETED");
    assert.equal(customerAfter.items[0]?.remainingQuantity, 2);
    await assert.rejects(() => reviewMerchantRetailReturn({ context: tenantContext, actorUserId: adminId, requestId: requestId!, action: "COMPLETE", items: [
      { orderItemId: itemId, receivedQuantity: 1, restockQuantity: 1 },
    ] }), error => error instanceof ApiError && error.status === 409);
  } finally {
    if (requestId) await prisma.auditLog.deleteMany({ where: { organizationId: orgId } });
    await prisma.auditLog.deleteMany({ where: { organizationId: { in: [orgId, otherOrgId] } } });
    await prisma.payment.deleteMany({ where: { orderId } });
    await prisma.order.deleteMany({ where: { id: orderId } });
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.productCategory.deleteMany({ where: { id: categoryId } });
    await prisma.user.deleteMany({ where: { id: { in: [customerId, adminId] } } });
    await prisma.organization.deleteMany({ where: { id: { in: [orgId, otherOrgId] } } });
  }
});
