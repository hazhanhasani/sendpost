-- Staged media admission lifecycle. No routes, network access or live flags.
INSERT INTO saas_feature_flags(name,enabled) VALUES('media_upload',false),('media_download',false) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS saas_media_upload_requests (
 tenant_id text NOT NULL,channel_id text NOT NULL,request_id text NOT NULL,actor_id text NOT NULL,
 asset_id text NOT NULL CHECK(asset_id ~ '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'),
 digest text NOT NULL CHECK(digest ~ '^[a-f0-9]{64}$'),fingerprint text NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
 size_bytes bigint NOT NULL CHECK(size_bytes BETWEEN 1 AND 33554432),subscription_id uuid NOT NULL,
 state text NOT NULL CHECK(state IN ('reserved','writing','completed','failed','cancelled','uncertain')),
 lease_until timestamptz NOT NULL,created_at timestamptz NOT NULL,updated_at timestamptz NOT NULL,
 result_code text CHECK(result_code IS NULL OR result_code ~ '^[a-z0-9_]{1,64}$'),
 PRIMARY KEY(tenant_id,request_id),UNIQUE(asset_id),
 FOREIGN KEY(tenant_id,channel_id) REFERENCES saas_channels(tenant_id,id)
);
-- One active reservation per exact scoped digest. An ambiguous physical write
-- occupies quota until a trusted operator can reconcile it.
CREATE UNIQUE INDEX IF NOT EXISTS saas_media_upload_digest_pending ON saas_media_upload_requests(tenant_id,channel_id,digest) WHERE state IN ('reserved','writing','uncertain');
CREATE INDEX IF NOT EXISTS saas_media_upload_reservations ON saas_media_upload_requests(tenant_id,state,lease_until);
ALTER TABLE saas_media_upload_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE saas_media_upload_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY media_upload_request_scope ON saas_media_upload_requests USING (tenant_id=nullif(current_setting('app.tenant_id',true),'')) WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),''));
REVOKE ALL ON saas_media_upload_requests FROM PUBLIC;
