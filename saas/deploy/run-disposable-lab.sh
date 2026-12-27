#!/bin/bash
# Real integration/load/restore test; only on a dedicated disposable Docker host/CI.
set -euo pipefail
umask 077
[[ "${SAAS_LAB_ACK:-}" == isolated-test-environment ]] || {
 echo 'Refused: explicitly acknowledge isolated test environment' >&2; exit 1;
}
[[ "$#" -le 2 ]] || exit 1
count="${1:-48}"; concurrent="${2:-4}"
[[ "$count" =~ ^[0-9]+$ && "$concurrent" =~ ^[0-9]+$ ]] || exit 1
((10#$count>=6 && 10#$count<=120 && 10#$concurrent>=1 && 10#$concurrent<=8 && 10#$concurrent<=10#$count)) || exit 1
root="$(realpath "$(dirname "$0")/../..")"
cd "$root"
[[ -f saas/package-lock.json ]]
# Refuse the actual VPS/current staging host even though the lab uses a unique project.
docker info >/dev/null
if docker ps -a --format '{{.Names}}' | grep -Eq '^(sendpost-engine($|-)|sendpost-panel($|-)|sendpost-caddy($|-)|sendpost-subscription-staging($|-))'; then
 echo 'Refused: existing SendPost runtime detected on this Docker host' >&2; exit 1
fi
id="$(openssl rand -hex 6)"; project="sendpost-saas-lab-$id"
[[ "$project" =~ ^sendpost-saas-lab-[a-f0-9]{12}$ ]]
containers=$(docker ps -aq --filter label=com.docker.compose.project="$project")
volumes=$(docker volume ls -q --filter label=com.docker.compose.project="$project")
networks=$(docker network ls -q --filter label=com.docker.compose.project="$project")
[[ -z "$containers" && -z "$volumes" && -z "$networks" ]]
work="$(mktemp -d)"; armed=0
trap 'rm -rf -- "$work"' EXIT
# Generate synthetic keys only and mount them solely into this new lab project.
install -d -m 0700 "$work/private" "$work/gpg"
for k in db_bootstrap_password db_migrator_password db_app_password redis_password session_secret saas_master_key; do
 openssl rand -hex 32 > "$work/private/$k"
done
: > "$work/private/customer_bot_token"; : > "$work/private/customer_webhook_secret"
chmod 0444 "$work/private"/*
openssl rand -hex 32 > "$work/backup-key"
install -m 0644 saas/deploy/init-db.sh "$work/init-db.sh"
install -m 0644 saas/deploy/redis-start.sh "$work/redis-start.sh"
export SAAS_IMAGE_TAG="lab-$id" SAAS_SECRETS_DIR="$work/private" SAAS_LAB_ID="$id"
export SAAS_PUBLIC_ORIGIN= SAAS_LEGACY_BOT_ID= SAAS_PUBLISH_ENABLED=false SAAS_BILLING_ENABLED=false
export LAB_INIT="$work/init-db.sh" LAB_REDIS="$work/redis-start.sh"
# Compose v2.24+ supports !reset; assert the rendered data before creating anything.
cat > "$work/override.yml" <<'YAML'
services:
  api:
    image: sendpost-subscription-lab:${SAAS_LAB_ID}
    ports: !reset []
    environment:
      SAAS_LAB_ID: "${SAAS_LAB_ID}"
  worker:
    image: sendpost-subscription-lab:${SAAS_LAB_ID}
    environment:
      SAAS_LAB_ID: "${SAAS_LAB_ID}"
  migrate:
    image: sendpost-subscription-lab:${SAAS_LAB_ID}
    environment:
      SAAS_LAB_ID: "${SAAS_LAB_ID}"
  postgres:
    volumes:
      - "${LAB_INIT}:/docker-entrypoint-initdb.d/10-roles.sh:ro"
  redis:
    volumes:
      - "${LAB_REDIS}:/redis-start.sh:ro"
networks:
  ingress:
    internal: true
YAML
compose(){ docker compose -p "$project" -f "$root/saas/deploy/compose.yml" -f "$work/override.yml" "$@"; }
cleanup(){
 rc=$?;trap - EXIT
 if [[ "$armed" == 1 ]]; then
  # Only the fresh, verified disposable project; never remove existing runtime resources.
  if ! compose --profile maintenance down --volumes; then
   echo 'Lab cleanup failed; inspect only this generated project:' "$project" >&2
   rc=1
  else
   # Only this newly generated lab image tag; shared image layers remain managed by Docker.
   docker image rm "sendpost-subscription-lab:$id" >/dev/null 2>&1 || true
  fi
 fi
 rm -rf -- "$work"
 exit "$rc"
}
trap cleanup EXIT
compose --profile maintenance config --format json > "$work/config.json"
python3 saas/deploy/lab-guard.py "$project" "$root" "$work" < "$work/config.json"
armed=1
compose build api
compose up -d --wait --wait-timeout 120 postgres redis
compose --profile maintenance run --rm --no-deps migrate
compose --profile maintenance run --rm --no-deps migrate
compose up -d --wait --wait-timeout 120 --no-deps api worker
# Exact app role, genuine RLS and synthetic fixtures. No production DB connection.
compose exec -T api node deploy/lab-rls.mjs seed
compose exec -T api node deploy/lab-load.mjs "$count" "$concurrent"
# Backup actual disposable database using temporary key, no plaintext archive.
compose exec -T postgres pg_dump -U sendpost_bootstrap -d sendpost -Fc \
 | gpg --no-options --homedir "$work/gpg" --batch --yes --pinentry-mode loopback \
    --passphrase-file "$work/backup-key" --symmetric --cipher-algo AES256 --compress-algo none --output "$work/lab.dump.gpg"
[[ -s "$work/lab.dump.gpg" ]]
gpg --no-options --homedir "$work/gpg" --batch --pinentry-mode loopback --passphrase-file "$work/backup-key" --decrypt "$work/lab.dump.gpg" \
 | compose exec -T postgres sh -ec 'pg_restore --list >/dev/null; cat >/dev/null'
# Restore only into a NEW database inside the disposable PostgreSQL container.
[[ "$(compose exec -T postgres psql -X -U sendpost_bootstrap -d postgres -Atc "SELECT count(*) FROM pg_database WHERE datname='sendpost_lab_restore'")" == 0 ]]
compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U sendpost_bootstrap -d postgres -c 'CREATE DATABASE sendpost_lab_restore' >/dev/null
compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U sendpost_bootstrap -d postgres -c 'REVOKE ALL ON DATABASE sendpost_lab_restore FROM PUBLIC; GRANT CONNECT ON DATABASE sendpost_lab_restore TO sendpost_app, sendpost_migrator' >/dev/null
gpg --no-options --homedir "$work/gpg" --batch --pinentry-mode loopback --passphrase-file "$work/backup-key" --decrypt "$work/lab.dump.gpg" \
 | compose exec -T postgres pg_restore --exit-on-error -U sendpost_bootstrap -d sendpost_lab_restore
# Check exact migration ledgers and actual restored non-owner RLS behavior.
for db in sendpost sendpost_lab_restore; do
 compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U sendpost_bootstrap -d "$db" -At -F $'\t' \
   -c 'SELECT name, sha256 FROM saas_migrations ORDER BY name' > "$work/$db.ledger"
done
cmp -s "$work/sendpost.ledger" "$work/sendpost_lab_restore.ledger"
compose exec -T api node deploy/lab-rls.mjs verify sendpost_lab_restore
echo 'Encrypted backup restored and ledger/tenant boundaries verified in disposable database'
# Dependency loss and app restart only within the unique guarded lab project.
compose stop redis
compose exec -T api node deploy/lab-load.mjs unready
compose up -d --wait --wait-timeout 120 --no-recreate redis
compose restart api worker
compose up -d --wait --wait-timeout 120 --no-deps --no-recreate api worker
compose exec -T api node deploy/lab-rls.mjs verify
compose exec -T api node deploy/lab-load.mjs "$count" "$concurrent"
echo 'Disposable integration lab passed; cleaning synthetic database and containers only'
