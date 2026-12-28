-- Additive, backward-compatible daily aggregate observations. No identities,
-- history imports, or inferred/filled counts; keep only the latest real sample
-- for each UTC day, per verified channel.
CREATE TABLE saas_channel_member_observations (
 tenant_id text NOT NULL,
 channel_id text NOT NULL,
 day date NOT NULL,
 observed_at timestamptz NOT NULL,
 member_count bigint NOT NULL CHECK(member_count BETWEEN 0 AND 9007199254740991),
 PRIMARY KEY(tenant_id,channel_id,day),
 FOREIGN KEY(tenant_id,channel_id) REFERENCES saas_channels(tenant_id,id) ON DELETE CASCADE,
 CHECK(day=(observed_at AT TIME ZONE 'UTC')::date)
);
ALTER TABLE saas_channel_member_observations ENABLE ROW LEVEL SECURITY;
ALTER TABLE saas_channel_member_observations FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON saas_channel_member_observations
 USING (tenant_id=nullif(current_setting('app.tenant_id',true),''))
 WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),''));
