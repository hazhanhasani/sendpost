-- Observational readiness only. No admission flag, webhook registration or seed row.
CREATE TABLE IF NOT EXISTS saas_customer_bot_lifecycle (
 singleton smallint PRIMARY KEY CHECK(singleton=1) REFERENCES saas_customer_bot_config(singleton) ON DELETE RESTRICT,
 bot_id text NOT NULL CHECK(bot_id ~ '^[1-9][0-9]{4,15}$'),
 username text NOT NULL CHECK(username ~ '^[A-Za-z0-9_]{5,32}$' AND lower(username) <> 'aweneyjiyanbot'),
 config_revision integer NOT NULL CHECK(config_revision>0),
 revision integer NOT NULL CHECK(revision>0),
 expected_webhook text NOT NULL CHECK(length(expected_webhook) BETWEEN 25 AND 300 AND expected_webhook ~ '^https://[a-z0-9.-]+/subscription/telegram$'),
 secret_digest text CHECK(secret_digest IS NULL OR secret_digest ~ '^[a-f0-9]{64}$'),
 state text NOT NULL CHECK(state IN ('checking','suspended','webhook_unregistered','webhook_conflict','webhook_backlog','webhook_error','ready_for_certification','identity_mismatch','provider_unavailable')),
 operation_id uuid,
 attempted_at timestamptz NOT NULL,
 lease_until timestamptz,
 checked_at timestamptz,
 observed_webhook text NOT NULL CHECK(observed_webhook IN ('unknown','empty','exact','different')),
 pending_updates integer CHECK(pending_updates IS NULL OR pending_updates>=0),
 last_error_at timestamptz,
 custom_certificate boolean,
 checked_by uuid NOT NULL,
 CHECK(secret_digest IS NOT NULL OR state='suspended'),
 CHECK((state='checking' AND operation_id IS NOT NULL AND lease_until IS NOT NULL AND lease_until>attempted_at AND checked_at IS NULL) OR
       (state='suspended' AND operation_id IS NULL AND lease_until IS NULL AND checked_at IS NULL) OR
       (state NOT IN ('checking','suspended') AND operation_id IS NULL AND lease_until IS NULL AND checked_at IS NOT NULL AND checked_at>=attempted_at)),
 CHECK(state<>'ready_for_certification' OR (observed_webhook='exact' AND pending_updates IS NOT NULL AND pending_updates=0 AND custom_certificate IS FALSE)),
 CHECK(state<>'webhook_unregistered' OR observed_webhook='empty'),
 CHECK(state<>'webhook_conflict' OR observed_webhook='different'),
 CHECK(state<>'webhook_backlog' OR (observed_webhook='exact' AND pending_updates IS NOT NULL AND pending_updates>0)),
 CHECK(state<>'webhook_error' OR observed_webhook='exact')
);
CREATE TABLE IF NOT EXISTS saas_customer_bot_lifecycle_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor_id uuid NOT NULL,
 action text NOT NULL CHECK(action IN ('verification_started','verification_completed','suspended')),
 state text NOT NULL CHECK(state IN ('checking','suspended','webhook_unregistered','webhook_conflict','webhook_backlog','webhook_error','ready_for_certification','identity_mismatch','provider_unavailable')),
 bot_id text NOT NULL CHECK(bot_id ~ '^[1-9][0-9]{4,15}$'),
 config_revision integer NOT NULL CHECK(config_revision>0),
 revision integer NOT NULL UNIQUE CHECK(revision>0),
 created_at timestamptz NOT NULL,
 CHECK((action='verification_started' AND state='checking') OR (action='suspended' AND state='suspended') OR
       (action='verification_completed' AND state NOT IN ('checking','suspended')))
);
CREATE INDEX IF NOT EXISTS saas_customer_bot_lifecycle_audit_at ON saas_customer_bot_lifecycle_audit(created_at DESC);
REVOKE ALL ON saas_customer_bot_lifecycle,saas_customer_bot_lifecycle_audit FROM PUBLIC;
DO $$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='sendpost_app') THEN
  REVOKE ALL ON saas_customer_bot_lifecycle,saas_customer_bot_lifecycle_audit FROM sendpost_app;
  GRANT SELECT,INSERT,UPDATE ON saas_customer_bot_lifecycle TO sendpost_app;
  GRANT SELECT,INSERT ON saas_customer_bot_lifecycle_audit TO sendpost_app;
  GRANT USAGE,SELECT ON SEQUENCE saas_customer_bot_lifecycle_audit_id_seq TO sendpost_app;
 END IF;
END $$;
