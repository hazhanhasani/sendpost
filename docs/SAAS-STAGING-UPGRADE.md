# Repeat reviewed staging upgrades

The isolated customer service now uses the same public HTTPS origin as the original owner panel, with its own /subscription routes, app services and PostgreSQL. `saas/deploy/upgrade-staging.sh` updates **only** the staging API and worker, leaving PostgreSQL, Redis, Caddy, the original SendPost bot/panel, and their data intact. It requires the already deployed API/worker to be healthy with both publishing and billing explicitly false and matching existing HTTPS origin and legacy-bot identity. It never uses the legacy bot credentials or enables paid/live functionality.

Run from a reviewed checkout containing the script and its Python guard using the authorized root deployment process. Require Bash, Python 3.12+, Git, curl, Docker Compose, flock, GPG and OpenSSL:

```bash
sudo bash saas/deploy/upgrade-staging.sh EXACT_REVIEWED_40_CHAR_COMMIT
```

The operator chooses the exact SHA; no checkouts of mutable branch names or arbitrary pushes. The public GitHub Actions API must report successful latest **push** runs for all three required workflows on that same head SHA (fail-closed on missing, pending, denied or failed checks). The script discovers the previous Compose checkout and image via the current API container; verifies that the worker shares its image and configuration; creates a new immutable checkout under /opt/sendpost-subscription-releases; checks HEAD, lockfile, clean source and rendered Compose isolation; compares the database migration ledger to both release manifests; builds **before** stopping apps; and retains old image and checkout for rollback.

## New SQL migrations require exact compatibility approval

Existing SQL files may never be changed or removed. For a release with a new migration, this script refuses to continue unless a root-owned mode 0600 external JSON approval contains the **exact** old SHA, new SHA, each new migration's SHA-256, and confirms reviewed additive backwards compatibility with the old app. Example with placeholders (not deployable):

```json
{
  "from": "OLD_40_CHAR_SHA",
  "to": "NEW_40_CHAR_SHA",
  "scope": "additive",
  "oldAppCompatible": true,
  "migrations": {
    "migrations/0002-example.sql": "EXACT_64_CHAR_SHA256"
  }
}
```

Run `sudo bash saas/deploy/upgrade-staging.sh EXACT_REVIEWED_SHA /root/reviewed-saas-migration.json`. This manifest is **review evidence**, not a SQL semantic classifier. Review the actual SQL for additive compatibility, run migration against a representative authorized test copy, and verify both old/new app compatibility. Constraints, triggers, privileges and data rewrites can be incompatible even with new SQL filenames. Do not approve such changes; use a separate reviewed maintenance plan. The guard intentionally refuses new migration directories until reviewed.

The script checks the ledger again after draining and after migrating. On failure it stops the new app services and starts the retained old image only if the ledger exactly matches the old release or the explicitly compatible new release. Unknown/partial schema state or wrong/missing rollback image leaves the customer app stopped for operator review. It will never delete or restore a volume automatically. The original owner panel and legacy webhook remain untouched.

## Encrypted pre-upgrade archive

After the app/worker drain and no sending/uncertain publication jobs, the script streams a consistent PostgreSQL custom dump directly into GPG symmetric AES-256 encryption; no raw dump is written on disk. A persistent local backup key is created once in the private root-only secrets directory, mode 0400 or 0600, not mounted into app containers. Existing key material is never overwritten. Encrypted archives and hash files are kept in the same private directory's upgrade-backups subfolder. The encrypted file is decrypted through a pipe into pg_restore --list before proceeding; the remaining stream is drained so GPG checks the entire ciphertext. This validates archive readability, not a full restore. Protect and separately back up the recovery key with the owner's authorized secure recovery process; host-local archives/key alone do not protect from host loss. Rehearse restore on an independent authorized copy and retain off-host backups. See SAAS-OPERATIONS.md for independent public-key backup guidance.

The application remains a staging service, with no paid, financial or production flag changes. The script confirms API+worker image identity and health, unchanged PostgreSQL/Redis container IDs, same origin and legacy-bot identity, subscription page 200, unauthenticated API 401 and original root page 200. No Telegram requests, provider generation calls, real payments, customer posting, or Caddy updates are part of these checks.

Test the pure guard and shell syntax:

```bash
python3 saas/deploy/upgrade-guard.test.py
bash -n saas/deploy/upgrade-staging.sh
```

Before enabling a timer or CI deployment mechanism, run an authorized actual staging rehearsal of this script using a verified release; verify archive restore and rollback on a disposable test stack. There is deliberately no automatically enabled timer or production deployment in this tranche.
