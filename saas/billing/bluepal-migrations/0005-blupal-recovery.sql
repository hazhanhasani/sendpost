-- The provider's live expiry may be null. A local checkout timeout is not
-- evidence that the remote invoice was canceled or cannot still be paid.
ALTER TABLE billing_bluepal_attempts ADD COLUMN provider_expires_at timestamptz;
ALTER TABLE billing_bluepal_attempts ADD CONSTRAINT billing_blupal_expiry_provider CHECK(provider='blupal.top' OR provider_expires_at IS NULL);
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='sendpost_app') THEN
  GRANT UPDATE(provider_expires_at) ON billing_bluepal_attempts TO sendpost_app;
 END IF;
END $$;
