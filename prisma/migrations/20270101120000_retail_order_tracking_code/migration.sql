-- Add a customer-facing six-digit tracking code to retail orders.
-- Existing orders are backfilled per organization with collision-checked
-- random codes before the per-organization uniqueness constraint is added.

-- AlterTable
ALTER TABLE "Order" ADD COLUMN "trackingCode" VARCHAR(6);

-- Backfill existing orders
DO $$
DECLARE
    organization RECORD;
    order_row RECORD;
    candidate TEXT;
    attempts INTEGER;
BEGIN
    FOR organization IN
        SELECT DISTINCT "organizationSlug"
        FROM "Order"
        WHERE "trackingCode" IS NULL
        ORDER BY "organizationSlug"
    LOOP
        FOR order_row IN
            SELECT "id"
            FROM "Order"
            WHERE "organizationSlug" = organization."organizationSlug"
              AND "trackingCode" IS NULL
            ORDER BY "createdAt", "id"
        LOOP
            attempts := 0;
            LOOP
                candidate := lpad((floor(random() * 1000000))::int::text, 6, '0');
                EXIT WHEN NOT EXISTS (
                    SELECT 1
                    FROM "Order"
                    WHERE "organizationSlug" = organization."organizationSlug"
                      AND "trackingCode" = candidate
                );
                attempts := attempts + 1;
                IF attempts >= 100 THEN
                    RAISE EXCEPTION 'Unable to allocate unique order tracking code for organization %', organization."organizationSlug";
                END IF;
            END LOOP;
            UPDATE "Order"
            SET "trackingCode" = candidate
            WHERE "id" = order_row."id";
        END LOOP;
    END LOOP;
END $$;

-- CreateIndex
CREATE UNIQUE INDEX "Order_organizationSlug_trackingCode_key" ON "Order"("organizationSlug", "trackingCode");

-- CreateIndex
CREATE INDEX "Order_trackingCode_idx" ON "Order"("trackingCode");

-- CreateIndex
CREATE INDEX "HotelGuestBookingRequest_trackingCode_idx" ON "HotelGuestBookingRequest"("trackingCode");
