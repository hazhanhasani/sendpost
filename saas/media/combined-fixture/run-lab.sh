#!/usr/bin/env bash
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${GITHUB_REPOSITORY:-}" == hazhanhasani/sendpost && "${GITHUB_REF:-}" == refs/heads/feature/media-combined-acceptance ]]
tag="sendpost-combined-${GITHUB_RUN_ID:?}-${GITHUB_RUN_ATTEMPT:?}"
[[ "$tag" =~ ^sendpost-combined-[0-9]+-[0-9]+$ ]]
socketvol="$tag-socket"; secretvol="$tag-secret"; scanner="$tag-scanner"; api="$tag-api"
root="$(mktemp -d /tmp/sendpost-combined-XXXXXXXX)"
protected="$root/protected"
cleanup(){
 docker rm -f "$api" "$scanner" >/dev/null 2>&1 || true
 docker volume rm "$socketvol" "$secretvol" >/dev/null 2>&1 || true
 if mountpoint -q "$protected"; then sudo umount "$protected"; fi
 if [[ "$root" == /tmp/sendpost-combined-* ]] && ! mountpoint -q "$protected"; then sudo rm -rf -- "$root"; fi
}
trap cleanup EXIT
# Host operator provisions only disposable synthetic fixture volumes. Runtime
# containers remain nonroot and incapable of provisioning or reaching Docker.
docker volume create --label sendpost.fixture=combined "$socketvol" >/dev/null
docker volume create --label sendpost.fixture=combined "$secretvol" >/dev/null
dockerroot="$(docker info --format '{{.DockerRootDir}}')"
sockpath="$(docker volume inspect --format '{{.Mountpoint}}' "$socketvol")"
secretpath="$(docker volume inspect --format '{{.Mountpoint}}' "$secretvol")"
[[ "$sockpath" == "$dockerroot/volumes/$socketvol/_data" && "$secretpath" == "$dockerroot/volumes/$secretvol/_data" ]]
[[ "$(sudo realpath "$sockpath")" == "$sockpath" && "$(sudo realpath "$secretpath")" == "$secretpath" ]]
sudo chown 65534:57051 "$sockpath"; sudo chmod 0750 "$sockpath"
sudo chown 0:57051 "$secretpath"; sudo chmod 0750 "$secretpath"
sudo install -o 0 -g 57051 -m 0440 /dev/null "$secretpath/sendpost_media_hmac"
sudo dd if=/dev/urandom of="$secretpath/sendpost_media_hmac" bs=32 count=1 status=none
[[ "$(sudo stat -c '%u:%g:%a:%s' "$secretpath/sendpost_media_hmac")" == 0:57051:440:32 ]]
sudo install -d -o 10001 -g 10001 -m 0700 "$root/objects" "$protected"
sudo mount --bind "$root/objects" "$protected"
sudo mount -o remount,bind,rw,nodev,nosuid,noexec "$protected"
mountflags="$(findmnt -no OPTIONS --target "$protected")"
python3 saas/deploy/media-staging-guard.py mount-options "$mountflags"
echo "Host protected bind verified rw,nodev,nosuid,noexec; synthetic socket/secret volumes provisioned exact ownership"
policy='{"timeoutMs":30000,"maxConcurrent":1,"maxFileBytes":1048576,"maxPixels":1000,"maxDecodedPixels":1000,"maxFrames":1,"maxDurationMs":5000,"maxAudioSamples":100000,"maxAudioChannels":2,"maxSampleRate":48000,"maxStreams":1,"maxTextChars":1000,"maxDefinitionAgeMs":172800000,"maxPages":1}'
budget='{"maxFileBytes":1048576,"requestTimeoutMs":25000,"handshakeTimeoutMs":2000}'
docker create --name "$scanner" --network none --read-only --user 65534:57051 --cap-drop ALL --security-opt no-new-privileges --pids-limit 64 --memory 1536m --memory-swap 1536m --cpus 1 --tmpfs /tmp:rw,noexec,nosuid,nodev,size=64m,mode=1777 \
 --mount "type=volume,source=$socketvol,target=/run/sendpost-media,volume-nocopy" \
 --mount "type=volume,source=$secretvol,target=/run/secrets,readonly,volume-nocopy" \
 --env SENDPOST_MEDIA_SIDECAR_STAGING=1 --env "SENDPOST_MEDIA_POLICY_JSON=$policy" --env "SENDPOST_MEDIA_SOCKET_BUDGET_JSON=$budget" sendpost-combined-scanner:one-shot >/dev/null
