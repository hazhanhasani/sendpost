#!/bin/bash
# Explicit owner-approved PREPARATION only. Does not attach media volume to live API.
# Usage: sudo bash saas/deploy/media-staging-prepare.sh REVIEWED_CURRENT_SHA HOST_ID_SHA256 OWNER_UUID I_APPROVE_PRIVATE_MEDIA_PREPARATION_ONLY
set -euo pipefail
umask 077
die(){ printf '%s\n' 'Private media staging preparation refused; existing artifacts preserved' >&2; exit 1; }
[[ "$(id -u)" == 0 && "$#" == 4 ]] || die
sha="$1"; host="$2"; owner="$3"
[[ "$sha" =~ ^[0-9a-f]{40}$ && "$host" =~ ^[0-9a-f]{64}$ && "$owner" =~ ^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$ && "$4" == I_APPROVE_PRIVATE_MEDIA_PREPARATION_ONLY ]] || die
# UUID shape uses standard 8-4-4-4-12, no arbitrary SQL.
[[ "$(sha256sum /etc/machine-id | cut -d' ' -f1)" == "$host" ]] || die
project=sendpost-subscription-staging; api="$project-api-1"; worker="$project-worker-1"
pg="$project-postgres-1"; redis="$project-redis-1"
private=/opt/sendpost-subscription-media; objects="$private/objects"; protected="$private/protected"
scriptdir="$(dirname "$(realpath "$0")")"; root="$(realpath "$scriptdir/../..")"
[[ "$root" == /opt/sendpost-subscription-releases/"$sha" && "$scriptdir" == "$root/saas/deploy" ]] || die
[[ "$(git -C "$root" rev-parse HEAD)" == "$sha" ]] || die
git -C "$root" -c core.fileMode=false diff --quiet "$sha" -- saas || die
[[ -z "$(git -C "$root" ls-files --others --exclude-standard -- saas)" ]] || die
exec 8>/run/lock/sendpost-subscription-staging-upgrade.lock
flock -n 8 || die
# Existing private root or legacy named volume is never overwritten, reused or removed.
[[ ! -e "$private" && ! -L "$private" && "$(realpath /opt)" == /opt && "$(stat -c '%u:%a' /opt)" == 0:755 ]] || die
existing="$(docker volume ls --filter name=^sendpost-subscription-stage-media$ --format '{{.Name}}')" || die
[[ -z "$existing" ]] || die
for c in "$api" "$worker" "$pg" "$redis"; do
 [[ "$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' "$c")" == "$project" ]] || die
 [[ "$(docker inspect -f '{{.State.Health.Status}}' "$c")" == healthy ]] || die
