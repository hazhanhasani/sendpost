-- Staged planning only. Slot rows are not publication jobs.
INSERT INTO saas_feature_flags(name,enabled) VALUES('schedule_planning',false) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS saas_schedule_configs (
 tenant_id text NOT NULL,channel_id text NOT NULL,cadence int NOT NULL CHECK(cadence BETWEEN 1 AND 100),
 jitter_minutes int NOT NULL CHECK(jitter_minutes BETWEEN 0 AND 120),enabled boolean NOT NULL,
 revision int NOT NULL CHECK(revision>0),updated_by text NOT NULL,updated_at timestamptz NOT NULL,
 PRIMARY KEY(tenant_id,channel_id),FOREIGN KEY(tenant_id,channel_id) REFERENCES saas_channels(tenant_id,id)
);
CREATE TABLE IF NOT EXISTS saas_schedule_days (
 tenant_id text NOT NULL REFERENCES saas_tenants(id),quota_day date NOT NULL,quota_timezone text NOT NULL,
 subscription_id uuid NOT NULL,snapshot_hash text NOT NULL CHECK(snapshot_hash~'^[a-f0-9]{64}$'),
 quota_cap int NOT NULL CHECK(quota_cap>0),used_count int NOT NULL CHECK(used_count>=0),
 planned_count int NOT NULL CHECK(planned_count BETWEEN 1 AND 100),created_at timestamptz NOT NULL,
 CHECK(used_count+planned_count<=quota_cap),PRIMARY KEY(tenant_id,quota_day)
);
CREATE TABLE IF NOT EXISTS saas_schedule_slots (
 tenant_id text NOT NULL,quota_day date NOT NULL,id text NOT NULL CHECK(id~'^[a-f0-9]{64}$'),
 channel_id text NOT NULL,scheduled_at timestamptz NOT NULL,local_day date NOT NULL,wall_time text NOT NULL,
 timezone text NOT NULL,config_revision int NOT NULL CHECK(config_revision>0),quiet_start text NOT NULL,quiet_end text NOT NULL,
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,scheduled_at),UNIQUE(tenant_id,channel_id,local_day,wall_time),
 FOREIGN KEY(tenant_id,quota_day) REFERENCES saas_schedule_days(tenant_id,quota_day),
 FOREIGN KEY(tenant_id,channel_id) REFERENCES saas_channels(tenant_id,id)
);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['saas_schedule_configs','saas_schedule_days','saas_schedule_slots'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY tenant_scope ON %I USING (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')) WITH CHECK (tenant_id=nullif(current_setting(''app.tenant_id'',true),''''))',t);
  EXECUTE format('REVOKE ALL ON %I FROM PUBLIC',t);
 END LOOP;
END $$;
