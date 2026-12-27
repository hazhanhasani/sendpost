#!/bin/bash
# GitHub-hosted disposable runner ONLY, never a deployment command.
set -euo pipefail
[[ "$GITHUB_ACTIONS" == true && "$RUNNER_ENVIRONMENT" == github-hosted && "$GITHUB_REF" == refs/heads/experiment/media-volume-probe ]] || { echo 'Disposable runner identity required'; exit 1; }
[[ -z "$(docker ps -a --format '{{.Names}}' | grep -E '^sendpost-' || true)" ]] || { echo 'Existing SendPost containers; refuse'; exit 1; }
umask 077
fixture="$(mktemp -d "$RUNNER_TEMP/sendpost-media-probe.XXXXXXXX")"
suffix="$(openssl rand -hex 6)"
volume="sendpost-media-probe-$suffix"
objects="$fixture/objects"
protected="$fixture/protected"
mounted=0;created=0
cleanup(){
 if [[ "$created" == 1 ]]; then
  if [[ "$(docker volume inspect -f '{{index .Labels "sendpost.scope"}}' "$volume" 2>/dev/null)" != disposable-mount-experiment ]] || ! docker volume rm "$volume" >/dev/null; then echo "Disposable volume cleanup refused; fixture preserved"; return 1; fi
 fi
 if [[ "$mounted" == 1 ]]; then sudo umount "$protected" || { echo 'Temporary mount cleanup failed'; return 1; }; fi
 sudo rm -rf -- "$fixture"
}
trap cleanup EXIT
sudo install -d -m 0700 -o 10001 -g 10001 "$objects"
mkdir -m 0700 "$protected"
# Review pinned base image has identical Node runtime to application. No app, DB, scanner, secret mount.
image='node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202'
docker pull "$image" >/dev/null
# Readiness checker source copied only into synthetic fixture and made read-only.
install -m 0444 saas/media/launch-readiness.js "$fixture/probe.mjs"
probe(){
 docker run --rm --network none --read-only --user 10001:10001 --cap-drop ALL --security-opt no-new-privileges:true --pids-limit 32 --memory 128m --memory-swap 128m --cpus .25 \
 --mount "$1" --mount type=bind,source="$fixture/probe.mjs",target=/probe.mjs,readonly --entrypoint node "$image" --input-type=module -e '
import {inspectMediaLaunchReadiness} from "/probe.mjs";
import {lstatSync,readFileSync,readdirSync} from "node:fs";
const target="/var/lib/sendpost/media";
const st=lstatSync(target),line=readFileSync("/proc/self/mountinfo","utf8").split("\n").find(x=>x.split(" ")[4]===target);
const flags=new Set((line?.split(" ")[5]||"").split(","));
const small=await inspectMediaLaunchReadiness({maxDiskBytes:1048576,minFreeBytes:1048576});
const realCap=await inspectMediaLaunchReadiness({maxDiskBytes:4294967296,minFreeBytes:8589934592});
const out={owner:st.uid===10001,mode0700:(st.mode&0o7777)===0o700,empty:readdirSync(target).length===0,mountObserved:!!line,nodev:flags.has("nodev"),nosuid:flags.has("nosuid"),noexec:flags.has("noexec"),rw:flags.has("rw"),volume:small.volume.state,syntheticReserve:small.capacity.state,requestedReserve:realCap.capacity.state,productionReady:small.productionReady};
console.log(JSON.stringify(out));process.exit(out.owner&&out.mode0700&&out.empty&&out.mountObserved&&out.nodev&&out.nosuid&&out.noexec&&out.rw&&out.volume==="observable"&&out.syntheticReserve==="reserve_observed"&&out.productionReady===false?0:1);'
}
echo 'Testing local-driver volume options'
docker volume create --driver local --label sendpost.scope=disposable-mount-experiment --opt type=none --opt device="$objects" --opt o=bind,nodev,nosuid,noexec "$volume" >/dev/null
created=1
if probe "type=volume,source=$volume,target=/var/lib/sendpost/media,volume-nocopy"; then
 echo 'mount_experiment=local_driver_observed'
else
 echo 'mount_experiment=local_driver_failed; trying isolated protected bind'
 # Only this exact random empty temp directory is mounted. No host paths outside fixture.
 if sudo mount --bind "$objects" "$protected"; then
  mounted=1
  if sudo mount -o remount,bind,rw,nodev,nosuid,noexec "$protected" &&
     probe "type=bind,source=$protected,target=/var/lib/sendpost/media"; then
   echo 'mount_experiment=alternative_protected_bind_observed; original local-driver NOT certified'
  else
   echo 'mount_experiment=no_protected_mount_certified'; exit 1
  fi
 else
  echo 'mount_experiment=alternative_host_bind_unavailable'; exit 1
 fi
fi
# Policy threshold observed separately, does not certify target VPS capacity.
read -r free total < <(df -B1 --output=avail,size "$fixture" | tail -1)
if python3 saas/deploy/media-staging-guard.py capacity "$free" "$total"; then
 echo 'production_sized_preparation_threshold=observed_on_runner_only'
else
 echo 'production_sized_preparation_threshold=insufficient_on_runner_or_unavailable'
fi
