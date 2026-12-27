CREATE TABLE IF NOT EXISTS saas_admin_enrollment_tokens (
 token_hash text PRIMARY KEY CHECK(token_hash ~ '^[a-f0-9]{64}$'),
 created_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL CHECK(expires_at>created_at AND expires_at<=created_at+interval '30 minutes'),
 consumed_at timestamptz
);
CREATE INDEX IF NOT EXISTS saas_admin_enrollment_exp_idx ON saas_admin_enrollment_tokens(expires_at);
ALTER TABLE saas_admin_auth_audit DROP CONSTRAINT IF EXISTS saas_admin_auth_audit_action_check;
ALTER TABLE saas_admin_auth_audit ADD CONSTRAINT saas_admin_auth_audit_action_check CHECK(action IN ('login_denied','login_rate_limited','login_success','bootstrap','enrollment_denied','enrollment_rate_limited','enrollment_token_issued'));
