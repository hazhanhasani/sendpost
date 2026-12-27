-- Separate opt-in: existing scheduled draft handoffs can never acquire send authority.
INSERT INTO saas_feature_flags(name,enabled) VALUES('customer_auto_publish',false) ON CONFLICT DO NOTHING;
CREATE TABLE saas_auto_publication_admission (
 singleton smallint PRIMARY KEY CHECK(singleton=1), revision integer NOT NULL CHECK(revision>=0), enabled boolean NOT NULL DEFAULT false,
 bot_id text, bot_revision integer, bot_epoch text,
 CHECK((enabled AND bot_id IS NOT NULL AND bot_revision>0 AND bot_epoch IS NOT NULL) OR
       (NOT enabled AND bot_id IS NULL AND bot_revision IS NULL AND bot_epoch IS NULL))
);
INSERT INTO saas_auto_publication_admission(singleton,revision) VALUES(1,0);
CREATE TABLE saas_auto_publication_consents (
 tenant_id text NOT NULL,channel_id text NOT NULL,enabled boolean NOT NULL,revision int NOT NULL CHECK(revision>0),
 config_revision int NOT NULL CHECK(config_revision>0),profile_revision int NOT NULL,gate_revision int NOT NULL CHECK(gate_revision>0),actor_id text NOT NULL,updated_at timestamptz NOT NULL,
 PRIMARY KEY(tenant_id,channel_id),FOREIGN KEY(tenant_id,channel_id) REFERENCES saas_channels(tenant_id,id)
);
CREATE TABLE saas_auto_publication_intents (
 tenant_id text NOT NULL,slot_id text NOT NULL,request_id text NOT NULL,gate_revision int NOT NULL CHECK(gate_revision>0),consent_revision int NOT NULL CHECK(consent_revision>0),
 PRIMARY KEY(tenant_id,slot_id),UNIQUE(tenant_id,request_id),CHECK(request_id='scheduled-'||slot_id),
 FOREIGN KEY(tenant_id,slot_id) REFERENCES saas_scheduled_draft_handoffs(tenant_id,slot_id),
 FOREIGN KEY(tenant_id,request_id) REFERENCES saas_scheduled_draft_handoffs(tenant_id,request_id)
);
CREATE TABLE saas_auto_publication_reviews (
 tenant_id text NOT NULL,request_id text NOT NULL,post_id text NOT NULL,body_sha256 text NOT NULL CHECK(body_sha256~'^[a-f0-9]{64}$'),metadata_sha256 text NOT NULL CHECK(metadata_sha256~'^[a-f0-9]{64}$'),reviewed_at timestamptz NOT NULL,
 PRIMARY KEY(tenant_id,request_id),UNIQUE(tenant_id,post_id),
 FOREIGN KEY(tenant_id,request_id) REFERENCES saas_auto_publication_intents(tenant_id,request_id),FOREIGN KEY(tenant_id,post_id) REFERENCES saas_posts(tenant_id,id)
);
CREATE TRIGGER saas_auto_intent_guard BEFORE UPDATE OR DELETE ON saas_auto_publication_intents FOR EACH ROW EXECUTE FUNCTION saas_scheduled_draft_handoff_immutable();
CREATE TRIGGER saas_auto_review_guard BEFORE UPDATE OR DELETE ON saas_auto_publication_reviews FOR EACH ROW EXECUTE FUNCTION saas_scheduled_draft_handoff_immutable();
ALTER TABLE saas_queue_jobs DROP CONSTRAINT saas_queue_jobs_check2;
ALTER TABLE saas_queue_jobs ADD CONSTRAINT saas_queue_jobs_manual_revision_check CHECK(publication_revision IS NULL OR (publication_revision>0 AND mode='manual'));
ALTER TABLE saas_queue_jobs ADD COLUMN automatic_revision integer CHECK(automatic_revision IS NULL OR (automatic_revision>0 AND mode='automatic'));
-- A mode or policy mutation must not silently restore a former consent after a toggle.
CREATE FUNCTION saas_auto_consent_invalidate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF ROW(NEW.verified,NEW.paused,NEW.publication_mode,NEW.time_zone,NEW.quiet_start,NEW.quiet_end,NEW.profile_revision) IS DISTINCT FROM ROW(OLD.verified,OLD.paused,OLD.publication_mode,OLD.time_zone,OLD.quiet_start,OLD.quiet_end,OLD.profile_revision) THEN
  UPDATE saas_auto_publication_consents SET enabled=false,revision=LEAST(revision::bigint+1,2147483646)::int WHERE tenant_id=NEW.tenant_id AND channel_id=NEW.id AND enabled;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER saas_auto_policy_change AFTER UPDATE ON saas_channels FOR EACH ROW EXECUTE FUNCTION saas_auto_consent_invalidate();
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['saas_auto_publication_consents','saas_auto_publication_intents','saas_auto_publication_reviews'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY tenant_scope ON %I USING (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')) WITH CHECK (tenant_id=nullif(current_setting(''app.tenant_id'',true),''''))',t);
  EXECUTE format('REVOKE ALL ON %I FROM PUBLIC',t);
 END LOOP;
 REVOKE ALL ON saas_auto_publication_admission FROM PUBLIC;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='sendpost_app') THEN
  REVOKE ALL ON saas_auto_publication_admission,saas_auto_publication_consents,saas_auto_publication_intents,saas_auto_publication_reviews FROM sendpost_app;
  GRANT SELECT,UPDATE ON saas_auto_publication_admission TO sendpost_app;
  GRANT SELECT,INSERT,UPDATE ON saas_auto_publication_consents TO sendpost_app;
  GRANT SELECT,INSERT ON saas_auto_publication_intents,saas_auto_publication_reviews TO sendpost_app;
 END IF;
END $$;
