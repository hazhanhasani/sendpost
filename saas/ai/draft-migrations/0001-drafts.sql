-- Draft orchestration; apply after 0001-ai.sql. No feature flags enabled or data seeded.
-- Only sample identity/consent revision/digest; raw sample content remains in source module and is purgeable on revocation.
CREATE TABLE IF NOT EXISTS saas_ai_source_versions (
 tenant_id text NOT NULL, channel_id text NOT NULL, source_id text NOT NULL, id text NOT NULL,
 permission_revision integer NOT NULL CHECK(permission_revision>0),
 sample_fingerprint text NOT NULL CHECK(sample_fingerprint ~ '^[0-9a-f]{64}$'),
 digest text NOT NULL CHECK(digest ~ '^[0-9a-f]{64}$'), created_at timestamptz NOT NULL,
 PRIMARY KEY(tenant_id,id), FOREIGN KEY(tenant_id,source_id) REFERENCES saas_sources(tenant_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,channel_id) REFERENCES saas_channels(tenant_id,id)
);
CREATE INDEX IF NOT EXISTS saas_ai_source_versions_latest ON saas_ai_source_versions(tenant_id,channel_id,source_id,created_at DESC,id);
CREATE TABLE IF NOT EXISTS saas_ai_draft_requests (
 tenant_id text NOT NULL, channel_id text NOT NULL, actor_id text NOT NULL, id text NOT NULL, job_id text NOT NULL,
 subscription_id uuid NOT NULL REFERENCES billing_subscriptions(id),
 input_hash text NOT NULL CHECK(input_hash ~ '^[0-9a-f]{64}$'), plan_hash text NOT NULL CHECK(plan_hash ~ '^[0-9a-f]{64}$'),
 profile_snapshot jsonb NOT NULL CHECK(jsonb_typeof(profile_snapshot)='object'),
 policy_snapshot jsonb NOT NULL CHECK(jsonb_typeof(policy_snapshot)='object'),
 sources_snapshot jsonb NOT NULL CHECK(jsonb_typeof(sources_snapshot)='array'),
 snapshot_hash text NOT NULL CHECK(snapshot_hash ~ '^[0-9a-f]{64}$'),
 prompt_revision text NOT NULL, status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','running','completed','failed','uncertain')),
 post_id text, writer_model_id text, editor_model_id text, result_code text,
 created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,job_id),
 FOREIGN KEY(tenant_id,channel_id) REFERENCES saas_channels(tenant_id,id),
 FOREIGN KEY(tenant_id,post_id) REFERENCES saas_posts(tenant_id,id),
 CHECK((status='completed' AND post_id IS NOT NULL AND writer_model_id IS NOT NULL AND editor_model_id IS NOT NULL AND writer_model_id<>editor_model_id)
 OR (status<>'completed' AND post_id IS NULL AND writer_model_id IS NULL AND editor_model_id IS NULL))
);
CREATE INDEX IF NOT EXISTS saas_ai_draft_requests_pending ON saas_ai_draft_requests(tenant_id,created_at,id) WHERE status IN ('pending','running');
CREATE FUNCTION saas_ai_source_version_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'immutable_source_version'; END $$;
CREATE TRIGGER saas_ai_source_version_guard BEFORE UPDATE ON saas_ai_source_versions FOR EACH ROW EXECUTE FUNCTION saas_ai_source_version_immutable();
CREATE FUNCTION saas_ai_draft_snapshot_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF ROW(NEW.tenant_id,NEW.channel_id,NEW.actor_id,NEW.id,NEW.job_id,NEW.subscription_id,NEW.input_hash,NEW.plan_hash,
 NEW.profile_snapshot,NEW.policy_snapshot,NEW.sources_snapshot,NEW.snapshot_hash,NEW.prompt_revision,NEW.created_at)
 IS DISTINCT FROM ROW(OLD.tenant_id,OLD.channel_id,OLD.actor_id,OLD.id,OLD.job_id,OLD.subscription_id,OLD.input_hash,OLD.plan_hash,
 OLD.profile_snapshot,OLD.policy_snapshot,OLD.sources_snapshot,OLD.snapshot_hash,OLD.prompt_revision,OLD.created_at)
 THEN RAISE EXCEPTION 'immutable_draft_snapshot'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER saas_ai_draft_snapshot_guard BEFORE UPDATE ON saas_ai_draft_requests FOR EACH ROW EXECUTE FUNCTION saas_ai_draft_snapshot_immutable();
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['saas_ai_source_versions','saas_ai_draft_requests'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY tenant_scope ON %I USING (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')) WITH CHECK (tenant_id = nullif(current_setting(''app.tenant_id'', true), ''''))', t);
 END LOOP;
END $$;
