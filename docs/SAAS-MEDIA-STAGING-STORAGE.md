# Subscription private media volume preparation (staged only)
 
This is a separate operator tool and storage-only Compose adapter, **not an activation procedure**. Current staging and existing upgrade guard remain unchanged. No live volume is created or mounted by the project until an explicitly authorized operator runs preparation against a reviewed release. No new service, expense, package install, external transfer, media ingestion or publication flag is enabled.

## Prepared footprint and limits

- Fixed local volume `sendpost-subscription-stage-media`, local driver backed by `/opt/sendpost-subscription-media/objects`; outside existing application, private service secrets, legacy media, DB/Redis volumes and Caddy paths. Root-owned parent 0700, object directory 10001:10001 0700. Root-only private parent protects 0444 service-readable key/config files mounted individually to the API when separately approved. No Docker socket, host-wide mount or public static serving. The dedicated key is independent CSPRNG material, not reused from session/bot/provider keys.
- App-level encrypted media only (existing AES-GCM storage and authenticated tenant/channel AAD). The filesystem itself is not a dedicated encrypted partition; no claim of block-device encryption. No plaintext persistent quarantine. Input quarantine remains bounded in memory; scanner uses its independent isolated private tmpfs/socket volume, **never** receives persistent media volume or encryption key.
- Physical storage policy: 4 GiB app-level total cap including ciphertext/pending/orphan overhead, 8 GiB minimum free reserve, 1 GiB extra preparation margin (not a backup size guarantee); source filesystem must report at least 13 GiB free before preparing. Per-file max 32 MiB, tenant max 512 MiB/1,000 objects; actual plan entitlement and stricter server policy must also be enforced. Values live in root-owned inert JSON config, not purchased plan defaults. This is not a filesystem hard quota or preallocated disk. Other services share the underlying free space; use actual free-space monitoring and preserve critical DB/backup capacity. Do not spend or enlarge disks without explicit approval.
- 4 GiB VPS memory and 2 CPUs require conservative admission: separate scanner resource review and actual measured memory/free RAM before its deployment; scanner's 1.5 GiB hard cap/1 CPU, no swap, bounded concurrency one and 64 MiB private tmpfs are separate from the media volume. Existing service limits are not changed. No scanner container is created by this storage preparation.

## Explicit operator preparation

Obtain explicit owner approval for the *empty dedicated storage and independent key only*. Use an independently verified host machine-ID digest and active owner UUID from trusted authenticated context; never paste secret values into chat. Run from exact reviewed **currently running** release checkout. Root UID and shared deployment lock required. Script checks exact image/project/checkout, origin, no media mount, healthy services and public routes, active owner DB role and all database flags false, zero media rows, trusted /opt directory, no existing target file/volume, capacity. Existing state or uncertainty is refused; no existing directories/volumes are reused or removed.

```sh
sudo bash saas/deploy/media-staging-prepare.sh REVIEWED_CURRENT_SHA EXPECTED_HOST_ID_SHA256 ACTIVE_OWNER_UUID I_APPROVE_PRIVATE_MEDIA_PREPARATION_ONLY
```

Preparation creates only the empty private directory, key/config and a labelled local-driver volume. It requests bind,nodev,nosuid,noexec mount options and **verifies actual** namespace protection, UID/mode and free reserve using the exact reviewed application image in a disposable networkless, read-only-root, unprivileged 128 MiB / .25 CPU probe container. No API/server starts and no secret is mounted in that probe. Docker local-driver mount flags are platform dependent: if the check does not observe all required flags, stop, preserve the prepared empty artifacts and review the storage strategy. Do not loosen permissions or claim success based on volume metadata alone. No automatic cleanup or rollback deletes files/volume. Separate, manually reviewed empty-artifact cleanup is allowed only after proving the volume has no data/references and the owner approves. Keep the currently running stack unchanged.

No real storage key, live mount or Docker filesystem backup has been created by these source changes. The existing synthetic media encrypted-file lab and PostgreSQL disposable backup lab prove their own isolated components, not paired live-media recovery. Securely back up a newly generated media key separately and rehearse paired encrypted media+metadata recovery in disposable DB/volume under a later approved procedure before enabling writes.

## Future storage overlay (not applied)

`saas/deploy/media-staging.overlay.yml` adds exactly one external named media volume and two private file mounts to **API only**. No worker, scanner, migration, PostgreSQL, Redis, Caddy, legacy service or network changes. It adds no activation env/feature flag and does not wire key/config to current server. Base Compose and existing upgrade gate intentionally refuse unexpected mounts/secrets. Do not amend them silently. The overlay is intended for a separately reviewed staged pipeline integration and must not be used by the normal upgrade script.

Before a future reviewed API-only integration, render base and storage-only overlay Compose configuration into root-owned 0600 files, using exact source/project/current reviewed stage settings, never print the resolved configuration. Validate:

```sh
python3 saas/deploy/media-staging-guard.py overlay PRIVATE_BASE_RENDER_JSON PRIVATE_COMBINED_RENDER_JSON
```

The guard compares all remaining fields exactly after removing only the specified API mount, two API secrets and corresponding volume/secret definitions. It refuses live flags, changed images/roles/commands/ports/other services, arbitrary paths and volume aliases. It validates only the storage overlay; the separately designed sidecar socket overlay needs its own independent guard and combined review. The live stack should remain unchanged until full pipeline, backup/restore and authorized API-only maintenance decision. Never run Compose-wide down/up or remove an old volume. Existing Docker health, legacy routes and tenant/publishing controls remain required.

Tests: `python3 saas/deploy/media-staging-guard.test.py` and `bash -n saas/deploy/media-staging-prepare.sh`. They cover capacity, exact volume metadata, strict overlay deltas and disabled admission. Actual mount semantics must be checked in the future isolated probe, not asserted from fixture tests. No Docker host or live volume mutation is performed by tests.
