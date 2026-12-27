-- An authenticated Telegram checkout starts from a version previously shown in the wizard.
-- Retries must resolve the same order even after plan rotation.
CREATE TABLE billing_invoice_intents (
 tenant_id text NOT NULL,
 payer_id text NOT NULL,
 request_id text NOT NULL CHECK(request_id ~ '^[0-9]{1,16}$'),
 channel_id text NOT NULL CHECK(channel_id ~ '^-100[0-9]{1,13}$'),
 order_id uuid NOT NULL UNIQUE,
 PRIMARY KEY(tenant_id,payer_id,request_id),
 FOREIGN KEY(order_id,tenant_id,payer_id) REFERENCES billing_orders(id,tenant_id,payer_id)
);
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='sendpost_app') THEN
  REVOKE ALL ON billing_invoice_intents FROM sendpost_app;
  GRANT SELECT, INSERT ON billing_invoice_intents TO sendpost_app;
 END IF;
END $$;
