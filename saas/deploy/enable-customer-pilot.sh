#!/bin/bash
# Explicit owner-authorized single-tester staging operation only, after exact green release.
# Arguments: deployed SHA, expected bot username, three UTC start minutes, approval marker.
set -euo pipefail
umask 077
die(){ echo 'Pilot enable refused' >&2; exit 1; }
[[ "$(id -u)" == 0 && "$#" == 6 ]] || die
sha="$1"; username="$2"; shift 2
[[ "$sha" =~ ^[a-f0-9]{40}$ && "$username" =~ ^[A-Za-z0-9_]{5,32}$ && "$4" == I_APPROVE_PRIVATE_PILOT_ONLY ]] || die
for m in "$1" "$2" "$3"; do [[ "$m" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$ ]] || die; done
root="/opt/sendpost-subscription-releases/$sha"
[[ "$(realpath "$0")" == "$root/saas/deploy/enable-customer-pilot.sh" && "$(git -C "$root" rev-parse HEAD)" == "$sha" ]] || die
git -C "$root" -c core.fileMode=false diff --quiet "$sha" -- saas || die
[[ -z "$(git -C "$root" ls-files --others --exclude-standard -- saas)" ]] || die
exec 8>/run/lock/sendpost-subscription-staging-upgrade.lock
flock -n 8 || die
project=sendpost-subscription-staging
api="$project-api-1"; worker="$project-worker-1"; pg="$project-postgres-1"; redis="$project-redis-1"
for c in "$api" "$worker" "$pg" "$redis"; do [[ "$(docker inspect -f '{{.State.Health.Status}}' "$c")" == healthy ]] || die; done
for c in "$api" "$worker"; do [[ "$(docker inspect -f '{{.Config.Image}}' "$c")" == "sendpost-subscription:$sha" ]] || die; done
python3 "$root/saas/deploy/webhook-secret-file.py" check | grep -qx dedicated_secret_prepared || die
[[ "$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 -X POST -H 'Content-Type: application/json' --data '{}' https://obs.bluepanel.sbs/subscription/telegram)" == 401 ]] || die
# Intentionally capture metadata privately. Nothing from identify is printed.
binding="$(docker exec "$api" node bot/pilot-operator.mjs identify "$username" "$1" "$2" "$3")" || die
readarray -t fields < <(printf '%s' "$binding" | python3 -c 'import json,re,sys;x=json.load(sys.stdin);assert set(x)=={"tester","bot","username","revision","digest"};assert re.fullmatch(r"[1-9][0-9]{0,15}",x["tester"]);assert re.fullmatch(r"[1-9][0-9]{4,15}",x["bot"]);assert re.fullmatch(r"[A-Za-z0-9_]{5,32}",x["username"]);assert type(x["revision"]) is int and 0<x["revision"]<2147483647;assert re.fullmatch(r"[a-f0-9]{64}",x["digest"]);print(x["tester"],x["bot"],x["username"],x["revision"],x["digest"],sep="\n")')
[[ "${#fields[@]}" == 5 && "${fields[2]}" == "$username" ]] || die
# The app cannot enable itself. Guard all commercial flags and bind to the exact suspended revision.
# All SQL interpolated values above are restricted to digits, safe bot username, and hex.
result="$(docker exec -i "$pg" psql -X -U sendpost_bootstrap -d sendpost -Atq -v ON_ERROR_STOP=1 <<SQL
BEGIN;
SELECT pg_advisory_xact_lock(hashtext('sendpost.saas.customer-bot.configuration'));
WITH granted AS (
 INSERT INTO saas_customer_bot_pilot(singleton,bot_id,username,config_revision,suspended_revision,tester_id,secret_digest,authorized_by,authorized_at,expires_at,enabled)
 SELECT 1,c.bot_id,c.username,c.revision,l.revision,'${fields[0]}','${fields[4]}',c.configured_by,now(),now()+interval '24 hours',true
 FROM saas_customer_bot_config c JOIN saas_customer_bot_lifecycle l ON l.singleton=c.singleton
 JOIN saas_admins a ON a.id=c.configured_by AND a.active AND a.role='super_admin'
 WHERE c.singleton=1 AND c.bot_id='${fields[1]}' AND c.username='${fields[2]}' AND c.revision=${fields[3]}
 AND l.state='suspended' AND l.bot_id=c.bot_id AND l.config_revision=c.revision
 AND NOT EXISTS(SELECT 1 FROM saas_feature_flags WHERE enabled)
 AND NOT EXISTS(SELECT 1 FROM billing_payments)
 AND NOT EXISTS(SELECT 1 FROM saas_tenants)
 ON CONFLICT(singleton) DO NOTHING RETURNING singleton
) SELECT 'granted='||count(*) FROM granted;
COMMIT;
SQL
)" || die
[[ "$result" == *granted=1 ]] || die
if ! docker exec "$api" node bot/pilot-operator.mjs register "$username"; then
 docker exec "$pg" psql -X -U sendpost_bootstrap -d sendpost -Atq -v ON_ERROR_STOP=1 -c "UPDATE saas_customer_bot_pilot SET enabled=false,revoked_at=now() WHERE singleton=1 AND enabled" >/dev/null
 die
fi
echo 'Private tester authorized (24h); all commercial flags disabled'
