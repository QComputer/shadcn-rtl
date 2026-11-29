ALTER TYPE "InventoryMovementReason" ADD VALUE 'RETAIL_RETURN_RESTOCK';

CREATE TYPE "RetailReturnRequestStatus" AS ENUM ('REQUESTED', 'APPROVED', 'REJECTED', 'COMPLETED');

CREATE TABLE "RetailReturnRequest" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "status" "RetailReturnRequestStatus" NOT NULL DEFAULT 'REQUESTED',
  "reason" VARCHAR(500) NOT NULL,
  "reviewNote" VARCHAR(500),
  "reviewedById" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "completedById" TEXT,
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RetailReturnRequest_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RetailReturnRequest_reason_check" CHECK (length(btrim("reason")) BETWEEN 5 AND 500),
  CONSTRAINT "RetailReturnRequest_complete_fields_check"
    CHECK (("status" = 'COMPLETED' AND "completedById" IS NOT NULL AND "completedAt" IS NOT NULL) OR "status" <> 'COMPLETED'),
  CONSTRAINT "RetailReturnRequest_organization_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "RetailReturnRequest_order_fkey"
    FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "RetailReturnRequestItem" (
  "id" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "orderItemId" TEXT NOT NULL,
  "requestedQuantity" INTEGER NOT NULL,
  "receivedQuantity" INTEGER,
  "restockQuantity" INTEGER,
  CONSTRAINT "RetailReturnRequestItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RetailReturnRequestItem_quantity_check"
    CHECK ("requestedQuantity" > 0 AND
      (("receivedQuantity" IS NULL AND "restockQuantity" IS NULL) OR
       ("receivedQuantity" BETWEEN 0 AND "requestedQuantity" AND
        "restockQuantity" BETWEEN 0 AND "receivedQuantity"))),
  CONSTRAINT "RetailReturnRequestItem_request_fkey"
    FOREIGN KEY ("requestId") REFERENCES "RetailReturnRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "RetailReturnRequestItem_order_item_fkey"
    FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "RetailReturnRequestItem_request_order_item_key"
  ON "RetailReturnRequestItem"("requestId", "orderItemId");
CREATE INDEX "RetailReturnRequestItem_order_item_idx" ON "RetailReturnRequestItem"("orderItemId");
CREATE INDEX "RetailReturnRequest_organization_status_created_idx"
  ON "RetailReturnRequest"("organizationId", "status", "createdAt");
CREATE INDEX "RetailReturnRequest_order_created_idx" ON "RetailReturnRequest"("orderId", "createdAt");
CREATE UNIQUE INDEX "RetailReturnRequest_one_active_per_order_key"
  ON "RetailReturnRequest"("orderId") WHERE "status" IN ('REQUESTED', 'APPROVED');
