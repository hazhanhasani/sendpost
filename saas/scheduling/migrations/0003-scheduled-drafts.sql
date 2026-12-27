-- Scheduled DRAFT-only admission. No posting authorization or quota reservation.
INSERT INTO saas_feature_flags(name,enabled) VALUES('scheduled_draft_generation',false) ON CONFLICT DO NOTHING;
CREATE TABLE saas_scheduled_draft_runtime (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), enabled boolean NOT NULL DEFAULT false,
 revision int NOT NULL DEFAULT 0 CHECK(revision>=0),planning_revision int,ai_revision int,
 approved_by uuid REFERENCES saas_admins(id),updated_at timestamptz NOT NULL DEFAULT now(),last_tenant_id text,last_batch_at timestamptz,
 CHECK(NOT enabled OR (planning_revision>0 AND ai_revision>0 AND approved_by IS NOT NULL))
);
INSERT INTO saas_scheduled_draft_runtime(singleton) VALUES(true);
CREATE TABLE saas_scheduled_draft_consents (
 tenant_id text NOT NULL,channel_id text NOT NULL,enabled boolean NOT NULL,revision int NOT NULL CHECK(revision>0),
 config_revision int NOT NULL CHECK(config_revision>0),actor_id text NOT NULL,updated_at timestamptz NOT NULL,
 PRIMARY KEY(tenant_id,channel_id),FOREIGN KEY(tenant_id,channel_id) REFERENCES saas_channels(tenant_id,id)
);
CREATE TABLE saas_scheduled_draft_handoffs (
 tenant_id text NOT NULL,slot_id text NOT NULL,request_id text NOT NULL,
 gate_revision int NOT NULL CHECK(gate_revision>0),consent_revision int NOT NULL CHECK(consent_revision>0),
 ai_revision int NOT NULL CHECK(ai_revision>0),created_at timestamptz NOT NULL,
 PRIMARY KEY(tenant_id,slot_id),UNIQUE(tenant_id,request_id), CHECK(request_id='scheduled-'||slot_id),
 FOREIGN KEY(tenant_id,slot_id) REFERENCES saas_schedule_slots(tenant_id,id),
 FOREIGN KEY(tenant_id,request_id) REFERENCES saas_ai_draft_requests(tenant_id,id)
);
CREATE FUNCTION saas_scheduled_draft_handoff_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'immutable_scheduled_draft_handoff'; END $$;
CREATE TRIGGER saas_scheduled_draft_handoff_guard BEFORE UPDATE OR DELETE ON saas_scheduled_draft_handoffs FOR EACH ROW EXECUTE FUNCTION saas_scheduled_draft_handoff_immutable();
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['saas_scheduled_draft_consents','saas_scheduled_draft_handoffs'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY tenant_scope ON %I USING (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')) WITH CHECK (tenant_id=nullif(current_setting(''app.tenant_id'',true),''''))',t);
  EXECUTE format('REVOKE ALL ON %I FROM PUBLIC',t);
 END LOOP;
 REVOKE ALL ON saas_scheduled_draft_runtime FROM PUBLIC;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='sendpost_app') THEN
  REVOKE ALL ON saas_scheduled_draft_runtime,saas_scheduled_draft_consents,saas_scheduled_draft_handoffs FROM sendpost_app;
  GRANT SELECT ON saas_scheduled_draft_runtime TO sendpost_app;
  GRANT UPDATE(enabled,revision,planning_revision,ai_revision,approved_by,updated_at,last_tenant_id,last_batch_at) ON saas_scheduled_draft_runtime TO sendpost_app;
  GRANT SELECT,INSERT,UPDATE ON saas_scheduled_draft_consents TO sendpost_app;
  GRANT SELECT,INSERT ON saas_scheduled_draft_handoffs TO sendpost_app;
 END IF;
END $$;
