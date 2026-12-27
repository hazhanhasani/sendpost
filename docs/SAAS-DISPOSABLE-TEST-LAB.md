# SendPost Subscription: disposable test lab

This runbook exercises the actual Docker application, PostgreSQL runtime role, Redis, public-route auth boundary, bounded load, encrypted backup restore and controlled dependency/restart behavior **only on a disposable Docker host/CI**. It is not a production load test, penetration certification, paid provider test or permission to touch existing services.

## Execute

On a clean CI runner or explicitly disposable Docker computer, use the exact reviewed checkout with its package lock. Requirements: Bash, Python 3, OpenSSL, GPG, Docker Compose v2.24+ (supports `!reset`). No live secrets, Telegram bot credentials, API provider keys, production names, purchased subscriptions or existing databases are required.

```bash
SAAS_LAB_ACK=isolated-test-environment bash saas/deploy/run-disposable-lab.sh
# Optional bounded counts: 6–120 requests, 1–8 concurrent workers, default 48/4.
SAAS_LAB_ACK=isolated-test-environment bash saas/deploy/run-disposable-lab.sh 96 6
```

The runner refuses any Docker host with the current SendPost engine, panel, Caddy or subscription-stage container names, even if they are stopped. It generates an independent random Compose project/image tag, synthetic secrets and encrypted-backup key in a temporary directory, verifies no matching pre-existing containers/volumes/networks, and validates the rendered Compose configuration **before** creating any service. Both Docker networks are internal, there are no host-published ports, and the HTTP probes address only loopback inside the lab API container. Database/Redis data volumes and mounted init files are lab-specific. Publishing/billing flags and customer bot/webhook credentials remain false/empty; no paid or external action is tested.

The program creates two synthetic tenants using the real non-superuser application role and proves actual RLS policies are enabled/forced, no unscoped tenant rows are visible, different-tenant reads return no data, different-tenant inserts are refused, the migration ledger is read-only, and feature flags/payments/admin accounts remain absent. It builds and migrates twice using the dedicated migrator; tests health, page CSP, no-store/nosniff headers, unauthenticated customer/admin requests, invalid-origin POST, and disabled Telegram ingress. Load probes report observed count, concurrency, failures and p50/p95/max latency; there is no extrapolated production capacity claim. Test traffic is bounded and cannot accept a target URL.

The lab streams its **synthetic** PostgreSQL database through GPG symmetric AES-256 encryption; the ephemeral key and encrypted blob stay private. It validates decryption and the entire archive stream, then restores only into a new database named sendpost_lab_restore inside the same disposable PostgreSQL container. It checks exact migration checksum ledgers and reruns the real non-owner RLS tests against the restored data. It does not import a live archive, read a real private key or restore a production DB. This is a true synthetic restore rehearsal, not proof of the current production backup's recoverability.

Finally, only the randomly named lab Redis container is stopped to prove API readiness degrades; Redis is recovered and the lab API/worker are restarted. It verifies retained synthetic records and repeats the bounded load checks. On exit it removes that unique lab project's containers, networks and volumes and temporary synthetic files. If cleanup fails, the script prints only the generated project name; inspect that project and never run a broad Docker prune command.

## Lower-layer deterministic checks (no Docker)

```bash
node --test saas/deploy/lab-load.test.mjs
python3 saas/deploy/lab-guard.test.py
bash -n saas/deploy/run-disposable-lab.sh
```

Network, Docker, real PostgreSQL, actual restart and restore checks must be run separately using the full harness on a disposable host before calling them passed. Existing SaaS CI tests still cover domain behavior including transactional queue and billing. The lab can be added as a dedicated exact-release CI job, explicitly acknowledged as an isolated runner; do not install it as a timer on the production VPS. Actual live billing, paid model usage, real channel permissions, external threat modeling, rate limits and disaster recovery remain separate go-live gates.
