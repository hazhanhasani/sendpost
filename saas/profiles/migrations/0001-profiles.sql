-- Existing channel profile stays canonical; migration does not alter content or publication.
ALTER TABLE saas_channels ADD COLUMN IF NOT EXISTS profile_revision integer NOT NULL DEFAULT 0 CHECK(profile_revision>=0);
CREATE TABLE IF NOT EXISTS saas_profile_samples (
 tenant_id text NOT NULL,
 channel_id text NOT NULL,
 id text NOT NULL,
 fingerprint text NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
 body text NOT NULL CHECK(length(body) BETWEEN 1 AND 2000),
 rights text NOT NULL CHECK(rights IN ('owner_provided','permission_granted','license_verified')),
 consent_evidence text NOT NULL CHECK(length(consent_evidence) BETWEEN 1 AND 400),
 consented_by text NOT NULL CHECK(consented_by ~ '^[1-9][0-9]{0,15}$'),
 consented_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL CHECK(expires_at>consented_at AND expires_at<=consented_at+interval '90 days'),
 attribution text CHECK(attribution IS NULL OR length(attribution)<=200),
 PRIMARY KEY(tenant_id,channel_id,id),
 UNIQUE(tenant_id,channel_id,fingerprint),
 FOREIGN KEY(tenant_id,channel_id) REFERENCES saas_channels(tenant_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS saas_profile_samples_expiry ON saas_profile_samples(tenant_id,channel_id,expires_at);
ALTER TABLE saas_profile_samples ENABLE ROW LEVEL SECURITY;
ALTER TABLE saas_profile_samples FORCE ROW LEVEL SECURITY;
CREATE POLICY profile_sample_tenant ON saas_profile_samples USING (tenant_id=nullif(current_setting('app.tenant_id',true),'')) WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),''));
REVOKE ALL ON saas_profile_samples FROM PUBLIC;
