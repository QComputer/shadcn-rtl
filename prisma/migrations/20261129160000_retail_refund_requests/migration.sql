CREATE TYPE "RetailRefundRequestStatus" AS ENUM ('REQUESTED', 'APPROVED', 'REJECTED', 'COMPLETED');

CREATE TABLE "RetailRefundRequest" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "reason" VARCHAR(500) NOT NULL,
  "status" "RetailRefundRequestStatus" NOT NULL DEFAULT 'REQUESTED',
  "reviewNote" VARCHAR(500),
  "reviewedById" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "refundReference" VARCHAR(120),
  "completedById" TEXT,
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RetailRefundRequest_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RetailRefundRequest_amount_check" CHECK ("amount" > 0),
  CONSTRAINT "RetailRefundRequest_reason_check" CHECK (length(btrim("reason")) BETWEEN 5 AND 500),
  CONSTRAINT "RetailRefundRequest_complete_fields_check" CHECK (("status" = 'COMPLETED' AND "refundReference" IS NOT NULL AND "completedById" IS NOT NULL AND "completedAt" IS NOT NULL) OR "status" <> 'COMPLETED'),
  CONSTRAINT "RetailRefundRequest_organization_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "RetailRefundRequest_order_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "RetailRefundRequest_organization_status_created_idx" ON "RetailRefundRequest"("organizationId", "status", "createdAt");
CREATE INDEX "RetailRefundRequest_order_created_idx" ON "RetailRefundRequest"("orderId", "createdAt");
CREATE UNIQUE INDEX "RetailRefundRequest_one_active_per_order_key" ON "RetailRefundRequest"("orderId") WHERE "status" IN ('REQUESTED', 'APPROVED');