done
tag="sendpost-subscription:$sha"
image="$(docker image inspect -f '{{.Id}}' "$tag")"; [[ "$image" =~ ^sha256:[a-f0-9]{64}$ ]] || die
for c in "$api" "$worker"; do
 [[ "$(docker inspect -f '{{.Config.Image}}' "$c")" == "$tag" && "$(docker inspect -f '{{.Image}}' "$c")" == "$image" ]] || die
 [[ "$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$c")" == "$scriptdir" ]] || die
 [[ "$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.config_files"}}' "$c")" == "$scriptdir/compose.yml" ]] || die
 [[ "$(docker inspect -f '{{.Config.User}}:{{.HostConfig.ReadonlyRootfs}}' "$c")" == 10001:10001:true ]] || die
 [[ -z "$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/var/lib/sendpost/media"}}already_mounted{{end}}{{end}}' "$c")" ]] || die
 docker exec "$c" node -e "const e=process.env;process.exit(e.SAAS_PUBLIC_ORIGIN==='https://obs.bluepanel.sbs'&&/^[1-9][0-9]{4,15}$/.test(e.SAAS_LEGACY_BOT_ID||'')&&e.SAAS_PUBLISH_ENABLED==='false'&&e.SAAS_BILLING_ENABLED==='false'&&['SAAS_AI_ENABLED','SAAS_SOURCE_REFRESH_ENABLED','SAAS_SCHEDULE_PLANNING_ENABLED','SAAS_MEDIA_ENABLED'].every(k=>!e[k]||e[k]==='false')?0:1)" || die
done
[[ "$(docker exec "$pg" psql -X -v ON_ERROR_STOP=1 -U sendpost_bootstrap -d sendpost -Atc "SELECT EXISTS(SELECT 1 FROM saas_admins WHERE id='$owner'::uuid AND active AND role='super_admin') AND NOT EXISTS(SELECT 1 FROM saas_feature_flags WHERE enabled)")" == t ]] || die
[[ "$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 http://127.0.0.1:18768/healthz)" == 200 ]] || die
for spec in '/subscription/:200' '/subscription/api/session:401' '/:200'; do
 route="$(printf '%s' "$spec" | cut -d: -f1)"; status="$(printf '%s' "$spec" | cut -d: -f2)"
 [[ "$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 "https://obs.bluepanel.sbs$route")" == "$status" ]] || die
done
read -r available total < <(df -B1 --output=avail,size /opt | tail -1)
python3 "$scriptdir/media-staging-guard.py" capacity "$available" "$total" || die
# Verify no current media metadata: preparation is not a migration or recovery.
[[ "$(docker exec "$pg" psql -X -v ON_ERROR_STOP=1 -U sendpost_bootstrap -d sendpost -Atc 'SELECT count(*) FROM saas_media_assets')" == 0 ]] || die
# No existing directory can be overwritten; retain created artifacts if a later check fails.
mkdir -m 0700 "$private"
install -d -o 10001 -g 10001 -m 0700 "$objects"
# Underlying mountpoint is deliberately inaccessible to service UID even if the
# protected bind is lost on reboot. Never allow writes to this fallback directory.
install -d -o 0 -g 0 -m 0000 "$protected"
[[ "$(stat -c '%u:%a' "$protected")" == 0:0 ]] || die
[[ -z "$(findmnt -rn -M "$protected" -o TARGET)" ]] || die
mounted=0; finished=0
cleanup_mount(){
 if [[ "$mounted" == 1 && "$finished" == 0 ]]; then
  # Only undo the mount made by this invocation, and only if source inode still matches.
  if [[ "$(stat -c '%d:%i' "$objects")" == "$(stat -c '%d:%i' "$protected")" ]]; then
   umount "$protected" || printf '%s\n' 'Temporary mount retained for manual inspection' >&2
  fi
 fi
}
trap cleanup_mount EXIT
python3 "$scriptdir/media-staging-guard.py" config > "$private/config.json"
python3 -c 'import secrets; print(secrets.token_hex(32))' > "$private/media_master_key"
chmod 0444 "$private/config.json" "$private/media_master_key"
# Actual Docker lab proved local driver's bind options were stripped in the
# container namespace. Establish host protection explicitly before direct bind.
mount --bind "$objects" "$protected" || die
mounted=1
mount -o remount,bind,rw,nodev,nosuid,noexec "$protected" || die
[[ "$(stat -c '%d:%i' "$objects")" == "$(stat -c '%d:%i' "$protected")" ]] || die
python3 "$scriptdir/media-staging-guard.py" mount-options "$(findmnt -rn -M "$protected" -o OPTIONS)" || die
# Disposable, networkless, read-only-root probe; no app start or media key mount.
# Requires actual protected mount flags, canonical owned directory and real reserve.
docker run --rm --network none --read-only --user 10001:10001 --cap-drop ALL --security-opt no-new-privileges:true --pids-limit 32 --memory 128m --memory-swap 128m --cpus .25 --mount type=bind,source="$protected",target=/var/lib/sendpost/media,bind-propagation=rprivate --entrypoint node "$image" --input-type=module -e "import {inspectMediaLaunchReadiness} from '/app/saas/media/launch-readiness.js';const x=await inspectMediaLaunchReadiness({maxDiskBytes:4294967296,minFreeBytes:8589934592});if(x.volume.state!=='observable'||x.capacity.state!=='reserve_observed'||x.productionReady!==false)process.exit(1);console.log('protected empty storage mount observed; admission disabled')" || die
finished=1
printf '%s\n' 'Private empty protected media directory prepared. No live service mounts, restarts, scans or customer ingestion enabled.'
