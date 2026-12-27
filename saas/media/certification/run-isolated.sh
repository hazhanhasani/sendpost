#!/usr/bin/env bash
set -euo pipefail
# Not a production installer. Only invoked on the exact CI certification branch.
[[ "${GITHUB_ACTIONS:-}" == true && "${GITHUB_REPOSITORY:-}" == hazhanhasani/sendpost && "${GITHUB_REF:-}" == refs/heads/feature/media-cert-low-resource ]]
image="${1:-}" mode="${2:-}"
case "$image:$mode" in
 sendpost-media-cert-stock:low-resource:all) ;;
 *) exit 2 ;;
esac
cid="$(docker create --network none --read-only --user 65534:65534 --cap-drop ALL --security-opt no-new-privileges --pids-limit 64 --memory 1536m --memory-swap 1536m --cpus 1 --tmpfs /tmp:rw,noexec,nosuid,nodev,size=64m,mode=1777 "$image" /usr/bin/node /cert/certify.mjs "$mode")"
trap 'docker rm -f "$cid" >/dev/null 2>&1 || true' EXIT
docker inspect "$cid" | python3 -c '
import json,sys
x=json.load(sys.stdin)[0]
h=x["HostConfig"]
assert h["NetworkMode"]=="none"
assert h["ReadonlyRootfs"] is True and h["Privileged"] is False
assert "ALL" in h["CapDrop"]
assert any(v.startswith("no-new-privileges") for v in h["SecurityOpt"])
assert h["PidsLimit"]==64 and h["Memory"]==1610612736 and h["MemorySwap"]==1610612736 and h["NanoCpus"]==1000000000
assert x["Config"]["User"]=="65534:65534"
assert not h["Binds"] and not h.get("Devices")
assert set(h["Tmpfs"])=={"/tmp"} and "noexec" in h["Tmpfs"]["/tmp"]
assert not any(m["Type"] in ("bind","volume") for m in x["Mounts"])
print("Docker isolation verified (network none, read-only, nonroot, no privileges/caps, no host mounts, bounded CPU/memory/PIDs/temp)")
'
set +e
timeout 240s docker start -a "$cid"
attach_rc=$?
set -e
docker inspect --format 'DOCKER_FINAL exit={{.State.ExitCode}} oomKilled={{.State.OOMKilled}} running={{.State.Running}}' "$cid"
code="$(docker inspect --format '{{.State.ExitCode}}' "$cid")"
[[ "$attach_rc" == 0 && "$code" == 0 ]]
