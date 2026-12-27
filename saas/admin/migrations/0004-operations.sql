-- Editable starting points only. No prices, paid rights or subscriptions.
CREATE TABLE billing_plan_templates (
 id text PRIMARY KEY CHECK(id ~ '^[a-z0-9_-]{1,64}$'),
 name text NOT NULL CHECK(char_length(name) BETWEEN 1 AND 128),
 channels integer CHECK(channels>0),
 posts integer CHECK(posts>0),
 post_types text[] NOT NULL CHECK(cardinality(post_types)>0),
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0)
);
INSERT INTO billing_plan_templates(id,name,channels,posts,post_types) VALUES
 ('basic','Basic',1,3,ARRAY['text','image']),
 ('plus','Plus',2,6,ARRAY['text','image','album']),
 ('pro','Pro',5,12,ARRAY['text','image','album']),
 ('business','Business',NULL,NULL,ARRAY['text','image','album']);
INSERT INTO saas_feature_flags(name,enabled) VALUES('customer_maintenance',false) ON CONFLICT DO NOTHING;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='sendpost_app') THEN
  REVOKE ALL ON billing_plan_templates FROM sendpost_app;
  GRANT SELECT,UPDATE(name,channels,posts,post_types,revision) ON billing_plan_templates TO sendpost_app;
 END IF;
END $$;

-- No command, path, key or arbitrary parameters are exchanged with the host.
CREATE TABLE saas_backup_status (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 requested_at timestamptz, last_attempt timestamptz, last_success timestamptz,
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','checking','verified','failed'))
);
INSERT INTO saas_backup_status(singleton) VALUES(true);
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='sendpost_app') THEN
  REVOKE ALL ON saas_backup_status FROM sendpost_app;
  GRANT SELECT,UPDATE(requested_at) ON saas_backup_status TO sendpost_app;
 END IF;
END $$;
