-- Default-off owner admission. A legacy feature flag alone is insufficient.
CREATE TABLE saas_source_runtime (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 certified_by uuid REFERENCES saas_admins(id),
 certified_at timestamptz,
 certified_until timestamptz,
 last_success_at timestamptz,
 fetch_window_at timestamptz NOT NULL DEFAULT date_trunc('minute',now()),
 fetch_window_count integer NOT NULL DEFAULT 0 CHECK(fetch_window_count BETWEEN 0 AND 4),
 CHECK((certified_by IS NULL AND certified_at IS NULL AND certified_until IS NULL) OR
       (certified_by IS NOT NULL AND certified_at IS NOT NULL AND certified_until>certified_at))
);
INSERT INTO saas_source_runtime(singleton) VALUES(true);
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='sendpost_app') THEN
  REVOKE ALL ON saas_source_runtime FROM sendpost_app;
  GRANT SELECT,UPDATE(revision,certified_by,certified_at,certified_until,last_success_at,fetch_window_at,fetch_window_count) ON saas_source_runtime TO sendpost_app;
 END IF;
END $$;
