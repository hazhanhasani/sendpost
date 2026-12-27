-- Consent and moderation are independent. Existing pending sources stay disabled.
CREATE UNIQUE INDEX IF NOT EXISTS saas_sources_tenant_channel_id_uq ON saas_sources(tenant_id,channel_id,id);
CREATE TABLE IF NOT EXISTS saas_source_permissions (
 tenant_id text NOT NULL,
 channel_id text NOT NULL,
 source_id text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('rss','website','api','telegram','file','custom')),
 uri_snapshot text NOT NULL CHECK(length(uri_snapshot) BETWEEN 1 AND 1500),
 rights text NOT NULL CHECK(rights IN ('permission_granted','owner_provided','license_verified','public_reference')),
 consent_evidence text NOT NULL CHECK(length(consent_evidence) BETWEEN 1 AND 400),
 consented_by text NOT NULL,
 consented_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL CHECK(expires_at>consented_at AND expires_at<=consented_at+interval '90 days'),
 max_age_hours integer NOT NULL CHECK(max_age_hours BETWEEN 1 AND 720),
 revision integer NOT NULL CHECK(revision>0),
 review_state text NOT NULL DEFAULT 'pending' CHECK(review_state IN ('pending','approved','rejected')),
 reviewed_by uuid,
 reviewed_at timestamptz,
 review_note text CHECK(review_note IS NULL OR length(review_note) BETWEEN 1 AND 400),
 revoked_at timestamptz,
 last_fetch_at timestamptz,
 CHECK((review_state='pending' AND reviewed_by IS NULL AND reviewed_at IS NULL AND review_note IS NULL) OR
       (review_state IN ('approved','rejected') AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND review_note IS NOT NULL AND reviewed_at>=consented_at)),
 CHECK(revoked_at IS NULL OR revoked_at>=consented_at),
 PRIMARY KEY(tenant_id,source_id),
 FOREIGN KEY(tenant_id,channel_id,source_id) REFERENCES saas_sources(tenant_id,channel_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS saas_source_samples (
 tenant_id text NOT NULL,
 channel_id text NOT NULL,
 source_id text NOT NULL,
 permission_revision integer NOT NULL CHECK(permission_revision>0),
 fingerprint text NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
 title text NOT NULL CHECK(length(title)<=250),
 summary text NOT NULL CHECK(length(summary)<=1200),
 reference_url text CHECK(reference_url IS NULL OR length(reference_url)<=1500),
 supplied_reference text CHECK(supplied_reference IS NULL OR length(supplied_reference)<=160),
 attribution text CHECK(attribution IS NULL OR length(attribution)<=200),
 rights text NOT NULL CHECK(rights IN ('permission_granted','owner_provided','license_verified','public_reference')),
 published_at timestamptz,
 observed_at timestamptz NOT NULL,
 freshness text NOT NULL CHECK(freshness IN ('fresh','stale','unknown')),
 CHECK(length(title)+length(summary)>0),
 CHECK((freshness='unknown' AND published_at IS NULL) OR (freshness IN ('fresh','stale') AND published_at IS NOT NULL)),
 PRIMARY KEY(tenant_id,channel_id,fingerprint),
 FOREIGN KEY(tenant_id,channel_id,source_id) REFERENCES saas_sources(tenant_id,channel_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS saas_source_samples_lookup ON saas_source_samples(tenant_id,channel_id,source_id,published_at DESC);
CREATE INDEX IF NOT EXISTS saas_source_permissions_review ON saas_source_permissions(tenant_id,review_state,consented_at DESC);
ALTER TABLE saas_source_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE saas_source_permissions FORCE ROW LEVEL SECURITY;
CREATE POLICY source_permission_tenant ON saas_source_permissions USING (tenant_id=nullif(current_setting('app.tenant_id',true),'')) WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),''));
ALTER TABLE saas_source_samples ENABLE ROW LEVEL SECURITY;
ALTER TABLE saas_source_samples FORCE ROW LEVEL SECURITY;
CREATE POLICY source_sample_tenant ON saas_source_samples USING (tenant_id=nullif(current_setting('app.tenant_id',true),'')) WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),''));
REVOKE ALL ON saas_source_permissions,saas_source_samples FROM PUBLIC;
