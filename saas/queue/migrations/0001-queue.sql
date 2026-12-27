-- Durable publication queue metadata. No automatic enablement.
-- Unknown delivery consumes quota, but must never inflate confirmed publication metrics.
ALTER TABLE saas_usage ADD COLUMN IF NOT EXISTS uncertain integer NOT NULL DEFAULT 0 CHECK(uncertain>=0);
-- The quota timezone is fixed for the lifetime of a tenant's ledger. The first
-- approved queue operation initializes it from its verified channel timezone.
CREATE TABLE IF NOT EXISTS saas_queue_tenants (
 tenant_id text PRIMARY KEY REFERENCES saas_tenants(id),
 quota_timezone text NOT NULL CHECK(length(quota_timezone) BETWEEN 1 AND 100),
 created_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS saas_queue_jobs (
 tenant_id text NOT NULL, job_id text NOT NULL, mode text NOT NULL CHECK(mode IN ('manual','automatic')),
 approved_by text, body_sha256 text NOT NULL CHECK(body_sha256 ~ '^[0-9a-f]{64}$'),
 original_scheduled_at timestamptz NOT NULL, expires_at timestamptz NOT NULL CHECK(expires_at>original_scheduled_at),
 active_lease_token uuid, created_at timestamptz NOT NULL,
 PRIMARY KEY(tenant_id,job_id),
 FOREIGN KEY(tenant_id,job_id) REFERENCES saas_jobs(tenant_id,id),
 CHECK((mode='manual' AND approved_by IS NOT NULL) OR (mode='automatic' AND approved_by IS NULL))
);
CREATE TABLE IF NOT EXISTS saas_queue_attempts (
 tenant_id text NOT NULL, job_id text NOT NULL, lease_token uuid NOT NULL,
 quota_day date NOT NULL, claimed_at timestamptz NOT NULL, lease_until timestamptz NOT NULL CHECK(lease_until>claimed_at),
 outcome text NOT NULL DEFAULT 'pending' CHECK(outcome IN ('pending','sent','uncertain','failed','rate_limit')),
 message_id text, retry_after_seconds integer, settled_at timestamptz, send_authorized_at timestamptz, verified_actor_id text NOT NULL,
 PRIMARY KEY(tenant_id,lease_token), FOREIGN KEY(tenant_id,job_id) REFERENCES saas_queue_jobs(tenant_id,job_id),
 CHECK((outcome='pending' AND settled_at IS NULL) OR (outcome<>'pending' AND settled_at IS NOT NULL)),
 CHECK((outcome='sent' AND message_id IS NOT NULL) OR (outcome<>'sent' AND message_id IS NULL)),
 CHECK((outcome='rate_limit' AND retry_after_seconds BETWEEN 1 AND 86400) OR (outcome<>'rate_limit' AND retry_after_seconds IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS saas_queue_attempts_pending_unique ON saas_queue_attempts(tenant_id,job_id) WHERE outcome='pending';
CREATE INDEX IF NOT EXISTS saas_queue_attempts_expired_idx ON saas_queue_attempts(tenant_id,lease_until) WHERE outcome='pending';
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['saas_queue_tenants','saas_queue_jobs','saas_queue_attempts'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY tenant_scope ON %I USING (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')) WITH CHECK (tenant_id = nullif(current_setting(''app.tenant_id'', true), ''''))', t);
 END LOOP;
END $$;
