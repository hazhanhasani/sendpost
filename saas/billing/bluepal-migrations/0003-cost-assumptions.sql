-- Operator's private assumptions, separate from customer-facing immutable prices.
CREATE TABLE saas_plan_costs (
 singleton smallint PRIMARY KEY CHECK(singleton=1), revision integer NOT NULL CHECK(revision>0),
 hourly_toman integer NOT NULL CHECK(hourly_toman BETWEEN 0 AND 10000000),
 server_percent integer NOT NULL CHECK(server_percent BETWEEN 0 AND 100),
 usd_toman integer NOT NULL CHECK(usd_toman BETWEEN 1 AND 10000000),
 reserve_percent integer NOT NULL CHECK(reserve_percent BETWEEN 0 AND 100),
 support_toman integer NOT NULL CHECK(support_toman BETWEEN 0 AND 100000000),
 minimum_ai_cents integer NOT NULL CHECK(minimum_ai_cents BETWEEN 0 AND 100000),
 updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON saas_plan_costs FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='sendpost_app') THEN
  REVOKE ALL ON saas_plan_costs FROM sendpost_app;
  GRANT SELECT, INSERT, UPDATE ON saas_plan_costs TO sendpost_app;
 END IF;
END $$;
