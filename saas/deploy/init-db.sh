#!/bin/sh
# Only runs at first initialization of an empty dedicated SaaS pgdata volume.
set -eu
for secret in db_app_password db_migrator_password; do
  grep -Eq '^[0-9a-f]{64}$' "/run/secrets/$secret" || {
    echo 'Invalid database role secret' >&2
    exit 1
  }
done
# Read passwords client-side from files; no secret values in process arguments.
# The SQL variable literal quoting prevents interpolation-based SQL injection.
psql -X --set=ON_ERROR_STOP=1 --username="$POSTGRES_USER" --dbname="$POSTGRES_DB" <<'SQL'
\set app_password `cat /run/secrets/db_app_password`
\set migrator_password `cat /run/secrets/db_migrator_password`
CREATE ROLE sendpost_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD :'migrator_password';
CREATE ROLE sendpost_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD :'app_password';
REVOKE ALL ON DATABASE sendpost FROM PUBLIC;
GRANT CONNECT ON DATABASE sendpost TO sendpost_app, sendpost_migrator;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO sendpost_migrator;
GRANT USAGE ON SCHEMA public TO sendpost_app;
ALTER DEFAULT PRIVILEGES FOR ROLE sendpost_migrator IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO sendpost_app;
ALTER DEFAULT PRIVILEGES FOR ROLE sendpost_migrator IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO sendpost_app;
ALTER DEFAULT PRIVILEGES FOR ROLE sendpost_migrator IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
SQL
