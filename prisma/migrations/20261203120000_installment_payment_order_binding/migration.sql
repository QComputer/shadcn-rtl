BEGIN;

CREATE FUNCTION "require_installment_payment_request_order"() RETURNS trigger AS $$
DECLARE
  payment_request "PaymentRequest"%ROWTYPE;
BEGIN
  IF NEW."paymentRequestId" IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT * INTO payment_request
    FROM "PaymentRequest"
    WHERE "id" = NEW."paymentRequestId" AND "organizationId" = NEW."organizationId"
    FOR NO KEY UPDATE;

  IF NOT FOUND OR payment_request."orderId" IS DISTINCT FROM NEW."orderId"
     OR payment_request."amountToman" IS DISTINCT FROM NEW."finalPayableAmountToman"
     OR payment_request."currency" IS DISTINCT FROM NEW."currency" THEN
    RAISE EXCEPTION 'PaymentRequest order, amount and currency must match the installment quote';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "RetailInstallmentQuoteSnapshot_bound_order"
  BEFORE INSERT OR UPDATE OF "paymentRequestId" ON "RetailInstallmentQuoteSnapshot"
  FOR EACH ROW EXECUTE FUNCTION "require_installment_payment_request_order"();

CREATE FUNCTION "reject_bound_installment_request_order_change"() RETURNS trigger AS $$
BEGIN
  IF NEW."orderId" IS DISTINCT FROM OLD."orderId"
     AND EXISTS (SELECT 1 FROM "RetailInstallmentQuoteSnapshot"
                 WHERE "paymentRequestId" = OLD."id" AND "organizationId" = OLD."organizationId") THEN
    RAISE EXCEPTION 'PaymentRequest order cannot change after binding to an installment quote';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "PaymentRequest_bound_installment_order"
  BEFORE UPDATE OF "orderId" ON "PaymentRequest"
  FOR EACH ROW EXECUTE FUNCTION "reject_bound_installment_request_order_change"();

COMMIT;
