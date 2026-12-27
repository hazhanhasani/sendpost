-- New provider is blupal.top, not the unrelated bluepal.ir.
-- Preserve old immutable credentials and orders, but never send them to this provider.
ALTER TABLE billing_bluepal_credentials ADD COLUMN provider text NOT NULL DEFAULT 'bluepal.ir' CHECK(provider IN ('bluepal.ir','blupal.top'));
ALTER TABLE billing_bluepal_attempts ADD COLUMN provider text NOT NULL DEFAULT 'bluepal.ir' CHECK(provider IN ('bluepal.ir','blupal.top'));
ALTER TABLE billing_bluepal_attempts ADD COLUMN invoice_id text UNIQUE CHECK(invoice_id ~ '^[1-9][0-9]{0,15}$');
ALTER TABLE billing_bluepal_attempts ADD COLUMN payment_token text CHECK(payment_token ~ '^[A-Za-z0-9_-]{1,128}$');
ALTER TABLE billing_bluepal_attempts ADD COLUMN final_amount_rial integer CHECK(final_amount_rial BETWEEN 100000 AND 500000999);
ALTER TABLE billing_bluepal_attempts ADD COLUMN provider_transaction_id text UNIQUE CHECK(provider_transaction_id ~ '^[1-9][0-9]{0,15}$');
ALTER TABLE billing_bluepal_attempts ADD COLUMN webhook_received_at timestamptz;
ALTER TABLE billing_bluepal_attempts ADD CONSTRAINT billing_bluepal_provider_binding CHECK(
(provider='bluepal.ir' AND invoice_id IS NULL AND payment_token IS NULL AND final_amount_rial IS NULL AND provider_transaction_id IS NULL AND webhook_received_at IS NULL)
OR (provider='blupal.top' AND track_id IS NULL AND (
(invoice_id IS NULL AND payment_token IS NULL AND final_amount_rial IS NULL)
OR (invoice_id IS NOT NULL AND payment_token IS NOT NULL AND final_amount_rial IS NOT NULL AND final_amount_rial>=100000))
AND (state<>'verified' OR provider_transaction_id IS NOT NULL)));
ALTER TABLE billing_bluepal_credentials ADD UNIQUE(revision,provider);
ALTER TABLE billing_bluepal_attempts ADD CONSTRAINT billing_bluepal_same_provider FOREIGN KEY(credential_revision,provider) REFERENCES billing_bluepal_credentials(revision,provider);
-- Receipt identifiers and exact final amount may be filled once, never edited.
CREATE FUNCTION billing_blupal_immutable_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.provider='blupal.top' AND (
 (OLD.invoice_id IS NOT NULL AND NEW.invoice_id IS DISTINCT FROM OLD.invoice_id) OR
 (OLD.payment_token IS NOT NULL AND NEW.payment_token IS DISTINCT FROM OLD.payment_token) OR
 (OLD.final_amount_rial IS NOT NULL AND NEW.final_amount_rial IS DISTINCT FROM OLD.final_amount_rial) OR
 (OLD.provider_transaction_id IS NOT NULL AND NEW.provider_transaction_id IS DISTINCT FROM OLD.provider_transaction_id)
 ) THEN RAISE EXCEPTION 'immutable_blupal_receipt'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER billing_blupal_immutable_receipt BEFORE UPDATE ON billing_bluepal_attempts FOR EACH ROW EXECUTE FUNCTION billing_blupal_immutable_receipt();
CREATE INDEX billing_blupal_due ON billing_bluepal_attempts(next_check_at,created_at) WHERE provider='blupal.top' AND state='pending';
-- Actual checkout admission requires owner-controlled activation, not just a key.
CREATE TABLE billing_blupal_admission(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 sandbox_revision uuid REFERENCES billing_bluepal_credentials(revision),
 sandbox_verified_at timestamptz,
 active_revision uuid REFERENCES billing_bluepal_credentials(revision),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK((sandbox_revision IS NULL)=(sandbox_verified_at IS NULL))
);
INSERT INTO billing_blupal_admission(singleton) VALUES(true);
REVOKE ALL ON billing_blupal_admission FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='sendpost_app') THEN
  GRANT SELECT ON billing_blupal_admission TO sendpost_app;
  GRANT UPDATE(sandbox_revision,sandbox_verified_at,active_revision,updated_at) ON billing_blupal_admission TO sendpost_app;
  GRANT UPDATE(invoice_id,payment_token,final_amount_rial,provider_transaction_id,webhook_received_at) ON billing_bluepal_attempts TO sendpost_app;
 END IF;
END $$;
