-- Optional daily aggregate observations, off until a customer explicitly opts in.
-- No data backfill, membership identifiers beyond the consenting manager,
-- or changes to existing observation rows.
CREATE TABLE saas_channel_member_sampling (
 tenant_id text NOT NULL,
 channel_id text NOT NULL,
 actor_id text NOT NULL REFERENCES saas_users(id) ON DELETE CASCADE,
 enabled boolean NOT NULL DEFAULT false,
 revision integer NOT NULL CHECK(revision>=1),
 last_attempt_day date,
 last_result text CHECK(last_result IN ('claimed','observed','unavailable')),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,channel_id),
 FOREIGN KEY(tenant_id,channel_id) REFERENCES saas_channels(tenant_id,id) ON DELETE CASCADE,
 CHECK((last_attempt_day IS NULL)=(last_result IS NULL))
);
ALTER TABLE saas_channel_member_sampling ENABLE ROW LEVEL SECURITY;
ALTER TABLE saas_channel_member_sampling FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON saas_channel_member_sampling
 USING (tenant_id=nullif(current_setting('app.tenant_id',true),''))
 WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),''));
