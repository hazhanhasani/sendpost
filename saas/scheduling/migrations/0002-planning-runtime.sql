-- Owner-gated proposal planner. Runtime status and cursor are global,
-- tenant calendars remain FORCE-RLS scoped. No publication or paid work.
CREATE TABLE saas_schedule_runtime (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 enabled boolean NOT NULL DEFAULT false,
 revision int NOT NULL DEFAULT 0 CHECK(revision>=0),
 updated_by uuid REFERENCES saas_admins(id),updated_at timestamptz NOT NULL DEFAULT now(),
 last_tenant_id text,last_batch_at timestamptz
);
INSERT INTO saas_schedule_runtime(singleton) VALUES(true);
REVOKE ALL ON saas_schedule_runtime FROM PUBLIC;
ALTER TABLE saas_schedule_days ADD COLUMN planning_revision int NOT NULL DEFAULT 0 CHECK(planning_revision>=0);
-- Old staged rows have no verified historical channel mode; leave it NULL.
ALTER TABLE saas_schedule_slots ADD COLUMN publication_mode text CHECK(publication_mode IN ('draft','approval','automatic'));
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='sendpost_app') THEN
  REVOKE ALL ON saas_schedule_runtime FROM sendpost_app;
  GRANT SELECT ON saas_schedule_runtime TO sendpost_app;
  GRANT UPDATE(enabled,revision,updated_by,updated_at,last_tenant_id,last_batch_at) ON saas_schedule_runtime TO sendpost_app;
 END IF;
END $$;
