-- Dedicated, singleton SaaS bot credential. No legacy bot or webhook changes.
CREATE TABLE IF NOT EXISTS saas_customer_bot_config (
 singleton smallint PRIMARY KEY CHECK(singleton=1),
 bot_id text NOT NULL CHECK(bot_id ~ '^[1-9][0-9]{4,15}$'),
 username text NOT NULL CHECK(username ~ '^[A-Za-z0-9_]{5,32}$' AND lower(username) <> 'aweneyjiyanbot'),
 revision integer NOT NULL CHECK(revision>0),
 verified_at timestamptz NOT NULL,
 updated_at timestamptz NOT NULL CHECK(updated_at>=verified_at),
 configured_by uuid REFERENCES saas_admins(id) ON DELETE SET NULL,
 token_ciphertext text NOT NULL CHECK(token_ciphertext ~ '^v1[.][A-Za-z0-9_-]{16}[.][A-Za-z0-9_-]{48,156}[.][A-Za-z0-9_-]{22}$')
);
CREATE TABLE IF NOT EXISTS saas_customer_bot_config_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor_id uuid NOT NULL,
 action text NOT NULL CHECK(action IN ('configured','rotated')),
 bot_id text NOT NULL CHECK(bot_id ~ '^[1-9][0-9]{4,15}$'),
 revision integer NOT NULL UNIQUE CHECK(revision>0),
 created_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS saas_customer_bot_config_audit_created ON saas_customer_bot_config_audit(created_at DESC);
REVOKE ALL ON saas_customer_bot_config,saas_customer_bot_config_audit FROM PUBLIC;
-- Migrations run as dedicated migrator; app role must not delete the singleton or rewrite audit.
DO $$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='sendpost_app') THEN
  REVOKE ALL ON saas_customer_bot_config,saas_customer_bot_config_audit FROM sendpost_app;
  GRANT SELECT,INSERT,UPDATE ON saas_customer_bot_config TO sendpost_app;
  GRANT SELECT,INSERT ON saas_customer_bot_config_audit TO sendpost_app;
  GRANT USAGE,SELECT ON SEQUENCE saas_customer_bot_config_audit_id_seq TO sendpost_app;
 END IF;
END $$;
