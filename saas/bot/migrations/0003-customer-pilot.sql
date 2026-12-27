-- Additive, single-tester staging authorization; never a public admission switch.
CREATE TABLE IF NOT EXISTS saas_customer_bot_pilot (
 singleton smallint PRIMARY KEY CHECK(singleton=1) REFERENCES saas_customer_bot_config(singleton) ON DELETE RESTRICT,
 bot_id text NOT NULL CHECK(bot_id ~ '^[1-9][0-9]{4,15}$'),
 username text NOT NULL CHECK(username ~ '^[A-Za-z0-9_]{5,32}$' AND lower(username) <> 'aweneyjiyanbot'),
 config_revision integer NOT NULL CHECK(config_revision>0),
 suspended_revision integer NOT NULL CHECK(suspended_revision>0),
 tester_id text NOT NULL CHECK(tester_id ~ '^[1-9][0-9]{0,15}$'),
 secret_digest text NOT NULL CHECK(secret_digest ~ '^[a-f0-9]{64}$'),
 authorized_by uuid NOT NULL REFERENCES saas_admins(id) ON DELETE RESTRICT,
 authorized_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL CHECK(expires_at>authorized_at AND expires_at<=authorized_at+interval '24 hours'),
 enabled boolean NOT NULL DEFAULT false,
 revoked_at timestamptz,
 CHECK(NOT enabled OR revoked_at IS NULL)
);
REVOKE ALL ON saas_customer_bot_pilot FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='sendpost_app') THEN
  REVOKE ALL ON saas_customer_bot_pilot FROM sendpost_app;
  GRANT SELECT ON saas_customer_bot_pilot TO sendpost_app;
  GRANT UPDATE(enabled,revoked_at) ON saas_customer_bot_pilot TO sendpost_app;
 END IF;
END $$;