docker inspect "$scanner" | python3 -c '
import json,sys
x=json.load(sys.stdin)[0];h=x["HostConfig"]
assert h["NetworkMode"]=="none" and h["ReadonlyRootfs"] is True and h["Privileged"] is False
assert "ALL" in h["CapDrop"] and any(v.startswith("no-new-privileges") for v in h["SecurityOpt"])
assert h["PidsLimit"]==64 and h["Memory"]==1610612736 and h["MemorySwap"]==1610612736 and h["NanoCpus"]==1000000000
assert x["Config"]["User"]=="65534:57051" and not h["Binds"] and not h.get("Devices")
assert set(h["Tmpfs"])=={"/tmp"} and "noexec" in h["Tmpfs"]["/tmp"]
m={m["Destination"]:m for m in x["Mounts"] if m["Type"]!="tmpfs"}
assert set(m)=={"/run/sendpost-media","/run/secrets"}
assert m["/run/sendpost-media"]["Type"]=="volume" and m["/run/sendpost-media"]["RW"] is True
assert m["/run/secrets"]["Type"]=="volume" and m["/run/secrets"]["RW"] is False
print("Scanner host inspect PASS: network none, nonroot, caps none, socket+ro secret volumes only, 1.5GiB/no swap/1CPU/PID64")
'
docker start "$scanner" >/dev/null
ready=0
for i in $(seq 1 30); do
 if sudo test -S "$sockpath/scanner.sock"; then ready=1; break; fi
 [[ "$(docker inspect --format '{{.State.Running}}' "$scanner")" == true ]] || { docker logs "$scanner"; exit 1; }
 sleep 1
done
[[ "$ready" == 1 ]]; [[ "$(sudo stat -c '%u:%g:%a' "$sockpath/scanner.sock")" == 65534:57051:660 ]]
docker create --name "$api" --network none --read-only --user 10001:10001 --group-add 57051 --cap-drop ALL --security-opt no-new-privileges --pids-limit 64 --memory 768m --memory-swap 768m --cpus 1 --tmpfs /tmp:rw,noexec,nosuid,nodev,size=64m,mode=1777 \
 --mount "type=volume,source=$socketvol,target=/run/sendpost-media,readonly,volume-nocopy" \
 --mount "type=volume,source=$secretvol,target=/run/secrets,readonly,volume-nocopy" \
 --mount "type=bind,source=$protected,target=/var/lib/sendpost/media,bind-propagation=rprivate" sendpost-combined-api:one-shot >/dev/null
docker inspect "$api" | python3 -c '
import json,sys
x=json.load(sys.stdin)[0];h=x["HostConfig"]
assert h["NetworkMode"]=="none" and h["ReadonlyRootfs"] is True and h["Privileged"] is False
assert "ALL" in h["CapDrop"] and any(v.startswith("no-new-privileges") for v in h["SecurityOpt"])
assert h["PidsLimit"]==64 and h["Memory"]==805306368 and h["MemorySwap"]==805306368 and h["NanoCpus"]==1000000000
assert x["Config"]["User"]=="10001:10001" and "57051" in h["GroupAdd"] and not h["Binds"] and not h.get("Devices")
m={m["Destination"]:m for m in x["Mounts"] if m["Type"]!="tmpfs"}
assert set(m)=={"/run/sendpost-media","/run/secrets","/var/lib/sendpost/media"}
assert m["/run/sendpost-media"]["Type"]=="volume" and m["/run/sendpost-media"]["RW"] is False
assert m["/run/secrets"]["Type"]=="volume" and m["/run/secrets"]["RW"] is False
assert m["/var/lib/sendpost/media"]["Type"]=="bind" and m["/var/lib/sendpost/media"]["RW"] is True and m["/var/lib/sendpost/media"]["Propagation"]=="rprivate"
print("API host inspect PASS: network none, nonroot, ro socket/secret, protected storage bind only, no Docker socket")
'
set +e
timeout 240s docker start -a "$api"
rc=$?
set -e
docker inspect --format 'API_FINAL exit={{.State.ExitCode}} oomKilled={{.State.OOMKilled}} running={{.State.Running}}' "$api"
docker exec "$scanner" /bin/cat /sys/fs/cgroup/memory.peak | sed 's/^/SCANNER_CGROUP_PEAK_BYTES /'
docker exec "$scanner" /bin/cat /sys/fs/cgroup/memory.events | sed 's/^/SCANNER_CGROUP_EVENT /'
docker logs "$scanner"
[[ "$rc" == 0 && "$(docker inspect --format '{{.State.ExitCode}}' "$api")" == 0 ]]
[[ "$(docker inspect --format '{{.State.OOMKilled}}' "$api")" == false ]]
[[ "$(docker inspect --format '{{.State.Running}} {{.State.OOMKilled}}' "$scanner")" == "true false" ]]
# Stop scanner before removing volumes; no test artifacts retained.
docker stop --time 35 "$scanner" >/dev/null
docker inspect --format 'SCANNER_FINAL exit={{.State.ExitCode}} oomKilled={{.State.OOMKilled}} running={{.State.Running}}' "$scanner"
echo "COMBINED MULTI-CONTAINER LAB CLEAN SUCCESS"
