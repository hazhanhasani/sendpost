-- Intent/simulation ledger only, separate from the live publication queue.
INSERT INTO saas_feature_flags(name,enabled) VALUES('media_publication_simulation',false),('media_publish',false) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS saas_media_publication_intents (
 tenant_id text NOT NULL,channel_id text NOT NULL,post_id text NOT NULL,
 id text NOT NULL CHECK(id~'^[a-f0-9]{64}$'),actor_id text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('text','image','album','video','document','audio')),
 scheduled_at timestamptz NOT NULL,expires_at timestamptz NOT NULL CHECK(expires_at>scheduled_at),quota_day date NOT NULL,
 snapshot jsonb NOT NULL CHECK(jsonb_typeof(snapshot)='object'),snapshot_hash text NOT NULL CHECK(snapshot_hash~'^[a-f0-9]{64}$'),
 state text NOT NULL DEFAULT 'proposed' CHECK(state IN ('proposed','simulating','simulated','failed','uncertain','cancelled')),
 attempt_token uuid,lease_until timestamptz,authorized_at timestamptz,simulated_message_ids jsonb,
 created_at timestamptz NOT NULL,settled_at timestamptz,
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,post_id),
 FOREIGN KEY(tenant_id,post_id) REFERENCES saas_posts(tenant_id,id),
 FOREIGN KEY(tenant_id,channel_id) REFERENCES saas_channels(tenant_id,id),
 CHECK((state='proposed' AND attempt_token IS NULL AND authorized_at IS NULL AND settled_at IS NULL) OR
       (state='simulating' AND attempt_token IS NOT NULL AND lease_until IS NOT NULL AND settled_at IS NULL) OR
       (state IN ('simulated','failed','uncertain','cancelled') AND settled_at IS NOT NULL)),
 CHECK((state='simulated' AND simulated_message_ids IS NOT NULL AND jsonb_typeof(simulated_message_ids)='array') OR (state<>'simulated' AND simulated_message_ids IS NULL))
);
CREATE INDEX IF NOT EXISTS saas_media_intent_quota ON saas_media_publication_intents(tenant_id,quota_day,state);
ALTER TABLE saas_media_publication_intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE saas_media_publication_intents FORCE ROW LEVEL SECURITY;
CREATE POLICY media_publication_scope ON saas_media_publication_intents USING(tenant_id=nullif(current_setting('app.tenant_id',true),'')) WITH CHECK(tenant_id=nullif(current_setting('app.tenant_id',true),''));
REVOKE ALL ON saas_media_publication_intents FROM PUBLIC;
-- Assets are snapshot-bound by ID/digest, not a restrictive FK. Existing
-- erasure must still remove bytes and metadata; revalidation detects removal.
