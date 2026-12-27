-- Tenant-scoped authorized media metadata. File bytes are never in PostgreSQL.
-- Channel deletion must first remove media via trusted storage service.
CREATE TABLE IF NOT EXISTS saas_media_assets (
 tenant_id text NOT NULL,
 channel_id text NOT NULL,
 id text NOT NULL CHECK(id ~ '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'),
 filename text NOT NULL CHECK(length(filename) BETWEEN 1 AND 180),
 mime text NOT NULL,
 kind text NOT NULL,
 size_bytes bigint NOT NULL CHECK(size_bytes BETWEEN 1 AND 33554432),
 digest text NOT NULL CHECK(digest ~ '^[a-f0-9]{64}$'),
 rights text NOT NULL CHECK(rights IN ('owner_provided','permission_granted','license_verified')),
 consent_evidence text NOT NULL CHECK(length(consent_evidence) BETWEEN 1 AND 400),
 uploaded_by text NOT NULL CHECK(uploaded_by ~ '^[1-9][0-9]{0,15}$'),
 created_at timestamptz NOT NULL,
 PRIMARY KEY(tenant_id,channel_id,id),
 UNIQUE(id), UNIQUE(tenant_id,channel_id,digest),
 FOREIGN KEY(tenant_id,channel_id) REFERENCES saas_channels(tenant_id,id) ON DELETE RESTRICT,
 CHECK((kind='image' AND mime IN ('image/png','image/jpeg','image/webp')) OR (kind='audio' AND mime IN ('audio/mpeg','audio/wav')) OR (kind='video' AND mime='video/mp4') OR (kind='document' AND mime IN ('application/pdf','text/plain')))
);
CREATE INDEX IF NOT EXISTS saas_media_assets_created ON saas_media_assets(tenant_id,channel_id,created_at DESC);
ALTER TABLE saas_media_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE saas_media_assets FORCE ROW LEVEL SECURITY;
CREATE POLICY media_scope ON saas_media_assets USING(tenant_id=nullif(current_setting('app.tenant_id',true),'')) WITH CHECK(tenant_id=nullif(current_setting('app.tenant_id',true),''));
REVOKE ALL ON saas_media_assets FROM PUBLIC;
