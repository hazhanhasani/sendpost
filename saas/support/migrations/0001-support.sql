-- Additive, tenant-scoped ticket messages and in-app notification delivery state.
ALTER TABLE saas_support_tickets ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE saas_support_tickets ADD COLUMN IF NOT EXISTS closed_at timestamptz;
CREATE TABLE IF NOT EXISTS saas_support_messages(
 tenant_id text NOT NULL,ticket_id text NOT NULL,id uuid NOT NULL,
 author_kind text NOT NULL CHECK(author_kind IN ('customer','admin')),
 author_id text NOT NULL,body text NOT NULL CHECK(char_length(body) BETWEEN 1 AND 2000),
 created_at timestamptz NOT NULL,
 PRIMARY KEY(tenant_id,id),FOREIGN KEY(tenant_id,ticket_id) REFERENCES saas_support_tickets(tenant_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS saas_support_messages_ticket ON saas_support_messages(tenant_id,ticket_id,created_at,id);
CREATE TABLE IF NOT EXISTS saas_customer_notifications(
 tenant_id text NOT NULL,recipient_id text NOT NULL,id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('support_reply','support_closed')),
 target_id text NOT NULL,created_at timestamptz NOT NULL,read_at timestamptz,
 PRIMARY KEY(tenant_id,id),FOREIGN KEY(tenant_id,recipient_id) REFERENCES saas_members(tenant_id,user_id) ON DELETE CASCADE,
 CHECK(read_at IS NULL OR read_at>=created_at)
);
CREATE INDEX IF NOT EXISTS saas_customer_notifications_recipient ON saas_customer_notifications(tenant_id,recipient_id,created_at DESC);
DO $$ DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['saas_support_messages','saas_customer_notifications'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY tenant_scope ON %I USING (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')) WITH CHECK (tenant_id=nullif(current_setting(''app.tenant_id'',true),''''))',t);
 END LOOP;
END $$;
