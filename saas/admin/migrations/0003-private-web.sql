-- Private web identities are allocated outside the Telegram user-id namespace.
-- No link to a Telegram account, plan, payment or channel is created here.
CREATE SEQUENCE saas_web_principal_ids AS bigint
 MINVALUE 8000000000000000 MAXVALUE 8999999999999999 NO CYCLE;

CREATE TABLE saas_web_invites (
 id uuid PRIMARY KEY,
 owner_id uuid NOT NULL REFERENCES saas_admins(id),
 label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 80),
 token_digest text UNIQUE CHECK(token_digest ~ '^[a-f0-9]{64}$'),
 issued_at timestamptz NOT NULL DEFAULT now(),
 claim_until timestamptz NOT NULL,
 valid_until timestamptz NOT NULL,
 claimed_at timestamptz, revoked_at timestamptz,
 user_id text UNIQUE CHECK (user_id ~ '^8[0-9]{15}$'),
 tenant_id text UNIQUE,
 login_name text UNIQUE CHECK (login_name ~ '^[a-z0-9_][a-z0-9_.-]{3,47}$'),
 password_hash text,
 session_digest text UNIQUE CHECK(session_digest ~ '^[a-f0-9]{64}$'),
 session_until timestamptz,
 FOREIGN KEY(tenant_id,user_id) REFERENCES saas_members(tenant_id,user_id),
 CHECK(issued_at < claim_until AND claim_until <= valid_until),
 CHECK((session_digest IS NULL) = (session_until IS NULL)),
 CHECK(session_until IS NULL OR session_until <= valid_until),
 CHECK((claimed_at IS NULL AND user_id IS NULL AND tenant_id IS NULL AND login_name IS NULL AND password_hash IS NULL AND session_digest IS NULL)
    OR (claimed_at IS NOT NULL AND token_digest IS NULL AND user_id IS NOT NULL AND tenant_id IS NOT NULL AND login_name IS NOT NULL)),
 CHECK(revoked_at IS NULL OR (token_digest IS NULL AND password_hash IS NULL AND session_digest IS NULL))
);
CREATE INDEX saas_web_invites_issued ON saas_web_invites(issued_at DESC,id);
CREATE INDEX saas_web_invites_expiry ON saas_web_invites(valid_until) WHERE revoked_at IS NULL;

-- This brief exists before the verified-channel workflow. Never feed it into a job.
CREATE TABLE saas_channel_briefs (
 tenant_id text PRIMARY KEY REFERENCES saas_tenants(id),
 revision integer NOT NULL CHECK(revision>0),
 sealed_content text NOT NULL CHECK(length(sealed_content) BETWEEN 30 AND 100000),
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE saas_channel_briefs ENABLE ROW LEVEL SECURITY;
ALTER TABLE saas_channel_briefs FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON saas_channel_briefs USING (tenant_id=nullif(current_setting('app.tenant_id',true),''))
 WITH CHECK(tenant_id=nullif(current_setting('app.tenant_id',true),''));
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='sendpost_app') THEN
  REVOKE ALL ON saas_web_invites,saas_channel_briefs FROM sendpost_app;
  GRANT SELECT, INSERT ON saas_web_invites,saas_channel_briefs TO sendpost_app;
  GRANT UPDATE(token_digest,claimed_at,revoked_at,user_id,tenant_id,login_name,password_hash,session_digest,session_until)
    ON saas_web_invites TO sendpost_app;
  GRANT UPDATE(revision,sealed_content,updated_at) ON saas_channel_briefs TO sendpost_app;
  GRANT USAGE ON SEQUENCE saas_web_principal_ids TO sendpost_app;
 END IF;
END $$;
