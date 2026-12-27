-- Apply after support, queue and billing migrations. Existing support rows/inserts preserved.
ALTER TABLE saas_customer_notifications ADD COLUMN IF NOT EXISTS details jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE saas_customer_notifications ADD COLUMN IF NOT EXISTS dedup_key text;
ALTER TABLE saas_customer_notifications DROP CONSTRAINT IF EXISTS saas_customer_notifications_kind_check;
ALTER TABLE saas_customer_notifications ADD CONSTRAINT saas_customer_notifications_kind_check CHECK(kind IN ('support_reply','support_closed','subscription_expiring','subscription_expired','quota_near','quota_exhausted','payment_confirmed','payment_refunded'));
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='saas_notification_details_check' AND conrelid='saas_customer_notifications'::regclass) THEN
 ALTER TABLE saas_customer_notifications ADD CONSTRAINT saas_notification_details_check CHECK(jsonb_typeof(details)='object' AND (dedup_key IS NULL OR length(dedup_key) BETWEEN 1 AND 160) AND (kind IN ('support_reply','support_closed') OR dedup_key IS NOT NULL));
 END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS saas_notification_dedup_idx ON saas_customer_notifications(tenant_id,recipient_id,dedup_key) WHERE dedup_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS saas_notification_unread_idx ON saas_customer_notifications(tenant_id,recipient_id,created_at DESC) WHERE read_at IS NULL;
CREATE TABLE IF NOT EXISTS saas_notification_preferences (
 tenant_id text NOT NULL,recipient_id text NOT NULL,
 subscription_expiry boolean NOT NULL DEFAULT true,
 quota_usage boolean NOT NULL DEFAULT true,
 payment_events boolean NOT NULL DEFAULT true,
 updated_at timestamptz NOT NULL,
 PRIMARY KEY(tenant_id,recipient_id),FOREIGN KEY(tenant_id,recipient_id) REFERENCES saas_members(tenant_id,user_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS saas_notification_sweep_state (
 id text PRIMARY KEY CHECK(id='customer-notifications'),last_tenant_id text
);
CREATE TABLE IF NOT EXISTS saas_notification_recipient_cursor (
 tenant_id text PRIMARY KEY REFERENCES saas_tenants(id) ON DELETE CASCADE,last_recipient_id text
);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['saas_notification_preferences','saas_notification_recipient_cursor'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname=current_schema() AND tablename=t AND policyname='tenant_scope') THEN
   EXECUTE format('CREATE POLICY tenant_scope ON %I USING (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')) WITH CHECK (tenant_id=nullif(current_setting(''app.tenant_id'',true),''''))',t);
  END IF;
 END LOOP;
END $$;
CREATE INDEX IF NOT EXISTS billing_payments_tenant_paid_notice_idx ON billing_payments(tenant_id,paid_at);
CREATE INDEX IF NOT EXISTS billing_payments_tenant_refund_notice_idx ON billing_payments(tenant_id,refunded_at) WHERE refunded_at IS NOT NULL;
