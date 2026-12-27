-- Run after core and billing migrations. No real model prices or keys are seeded.
CREATE TABLE IF NOT EXISTS saas_ai_models (
 id text PRIMARY KEY, provider_id text NOT NULL, enabled boolean NOT NULL DEFAULT false,
 roles text[] NOT NULL CHECK(cardinality(roles)>0 AND roles <@ ARRAY['writer','editor']::text[]),
 priority integer NOT NULL CHECK(priority>=0 AND priority<=100000),
 input_microusd_per_million_tokens bigint NOT NULL CHECK(input_microusd_per_million_tokens BETWEEN 0 AND 1000000000000),
 output_microusd_per_million_tokens bigint NOT NULL CHECK(output_microusd_per_million_tokens BETWEEN 0 AND 1000000000000),
 timeout_ms integer NOT NULL CHECK(timeout_ms BETWEEN 100 AND 120000)
);
CREATE TABLE IF NOT EXISTS saas_ai_provider_keys (
 tenant_id text NOT NULL REFERENCES saas_tenants(id), provider_id text NOT NULL, encrypted_key text NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(tenant_id,provider_id)
);
CREATE TABLE IF NOT EXISTS saas_ai_claims (
 tenant_id text NOT NULL, channel_id text NOT NULL, job_id text NOT NULL, created_at timestamptz NOT NULL,
 PRIMARY KEY(tenant_id,channel_id,job_id),
 FOREIGN KEY(tenant_id,channel_id) REFERENCES saas_channels(tenant_id,id)
);
CREATE TABLE IF NOT EXISTS saas_ai_reservations (
 tenant_id text NOT NULL, id text NOT NULL, channel_id text NOT NULL, job_id text NOT NULL, model_id text NOT NULL REFERENCES saas_ai_models(id), provider_id text NOT NULL,
 created_at timestamptz NOT NULL, settled_at timestamptz, max_tokens bigint NOT NULL CHECK(max_tokens>0),
 max_microusd bigint NOT NULL CHECK(max_microusd>=0), charged_tokens bigint NOT NULL DEFAULT 0 CHECK(charged_tokens>=0 AND charged_tokens<=max_tokens),
 charged_microusd bigint NOT NULL DEFAULT 0 CHECK(charged_microusd>=0 AND charged_microusd<=max_microusd),
 state text NOT NULL DEFAULT 'reserved' CHECK(state IN ('reserved','charged','released','uncertain')),
 PRIMARY KEY(tenant_id,id), FOREIGN KEY(tenant_id,channel_id,job_id) REFERENCES saas_ai_claims(tenant_id,channel_id,job_id),
 CHECK((state='reserved' AND settled_at IS NULL) OR (state<>'reserved' AND settled_at IS NOT NULL)),
 CHECK(state NOT IN ('released','reserved') OR (charged_tokens=0 AND charged_microusd=0)),
 CHECK(state<>'uncertain' OR (charged_tokens=max_tokens AND charged_microusd=max_microusd))
);
CREATE INDEX IF NOT EXISTS saas_ai_reservations_usage_idx ON saas_ai_reservations(tenant_id,created_at);
CREATE INDEX IF NOT EXISTS saas_ai_reservations_open_idx ON saas_ai_reservations(tenant_id) WHERE state='reserved';
CREATE TABLE IF NOT EXISTS saas_ai_stats (
 tenant_id text NOT NULL REFERENCES saas_tenants(id), model_id text NOT NULL REFERENCES saas_ai_models(id), provider_id text NOT NULL,
 attempts bigint NOT NULL CHECK(attempts>=0), valid bigint NOT NULL CHECK(valid BETWEEN 0 AND attempts),
 last_state text NOT NULL CHECK(last_state IN ('valid','invalid','not_accepted','uncertain')),
 latency_ms bigint NOT NULL CHECK(latency_ms>=0), cooldown_until bigint NOT NULL CHECK(cooldown_until>=0),
 PRIMARY KEY(tenant_id,model_id,provider_id)
);
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['saas_ai_provider_keys','saas_ai_claims','saas_ai_reservations','saas_ai_stats'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY tenant_scope ON %I USING (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')) WITH CHECK (tenant_id = nullif(current_setting(''app.tenant_id'', true), ''''))', t);
 END LOOP;
END $$;
