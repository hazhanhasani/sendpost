-- Only an authenticated owner with a current bot revision and priced XTR plan may authorize Stars.
CREATE TABLE billing_stars_admission(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 generation integer NOT NULL DEFAULT 0 CHECK(generation>=0),
 bot_id text, config_revision integer,
 CHECK((bot_id IS NULL)=(config_revision IS NULL)), CHECK(config_revision IS NULL OR config_revision>0)
);
INSERT INTO billing_stars_admission(singleton) VALUES(true);
CREATE TABLE billing_stars_invoices(
 order_id uuid PRIMARY KEY REFERENCES billing_invoice_intents(order_id),
 bot_id text NOT NULL CHECK(bot_id ~ '^[1-9][0-9]{4,15}$'), config_revision integer NOT NULL CHECK(config_revision>0),
 generation integer NOT NULL CHECK(generation>0),
 body jsonb,
 state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','sending','sent','failed','uncertain')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
 due_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK((state IN ('queued','sending'))=(body IS NOT NULL))
);
CREATE INDEX billing_stars_due ON billing_stars_invoices(due_at) WHERE state='queued';
CREATE FUNCTION billing_stars_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.bot_id IS DISTINCT FROM OLD.bot_id OR NEW.config_revision IS DISTINCT FROM OLD.config_revision OR NEW.generation IS DISTINCT FROM OLD.generation OR NEW.order_id IS DISTINCT FROM OLD.order_id THEN
  RAISE EXCEPTION 'immutable_stars_invoice';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER billing_stars_keep_binding BEFORE UPDATE ON billing_stars_invoices FOR EACH ROW EXECUTE FUNCTION billing_stars_immutable();
REVOKE ALL ON billing_stars_admission,billing_stars_invoices FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='sendpost_app') THEN
  REVOKE ALL ON billing_stars_admission,billing_stars_invoices FROM sendpost_app;
  GRANT SELECT,UPDATE(generation,bot_id,config_revision) ON billing_stars_admission TO sendpost_app;
  GRANT SELECT,INSERT,UPDATE(body,state,attempts,due_at,updated_at) ON billing_stars_invoices TO sendpost_app;
 END IF;
END $$;
