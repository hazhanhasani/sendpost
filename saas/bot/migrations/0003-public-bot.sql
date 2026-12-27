-- Absence of the row is a hard stop, including upgrades from alpha.15.
CREATE TABLE saas_bot_release (
 singleton smallint PRIMARY KEY CHECK(singleton=1) REFERENCES saas_customer_bot_config(singleton),
 bot_id text NOT NULL, config_revision integer NOT NULL CHECK(config_revision>0),
 expected_webhook text NOT NULL, secret_digest text NOT NULL CHECK(length(secret_digest)=64),
 enabled boolean NOT NULL DEFAULT false, activated_at timestamptz NOT NULL DEFAULT now(),
 checked_at timestamptz, pending integer, last_error_at timestamptz,
 observation text NOT NULL CHECK(observation IN ('exact','empty','conflict','unavailable'))
);
-- Only private menu replies go through this outbox. Erase content after delivery.
CREATE TABLE saas_bot_replies (
 update_id bigint PRIMARY KEY REFERENCES saas_telegram_updates(update_id),
 user_id text NOT NULL CHECK(user_id ~ '^[1-9][0-9]{0,15}$'),
 bot_id text NOT NULL, method text NOT NULL CHECK(method IN ('editMessageText','sendMessage')),
 body jsonb, session_revision integer, attempts integer NOT NULL DEFAULT 0,
 state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','sending','sent','failed','uncertain','superseded')),
 due_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX saas_bot_replies_due ON saas_bot_replies(due_at) WHERE state IN ('queued','sending');
CREATE INDEX saas_bot_replies_user ON saas_bot_replies(user_id,update_id) WHERE state IN ('queued','sending');
CREATE TABLE saas_bot_invites (
 user_id text PRIMARY KEY REFERENCES saas_users(id), code uuid NOT NULL UNIQUE,
 referred_by text REFERENCES saas_users(id), CHECK(user_id<>referred_by),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE saas_channel_requests (
 tenant_id text NOT NULL REFERENCES saas_tenants(id), channel_id text NOT NULL CHECK(channel_id ~ '^-100[0-9]{1,13}$'),
 user_id text NOT NULL REFERENCES saas_users(id), title text NOT NULL, preferences jsonb NOT NULL,
 checked_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(tenant_id,channel_id)
);
ALTER TABLE saas_channel_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE saas_channel_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON saas_channel_requests USING (tenant_id=nullif(current_setting('app.tenant_id',true),''))
 WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),''));
REVOKE ALL ON saas_bot_release,saas_bot_replies,saas_bot_invites,saas_channel_requests FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='sendpost_app') THEN
  REVOKE ALL ON saas_bot_release,saas_bot_replies,saas_bot_invites,saas_channel_requests FROM sendpost_app;
  GRANT SELECT, INSERT, UPDATE ON saas_bot_release,saas_bot_replies,saas_channel_requests TO sendpost_app;
  GRANT SELECT, INSERT ON saas_bot_invites TO sendpost_app;
 END IF;
END $$;
