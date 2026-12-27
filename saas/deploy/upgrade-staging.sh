#!/bin/bash
# Staging only. Invoke from a reviewed checkout of this script.
# Usage: sudo bash saas/deploy/upgrade-staging.sh REVIEWED_40_CHAR_SHA [private-additive-approval.json]
set -euo pipefail
umask 077
[[ "$(id -u)" == 0 ]] || { echo 'Root deployment identity required' >&2; exit 1; }
[[ "$#" -ge 1 && "$#" -le 2 ]] || exit 1
sha="$1"; [[ "$sha" =~ ^[0-9a-f]{40}$ ]] || exit 1
approval="${2:--}"
if [[ "$approval" != - ]]; then
  [[ "$approval" = /* && -f "$approval" && ! -L "$approval" && "$(stat -c '%u:%a' "$approval")" == 0:600 ]] || {
    echo 'Review approval must be a private root-owned file' >&2; exit 1;
  }
fi
guard="$(dirname "$(realpath "$0")")/upgrade-guard.py"
[[ -f "$guard" ]] || exit 1
project=sendpost-subscription-staging
api="$project-api-1"; worker="$project-worker-1"
pg="$project-postgres-1"; redis="$project-redis-1"
priv=/opt/sendpost-subscription-private
export SAAS_SECRETS_DIR="$priv" SAAS_PUBLISH_ENABLED=false SAAS_BILLING_ENABLED=false
[[ -d "$priv" && ! -L "$priv" && "$(stat -c '%u:%a' "$priv")" == 0:700 ]] || exit 1
# Check under the same lock as explicit secret provisioning: token must remain empty.
# A nonempty dedicated webhook secret is accepted only with its private rollback receipt.
exec 8>/run/lock/sendpost-subscription-staging-upgrade.lock
flock -n 8 || { echo 'Another upgrade is running' >&2; exit 1; }
PYTHONDONTWRITEBYTECODE=1 python3 "$(dirname "$guard")/webhook-secret-file.py" check >/dev/null
work="$(mktemp -d "$priv/.upgrade.XXXXXXXX")"
trap 'rm -rf -- "$work"' EXIT
oldtag=$(docker inspect -f '{{.Config.Image}}' "$api")
oldsha="${oldtag#sendpost-subscription:}"
[[ "$oldsha" =~ ^[0-9a-f]{40}$ && "$oldsha" != "$sha" ]] || exit 1
[[ "$(docker inspect -f '{{.Config.Image}}' "$worker")" == "$oldtag" ]] || exit 1
oldid=$(docker inspect -f '{{.Image}}' "$api")
[[ "$(docker inspect -f '{{.Image}}' "$worker")" == "$oldid" ]] || exit 1
[[ "$(docker image inspect -f '{{.Id}}' "$oldtag")" == "$oldid" ]] || exit 1
for c in "$api" "$worker" "$pg" "$redis"; do
  [[ "$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' "$c")" == "$project" ]]
  [[ "$(docker inspect -f '{{.State.Health.Status}}' "$c")" == healthy ]]
done
oldwork=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$api")
oldconfig=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.config_files"}}' "$api")
[[ "$oldconfig" == "$oldwork/compose.yml" && "$oldwork" == */saas/deploy ]] || exit 1
oldroot=$(realpath "$oldwork/../..")
[[ "$oldwork" == "$oldroot/saas/deploy" ]] || exit 1
case "$oldroot" in /opt/sendpost-subscription-stage|/opt/sendpost-subscription-releases/"$oldsha") ;; *) exit 1;; esac
[[ "$(git -C "$oldroot" rev-parse HEAD)" == "$oldsha" ]]
# Previous checkout may have had only permission-mode repair on bind-mounted scripts.
git -C "$oldroot" -c core.fileMode=false diff --quiet "$oldsha" -- saas
[[ -z "$(git -C "$oldroot" ls-files --others --exclude-standard -- saas)" ]]
runtime='console.log(JSON.stringify({origin:process.env.SAAS_PUBLIC_ORIGIN,legacy:process.env.SAAS_LEGACY_BOT_ID,publish:process.env.SAAS_PUBLISH_ENABLED,billing:process.env.SAAS_BILLING_ENABLED}))'
docker exec "$api" node -e "$runtime" > "$work/api.json"
docker exec "$worker" node -e "$runtime" > "$work/worker.json"
python3 "$guard" runtime "$work/api.json" "$work/worker.json" > "$work/runtime"
mapfile -t runtime_values < "$work/runtime"
[[ "${#runtime_values[@]}" == 2 ]]
export SAAS_PUBLIC_ORIGIN="${runtime_values[0]}" SAAS_LEGACY_BOT_ID="${runtime_values[1]}"
# The operator selects one reviewed SHA. CI checks are independently fetched for that exact SHA.
curl --fail --silent --show-error --max-time 25 -H 'Accept: application/vnd.github+json' \
  "https://api.github.com/repos/hazhanhasani/sendpost/actions/runs?head_sha=$sha&per_page=100" > "$work/ci.json"
