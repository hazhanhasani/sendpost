-- Internal verified Telegram receipt inbox. Not a customer-facing table or payment provider.
CREATE TABLE IF NOT EXISTS billing_receipt_inbox (
 bot_id text NOT NULL CHECK(bot_id ~ '^[1-9][0-9]{0,15}$'),
 update_id bigint NOT NULL CHECK(update_id>=0),
 kind text NOT NULL CHECK(kind IN ('successful_payment','refunded_payment')),
 payer_id text CHECK(payer_id ~ '^[1-9][0-9]{0,15}$'),
 currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
 amount bigint NOT NULL CHECK(amount>0 AND amount<=9007199254740991),
 invoice_payload text NOT NULL CHECK(octet_length(invoice_payload) BETWEEN 1 AND 128),
 charge_id text NOT NULL CHECK(char_length(charge_id) BETWEEN 1 AND 128),
 recurring boolean NOT NULL,
 receipt_hash text NOT NULL CHECK(receipt_hash ~ '^[a-f0-9]{64}$'),
 state text NOT NULL CHECK(state IN ('pending','processing','applied','review')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 20),
 received_at timestamptz NOT NULL,
 next_attempt_at timestamptz,
 lease_token uuid,lease_until timestamptz,
 finished_at timestamptz,
 last_error_code text CHECK(last_error_code IN ('UNSUPPORTED_RECURRING','UNSUPPORTED_RECEIPT','BILLING_REJECTED','RECOVERY_LIMIT','RECONCILIATION_RETRY')),
 PRIMARY KEY(bot_id,update_id),
 CHECK((kind='successful_payment' AND payer_id IS NOT NULL) OR (kind='refunded_payment' AND payer_id IS NULL AND NOT recurring)),
 CHECK((state='pending' AND next_attempt_at IS NOT NULL AND lease_token IS NULL AND lease_until IS NULL AND finished_at IS NULL) OR (state='processing' AND next_attempt_at IS NULL AND lease_token IS NOT NULL AND lease_until IS NOT NULL AND finished_at IS NULL) OR (state IN ('applied','review') AND next_attempt_at IS NULL AND lease_token IS NULL AND lease_until IS NULL AND finished_at IS NOT NULL)),
 CHECK(state<>'applied' OR last_error_code IS NULL)
);
CREATE INDEX IF NOT EXISTS billing_receipt_inbox_pending_idx ON billing_receipt_inbox(bot_id,next_attempt_at,update_id) WHERE state='pending';
CREATE INDEX IF NOT EXISTS billing_receipt_inbox_lease_idx ON billing_receipt_inbox(bot_id,lease_until,update_id) WHERE state='processing';
CREATE OR REPLACE FUNCTION billing_enforce_receipt_identity() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Verified receipt history is immutable'; END IF;
 IF (to_jsonb(NEW)-ARRAY['state','attempts','next_attempt_at','lease_token','lease_until','finished_at','last_error_code'])<>(to_jsonb(OLD)-ARRAY['state','attempts','next_attempt_at','lease_token','lease_until','finished_at','last_error_code']) OR OLD.state IN ('applied','review') OR NEW.attempts<OLD.attempts THEN RAISE EXCEPTION 'Verified receipt identity is immutable'; END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS billing_receipt_inbox_identity ON billing_receipt_inbox;
CREATE TRIGGER billing_receipt_inbox_identity BEFORE UPDATE OR DELETE ON billing_receipt_inbox FOR EACH ROW EXECUTE FUNCTION billing_enforce_receipt_identity();
