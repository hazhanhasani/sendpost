# SendPost Subscription — Server foundation / operating guide

**Status:** isolated staging scaffold. The existing SendPost publisher and private owner panel remain unchanged. No operational claims about customer registration, delivery, billing, migration, restore or production admission may be made until their own actual integration gates pass.

## Phase 1 audit (2026-12-27)

The existing main commit c7f35e45cd9aa8b6ee40fcd34bb900fb536d8b3a documents v0.3.1 as a local VPS SQLite single writer. The prior D1 replica is historical; **do not restore stale D1 or re-enable its scheduler**. Caddy routes the existing exact /telegram path to the legacy engine and all other routes to its existing panel. The customer service must have a different bot, webhook and persistent database.

Read-only server inspection found 3910 MiB RAM (3087 MiB available), no swap, 38 GiB root filesystem (29 GiB free), low load .08/.09/.09, Docker Compose v5.8.1. Existing panel at 127.0.0.1:18765 (53.77 MiB / 256 MiB), engine at 127.0.0.1:18767 (38.46 MiB / 384 MiB), Caddy running; both existing backup and update timers active. GPG available, age absent. Measurements are point-in-time, not a capacity/load test. Do not mount the owner's credentials, panel data, Telegram session or SQLite files into the customer service.

The new staging project uses loopback 18768 only, with PostgreSQL (512 MiB), Redis (192 MiB), API (384 MiB) and worker (384 MiB), roughly 1.44 GiB of runtime container memory caps. The separate migration job is capped at 256 MiB and runs before API/worker. CPU quotas total up to 2.4 cores for steady state, subject to physical allocation; benchmark before admitting tenants. The DB/Redis network is internal and has no host-mapped ports. Only API/worker have a separate ingress/egress network. The application uses a non-superuser DB role; migration uses a distinct role with schema-level DDL, not the bootstrap superuser. PostgreSQL authentication uses SCRAM.

## Prepare a *new* staging instance

Run with authorized host administration, on an exact reviewed commit. Do not change the existing production Caddy, existing updater or runtime. The SentinelX capability snapshot has no writable file-ops paths: actual host deployment requires an authorized execution/file action; do not assume possession of read access permits writing.

The application package needs a reviewed, committed package-lock.json; the Dockerfile intentionally fails without it. Docker base Node is pinned to the current legacy base digest; Postgres and Redis major/minor tags must be resolved to approved digests for a production rollout. No dependency/version purchase or service subscription is needed for this isolated rehearsal.

Create a new private root-owned directory outside the checkout (for example /opt/sendpost-subscription-private); never create these files under the public repository. All commands below require root or the equivalent authorized deployment identity:

```sh
umask 077
install -d -m 0700 /opt/sendpost-subscription-private
export SAAS_SECRETS_DIR=/opt/sendpost-subscription-private
# Only on first creation. Do not regenerate existing database role or Redis passwords.
for k in db_bootstrap_password db_migrator_password db_app_password redis_password session_secret saas_master_key; do
  test ! -e "$SAAS_SECRETS_DIR/$k" || exit 1
done
for k in db_bootstrap_password db_migrator_password db_app_password redis_password session_secret saas_master_key; do
  openssl rand -hex 32 > "$SAAS_SECRETS_DIR/$k"
done
test ! -e "$SAAS_SECRETS_DIR/customer_bot_token" && : > "$SAAS_SECRETS_DIR/customer_bot_token"
test ! -e "$SAAS_SECRETS_DIR/customer_webhook_secret" && : > "$SAAS_SECRETS_DIR/customer_webhook_secret"
# Local Compose bind mounts do not reliably remap uid/gid/mode. Secret files are readable
# by non-root containers, but the *host parent directory* remains root-only 0700.
chmod 0444 "$SAAS_SECRETS_DIR"/*
export SAAS_IMAGE_TAG="$(git rev-parse HEAD)"
sh saas/deploy/deploy-staging.sh
```

The staging script refuses dirty checkouts and already-running stage apps, validates Compose data, builds only the customer image, starts DB/Redis, runs migration once, then starts API and worker. It forces publishing and billing off and no public origin. Postgres bootstrap and migration credentials are never mounted in the API/worker. The latter read only necessary component secrets through /run/secrets and derive process-local connection URLs; never dump process environments, Docker secrets, error bodies or raw customer content to diagnostics. Test file permission access and process isolation before any deployment.

The PostgreSQL application role may read and write tables created by the migration role but cannot create schema tables or bypass RLS; tenancy still requires correctly scoped API queries/RLS, and must be tested separately. The migration role cannot install untrusted extensions. Redis has password auth, AOF, no-eviction and a bounded memory budget. Redis is not authoritative for subscription, invoice, payment or publication idempotency; PostgreSQL transactions hold durable records.

## Readiness, CI and release gates

```sh
docker compose -p sendpost-subscription-staging -f saas/deploy/compose.yml ps
curl --fail --max-time 10 http://127.0.0.1:18768/healthz
node --test saas/deploy/start.test.mjs
```

API readiness checks dependencies through the application; the worker's running container status alone is not functional verification. Before exposing any customer endpoint, run the exact-commit legacy test suite, SaaS unit/integration tests including PostgreSQL roles/tenant scope and durable idempotency, Docker build, real migration against an empty disposable PG volume and upgrade against a representative *authorized test copy*. Test API and worker restart/loop behavior (including disabled publishing), Redis unavailability, private ports, resource pressure, and backup restoration. No raw customer data in a test fixture. Security dependency/image scanning must be successful or a specific finding reviewed. Production CI must not publish from arbitrary pushes; use reviewed releases and separately protected deployment approval. The existing legacy CI and updater do not deploy SaaS.