python3 "$guard" ci "$work/ci.json" "$sha"
root=/opt/sendpost-subscription-releases/$sha
[[ ! -e "$root" && ! -L "$root" ]] || { echo 'Release checkout already exists; preserve and inspect' >&2; exit 1; }
install -d -m 0700 /opt/sendpost-subscription-releases "$root"
cd "$root"
export GIT_TERMINAL_PROMPT=0 GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null
git init -q
git remote add origin https://github.com/hazhanhasani/sendpost.git
git -c credential.helper= fetch -q --depth 1 origin "$sha"
git -c core.hooksPath=/dev/null checkout -q --detach FETCH_HEAD
[[ "$(git rev-parse HEAD)" == "$sha" && -f saas/package-lock.json ]]
chmod -R a+rX saas
[[ -z "$(git status --porcelain --untracked-files=normal)" ]]
old() { SAAS_IMAGE_TAG="$oldsha" docker compose -p "$project" -f "$oldconfig" "$@"; }
new() { SAAS_IMAGE_TAG="$sha" docker compose -p "$project" -f "$root/saas/deploy/compose.yml" "$@"; }
new --profile maintenance config --format json > "$work/compose.json"
python3 "$guard" config "$work/compose.json" "$sha" "$SAAS_PUBLIC_ORIGIN" "$SAAS_LEGACY_BOT_ID" "$priv" "$root"
ledger() {
  docker exec "$pg" psql -X -v ON_ERROR_STOP=1 -U sendpost_bootstrap -d sendpost \
    -At -F $'\t' -c 'SELECT name, sha256 FROM saas_migrations ORDER BY name' > "$work/ledger"
}
ledger
python3 "$guard" plan "$oldroot" "$root" "$work/ledger" "$oldsha" "$sha" "$approval" > "$work/plan.json"
# Build before interrupting the currently healthy app.
new build api
newtag="sendpost-subscription:$sha"
newid=$(docker image inspect -f '{{.Id}}' "$newtag")
[[ "$newid" =~ ^sha256:[a-f0-9]{64}$ ]]
docker run --rm --network none --read-only --user 10001:10001 --entrypoint node "$newtag" \
  -e "require('fs').accessSync('/app/saas/deploy/start.mjs',4)"
