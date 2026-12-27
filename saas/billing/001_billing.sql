-- Apply only after the SaaS tenant table exists. No seeds, no live prices.
CREATE TABLE IF NOT EXISTS billing_plans (
  id text PRIMARY KEY, name text NOT NULL CHECK(length(name) BETWEEN 1 AND 128),
  active boolean NOT NULL DEFAULT false,
  current_version_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS billing_plan_versions (
  id text PRIMARY KEY, plan_id text NOT NULL REFERENCES billing_plans(id),
  name text NOT NULL CHECK(length(name) BETWEEN 1 AND 128),
  amount integer NOT NULL CHECK(amount > 0), currency text NOT NULL CHECK(currency='XTR'),
  duration_days integer NOT NULL CHECK(duration_days BETWEEN 1 AND 3660),
  limits jsonb NOT NULL CHECK(jsonb_typeof(limits)='object'),
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(id,plan_id)
);
-- Composite FK enforces that the active version belongs to the plan.
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='billing_plans_current_version_fk' AND conrelid='billing_plans'::regclass) THEN
 ALTER TABLE billing_plans ADD CONSTRAINT billing_plans_current_version_fk FOREIGN KEY(current_version_id,id) REFERENCES billing_plan_versions(id,plan_id);
 END IF;
END $$;
CREATE TABLE IF NOT EXISTS billing_orders (
  id uuid PRIMARY KEY, tenant_id text NOT NULL REFERENCES saas_tenants(id), payer_id text NOT NULL CHECK(payer_id ~ '^[1-9][0-9]{0,15}$'),
  plan_id text NOT NULL REFERENCES billing_plans(id), plan_version_id text NOT NULL,
  name text NOT NULL, limits jsonb NOT NULL CHECK(jsonb_typeof(limits)='object'),
  amount integer NOT NULL CHECK(amount > 0), currency text NOT NULL CHECK(currency='XTR'),
  duration_days integer NOT NULL CHECK(duration_days BETWEEN 1 AND 3660),
  state text NOT NULL CHECK(state IN ('pending','checkout','paid')), checkout_id text UNIQUE,
  created_at timestamptz NOT NULL, expires_at timestamptz NOT NULL CHECK(expires_at>created_at),
  UNIQUE(id,tenant_id,payer_id), UNIQUE(id,tenant_id),
  FOREIGN KEY(plan_version_id,plan_id) REFERENCES billing_plan_versions(id,plan_id)
);
CREATE TABLE IF NOT EXISTS billing_payments (
  charge_id text PRIMARY KEY, order_id uuid NOT NULL UNIQUE,
  tenant_id text NOT NULL REFERENCES saas_tenants(id), payer_id text NOT NULL,
  amount integer NOT NULL CHECK(amount>0), currency text NOT NULL CHECK(currency='XTR'), paid_at timestamptz NOT NULL,
  refunded_at timestamptz,
  FOREIGN KEY(order_id,tenant_id,payer_id) REFERENCES billing_orders(id,tenant_id,payer_id)
);
CREATE TABLE IF NOT EXISTS billing_subscriptions (
  id uuid PRIMARY KEY, order_id uuid NOT NULL UNIQUE REFERENCES billing_payments(order_id),
  tenant_id text NOT NULL REFERENCES saas_tenants(id), plan_id text NOT NULL REFERENCES billing_plans(id), plan_version_id text NOT NULL,
  limits jsonb NOT NULL CHECK(jsonb_typeof(limits)='object'),
  starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL CHECK(ends_at>starts_at), revoked_at timestamptz,
  FOREIGN KEY(order_id,tenant_id) REFERENCES billing_orders(id,tenant_id),
  FOREIGN KEY(plan_version_id,plan_id) REFERENCES billing_plan_versions(id,plan_id)
);
CREATE INDEX IF NOT EXISTS billing_orders_tenant_created_idx ON billing_orders(tenant_id,created_at DESC);
CREATE INDEX IF NOT EXISTS billing_subscriptions_tenant_term_idx ON billing_subscriptions(tenant_id,ends_at DESC,starts_at) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS billing_payments_paid_at_idx ON billing_payments(paid_at DESC);
-- Manual credit/coupon/referral paths remain prohibited until separately enabled and implemented.
