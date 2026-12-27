-- Manual complimentary access is an entitlement, not an order, charge or payment.
-- Additive migration: pre-existing paid rows and all their foreign keys are preserved.
ALTER TABLE billing_subscriptions ALTER COLUMN order_id DROP NOT NULL;
ALTER TABLE billing_subscriptions ADD COLUMN manual_request_id uuid UNIQUE;
ALTER TABLE billing_subscriptions ADD COLUMN manual_request_hash text;
ALTER TABLE billing_subscriptions ADD COLUMN manual_name text;
ALTER TABLE billing_subscriptions ADD COLUMN manual_duration_days integer;
ALTER TABLE billing_subscriptions ADD COLUMN manual_reason text;
ALTER TABLE billing_subscriptions ADD COLUMN manual_customer_id text REFERENCES saas_users(id);
ALTER TABLE billing_subscriptions ADD COLUMN manual_admin_id uuid REFERENCES saas_admins(id);
ALTER TABLE billing_subscriptions ADD COLUMN manual_created_at timestamptz;
ALTER TABLE billing_subscriptions ADD CONSTRAINT billing_subscription_provenance CHECK (
 (order_id IS NOT NULL AND manual_request_id IS NULL AND manual_request_hash IS NULL AND manual_name IS NULL
  AND manual_duration_days IS NULL AND manual_reason IS NULL AND manual_customer_id IS NULL AND manual_admin_id IS NULL AND manual_created_at IS NULL)
 OR (order_id IS NULL AND manual_request_id IS NOT NULL AND manual_request_hash IS NOT NULL AND manual_request_hash ~ '^[0-9a-f]{64}$'
  AND manual_name IS NOT NULL AND length(manual_name) BETWEEN 1 AND 128
  AND manual_duration_days IS NOT NULL AND manual_duration_days BETWEEN 1 AND 3660
  AND manual_reason IS NOT NULL AND manual_reason IN ('customer_support','service_compensation','admin_grant','other')
  AND manual_customer_id IS NOT NULL AND manual_admin_id IS NOT NULL AND manual_created_at IS NOT NULL
  AND starts_at>=manual_created_at AND ends_at=starts_at+manual_duration_days*interval '24 hours'));
-- Prevent changing financial provenance or modifying/deleting an actual manual term.
CREATE FUNCTION billing_enforce_manual_subscription_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_OP='DELETE' THEN
  IF OLD.order_id IS NULL THEN RAISE EXCEPTION 'Manual subscription history is immutable'; END IF;
  RETURN OLD;
 END IF;
 IF OLD.order_id IS NULL THEN
  IF (to_jsonb(NEW)-'revoked_at')<>(to_jsonb(OLD)-'revoked_at') OR OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at THEN
   RAISE EXCEPTION 'Manual subscription snapshot is immutable';
  END IF;
 ELSIF NEW.order_id IS NULL THEN RAISE EXCEPTION 'Paid subscription provenance is immutable'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER billing_manual_subscription_immutable BEFORE UPDATE OR DELETE ON billing_subscriptions FOR EACH ROW EXECUTE FUNCTION billing_enforce_manual_subscription_immutable();
