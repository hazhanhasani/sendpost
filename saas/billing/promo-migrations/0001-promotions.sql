-- Apply after billing and central-admin schema migrations. No seeded discounts or live invoices.
CREATE TABLE IF NOT EXISTS billing_promotions (
 id uuid PRIMARY KEY,
 code_hash text UNIQUE NOT NULL CHECK(code_hash ~ '^[a-f0-9]{64}$'),
 kind text NOT NULL CHECK(kind IN ('coupon','referral')),
 discount_type text NOT NULL CHECK(discount_type IN ('basis_points','fixed_xtr')),
 discount_value integer NOT NULL CHECK(discount_value>0 AND (discount_type<>'basis_points' OR discount_value<10000)),
 plan_id text NOT NULL REFERENCES billing_plans(id),
 starts_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL CHECK(expires_at>starts_at AND expires_at<=starts_at+interval '366 days'),
 max_redemptions integer NOT NULL CHECK(max_redemptions BETWEEN 1 AND 100000),
 referrer_tenant_id text REFERENCES saas_tenants(id), eligible_tenant_id text REFERENCES saas_tenants(id),
 eligible_payer_id text REFERENCES saas_users(id), first_purchase_only boolean NOT NULL,
 active boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL,
 created_by uuid NOT NULL REFERENCES saas_admins(id),
 CHECK((kind='coupon' AND referrer_tenant_id IS NULL) OR (kind='referral' AND referrer_tenant_id IS NOT NULL AND first_purchase_only))
);
CREATE TABLE IF NOT EXISTS billing_promo_quotes (
 id uuid PRIMARY KEY,
 promotion_id uuid NOT NULL REFERENCES billing_promotions(id),
 tenant_id text NOT NULL REFERENCES saas_tenants(id), payer_id text NOT NULL REFERENCES saas_users(id),
 plan_id text NOT NULL REFERENCES billing_plans(id), plan_version_id text NOT NULL,
 name text NOT NULL, limits jsonb NOT NULL CHECK(jsonb_typeof(limits)='object'),
 duration_days integer NOT NULL CHECK(duration_days BETWEEN 1 AND 3660),
 list_amount integer NOT NULL CHECK(list_amount>0), discount_amount integer NOT NULL CHECK(discount_amount>0),
 payable_amount integer NOT NULL CHECK(payable_amount>0 AND payable_amount=list_amount-discount_amount),
 currency text NOT NULL CHECK(currency='XTR'), referrer_tenant_id text REFERENCES saas_tenants(id),
 first_purchase_only boolean NOT NULL,
 state text NOT NULL CHECK(state IN ('reserved','expired','bound','settled')),
 created_at timestamptz NOT NULL, expires_at timestamptz NOT NULL CHECK(expires_at>created_at),
 order_id uuid UNIQUE, bound_at timestamptz,
 charge_id text UNIQUE REFERENCES billing_payments(charge_id), settled_at timestamptz,
 FOREIGN KEY(plan_version_id,plan_id) REFERENCES billing_plan_versions(id,plan_id),
 FOREIGN KEY(order_id,tenant_id,payer_id) REFERENCES billing_orders(id,tenant_id,payer_id),
 CHECK(referrer_tenant_id IS NULL OR referrer_tenant_id<>tenant_id),
 CHECK((state IN ('reserved','expired') AND order_id IS NULL AND bound_at IS NULL AND charge_id IS NULL AND settled_at IS NULL) OR (state='bound' AND order_id IS NOT NULL AND bound_at IS NOT NULL AND charge_id IS NULL AND settled_at IS NULL) OR (state='settled' AND order_id IS NOT NULL AND bound_at IS NOT NULL AND charge_id IS NOT NULL AND settled_at IS NOT NULL)),
 CHECK(bound_at IS NULL OR (bound_at>=created_at AND bound_at<expires_at)),
 CHECK(settled_at IS NULL OR settled_at>=bound_at)
);
CREATE UNIQUE INDEX IF NOT EXISTS billing_promo_one_tenant ON billing_promo_quotes(promotion_id,tenant_id) WHERE state IN ('reserved','bound','settled');
CREATE UNIQUE INDEX IF NOT EXISTS billing_promo_one_payer ON billing_promo_quotes(promotion_id,payer_id) WHERE state IN ('reserved','bound','settled');
CREATE UNIQUE INDEX IF NOT EXISTS billing_promo_first_tenant ON billing_promo_quotes(tenant_id) WHERE first_purchase_only AND state IN ('reserved','bound','settled');
CREATE UNIQUE INDEX IF NOT EXISTS billing_promo_first_payer ON billing_promo_quotes(payer_id) WHERE first_purchase_only AND state IN ('reserved','bound','settled');
CREATE INDEX IF NOT EXISTS billing_promo_exp_idx ON billing_promo_quotes(promotion_id,expires_at) WHERE state='reserved';
CREATE INDEX IF NOT EXISTS billing_promo_cap_idx ON billing_promo_quotes(promotion_id,state);
CREATE OR REPLACE FUNCTION billing_enforce_promo_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Promotion history is immutable'; END IF;
 IF TG_TABLE_NAME='billing_promotions' THEN
  IF (to_jsonb(NEW)-'active')<>(to_jsonb(OLD)-'active') OR (NOT OLD.active AND NEW.active) THEN RAISE EXCEPTION 'Promotion policy is immutable'; END IF;
 ELSE
  IF (to_jsonb(NEW)-ARRAY['state','order_id','charge_id','bound_at','settled_at'])<>(to_jsonb(OLD)-ARRAY['state','order_id','charge_id','bound_at','settled_at']) OR NOT ((OLD.state='reserved' AND NEW.state IN ('bound','expired')) OR (OLD.state='bound' AND NEW.state='settled' AND NEW.order_id=OLD.order_id AND NEW.bound_at=OLD.bound_at)) THEN RAISE EXCEPTION 'Quote snapshot is immutable'; END IF;
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS billing_promotions_immutable ON billing_promotions;
CREATE TRIGGER billing_promotions_immutable BEFORE UPDATE OR DELETE ON billing_promotions FOR EACH ROW EXECUTE FUNCTION billing_enforce_promo_immutable();
DROP TRIGGER IF EXISTS billing_promo_quotes_immutable ON billing_promo_quotes;
CREATE TRIGGER billing_promo_quotes_immutable BEFORE UPDATE OR DELETE ON billing_promo_quotes FOR EACH ROW EXECUTE FUNCTION billing_enforce_promo_immutable();
CREATE TABLE IF NOT EXISTS billing_promo_audit (
 id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
 promotion_id uuid NOT NULL REFERENCES billing_promotions(id),
 quote_id uuid REFERENCES billing_promo_quotes(id),
 event text NOT NULL CHECK(event IN ('created','disabled','reserved','bound','settled')),
 at timestamptz NOT NULL, admin_id uuid REFERENCES saas_admins(id)
);
