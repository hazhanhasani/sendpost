CREATE TABLE IF NOT EXISTS saas_users (
 id text PRIMARY KEY CHECK(id ~ '^[0-9]+$'), display_name text NOT NULL, locale text NOT NULL DEFAULT 'fa',
 disabled boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS saas_tenants (
 id text PRIMARY KEY, name text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), disabled boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS saas_members (
 tenant_id text REFERENCES saas_tenants(id), user_id text REFERENCES saas_users(id),
 role text NOT NULL CHECK(role IN ('customer','channel_manager','super_admin','admin','finance_manager','support_agent','content_moderator')),
 PRIMARY KEY(tenant_id,user_id), UNIQUE(user_id)
);
CREATE TABLE IF NOT EXISTS saas_bot_sessions (
 user_id text PRIMARY KEY CHECK(user_id ~ '^[0-9]+$'), revision integer NOT NULL DEFAULT 0, state jsonb NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS saas_telegram_updates (
 update_id bigint PRIMARY KEY, received_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS saas_channels (
 tenant_id text REFERENCES saas_tenants(id), id text NOT NULL, title text NOT NULL, verified boolean NOT NULL DEFAULT false,
 paused boolean NOT NULL DEFAULT true, time_zone text NOT NULL DEFAULT 'Asia/Tehran', quiet_start text NOT NULL DEFAULT '00:00',
 quiet_end text NOT NULL DEFAULT '09:00', publication_mode text NOT NULL DEFAULT 'draft' CHECK(publication_mode IN ('draft','approval','automatic')),
 profile jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(tenant_id,id), UNIQUE(id)
);
CREATE TABLE IF NOT EXISTS saas_sources (
 tenant_id text NOT NULL, channel_id text NOT NULL, id text NOT NULL, kind text NOT NULL, uri text, permission text NOT NULL,
 enabled boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id), FOREIGN KEY(tenant_id,channel_id) REFERENCES saas_channels(tenant_id,id)
);
CREATE TABLE IF NOT EXISTS saas_posts (
 tenant_id text NOT NULL, channel_id text NOT NULL, id text NOT NULL, body text NOT NULL, kind text NOT NULL DEFAULT 'text',
 state text NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','approved','queued','sending','sent','failed','uncertain','cancelled')),
 source_metadata jsonb NOT NULL DEFAULT '[]', fingerprint text NOT NULL, scheduled_at timestamptz, telegram_message_id text,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,channel_id,fingerprint),
 FOREIGN KEY(tenant_id,channel_id) REFERENCES saas_channels(tenant_id,id)
);
CREATE TABLE IF NOT EXISTS saas_jobs (
 tenant_id text NOT NULL, post_id text NOT NULL, id text NOT NULL, scheduled_at timestamptz NOT NULL,
 state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','sending','sent','failed','uncertain','cancelled')),
 lease_until timestamptz, attempts integer NOT NULL DEFAULT 0, last_error_code text,
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,post_id), FOREIGN KEY(tenant_id,post_id) REFERENCES saas_posts(tenant_id,id)
);
CREATE INDEX IF NOT EXISTS saas_jobs_due ON saas_jobs(scheduled_at) WHERE state='queued';
CREATE TABLE IF NOT EXISTS saas_usage (
 tenant_id text REFERENCES saas_tenants(id), day date NOT NULL, published integer NOT NULL DEFAULT 0 CHECK(published>=0),
 pending integer NOT NULL DEFAULT 0 CHECK(pending>=0), spent_microusd bigint NOT NULL DEFAULT 0 CHECK(spent_microusd>=0),
 reserved_microusd bigint NOT NULL DEFAULT 0 CHECK(reserved_microusd>=0), PRIMARY KEY(tenant_id,day)
);
CREATE TABLE IF NOT EXISTS saas_support_tickets (
 tenant_id text REFERENCES saas_tenants(id), id text NOT NULL, subject text NOT NULL, state text NOT NULL DEFAULT 'open',
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(tenant_id,id)
);
CREATE TABLE IF NOT EXISTS saas_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, tenant_id text REFERENCES saas_tenants(id), actor_id text NOT NULL, action text NOT NULL,
 target_id text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS saas_feature_flags (name text PRIMARY KEY, enabled boolean NOT NULL DEFAULT false);
INSERT INTO saas_feature_flags(name) VALUES ('customer_publish'),('live_billing'),('ai_inference') ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS saas_login_proofs (proof text PRIMARY KEY, expires_at timestamptz NOT NULL);
CREATE INDEX IF NOT EXISTS saas_login_proofs_expiry ON saas_login_proofs(expires_at);
-- The runtime role is distinct from the migration owner and lacks BYPASSRLS.
-- Every tenant data query must set the tenant locally on its transaction.
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['saas_channels','saas_sources','saas_posts','saas_jobs','saas_usage','saas_support_tickets'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY tenant_scope ON %I USING (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')) WITH CHECK (tenant_id = nullif(current_setting(''app.tenant_id'', true), ''''))', t);
 END LOOP;
END $$;