# Use exact container IDs: PG and Redis must not be recreated by this operation.
pgid=$(docker inspect -f '{{.Id}}' "$pg"); redisid=$(docker inspect -f '{{.Id}}' "$redis")
check_public() {
  curl --fail --silent --show-error --max-time 10 http://127.0.0.1:18768/healthz >/dev/null
  [[ "$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 "$SAAS_PUBLIC_ORIGIN/subscription/")" == 200 ]]
  [[ "$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 "$SAAS_PUBLIC_ORIGIN/subscription/api/session")" == 401 ]]
  [[ "$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 "$SAAS_PUBLIC_ORIGIN/")" == 200 ]]
}
check_public
draining=0
finished=0
cleanup() {
  rc=$?
  trap - EXIT
  if [[ "$draining" == 1 && "$finished" == 0 ]]; then
    echo 'Upgrade not complete; attempting compatible old-app restart only' >&2
    new stop api worker || true
    if ledger && python3 "$guard" ledger "$work/plan.json" "$work/ledger" rollback &&
       [[ "$(docker image inspect -f '{{.Id}}' "$oldtag")" == "$oldid" ]]; then
      if old up -d --no-deps --no-build --wait api worker &&
         [[ "$(docker inspect -f '{{.Image}}' "$api")" == "$oldid" ]] &&
         [[ "$(docker inspect -f '{{.Image}}' "$worker")" == "$oldid" ]] && check_public; then
        echo 'Previous app restored against current database; volumes preserved' >&2
      else
        old stop api worker || true
        echo 'Rollback health failed; apps stopped for review' >&2
      fi
    else
      echo 'Database compatibility or old image unverified; apps stopped for review' >&2
    fi
  fi
  rm -rf -- "$work"
  exit "$rc"
}
trap cleanup EXIT
draining=1
old stop api worker
for c in "$api" "$worker"; do [[ "$(docker inspect -f '{{.State.Running}}' "$c")" == false ]]; done
[[ "$(docker exec "$pg" psql -X -v ON_ERROR_STOP=1 -U sendpost_bootstrap -d sendpost -Atc "SELECT count(*) FROM saas_jobs WHERE state IN ('sending','uncertain')")" == 0 ]]
ledger
python3 "$guard" ledger "$work/plan.json" "$work/ledger" old
# Encrypted consistent database dump, no plaintext archive. Local key is private and not mounted.
bdir="$priv/upgrade-backups"; install -d -m 0700 "$bdir"
[[ ! -L "$bdir" && "$(stat -c '%u:%a' "$bdir")" == 0:700 ]]
key="$priv/upgrade_backup_key"
if [[ ! -e "$key" && ! -L "$key" ]]; then
  (set -o noclobber; openssl rand -hex 32 > "$key")
fi
[[ -f "$key" && ! -L "$key" && "$(stat -c '%u:%a' "$key")" =~ ^0:(400|600)$ ]]
[[ "$(wc -c < "$key")" -eq 65 ]] && grep -Eq '^[a-f0-9]{64}$' "$key"
gpgdir="$work/gpg"; install -d -m 0700 "$gpgdir"
b="$bdir/pre-$oldsha-to-$sha-$(date -u +%Y%m%dT%H%M%SZ).dump.gpg"
temp="$(mktemp "$bdir/.encrypted.XXXXXXXX")"
docker exec "$pg" pg_dump -U sendpost_bootstrap -d sendpost -Fc \
  | gpg --no-options --homedir "$gpgdir" --batch --yes --pinentry-mode loopback \
      --passphrase-file "$key" --symmetric --cipher-algo AES256 --compress-algo none --output "$temp"
[[ -s "$temp" ]]
gpg --no-options --homedir "$gpgdir" --batch --pinentry-mode loopback --passphrase-file "$key" --decrypt "$temp" \
  | docker exec -i "$pg" sh -ec 'pg_restore --list >/dev/null; cat >/dev/null'
chmod 0400 "$temp"
ln "$temp" "$b"
rm -- "$temp"
sha256sum "$b" > "$b.sha256"
# Recheck migration plan after drain; no schema overwrite/restoration is automatic.
new --profile maintenance run --rm --no-deps migrate
ledger
python3 "$guard" ledger "$work/plan.json" "$work/ledger" new
new up -d --no-deps --no-build --wait api worker
[[ "$(docker inspect -f '{{.Id}}' "$pg")" == "$pgid" && "$(docker inspect -f '{{.Id}}' "$redis")" == "$redisid" ]]
for c in "$api" "$worker"; do
  [[ "$(docker inspect -f '{{.Image}}' "$c")" == "$newid" ]]
  [[ "$(docker inspect -f '{{.State.Health.Status}}' "$c")" == healthy ]]
done
docker exec "$api" node -e "$runtime" > "$work/api.json.new"
docker exec "$worker" node -e "$runtime" > "$work/worker.json.new"
python3 "$guard" runtime "$work/api.json.new" "$work/worker.json.new" > "$work/runtime.new"
cmp -s "$work/runtime" "$work/runtime.new"
check_public
finished=1
printf 'Reviewed staging release %s active; live flags remain false; encrypted backup preserved.\n' "$sha"
