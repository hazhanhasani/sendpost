-- Separate commercial AI admission, initially closed. No existing inference flag is trusted.
CREATE TABLE saas_commercial_ai_catalog (
 provider_id text PRIMARY KEY CHECK(provider_id='freemodel'),
 credential_revision integer NOT NULL CHECK(credential_revision>0),
 observed_at timestamptz NOT NULL,
 models jsonb NOT NULL CHECK(jsonb_typeof(models)='array' AND jsonb_array_length(models)<=200)
);
CREATE TABLE saas_commercial_ai_admission (
 provider_id text PRIMARY KEY CHECK(provider_id='freemodel'),
 revision integer NOT NULL DEFAULT 0 CHECK(revision>=0),
 active boolean NOT NULL DEFAULT false,
 credential_revision integer CHECK(credential_revision>0),
 permission_reference text CHECK(length(permission_reference) BETWEEN 6 AND 200),
 permission_expires_on date,
 daily_microusd bigint CHECK(daily_microusd BETWEEN 1 AND 1000000000000),
 monthly_microusd bigint CHECK(monthly_microusd BETWEEN 1 AND 1000000000000),
 approved_by uuid REFERENCES saas_admins(id),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(monthly_microusd>=daily_microusd),
 CHECK(NOT active OR (credential_revision IS NOT NULL AND permission_reference IS NOT NULL
 AND permission_expires_on IS NOT NULL AND daily_microusd IS NOT NULL AND monthly_microusd IS NOT NULL AND approved_by IS NOT NULL))
);
INSERT INTO saas_commercial_ai_admission(provider_id) VALUES('freemodel');
INSERT INTO saas_feature_flags(name,enabled) VALUES('ai_inference',false),('customer_maintenance',false) ON CONFLICT(name) DO NOTHING;
UPDATE saas_feature_flags SET enabled=false WHERE name='ai_inference';
-- Global provider cost ceiling uses an opaque per-reservation digest (no tenant/customer identity or key).
-- Charge maximum admitted amount conservatively at key release, regardless of provider outcome.
CREATE TABLE saas_commercial_ai_spend_bounds (
 provider_id text NOT NULL CHECK(provider_id='freemodel'),
 reservation_digest text NOT NULL CHECK(reservation_digest ~ '^[0-9a-f]{64}$'),
 max_microusd bigint NOT NULL CHECK(max_microusd>0),
 resolved_at timestamptz NOT NULL,
 PRIMARY KEY(provider_id,reservation_digest)
);
CREATE INDEX saas_commercial_ai_spend_bounds_window ON saas_commercial_ai_spend_bounds(provider_id,resolved_at);
CREATE TRIGGER saas_commercial_ai_spend_bounds_guard BEFORE UPDATE OR DELETE ON saas_commercial_ai_spend_bounds
 FOR EACH ROW EXECUTE FUNCTION saas_commercial_credential_audit_immutable();
ALTER TABLE saas_ai_draft_requests ADD COLUMN runtime_revision integer CHECK(runtime_revision>=1);
CREATE FUNCTION saas_ai_runtime_revision_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.runtime_revision IS DISTINCT FROM OLD.runtime_revision THEN RAISE EXCEPTION 'immutable_draft_runtime_revision'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER saas_ai_runtime_revision_guard BEFORE UPDATE ON saas_ai_draft_requests FOR EACH ROW EXECUTE FUNCTION saas_ai_runtime_revision_immutable();
REVOKE ALL ON saas_commercial_ai_catalog,saas_commercial_ai_admission,saas_commercial_ai_spend_bounds FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='sendpost_app') THEN
  REVOKE ALL ON saas_commercial_ai_catalog,saas_commercial_ai_admission,saas_commercial_ai_spend_bounds FROM sendpost_app;
  GRANT SELECT,INSERT ON saas_commercial_ai_catalog TO sendpost_app;
  GRANT UPDATE(credential_revision,observed_at,models) ON saas_commercial_ai_catalog TO sendpost_app;
  GRANT SELECT ON saas_commercial_ai_admission TO sendpost_app;
  GRANT UPDATE(revision,active,credential_revision,permission_reference,permission_expires_on,daily_microusd,monthly_microusd,approved_by,updated_at) ON saas_commercial_ai_admission TO sendpost_app;
  GRANT SELECT,INSERT ON saas_commercial_ai_spend_bounds TO sendpost_app;
 END IF;
END $$;
