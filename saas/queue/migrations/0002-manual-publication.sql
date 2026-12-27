-- Separate release admission prevents legacy staged jobs or a stale flag from sending.
CREATE TABLE saas_manual_publication_admission (
 singleton smallint PRIMARY KEY CHECK(singleton=1),
 revision integer NOT NULL CHECK(revision>=0),
 enabled boolean NOT NULL DEFAULT false,
 bot_id text,
 bot_revision integer,
 bot_epoch text,
 CHECK((enabled AND bot_id ~ '^[1-9][0-9]{4,15}$' AND bot_revision>0 AND bot_epoch ~ '^[0-9]+(\.[0-9]+)?$' AND bot_id IS NOT NULL AND bot_revision IS NOT NULL AND bot_epoch IS NOT NULL) OR
       (NOT enabled AND bot_id IS NULL AND bot_revision IS NULL AND bot_epoch IS NULL))
);
INSERT INTO saas_manual_publication_admission(singleton,revision,enabled) VALUES(1,0,false);
ALTER TABLE saas_queue_jobs ADD COLUMN publication_revision integer CHECK(publication_revision>0 AND mode='manual');
REVOKE ALL ON saas_manual_publication_admission FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='sendpost_app') THEN
  REVOKE ALL ON saas_manual_publication_admission FROM sendpost_app;
  GRANT SELECT, UPDATE ON saas_manual_publication_admission TO sendpost_app;
 END IF;
END $$;