## Reverse proxy and production gates

Keep staging loopback only. A dedicated HTTPS customer host is preferable for session/cookie isolation; the owner panel remains private. On a *later*, approved go-live, use an existing Caddy installation or its documented network configuration to proxy the independent origin to the new API (e.g. `reverse_proxy 127.0.0.1:18768` for the host-network Caddy). Validate the exact separate hostname, TLS issuance, forward headers, cookie Secure/SameSite/path, origin checks, auth and rejection of unauthenticated API requests. If using a prefix on the existing domain, explicitly validate the application routes and session cookie path, and integrate exact routes without changing existing /telegram. Never proxy the legacy private engine socket publicly. Do not register a customer webhook until an independent BotFather token, unique secret, correct bot identity and exact HTTPS URL have been verified. No legacy bot token reuse.

Only the owner can authorize live flags after actual payment provider validation, configured plan snapshots, quota enforcement, independently verified customer channel permissions, reviewer/cost safety, isolated tenant auth, and tests for uncertain delivery. Do not set SAAS_PUBLISH_ENABLED or SAAS_BILLING_ENABLED until then. Configure provider keys and genuine customer data through approved secure mechanisms, not example files. No API billing, payment, Telegram messages or paid model calls in staging acceptance tests.

## Backup, migration and restoration

The SaaS PostgreSQL is separate from the owner SQLite; no customer-specific data from the existing channel is implicitly imported into a tenant. Preserve the existing owner data and backup/service timers. Before schema migration or promotion, stop/drain SaaS publication safely, record leases and ambiguous sends, and obtain an authenticated encrypted consistent PostgreSQL archive. Redis AOF survives normal restarts but cannot substitute for durable PostgreSQL publication/financial records. Rebuild ephemeral Redis only after queue reconciliation. Media and object-storage restore is a separate gate; the foundation does not claim that media persistence or recovery is implemented.

The included `backup-db.sh` streams a pg_dump custom-format logical backup directly into GPG encryption without plaintext archive on disk. Set SAAS_BACKUP_DIR to a separate private mode 0700 directory and SAAS_BACKUP_GPG_RECIPIENT to a fingerprint verified by the owner; import the owner public key locally. The private key remains on a different controlled recovery system. Verify off-host transfer and decrypt/restore to an isolated fresh database before relying on any archive; check schema version, all financial balances/unique events, row counts, foreign keys, tenant isolation, jobs and publication reservations. The dump excludes cluster roles and privileges; recreate roles using a fresh staging initialization, and restore via migrator owner, then verify grants. Configure a daily timer/retention only after one successful encrypted backup and isolated restoration; no timer enabled by this scaffold. Keep several dated verified versions and an off-host encrypted copy. Back up secret material separately using the owner's secure recovery process.

## Rollback

1. Stop customer intake and worker; preserve webhook update delivery without dropping pending updates. Disable billing/publishing before drain. Do not touch the legacy publisher.
2. Record current app image digest, schema version, durable payments, job states, external message IDs and unknown send/payment outcomes. Back up encrypted while writers are drained. Preserve old volumes and image.
3. Deploy the reviewed new image only after passing exact-commit tests and schema rehearsal. If readiness fails and schema remains compatible, stop new customer service and restore old image against current data; otherwise keep it stopped and repair or use a fully reconciled recovery plan. Do not blindly start an old image or overwrite a database with stale state after new writes.
4. For a never-live blank staging rehearsal, `docker compose -p sendpost-subscription-staging -f saas/deploy/compose.yml stop api worker` leaves data intact. Avoid `down -v` and permanent deletion.
5. Never start multiple publishers against the same customer bot. Inspect uncertain sends via authoritative destination records; never retry automatically if delivery may have succeeded. Confirm no duplicate payments/entitlements and previous scheduled posts remain intact before restoring live traffic. The legacy SendPost remains on its original route throughout.

References: [Docker Compose startup order](https://docs.docker.com/compose/how-tos/startup-order/), [Docker Compose secrets](https://docs.docker.com/compose/how-tos/use-secrets/), [official PostgreSQL image](https://hub.docker.com/_/postgres).

## Same-domain integration (alpha.3)
The owner asked to retain `https://obs.bluepanel.sbs`. The existing Caddy proxy now routes only `/subscription` and `/subscription/*` to the isolated service 127.0.0.1:18768, without stripping the prefix. The exact existing legacy `/telegram` webhook and root owner panel stay intact; see `saas/deploy/Caddyfile.example`. Set `SAAS_PUBLIC_ORIGIN=https://obs.bluepanel.sbs` for the API, keeping all paid/publication flags false. The private-only stage bootstrap script deliberately does not enable public origin and is for fresh rehearsal only; upgrades preserve existing origin via explicit reviewed configuration. Validate Caddy config before reload, preserve original config, and verify 200 on root and subscription page, 401 on unauthenticated subscription API; rollback to prior Caddy config on failure.

The owner panel's subscription navigation and the SaaS dashboard now share the original SendPost visual system, responsive layout, font and theme preference. Admin access stays separate with independent MFA, never an elevation of the legacy panel session. For first-enrollment, follow `saas/admin/ENROLLMENT.md`. A one-use setup token must be issued by the trusted operator, never via a public route. The setup page accepts fragment-only links; no clear passwords/TOTP keys or bot tokens are logged.
