-- Additive, preserving immutable historical XTR receipts. BluePal amounts are
-- quoted in integer toman and stored as integer IRR (10 rial per toman).
ALTER TABLE billing_orders DROP CONSTRAINT billing_orders_currency_check;
ALTER TABLE billing_orders ADD CONSTRAINT billing_orders_currency_check CHECK(currency='XTR' OR (currency='IRR' AND amount%10=0));
ALTER TABLE billing_payments DROP CONSTRAINT billing_payments_currency_check;
ALTER TABLE billing_payments ADD CONSTRAINT billing_payments_currency_check CHECK(currency='XTR' OR (currency='IRR' AND amount%10=0));
CREATE TABLE billing_bluepal_prices (
 id uuid PRIMARY KEY, plan_version_id text NOT NULL REFERENCES billing_plan_versions(id),
 amount_toman integer NOT NULL CHECK(amount_toman BETWEEN 1000 AND 214748364),
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(id,plan_version_id)
);
CREATE TABLE billing_bluepal_current_prices (
 plan_version_id text PRIMARY KEY REFERENCES billing_plan_versions(id), price_id uuid NOT NULL UNIQUE,
 FOREIGN KEY(price_id,plan_version_id) REFERENCES billing_bluepal_prices(id,plan_version_id)
);
CREATE TABLE billing_bluepal_credentials (
 revision uuid PRIMARY KEY, merchant_id text NOT NULL,
 mode text NOT NULL CHECK(mode IN ('sandbox','live')),
 sealed_key text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE billing_bluepal_current_credential (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), revision uuid NOT NULL REFERENCES billing_bluepal_credentials(revision)
);
CREATE TABLE billing_bluepal_attempts (
 order_id uuid PRIMARY KEY, tenant_id text NOT NULL,payer_id text NOT NULL,
 request_id uuid NOT NULL, price_id uuid NOT NULL REFERENCES billing_bluepal_prices(id),
 credential_revision uuid NOT NULL REFERENCES billing_bluepal_credentials(revision),
 track_id text UNIQUE CHECK(track_id ~ '^TRK-[A-Za-z0-9_-]{1,100}$'),
 state text NOT NULL CHECK(state IN ('requesting','pending','checking','verified','failed','review')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 8),
 next_check_at timestamptz, lease_until timestamptz, last_error_code text,
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(order_id,tenant_id,payer_id) REFERENCES billing_orders(id,tenant_id,payer_id),
 UNIQUE(tenant_id,payer_id,request_id)
);
CREATE INDEX billing_bluepal_attempts_due ON billing_bluepal_attempts(next_check_at) WHERE state='pending';
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='sendpost_app') THEN
  REVOKE ALL ON billing_bluepal_prices,billing_bluepal_current_prices,billing_bluepal_credentials,billing_bluepal_current_credential,billing_bluepal_attempts FROM sendpost_app;
  GRANT SELECT, INSERT ON billing_bluepal_prices,billing_bluepal_credentials TO sendpost_app;
  GRANT SELECT, INSERT, UPDATE ON billing_bluepal_current_prices,billing_bluepal_current_credential TO sendpost_app;
  GRANT SELECT, INSERT ON billing_bluepal_attempts TO sendpost_app;
  GRANT UPDATE(state,attempts,next_check_at,lease_until,last_error_code,track_id) ON billing_bluepal_attempts TO sendpost_app;
 END IF;
END $$;
