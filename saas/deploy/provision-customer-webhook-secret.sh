#!/bin/bash
# Explicit owner-authorized staging operation only. No restart or webhook registration.
# sudo bash saas/deploy/provision-customer-webhook-secret.sh prepare|rollback REVIEWED_SHA HOST_ID_SHA256 OWNER_UUID I_APPROVE_STAGING_SECRET_ONLY
set -euo pipefail
umask 077
die(){ printf '%s\n' 'Webhook secret preflight refused' >&2; exit 1; }
[[ "$(id -u)" == 0 && "$#" == 5 ]] || die
mode="$1"; sha="$2"; host="$3"; owner="$4"
[[ "$mode" == prepare || "$mode" == rollback ]] || die
[[ "$sha" =~ ^[0-9a-f]{40}$ && "$host" =~ ^[0-9a-f]{64}$ && "$owner" =~ ^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$ && "$5" == I_APPROVE_STAGING_SECRET_ONLY ]] || die
[[ "$(sha256sum /etc/machine-id | cut -d' ' -f1)" == "$host" ]] || die
project=sendpost-subscription-staging
api="$project-api-1"; worker="$project-worker-1"; pg="$project-postgres-1"; redis="$project-redis-1"
private=/opt/sendpost-subscription-private
scriptdir="$(dirname "$(realpath "$0")")"; root="$(realpath "$scriptdir/../..")"
[[ "$root" == /opt/sendpost-subscription-releases/"$sha" && "$scriptdir" == "$root/saas/deploy" ]] || die
[[ "$(git -C "$root" rev-parse HEAD)" == "$sha" ]] || die
git -C "$root" -c core.fileMode=false diff --quiet "$sha" -- saas || die
[[ -z "$(git -C "$root" ls-files --others --exclude-standard -- saas)" ]] || die
exec 8>/run/lock/sendpost-subscription-staging-upgrade.lock
flock -n 8 || die
for c in "$api" "$worker" "$pg" "$redis"; do
 [[ "$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' "$c")" == "$project" ]] || die
 if [[ "$mode" == prepare || "$c" != "$api" ]]; then [[ "$(docker inspect -f '{{.State.Health.Status}}' "$c")" == healthy ]] || die; fi
done
tag="sendpost-subscription:$sha"
image="$(docker image inspect -f '{{.Id}}' "$tag")"; [[ "$image" =~ ^sha256:[a-f0-9]{64}$ ]] || die
for c in "$api" "$worker"; do
 [[ "$(docker inspect -f '{{.Config.Image}}' "$c")" == "$tag" && "$(docker inspect -f '{{.Image}}' "$c")" == "$image" ]] || die
 [[ "$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$c")" == "$scriptdir" ]] || die
 [[ "$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.config_files"}}' "$c")" == "$scriptdir/compose.yml" ]] || die
 [[ "$(docker inspect -f '{{.Config.User}}:{{.HostConfig.ReadonlyRootfs}}' "$c")" == 10001:10001:true ]] || die
 for secret in customer_bot_token customer_webhook_secret; do
  mount="$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/run/secrets/'"$secret"'"}}{{.Type}}:{{.Source}}:{{.RW}}{{end}}{{end}}' "$c")"
  [[ "$mount" == "bind:$private/$secret:false" ]] || die
 done
 if [[ "$mode" == prepare || "$c" != "$api" ]]; then
  docker exec "$c" node -e "const e=process.env;process.exit(e.SAAS_PUBLIC_ORIGIN==='https://obs.bluepanel.sbs'&&/^[1-9][0-9]{4,15}$/.test(e.SAAS_LEGACY_BOT_ID||'')&&e.SAAS_PUBLISH_ENABLED==='false'&&e.SAAS_BILLING_ENABLED==='false'&&['SAAS_AI_ENABLED','SAAS_SOURCE_REFRESH_ENABLED','SAAS_SCHEDULE_PLANNING_ENABLED'].every(k=>!e[k]||e[k]==='false')?0:1)" || die
 fi
done
[[ "$(docker exec "$pg" psql -X -v ON_ERROR_STOP=1 -U sendpost_bootstrap -d sendpost -Atc "SELECT EXISTS(SELECT 1 FROM saas_admins WHERE id='$owner'::uuid AND active AND role='super_admin') AND NOT EXISTS(SELECT 1 FROM saas_feature_flags WHERE name IN ('customer_publish','live_billing','ai_inference','source_refresh','schedule_planning') AND enabled)")" == t ]] || die
if [[ "$mode" == prepare ]]; then
 [[ "$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 http://127.0.0.1:18768/healthz)" == 200 ]] || die
for spec in '/subscription/:200' '/subscription/api/session:401' '/:200'; do
 route="$(printf '%s' "$spec" | cut -d: -f1)"; status="$(printf '%s' "$spec" | cut -d: -f2)"
 [[ "$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 "https://obs.bluepanel.sbs$route")" == "$status" ]] || die
done
else
 [[ "$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 https://obs.bluepanel.sbs/)" == 200 ]] || die
fi
PYTHONDONTWRITEBYTECODE=1 python3 - "$scriptdir/webhook-secret-file.py" "$mode" <<'PY'
import importlib.util,sys
try:
    spec=importlib.util.spec_from_file_location('webhook_private',sys.argv[1])
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
    print(module.operation(sys.argv[2]))
except Exception:
    print('Private webhook secret operation refused',file=sys.stderr);sys.exit(1)
PY
printf '%s\n' 'No restart or Telegram registration performed; API-only restart requires separately reviewed operator execution.'
