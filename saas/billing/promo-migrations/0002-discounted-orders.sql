-- Apply after 0001-promotions.sql and refund schema. Preserve all prior migration hashes.
ALTER TABLE billing_orders ADD COLUMN IF NOT EXISTS promo_quote_id uuid;
ALTER TABLE billing_orders ADD COLUMN IF NOT EXISTS checkout_at timestamptz;
ALTER TABLE billing_promo_quotes ADD COLUMN IF NOT EXISTS refunded_at timestamptz;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='billing_quote_exact_order_key' AND conrelid='billing_promo_quotes'::regclass) THEN
 ALTER TABLE billing_promo_quotes ADD CONSTRAINT billing_quote_exact_order_key UNIQUE(id,tenant_id,payer_id,plan_id,plan_version_id,payable_amount,currency);
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='billing_order_exact_quote_fk' AND conrelid='billing_orders'::regclass) THEN
 ALTER TABLE billing_orders ADD CONSTRAINT billing_order_exact_quote_fk FOREIGN KEY(promo_quote_id,tenant_id,payer_id,plan_id,plan_version_id,amount,currency) REFERENCES billing_promo_quotes(id,tenant_id,payer_id,plan_id,plan_version_id,payable_amount,currency);
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='billing_discounted_checkout_time_check' AND conrelid='billing_orders'::regclass) THEN
 ALTER TABLE billing_orders ADD CONSTRAINT billing_discounted_checkout_time_check CHECK(promo_quote_id IS NULL OR state='pending' OR (checkout_at IS NOT NULL AND checkout_at>=created_at AND checkout_at<expires_at));
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='billing_quote_refund_time_check' AND conrelid='billing_promo_quotes'::regclass) THEN
 ALTER TABLE billing_promo_quotes ADD CONSTRAINT billing_quote_refund_time_check CHECK(refunded_at IS NULL OR (state='settled' AND refunded_at>=settled_at));
 END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS billing_orders_quote_once ON billing_orders(promo_quote_id) WHERE promo_quote_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS billing_orders_checkout_tenant_idx ON billing_orders(tenant_id) WHERE state='checkout';
CREATE INDEX IF NOT EXISTS billing_orders_checkout_payer_idx ON billing_orders(payer_id) WHERE state='checkout';
ALTER TABLE billing_promo_audit DROP CONSTRAINT IF EXISTS billing_promo_audit_event_check;
ALTER TABLE billing_promo_audit ADD CONSTRAINT billing_promo_audit_event_check CHECK(event IN ('created','disabled','reserved','bound','settled','refunded'));
-- Only extend the existing trigger's allowed transition to annotate an exactly settled refund.
CREATE OR REPLACE FUNCTION billing_enforce_promo_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Promotion history is immutable'; END IF;
 IF TG_TABLE_NAME='billing_promotions' THEN
  IF (to_jsonb(NEW)-'active')<>(to_jsonb(OLD)-'active') OR (NOT OLD.active AND NEW.active) THEN RAISE EXCEPTION 'Promotion policy is immutable'; END IF;
 ELSE
  IF OLD.state='settled' AND NEW.state='settled' AND OLD.refunded_at IS NULL AND NEW.refunded_at IS NOT NULL AND (to_jsonb(NEW)-'refunded_at')=(to_jsonb(OLD)-'refunded_at') THEN RETURN NEW; END IF;
  IF (to_jsonb(NEW)-ARRAY['state','order_id','charge_id','bound_at','settled_at'])<>(to_jsonb(OLD)-ARRAY['state','order_id','charge_id','bound_at','settled_at']) OR NOT ((OLD.state='reserved' AND NEW.state IN ('bound','expired')) OR (OLD.state='bound' AND NEW.state='settled' AND NEW.order_id=OLD.order_id AND NEW.bound_at=OLD.bound_at)) THEN RAISE EXCEPTION 'Quote snapshot is immutable'; END IF;
 END IF;
 RETURN NEW;
END $$;
