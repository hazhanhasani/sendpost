#!/bin/bash
# Host-only. Untrusted API requests can ask for ONE fixed backup, never supply arguments.
set -euo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
[[ "$(id -u)" == 0 && "$#" == 1 && ( "$1" == rehearsal || "$1" == scheduled ) ]] || exit 2
mode=$1
pg=sendpost-subscription-staging-postgres-1
root=/opt/sendpost-subscription-private
key="$root/upgrade_backup_key"
dir="$root/verified-snapshots"
[[ ! -L "$root" && "$(stat -c %u:%a "$root")" == 0:700 && -f "$key" && ! -L "$key" ]]
[[ "$(stat -c %u:%a:%h "$key")" =~ ^0:(400|600):1$ && "$(wc -c < "$key")" == 65 ]]
grep -Eq '^[0-9a-f]{64}$' "$key"
exec 8>/run/lock/sendpost-subscription-staging-upgrade.lock
flock -n 8 || { [[ "$mode" == scheduled ]] && exit 0; exit 1; }
[[ "$(docker inspect -f '{{.State.Health.Status}}' "$pg")" == healthy ]]
[[ "$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' "$pg")" == sendpost-subscription-staging ]]
image="$(docker inspect -f '{{.Image}}' "$pg")"
[[ "$image" =~ ^sha256:[a-f0-9]{64}$ ]]
live() { docker exec "$pg" psql -X -U sendpost_bootstrap -d sendpost -v ON_ERROR_STOP=1 -Atq -c "$1"; }
if [[ "$mode" == scheduled ]]; then
 due="$(live "SELECT (last_attempt IS NULL OR last_attempt<now()-interval '1 hour') AND (requested_at IS NOT NULL OR last_success IS NULL OR last_success<now()-interval '24 hours') FROM saas_backup_status WHERE singleton")"
 [[ "$due" == t ]] || exit 0
 live "UPDATE saas_backup_status SET state='checking',last_attempt=now(),requested_at=NULL WHERE singleton"
fi
scratch=''
work=''
done_ok=0
cleanup() {
 rc=$?
 trap - EXIT
 if [[ "$scratch" =~ ^[0-9a-f]{64}$ ]]; then docker rm -fv "$scratch" >/dev/null || rc=1; fi
 if [[ -n "$work" && "$work" == "$root"/.snapshot.* ]]; then rm -rf -- "$work"; fi
 if [[ "$mode" == scheduled && "$done_ok" == 0 ]]; then
  live "UPDATE saas_backup_status SET state='failed' WHERE singleton" || true
 fi
 exit "$rc"
}
trap cleanup EXIT
trap 'echo "Snapshot check failed on line $LINENO" >&2' ERR
if [[ ! -e "$dir" && ! -L "$dir" ]]; then mkdir -m 700 "$dir"; fi
[[ -d "$dir" && ! -L "$dir" && "$(stat -c %u:%a "$dir")" == 0:700 ]]
[[ "$(df --output=avail -k "$dir" | tail -1)" -gt 2097152 ]]
work="$(mktemp -d "$root/.snapshot.XXXXXXXX")"
mkdir -m 700 "$work/gpg"
if [[ "$mode" == rehearsal ]]; then
 cat > "$work/reviewed.sql"
 [[ -s "$work/reviewed.sql" ]]
fi
gpgcmd=(gpg --no-options --homedir "$work/gpg" --batch --pinentry-mode loopback --passphrase-file "$key")
docker exec "$pg" pg_dump -U sendpost_bootstrap -d sendpost -Fc |
 "${gpgcmd[@]}" --symmetric --cipher-algo AES256 --compress-algo none --output "$work/backup.gpg"
[[ -s "$work/backup.gpg" ]]
chmod 0400 "$work/backup.gpg"
b="$dir/$(date -u +%Y%m%dT%H%M%SZ)-$mode.dump.gpg"
ln "$work/backup.gpg" "$b"
sha256sum "$b" > "$b.sha256"
sha256sum -c "$b.sha256" >/dev/null
# Native image of the existing cluster. All restored bytes stay in a private tmpfs.
scratch="$(docker run -d --pull=never --network none --memory 512m --cpus .60 --pids-limit 90 \
 --tmpfs /var/lib/postgresql/data:rw,nosuid,nodev,size=280m --log-driver none \
 -e POSTGRES_USER=sendpost_bootstrap -e POSTGRES_DB=sendpost -e POSTGRES_HOST_AUTH_METHOD=trust \
 "$image" postgres -c listen_addresses='' -c shared_buffers=32MB -c log_statement=none)"
[[ "$scratch" =~ ^[0-9a-f]{64}$ && "$(docker inspect -f '{{.HostConfig.NetworkMode}}' "$scratch")" == none ]]
[[ "$(docker inspect -f '{{index .HostConfig.Tmpfs "/var/lib/postgresql/data"}}' "$scratch")" == *size=280m* ]]
for attempt in $(seq 1 50);do
 if docker exec "$scratch" sh -ec 'test "$(cat /proc/1/comm)" = postgres && pg_isready -q -U sendpost_bootstrap -d sendpost';then break;fi
 sleep 1
done
copydb() { docker exec -i "$scratch" psql -X -U sendpost_bootstrap -d sendpost -v ON_ERROR_STOP=1 -Atq "$@"; }
copydb -c 'CREATE ROLE sendpost_migrator; CREATE ROLE sendpost_app NOSUPERUSER NOBYPASSRLS; GRANT USAGE,CREATE ON SCHEMA public TO sendpost_migrator; GRANT USAGE ON SCHEMA public TO sendpost_app'
"${gpgcmd[@]}" --decrypt "$b" | docker exec -i "$scratch" pg_restore -U sendpost_bootstrap -d sendpost --exit-on-error --single-transaction 2>"$work/restore-errors"
ledger='SELECT name,sha256 FROM saas_migrations ORDER BY name'
live "$ledger" > "$work/live"
copydb -c "$ledger" > "$work/restored"
cmp -s "$work/live" "$work/restored"
[[ -s "$work/live" ]]
copydb -c "SET ROLE sendpost_app; SELECT count(*) FROM saas_admins; SELECT count(*) FROM billing_orders; SELECT count(*) FROM saas_jobs;" >/dev/null
if [[ "$mode" == rehearsal ]];then
 # The caller sends only reviewed additive DDL. It cannot reach the source database.
 { printf 'BEGIN; SET LOCAL ROLE sendpost_migrator;\n'; cat "$work/reviewed.sql"; printf '\nCOMMIT;\n'; } | copydb >"$work/migration-output"
 copydb -c "SET ROLE sendpost_app; SELECT count(*) FROM saas_admins; SELECT count(*) FROM billing_orders; SELECT count(*) FROM saas_web_invites; SELECT count(*) FROM saas_channel_briefs; SELECT count(*) FROM billing_invoice_intents; SELECT count(*) FROM billing_plan_templates; SELECT count(*) FROM saas_backup_status" >/dev/null
else
 live "UPDATE saas_backup_status SET state='verified',last_success=now() WHERE singleton"
 # Rotate only these scheduled files, only after an independently verified new restore.
 find "$dir" -maxdepth 1 -type f -name '????????T??????Z-scheduled.dump.gpg*' -mtime +14 -delete
fi
done_ok=1
printf 'Encrypted snapshot restored in isolated PostgreSQL. Ledger and application role checks passed (%s).\n' "$mode"
