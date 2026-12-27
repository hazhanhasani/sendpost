-- Staged network refresh is independently disabled by default.
INSERT INTO saas_feature_flags(name,enabled) VALUES('source_refresh',false) ON CONFLICT DO NOTHING;
CREATE INDEX IF NOT EXISTS saas_source_permissions_refresh ON saas_source_permissions(tenant_id,last_fetch_at,source_id) WHERE review_state='approved' AND revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS saas_source_samples_expiry ON saas_source_samples(tenant_id,observed_at,published_at);
